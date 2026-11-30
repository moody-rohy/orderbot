import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseTelegramUpdate, telegramUpdateSchema, toTelegramHtml, toTelegramPayload } from "./channels/telegram";
import { parseWhatsappWebhook, toWhatsappPayload, verifyWhatsappSignature } from "./channels/whatsapp";
import { hashPassword, verifyPassword } from "./password";
import { DEMO_PASSWORD, DEMO_TENANT_ID } from "./seed/demo-data";
import { createClient, seedDemoTenant } from "./seed/seed";
import { createSessionToken, readSessionToken } from "./session";
import { LocalStore } from "./store/local-store";

describe("passwords & sessions", () => {
  it("hashes and verifies passwords", () => {
    const hash = hashPassword("demo1234");
    expect(verifyPassword("demo1234", hash)).toBe(true);
    expect(verifyPassword("wrong", hash)).toBe(false);
  });

  it("signs sessions and rejects tampering or expiry", () => {
    const token = createSessionToken("tenant-a", "secret", 1000);
    expect(readSessionToken(token, "secret", 2000)?.tenantId).toBe("tenant-a");
    expect(readSessionToken(token, "other-secret", 2000)).toBeNull();
    const forged = Buffer.from(JSON.stringify({ tenantId: "tenant-b", exp: 9e15 })).toString("base64url");
    expect(readSessionToken(`${forged}.${token.split(".")[1]}`, "secret", 2000)).toBeNull();
    expect(readSessionToken(token, "secret", 1000 + 8 * 24 * 3600 * 1000)).toBeNull();
  });
});

describe("Telegram adapter", () => {
  it("parses messages and button taps", () => {
    const msg = parseTelegramUpdate(telegramUpdateSchema.parse({ update_id: 5, message: { chat: { id: 42 }, text: "hi" } }));
    expect(msg).toMatchObject({ updateId: "5", chatId: "42", input: { kind: "text", text: "hi" } });
    const tap = parseTelegramUpdate(
      telegramUpdateSchema.parse({
        update_id: 6,
        callback_query: { id: "cq1", data: "menu", from: { id: 42 }, message: { chat: { id: 42 } } },
      }),
    );
    expect(tap).toMatchObject({ chatId: "42", input: { kind: "button", payload: "menu" }, callbackQueryId: "cq1" });
  });

  it("renders bold safely as HTML with an inline keyboard", () => {
    expect(toTelegramHtml("*Total* <RM 5 & up>")).toBe("<b>Total</b> &lt;RM 5 &amp; up&gt;");
    const payload = toTelegramPayload("42", { text: "Hi", buttons: [[{ label: "Menu", payload: "menu" }]] });
    expect(payload.reply_markup?.inline_keyboard).toEqual([[{ text: "Menu", callback_data: "menu" }]]);
  });
});

