import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Channel, Order, Tenant } from "@/core/domain";

process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-pay-")), "db.json");
process.env.WHATSAPP_PHONE_NUMBER_ID = "pn-1";
process.env.WHATSAPP_ACCESS_TOKEN = "wa-token";

// The receipt route reads the signed-in shop from the session cookie; tests pick it directly.
let signedIn: Tenant | null = null;
vi.mock("@/server/auth", () => ({ sessionFor: async () => (signedIn ? { tenant: signedIn, role: "owner" } : 401) }));

const { getStore } = await import("@/server/store");
const { DEMO_TENANT_ID } = await import("@/server/seed/demo-data");
const { createClient } = await import("@/server/seed/seed");
const { initialState } = await import("@/core/engine/types");
const { fileStorage } = await import("@/server/files");
const { attachPaymentProof, markOrderPaid, InvalidPaymentError } = await import("@/server/payments");
const { toTelegramCall } = await import("@/server/channels/telegram");
const { toWhatsappPayloads } = await import("@/server/channels/whatsapp");
const telegram = await import("./telegram/[tenantId]/route");
const whatsapp = await import("./whatsapp/[tenantId]/route");
const receipt = await import("../orders/[id]/receipt/route");

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 9, 9]);
const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
let telegramFile: Uint8Array = PNG;

const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url.endsWith("/getFile")) return Response.json({ ok: true, result: { file_path: "photos/p.png", file_size: 11 } });
  if (url.includes("/file/bot")) return new Response(telegramFile as BodyInit);
  if (url.includes("graph.facebook.com") && url.endsWith("/media-1")) {
    return Response.json({ url: "https://lookaside.fbsbx.com/media-1", mime_type: "image/jpeg", file_size: 6 });
  }
  if (url.startsWith("https://lookaside.fbsbx.com/")) return new Response(JPEG as BodyInit);
  sent.push({ url, body: init?.body ? JSON.parse(String(init.body)) : {} });
  return Response.json({ ok: true });
});

let shop: Tenant;
let other: Tenant;

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchMock);
  const store = getStore();
  const current = (await store.getTenant(DEMO_TENANT_ID))!;
  shop = await store.updateTenant(DEMO_TENANT_ID, {
    telegramBotToken: "123456:PAY-TOKEN-abcdefghijklmnopqrstuvwxyz",
    settings: { ...current.settings, requirePaymentProof: true, duitnowQrImageUrl: "https://cdn.example/qr.png" },
  });
  other = (await createClient(store, { name: "Kedai Lain" })).tenant;
});

/** An unpaid order whose chat is waiting for a screenshot, as the engine leaves it after confirm. */
async function awaitingProof(channel: Channel, chatId: string): Promise<Order> {
  const store = getStore();
  const order = await store.createOrder({
    tenantId: shop.id,
    channel,
    chatId,
    lang: "en",
    customerName: "Ali",
    customerPhone: "0123456789",
    fulfilment: "pickup",
    address: null,
    lines: [{ itemId: "x", nameEn: "Teh", nameMs: "Teh", unitPriceCents: 250, qty: 1 }],
    subtotalCents: 250,
    deliveryFeeCents: 0,
    totalCents: 250,
    estimatedReadyAt: new Date().toISOString(),
  });
  const state = { ...initialState(), lang: "en" as const, step: "awaitingPaymentProof" as const, paymentOrderId: order.id };
  await store.saveConversation(shop.id, channel, chatId, { state, lastUpdateId: null }, 0);
  return order;
}

const telegramPhoto = (updateId: number, chatId: number) =>
  telegram.POST(
    new Request("http://localhost/x", {
      method: "POST",
      headers: { "x-telegram-bot-api-secret-token": shop.telegramWebhookSecret },
      body: JSON.stringify({ update_id: updateId, message: { chat: { id: chatId }, photo: [{ file_id: "small" }, { file_id: "big", file_size: 11 }] } }),
    }),
    { params: Promise.resolve({ tenantId: shop.id }) } as never,
  );

describe("payment proof over the channels", () => {
  it("Telegram: a photo is downloaded, stored privately and marks the order proof_sent", async () => {
    const order = await awaitingProof("telegram", "555");
    sent.length = 0;
    expect((await telegramPhoto(1, 555)).status).toBe(200);
    const saved = (await getStore().getOrder(shop.id, order.id))!;
    expect(saved.paymentStatus).toBe("proof_sent");
    expect(saved.paymentProofPath).toBe(`${shop.id}/${order.id}.png`);
    expect(fileStorage().read("payment-proofs", saved.paymentProofPath!)).toEqual(PNG);
    // The largest size was fetched.
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith("/getFile") && String(init?.body).includes('"big"'))).toBe(true);
    expect(String(sent.at(-1)!.body.text)).toContain("was sent to the shop");
  });

  it("WhatsApp: an image message is fetched through the media API", async () => {
    const order = await awaitingProof("whatsapp", "60111111111");
    const { NextRequest } = await import("next/server");
    const body = {
      entry: [{ changes: [{ value: { metadata: { phone_number_id: "pn-1" }, messages: [{ from: "60111111111", id: "wamid.p1", type: "image", image: { id: "media-1" } }] } }] }],
    };
    const res = await whatsapp.POST(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) }), {
      params: Promise.resolve({ tenantId: shop.id }),
    } as never);
    expect(res.status).toBe(200);
    const saved = (await getStore().getOrder(shop.id, order.id))!;
    expect(saved).toMatchObject({ paymentStatus: "proof_sent", paymentProofPath: `${shop.id}/${order.id}.jpg` });
    // The media download carried the access token.
    const download = fetchMock.mock.calls.find(([url]) => String(url).startsWith("https://lookaside"));
    expect((download![1]?.headers as Record<string, string>).Authorization).toBe("Bearer wa-token");
  });

  it("refuses files that aren't images, and keeps the order unpaid", async () => {
    const order = await awaitingProof("telegram", "556");
    telegramFile = new TextEncoder().encode("<html>not an image</html>");
    try {
      await telegramPhoto(2, 556);
    } finally {
      telegramFile = PNG;
    }
    expect((await getStore().getOrder(shop.id, order.id))!.paymentStatus).toBe("unpaid");
    expect(String(sent.at(-1)!.body.text)).toContain("couldn't save that photo");
  });
});

