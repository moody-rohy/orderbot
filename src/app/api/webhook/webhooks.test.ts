import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

// Point the app at a throwaway local store before any server module reads the env.
process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-wh-")), "db.json");
process.env.WHATSAPP_VERIFY_TOKEN = "verify-me";
process.env.WHATSAPP_PHONE_NUMBER_ID = "pn-1";
process.env.WHATSAPP_ACCESS_TOKEN = "wa-token";

const { getStore } = await import("@/server/store");
const { DEMO_TENANT_ID } = await import("@/server/seed/demo-data");
const telegram = await import("./telegram/[tenantId]/route");
const whatsapp = await import("./whatsapp/[tenantId]/route");
const { changeOrderStatus } = await import("@/server/orders");

type Ctx = { params: Promise<{ tenantId: string }> };
const ctx = (tenantId: string) => ({ params: Promise.resolve({ tenantId }) }) as Ctx;

const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : {} });
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
});

let secret = "";

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchMock);
  const tenant = await getStore().updateTenant(DEMO_TENANT_ID, { telegramBotToken: "123456:TEST-TOKEN-abcdefghijklmnopqrstuvwxyz" });
  secret = tenant.telegramWebhookSecret;
});

function telegramRequest(update: unknown, token = secret) {
  return new Request("http://localhost/api/webhook/telegram/x", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": token },
    body: JSON.stringify(update),
  });
}

describe("Telegram webhook", () => {
  it("rejects calls without the per-tenant secret", async () => {
    const res = await telegram.POST(telegramRequest({ update_id: 1 }, "wrong"), ctx(DEMO_TENANT_ID) as never);
    expect(res.status).toBe(401);
  });

  it("returns 404 for unknown businesses", async () => {
    const res = await telegram.POST(telegramRequest({ update_id: 1 }), ctx("nope") as never);
    expect(res.status).toBe(404);
  });

  it("runs a full order over Telegram and notifies on status change", async () => {
    let updateId = 100;
    const tap = (data: string) =>
      telegram.POST(
        telegramRequest({ update_id: ++updateId, callback_query: { id: `cq${updateId}`, data, from: { id: 777 }, message: { chat: { id: 777 } } } }),
        ctx(DEMO_TENANT_ID) as never,
      );
    const say = (text: string) =>
      telegram.POST(telegramRequest({ update_id: ++updateId, message: { chat: { id: 777 }, text } }), ctx(DEMO_TENANT_ID) as never);

    sent.length = 0;
    await say("/start");
    const greeting = sent.find((s) => s.url.endsWith("/sendMessage"))!;
    expect(greeting.url).toContain("bot123456:TEST-TOKEN");
    expect(String(greeting.body.text)).toContain("<b>Mamak Corner @ Bukit Jalil</b>");

    const menu = await getStore().getMenu(DEMO_TENANT_ID);
    const teh = menu.items.find((i) => i.nameEn === "Teh Tarik")!;
    await tap("lang:en");
    await tap(`add:${teh.id}`);
    // Option buttons go through Telegram's callback_data like any other button.
    const optionMarkup = sent.at(-1)!.body.reply_markup as { inline_keyboard: Array<Array<{ text: string; callback_data: string }>> };
    expect(optionMarkup.inline_keyboard.flat().map((b) => b.text)).toEqual(["Hot", "Ice (+RM 0.50)", "⬅️ Back"]);
    await tap("opt:0:1"); // Ice
    await tap("opt:1:1"); // Less sweet
    await tap("checkout");
    await tap("ful:pickup");
    await say("Moody");
    await say("012-345 6789");
    await tap("nonote");
    await tap("confirm");

    // A retried (duplicate) update must not create a second order.
    await telegram.POST(
      telegramRequest({ update_id: updateId, callback_query: { id: "dup", data: "confirm", from: { id: 777 }, message: { chat: { id: 777 } } } }),
      ctx(DEMO_TENANT_ID) as never,
    );

    const order = await getStore().latestOrderForChat(DEMO_TENANT_ID, "telegram", "777");
    expect(order).toMatchObject({ customerName: "Moody", totalCents: 300, status: "new", orderNumber: 1061 });
    expect(order!.lines).toEqual([
      {
        itemId: teh.id,
        nameEn: "Teh Tarik",
        nameMs: "Teh Tarik",
        unitPriceCents: 300,
        qty: 1,
        options: [
          { nameEn: "Ice", nameMs: "Ais", priceDeltaCents: 50 },
          { nameEn: "Less sweet", nameMs: "Kurang manis", priceDeltaCents: 0 },
        ],
      },
    ]);
    expect(sent.some((s) => s.url.endsWith("/answerCallbackQuery"))).toBe(true);

    sent.length = 0;
    const { tenant } = { tenant: (await getStore().getTenant(DEMO_TENANT_ID))! };
    const result = await changeOrderStatus(tenant, order!.id, "preparing");
    expect(result.notified).toBe(true);
    expect(String(sent[0].body.text)).toContain("Being prepared");
    await expect(changeOrderStatus(tenant, order!.id, "new")).rejects.toThrow(/Cannot move/);
  });
});

