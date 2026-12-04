import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseTelegramUpdate, telegramUpdateSchema, toTelegramHtml, toTelegramPayload } from "./channels/telegram";
import { parseWhatsappWebhook, toWhatsappPayloads, verifyWhatsappSignature } from "./channels/whatsapp";

const listRows = (payload: unknown) =>
  (payload as { interactive: { action: { sections: Array<{ rows: Array<{ id: string; title: string }> }> } } }).interactive
    .action.sections[0].rows;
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

  it("support tokens use their own key and expire after 30 minutes", () => {
    const token = createSessionToken("tenant-a", "secret:support", 1000, 30 * 60_000);
    expect(readSessionToken(token, "secret:support", 1000 + 29 * 60_000)?.tenantId).toBe("tenant-a");
    expect(readSessionToken(token, "secret:support", 1000 + 31 * 60_000)).toBeNull();
    // An owner session can't be replayed as a support session, nor the other way round.
    expect(readSessionToken(token, "secret", 2000)).toBeNull();
    expect(readSessionToken(createSessionToken("tenant-a", "secret", 1000), "secret:support", 2000)).toBeNull();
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

  it("puts a photo in the reply-button header, or sends it first before a list", () => {
    const imageUrl = "https://cdn.example.com/teh.webp";
    const buttons = [[{ label: "Hot", payload: "opt:0:0" }, { label: "Ice", payload: "opt:0:1" }]];
    const [one, ...rest] = toWhatsappPayloads("60123", { text: "Teh Tarik", buttons, imageUrl });
    expect(rest).toEqual([]);
    expect(one).toMatchObject({ type: "interactive", interactive: { type: "button", header: { type: "image", image: { link: imageUrl } } } });

    const many = [Array.from({ length: 5 }, (_, i) => ({ label: `Item ${i}`, payload: `add:${i}` }))];
    const [image, list] = toWhatsappPayloads("60123", { text: "Pick", buttons: many, imageUrl });
    expect(image).toMatchObject({ type: "image", image: { link: imageUrl } });
    expect(JSON.stringify(list)).toContain('"type":"list"');
    expect(JSON.stringify(list)).not.toContain("header");

    // No photo, or a non-https one: exactly as before.
    expect(JSON.stringify(toWhatsappPayloads("60123", { text: "Pick", buttons, imageUrl: "/local.png" }))).not.toContain("image");
  });

  it("uses reply buttons for ≤3 options and a list for more, within platform limits", () => {
    const [three, ...noMore] = toWhatsappPayloads("60123", {
      text: "Pick",
      buttons: [[{ label: "English", payload: "lang:en" }, { label: "A very long label that exceeds twenty", payload: "x" }]],
    });
    expect(noMore).toEqual([]);
    expect(three.type).toBe("interactive");
    expect(JSON.stringify(three)).toContain('"type":"button"');
    expect(JSON.stringify(three)).toContain("A very long label t…");

    const many = Array.from({ length: 5 }, (_, i) => ({ label: `Item ${i}`, payload: `add:${i}` }));
    const list = toWhatsappPayloads("60123", { text: "Pick", buttons: [many] });
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list[0])).toContain('"type":"list"');

    const cart = Array.from({ length: 4 }, (_, i) => [
      { label: "-", payload: `dec:${i}` },
      { label: "+", payload: `inc:${i}` },
      { label: "x", payload: `rm:${i}` },
    ]);
    const squeezed = toWhatsappPayloads("60123", { text: "Cart", buttons: [...cart, [{ label: "Checkout", payload: "checkout" }]] });
    expect(squeezed).toHaveLength(1);
    const rows = listRows(squeezed[0]);
    expect(rows.length).toBeLessThanOrEqual(10);
    expect(JSON.stringify(rows)).toContain("checkout");
  });

  it("splits more than 10 choices into lists of 10 instead of dropping them", () => {
    const items = Array.from({ length: 23 }, (_, i) => [{ label: `Item ${i}`, payload: `add:${i}` }]);
    const pages = toWhatsappPayloads("60123", { text: "Pick an item", buttons: [...items, [{ label: "Back", payload: "menu" }]] });
    expect(pages).toHaveLength(3);
    expect(pages.map((p) => listRows(p).length)).toEqual([10, 10, 4]);
    expect(pages.map((p) => (p as { interactive: { body: { text: string } } }).interactive.body.text)).toEqual([
      "Pick an item",
      "More / Lagi (2/3)",
      "More / Lagi (3/3)",
    ]);
    // Every choice is still reachable, in order.
    const ids = pages.flatMap((p) => listRows(p).map((r) => r.id));
    expect(ids).toEqual([...items.map((r) => r[0].payload), "menu"]);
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
    // New shops start on a 14-day Kedai trial; plan changes persist.
    expect(tenant).toMatchObject({ plan: "kedai", status: "trial", billingNote: "" });
    expect(new Date(tenant.trialEndsAt!).getTime() - Date.now()).toBeGreaterThan(13.9 * 86_400_000);
    await store.updateTenant(tenant.id, { plan: "restoran", status: "active", billingNote: "Paid to Jan" });
    expect(await new LocalStore(join(dir, "clients.json")).getTenant(tenant.id)).toMatchObject({ plan: "restoran", status: "active" });
  });

  it("forgets the bot's @username when its token changes", async () => {
    const store = new LocalStore(join(dir, "bot.json"));
    const { tenant } = await createClient(store, { name: "Kedai Bot" });
    await store.updateTenant(tenant.id, { telegramBotToken: "1:a", telegramBotUsername: "KedaiBot" });
    expect((await store.updateTenant(tenant.id, { settings: tenant.settings })).telegramBotUsername).toBe("KedaiBot");
    expect((await store.updateTenant(tenant.id, { telegramBotToken: "2:b" })).telegramBotUsername).toBeNull();
  });

  it("reads shops saved before plans existed as premium + active", async () => {
    const path = join(dir, "old.json");
    const store = new LocalStore(path);
    const { tenant } = await createClient(store, { name: "Kedai Lama" });
    const raw = JSON.parse(readFileSync(path, "utf8"));
    for (const t of raw.tenants) for (const k of ["plan", "status", "trialEndsAt", "billingNote"]) delete t[k];
    writeFileSync(path, JSON.stringify(raw));
    expect(await new LocalStore(path).getTenant(tenant.id)).toMatchObject({ plan: "premium", status: "active", trialEndsAt: null });
  });

  it("stores option groups and options per tenant, and deletes them with their item", async () => {
    const store = new LocalStore(join(dir, "options.json"), async (s) => {
      await seedDemoTenant(s);
    });
    const menu = await store.getMenu(DEMO_TENANT_ID);
    expect(menu.optionGroups.map((g) => g.nameEn).sort()).toEqual(["Add-ons", "Sugar", "Temperature"]);
    expect(menu.options).toHaveLength(7);
    const roti = menu.items.find((i) => i.nameEn === "Egg Roti")!;

    const group = await store.saveOptionGroup(DEMO_TENANT_ID, {
      itemId: roti.id,
      nameEn: "Spicy",
      nameMs: "Pedas",
      min: 1,
      max: 1,
      sortOrder: 0,
    });
    const mild = await store.saveOption(DEMO_TENANT_ID, {
      groupId: group.id,
      nameEn: "Mild",
      nameMs: "Kurang pedas",
      priceDeltaCents: 0,
      soldOut: false,
      sortOrder: 0,
    });
    await store.saveOption(DEMO_TENANT_ID, { ...mild, soldOut: true });
    expect((await store.getMenu(DEMO_TENANT_ID)).options.find((o) => o.id === mild.id)).toMatchObject({ soldOut: true });

    // Another business can't attach to, or delete, this tenant's things.
    const { tenant: other } = await createClient(store, { name: "Kedai Lain" });
    await expect(store.saveOptionGroup(other.id, { ...group, id: undefined })).rejects.toThrow(/Item not found/);
    await expect(store.saveOption(other.id, { ...mild, id: undefined })).rejects.toThrow(/Option group not found/);
    await store.deleteOption(other.id, mild.id);
    await store.deleteOptionGroup(other.id, group.id);
    expect((await store.getMenu(DEMO_TENANT_ID)).options.some((o) => o.id === mild.id)).toBe(true);
    expect((await store.getMenu(other.id)).optionGroups).toEqual([]);

    await store.deleteMenuItem(DEMO_TENANT_ID, roti.id);
    const after = await store.getMenu(DEMO_TENANT_ID);
    expect(after.optionGroups.some((g) => g.id === group.id)).toBe(false);
    expect(after.options.some((o) => o.id === mild.id)).toBe(false);
  });

  it("queues and drains web simulator notifications", async () => {
    const store = new LocalStore(join(dir, "outbox.json"));
    await store.pushWebOutbox("t", "chat", { text: "one" });
    await store.pushWebOutbox("t", "chat", { text: "two" });
    expect((await store.drainWebOutbox("t", "chat")).map((m) => m.text)).toEqual(["one", "two"]);
    expect(await store.drainWebOutbox("t", "chat")).toEqual([]);
  });
});