describe("payment status", () => {
  it("unpaid → proof_sent → paid; the customer is told; a later proof changes nothing", async () => {
    const order = await awaitingProof("telegram", "557");
    expect(await attachPaymentProof(shop, "telegram", "557", order.id, "tg:big")).toBe("ok");
    sent.length = 0;
    const { order: paid, notified } = await markOrderPaid(shop, order.id);
    expect(paid.paymentStatus).toBe("paid");
    expect(notified).toBe(true);
    expect(sent[0].body).toMatchObject({ chat_id: "557" });
    expect(String(sent[0].body.text)).toContain("Payment received");

    await expect(markOrderPaid(shop, order.id)).rejects.toBeInstanceOf(InvalidPaymentError);
    expect(await attachPaymentProof(shop, "telegram", "557", order.id, "tg:big")).toBe("alreadyPaid");
    expect((await getStore().getOrder(shop.id, order.id))!.paymentStatus).toBe("paid");
  });

  it("only takes proof from the chat that placed the order, and never for another shop's order", async () => {
    const order = await awaitingProof("telegram", "558");
    expect(await attachPaymentProof(shop, "telegram", "999", order.id, "tg:big")).toBe("failed");
    expect(await attachPaymentProof(other, "telegram", "558", order.id, "tg:big")).toBe("failed");
    await expect(markOrderPaid(other, order.id)).rejects.toBeInstanceOf(InvalidPaymentError);
  });
});

describe("receipt route", () => {
  const open = (orderId: string) => receipt.GET(new Request("http://localhost/x"), { params: Promise.resolve({ id: orderId }) });

  it("serves the screenshot only to the shop that owns the order", async () => {
    const order = await awaitingProof("telegram", "559");
    await attachPaymentProof(shop, "telegram", "559", order.id, "tg:big");

    signedIn = null;
    expect((await open(order.id)).status).toBe(401);
    signedIn = other;
    expect((await open(order.id)).status).toBe(404);
    signedIn = shop;
    const res = await open(order.id);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
  });
});

describe("adapters send the QR image", () => {
  const message = { text: "Pay *RM 2.50*", imageUrl: "https://cdn.example/qr.png", buttons: [[{ label: "Later", payload: "paylater" }]] };

  it("Telegram uses sendPhoto with a caption, and plain text for non-https images", () => {
    const call = toTelegramCall("1", message);
    expect(call.method).toBe("sendPhoto");
    expect(call.body).toMatchObject({ photo: "https://cdn.example/qr.png", caption: "Pay <b>RM 2.50</b>", parse_mode: "HTML" });
    expect(toTelegramCall("1", { ...message, imageUrl: "/demo-duitnow-qr.svg" }).method).toBe("sendMessage");
  });

  it("WhatsApp puts the image in the reply-button header (one message)", () => {
    const payloads = toWhatsappPayloads("60123", message);
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({
      type: "interactive",
      interactive: { type: "button", header: { type: "image", image: { link: "https://cdn.example/qr.png" } } },
    });
  });
});

describe("retention", () => {
  it("deletes payment-proof files on expired orders and clears their paths", async () => {
    const { runRetention } = await import("@/server/retention");
    const order = await awaitingProof("telegram", "777");
    expect((await telegramPhoto(50, 777)).status).toBe(200);
    const path = (await getStore().getOrder(shop.id, order.id))!.paymentProofPath!;
    expect(fileStorage().read("payment-proofs", path)).not.toBeNull();

    // Today nothing has expired: the file stays.
    await runRetention();
    expect(fileStorage().read("payment-proofs", path)).not.toBeNull();

    const later = new Date(Date.now() + (shop.settings.retentionDays + 1) * 86_400_000);
    const result = await runRetention(later);
    expect(result.proofsDeleted).toBeGreaterThanOrEqual(1);
    expect(fileStorage().read("payment-proofs", path)).toBeNull();
    const saved = (await getStore().getOrder(shop.id, order.id))!;
    expect(saved).toMatchObject({ paymentProofPath: null, customerPhone: "", chatId: "" });
    // A second run has nothing left to delete.
    expect((await runRetention(later)).proofsDeleted).toBe(0);
  });
});