describe("WhatsApp adapter", () => {
  it("parses text and interactive replies", () => {
    const body = {
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "pn1" },
                messages: [
                  { from: "60123", id: "m1", type: "text", text: { body: "hi" } },
                  { from: "60123", id: "m2", type: "interactive", interactive: { type: "list_reply", list_reply: { id: "menu" } } },
                ],
              },
            },
          ],
        },
      ],
    };
    const parsed = parseWhatsappWebhook(body);
    expect(parsed.map((p) => p.input)).toEqual([
      { kind: "text", text: "hi" },
      { kind: "button", payload: "menu" },
    ]);
    expect(parseWhatsappWebhook({ object: "status-only" })).toEqual([]);
  });

  it("uses reply buttons for ≤3 options and a list for more, within platform limits", () => {
    const three = toWhatsappPayload("60123", {
      text: "Pick",
      buttons: [[{ label: "English", payload: "lang:en" }, { label: "A very long label that exceeds twenty", payload: "x" }]],
    });
    expect(three.type).toBe("interactive");
    expect(JSON.stringify(three)).toContain('"type":"button"');
    expect(JSON.stringify(three)).toContain("A very long label t…");

    const many = Array.from({ length: 5 }, (_, i) => ({ label: `Item ${i}`, payload: `add:${i}` }));
    const list = toWhatsappPayload("60123", { text: "Pick", buttons: [many] });
    expect(JSON.stringify(list)).toContain('"type":"list"');

    const cart = Array.from({ length: 4 }, (_, i) => [
      { label: "-", payload: `dec:${i}` },
      { label: "+", payload: `inc:${i}` },
      { label: "x", payload: `rm:${i}` },
    ]);
    const squeezed = toWhatsappPayload("60123", { text: "Cart", buttons: [...cart, [{ label: "Checkout", payload: "checkout" }]] });
    const rows = (squeezed as { interactive: { action: { sections: Array<{ rows: unknown[] }> } } }).interactive.action.sections[0].rows;
    expect(rows.length).toBeLessThanOrEqual(10);
    expect(JSON.stringify(rows)).toContain("checkout");
  });

  it("verifies Meta's webhook signature", () => {
    const sig = "sha256=" + createHmac("sha256", "app-secret").update("{}").digest("hex");
    expect(verifyWhatsappSignature("{}", sig, "app-secret")).toBe(true);
    expect(verifyWhatsappSignature("{}", sig, "wrong")).toBe(false);
    expect(verifyWhatsappSignature("{}", null, "app-secret")).toBe(false);
  });
});

describe("LocalStore", () => {
  const dir = mkdtempSync(join(tmpdir(), "orderbot-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("seeds the demo tenant on first use and persists across instances", async () => {
    const path = join(dir, "db.json");
    const store = new LocalStore(path, async (s) => {
      await seedDemoTenant(s);
    });
    const tenant = await store.getTenant(DEMO_TENANT_ID);
    expect(tenant?.settings.businessName).toBe("Mamak Corner @ Bukit Jalil");
    expect(verifyPassword(DEMO_PASSWORD, tenant!.dashboardPasswordHash)).toBe(true);
    expect((await store.getMenu(DEMO_TENANT_ID)).items).toHaveLength(21);
    expect(await store.listOrders(DEMO_TENANT_ID)).toHaveLength(60);

    const order = await store.createOrder({
      tenantId: DEMO_TENANT_ID,
      channel: "web",
      chatId: "c1",
      lang: "en",
      customerName: "A",
      customerPhone: "0123456789",
      fulfilment: "pickup",
      address: null,
      lines: [],
      subtotalCents: 0,
      deliveryFeeCents: 0,
      totalCents: 0,
      estimatedReadyAt: new Date().toISOString(),
    });
    expect(order.orderNumber).toBe(1061);

    const reopened = new LocalStore(path);
    expect((await reopened.getOrder(DEMO_TENANT_ID, order.id))?.orderNumber).toBe(1061);
    expect((await reopened.latestOrderForChat(DEMO_TENANT_ID, "web", "c1"))?.id).toBe(order.id);
  });

  it("creates new clients with a starter menu and isolates tenants", async () => {
    const store = new LocalStore(join(dir, "clients.json"));
    const { tenant, password } = await createClient(store, { name: "Kedai Makan Ali" });
    expect(tenant.slug).toBe("kedai-makan-ali");
    expect(verifyPassword(password, tenant.dashboardPasswordHash)).toBe(true);
    expect((await store.getMenu(tenant.id)).categories).toHaveLength(2);
    expect((await store.getMenu("someone-else")).items).toHaveLength(0);
    await expect(createClient(store, { name: "Kedai Makan Ali" })).rejects.toThrow(/already exists/);
  });

  it("queues and drains web simulator notifications", async () => {
    const store = new LocalStore(join(dir, "outbox.json"));
    await store.pushWebOutbox("t", "chat", { text: "one" });
    await store.pushWebOutbox("t", "chat", { text: "two" });
    expect((await store.drainWebOutbox("t", "chat")).map((m) => m.text)).toEqual(["one", "two"]);
    expect(await store.drainWebOutbox("t", "chat")).toEqual([]);
  });
});