describe("WhatsApp webhook", () => {
  it("answers Meta's verification challenge only with the right token", async () => {
    const { NextRequest } = await import("next/server");
    const ok = await whatsapp.GET(
      new NextRequest("http://localhost/api/webhook/whatsapp/x?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42"),
    );
    expect(await ok.text()).toBe("42");
    const bad = await whatsapp.GET(
      new NextRequest("http://localhost/api/webhook/whatsapp/x?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=42"),
    );
    expect(bad.status).toBe(403);
  });

  it("replies through the Cloud API", async () => {
    const { NextRequest } = await import("next/server");
    sent.length = 0;
    const body = {
      entry: [{ changes: [{ value: { metadata: { phone_number_id: "pn-1" }, messages: [{ from: "60123456789", id: "wamid.1", type: "text", text: { body: "hi" } }] } }] }],
    };
    const res = await whatsapp.POST(
      new NextRequest("http://localhost/api/webhook/whatsapp/x", { method: "POST", body: JSON.stringify(body) }),
      ctx(DEMO_TENANT_ID) as never,
    );
    expect(res.status).toBe(200);
    expect(sent[0].url).toContain("/pn-1/messages");
    expect(sent[0].body).toMatchObject({ to: "60123456789", type: "interactive" });
  });
});

describe("plans and suspension", () => {
  const tgUpdate = (updateId: number, text: string) => ({ update_id: updateId, message: { chat: { id: 4242 }, text } });
  const waBody = (id: string) => ({
    entry: [{ changes: [{ value: { metadata: { phone_number_id: "pn-1" }, messages: [{ from: "60199999999", id, type: "text", text: { body: "hi" } }] } }] }],
  });
  const postWhatsapp = async (id: string) => {
    const { NextRequest } = await import("next/server");
    return whatsapp.POST(
      new NextRequest("http://localhost/api/webhook/whatsapp/x", { method: "POST", body: JSON.stringify(waBody(id)) }),
      ctx(DEMO_TENANT_ID) as never,
    );
  };
  const restore = () => getStore().updateTenant(DEMO_TENANT_ID, { plan: "premium", status: "active", trialEndsAt: null });

  it("a suspended shop's webhook answers 200 with the unavailable message and places no order", async () => {
    await getStore().updateTenant(DEMO_TENANT_ID, { status: "suspended" });
    try {
      const before = (await getStore().listOrders(DEMO_TENANT_ID)).length;
      sent.length = 0;
      const res = await telegram.POST(telegramRequest(tgUpdate(9001, "/start")), ctx(DEMO_TENANT_ID) as never);
      expect(res.status).toBe(200);
      const texts = sent.filter((s) => s.url.endsWith("/sendMessage")).map((s) => String(s.body.text));
      expect(texts).toHaveLength(1);
      // No language chosen yet, so both languages.
      expect(texts[0]).toContain("temporarily unavailable");
      expect(texts[0]).toContain("tidak tersedia buat sementara waktu");
      // A tap that would confirm also does nothing.
      await telegram.POST(
        telegramRequest({ update_id: 9002, callback_query: { id: "cq", data: "confirm", from: { id: 4242 }, message: { chat: { id: 4242 } } } }),
        ctx(DEMO_TENANT_ID) as never,
      );
      expect((await getStore().listOrders(DEMO_TENANT_ID)).length).toBe(before);
      expect(await getStore().getConversation(DEMO_TENANT_ID, "telegram", "4242")).toBeNull();
    } finally {
      await restore();
    }
  });

  it("an expired trial blocks ordering like a suspension", async () => {
    await getStore().updateTenant(DEMO_TENANT_ID, { status: "trial", trialEndsAt: new Date(Date.now() - 60_000).toISOString() });
    try {
      sent.length = 0;
      await telegram.POST(telegramRequest(tgUpdate(9003, "hi")), ctx(DEMO_TENANT_ID) as never);
      expect(String(sent.find((s) => s.url.endsWith("/sendMessage"))?.body.text)).toContain("temporarily unavailable");
    } finally {
      await restore();
    }
  });

  it("WhatsApp stays silent for a Kedai shop and answers again on Restoran", async () => {
    await getStore().updateTenant(DEMO_TENANT_ID, { plan: "kedai" });
    try {
      sent.length = 0;
      expect((await postWhatsapp("wamid.k1")).status).toBe(200);
      expect(sent).toEqual([]);
      await getStore().updateTenant(DEMO_TENANT_ID, { plan: "restoran" });
      await postWhatsapp("wamid.k2");
      expect(sent[0].url).toContain("/pn-1/messages");
    } finally {
      await restore();
    }
  });
});
