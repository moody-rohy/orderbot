import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Tenant } from "@/core/domain";

// Point the app at a throwaway local store before any server module reads the env.
process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-owner-")), "db.json");

const { getStore } = await import("@/server/store");
const { DEMO_TENANT_ID } = await import("@/server/seed/demo-data");
const { createClient } = await import("@/server/seed/seed");
const { createOwnerLinkCode } = await import("@/server/owner-alerts");
const telegram = await import("./telegram/[tenantId]/route");

type Sent = { url: string; body: { chat_id?: string; text?: string; reply_markup?: { inline_keyboard: Array<Array<{ callback_data: string }>> } } };
const sent: Sent[] = [];
/** Chat ids whose sendMessage should fail with 403 (bot blocked). */
const blocked = new Set<string>();
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (url.endsWith("/sendMessage") && blocked.has(String(body.chat_id))) {
    return new Response('{"ok":false,"description":"Forbidden: bot was blocked by the user"}', { status: 403 });
  }
  sent.push({ url, body });
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
});

let shop: Tenant;
let other: Tenant;
let tehId: string;
let updateId = 5000;

beforeAll(async () => {
  vi.stubGlobal("fetch", fetchMock);
  const store = getStore();
  shop = await store.updateTenant(DEMO_TENANT_ID, { telegramBotToken: "111111:SHOP-TOKEN-abcdefghijklmnopqrstuvwxyz" });
  other = (await createClient(store, { name: "Kedai Lain", telegramBotToken: "222222:OTHER-TOKEN-abcdefghijklmnopqrstuvwxyz" })).tenant;
  tehId = (await store.getMenu(DEMO_TENANT_ID)).items.find((i) => i.nameEn === "Teh Tarik")!.id;
});
beforeEach(() => {
  sent.length = 0;
});
afterEach(() => vi.useRealTimers());

const post = (tenant: Tenant, update: object) =>
  telegram.POST(
    new Request("http://localhost/api/webhook/telegram/x", {
      method: "POST",
      headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": tenant.telegramWebhookSecret },
      body: JSON.stringify({ update_id: ++updateId, ...update }),
    }),
    { params: Promise.resolve({ tenantId: tenant.id }) } as never,
  );
const say = (tenant: Tenant, chat: number, text: string) =>
  post(tenant, { message: { chat: { id: chat }, from: { id: chat, first_name: "Kak Yah" }, text } });
const tap = (tenant: Tenant, chat: number, data: string) =>
  post(tenant, { callback_query: { id: `cq${updateId}`, data, from: { id: chat }, message: { chat: { id: chat } } } });

const messagesTo = (chat: number) => sent.filter((s) => s.url.endsWith("/sendMessage") && s.body.chat_id === String(chat));
const lastTextTo = (chat: number) => messagesTo(chat).at(-1)?.body.text ?? "";
const payloadsTo = (chat: number) =>
  messagesTo(chat).flatMap((m) => m.body.reply_markup?.inline_keyboard.flat().map((b) => b.callback_data) ?? []);

async function customerOrders(chat: number) {
  await say(shop, chat, "/start");
  await tap(shop, chat, "lang:en");
  await tap(shop, chat, `add:${tehId}`);
  await tap(shop, chat, "opt:0:0"); // Hot
  await tap(shop, chat, "opt:1:0"); // Normal sugar
  await tap(shop, chat, "checkout");
  await tap(shop, chat, "ful:pickup");
  await say(shop, chat, "Ali");
  await say(shop, chat, "0123456789");
  await tap(shop, chat, "nonote");
  await tap(shop, chat, "confirm");
  return (await getStore().latestOrderForChat(DEMO_TENANT_ID, "telegram", String(chat)))!;
}

describe("owner order alerts over Telegram", () => {
  it("links an owner chat with a one-time code", async () => {
    const { code } = await createOwnerLinkCode(shop);
    await say(shop, 900, `/owner ${code.toLowerCase()}`);
    expect(lastTextTo(900)).toContain("This chat will now get new-order alerts for <b>Mamak Corner @ Bukit Jalil</b>");
    expect(await getStore().listOwnerChats(DEMO_TENANT_ID)).toEqual([expect.objectContaining({ chatId: "900", name: "Kak Yah" })]);

    // One-time: the same code can't link another chat.
    await say(shop, 901, `/owner ${code}`);
    expect(lastTextTo(901)).toContain("wrong or has expired");
    expect((await getStore().listOwnerChats(DEMO_TENANT_ID)).map((c) => c.chatId)).toEqual(["900"]);
  });

  it("rejects expired codes and another business's code", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { code } = await createOwnerLinkCode(other);
    await say(shop, 910, `/owner ${code}`); // right code, wrong shop's bot
    expect(lastTextTo(910)).toContain("wrong or has expired");

    vi.setSystemTime(Date.now() + 10 * 60_000 + 1);
    await say(other, 911, `/owner ${code}`);
    expect(lastTextTo(911)).toContain("wrong or has expired");
    expect(await getStore().listOwnerChats(other.id)).toEqual([]);
  });

  it("locks linking after 5 wrong codes", async () => {
    const target = (
      await createClient(getStore(), { name: "Kedai Kunci", telegramBotToken: "333333:LOCK-TOKEN-abcdefghijklmnopqrstuvwxyz" })
    ).tenant;
    for (let i = 0; i < 5; i++) await say(target, 920, "/owner WRONG1");
    const { code } = await createOwnerLinkCode(target);
    await say(target, 920, `/owner ${code}`);
    expect(lastTextTo(920)).toBe("Too many attempts, try again in 15 minutes.");
    expect(await getStore().listOwnerChats(target.id)).toEqual([]);
  });

  it("alerts the owner on a new order, and the owner's buttons update it and tell the customer", async () => {
    const order = await customerOrders(777);
    expect(order.status).toBe("new");
    expect(lastTextTo(900)).toContain(`<b>New order #${order.orderNumber}</b>`);
    expect(lastTextTo(900)).toContain("Ali · +60123456789");
    expect(payloadsTo(900)).toEqual([`own:p:${order.id}`, `own:c:${order.id}`]);
    expect(messagesTo(900)).toHaveLength(1);

    sent.length = 0;
    await tap(shop, 900, `own:p:${order.id}`);
    expect((await getStore().getOrder(DEMO_TENANT_ID, order.id))?.status).toBe("preparing");
    expect(lastTextTo(777)).toContain("Being prepared");
    expect(lastTextTo(900)).toContain("→ <b>Preparing</b>");
    expect(payloadsTo(900)).toEqual([`own:r:${order.id}`, `own:c:${order.id}`]);

    // A stale button (already preparing) is refused politely.
    await tap(shop, 900, `own:p:${order.id}`);
    expect(lastTextTo(900)).toContain("is already <b>Preparing</b>");
  });

  it("a customer cancel within the window cancels the order and tells the owner", async () => {
    const order = await customerOrders(778);
    sent.length = 0;
    await tap(shop, 778, "track");
    expect(payloadsTo(778)).toContain(`ocancel:${order.id}`);
    await tap(shop, 778, `ocancel:${order.id}`);
    await tap(shop, 778, `ocancelok:${order.id}`);
    expect((await getStore().getOrder(DEMO_TENANT_ID, order.id))?.status).toBe("cancelled");
    expect(lastTextTo(778)).toContain(`Order <b>#${order.orderNumber}</b> is cancelled`);
    expect(lastTextTo(900)).toContain(`Order #${order.orderNumber} was cancelled by the customer`);
  });

  it("a customer can't cancel once the owner has started preparing (stale button)", async () => {
    const order = await customerOrders(779);
    await tap(shop, 779, "track"); // the customer sees Cancel…
    await tap(shop, 900, `own:p:${order.id}`); // …but the owner starts first
    await tap(shop, 779, `ocancelok:${order.id}`);
    expect((await getStore().getOrder(DEMO_TENANT_ID, order.id))?.status).toBe("preparing");
    expect(lastTextTo(779)).toContain("can't be cancelled any more");
  });

  it("the store refuses a cancel for another chat or after the window", async () => {
    const order = await customerOrders(780);
    const store = getStore();
    expect(await store.cancelNewOrder(DEMO_TENANT_ID, order.id, { channel: "telegram", chatId: "999" }, new Date(0))).toBeNull();
    expect(await store.cancelNewOrder(other.id, order.id, { channel: "telegram", chatId: "780" }, new Date(0))).toBeNull();
    expect(await store.cancelNewOrder(DEMO_TENANT_ID, order.id, { channel: "telegram", chatId: "780" }, new Date(Date.now() + 1000))).toBeNull();
    expect((await store.getOrder(DEMO_TENANT_ID, order.id))?.status).toBe("new");
  });

  it("customers can't use owner buttons, and owner chats never start an order", async () => {
    const order = await customerOrders(778);
    sent.length = 0;
    await tap(shop, 778, `own:c:${order.id}`);
    expect(lastTextTo(778)).toBe("Only the shop's linked owner chats can update orders.");
    expect((await getStore().getOrder(DEMO_TENANT_ID, order.id))?.status).toBe("new");

    // An owner chat of the *other* shop can't touch this shop's orders either.
    const { code } = await createOwnerLinkCode(other);
    await say(other, 930, `/owner ${code}`);
    await tap(other, 930, `own:c:${order.id}`);
    expect(lastTextTo(930)).toBe("That order wasn't found.");
    expect((await getStore().getOrder(DEMO_TENANT_ID, order.id))?.status).toBe("new");

    await say(shop, 900, "hi");
    expect(lastTextTo(900)).toContain("This chat gets order alerts");
    expect(await getStore().getConversation(DEMO_TENANT_ID, "telegram", "900")).toBeNull();
  });

  it("unlinks with /owner off, and drops chats that blocked the bot", async () => {
    const { code } = await createOwnerLinkCode(shop);
    await say(shop, 950, `/owner ${code}`);
    blocked.add("950");
    await customerOrders(779);
    expect((await getStore().listOwnerChats(DEMO_TENANT_ID)).map((c) => c.chatId)).toEqual(["900"]);

    await say(shop, 900, "/owner off");
    expect(lastTextTo(900)).toContain("Order alerts are off");
    expect(await getStore().listOwnerChats(DEMO_TENANT_ID)).toEqual([]);
    sent.length = 0;
    await customerOrders(780);
    expect(messagesTo(900)).toHaveLength(0);
  });

  it("owner chats set stock and sold out from Telegram, and get a heads-up when stock runs low", async () => {
    const { code } = await createOwnerLinkCode(shop);
    await say(shop, 970, `/owner ${code}`);
    await say(shop, 970, "/stock teh tarik 4");
    expect(lastTextTo(970)).toContain("Teh Tarik</b>: 4 left");
    expect((await getStore().getMenu(DEMO_TENANT_ID)).items.find((i) => i.id === tehId)).toMatchObject({ stock: 4, soldOut: false });

    // A stranger's chat can't change the menu: the command goes to the customer flow instead.
    await say(shop, 971, "/soldout teh tarik");
    expect((await getStore().getMenu(DEMO_TENANT_ID)).items.find((i) => i.id === tehId)!.soldOut).toBe(false);

    await say(shop, 970, "/stock nothing like this 3");
    expect(lastTextTo(970)).toContain("No menu item matches");

    await customerOrders(972); // 4 → 3 left
    expect(messagesTo(970).map((m) => m.body.text).join("\n")).toContain("Teh Tarik</b>: only 3 left");

    await say(shop, 970, "/soldout teh tarik");
    expect(lastTextTo(970)).toContain("is now sold out");
    await say(shop, 970, "/available teh tarik");
    expect(lastTextTo(970)).toContain("back on sale");
    await say(shop, 970, "/stock teh tarik 0");
    expect((await getStore().getMenu(DEMO_TENANT_ID)).items.find((i) => i.id === tehId)).toMatchObject({ stock: 0, soldOut: true });
    await say(shop, 970, "/available teh tarik"); // clears the 0 count so it doesn't sell out again at once
    expect((await getStore().getMenu(DEMO_TENANT_ID)).items.find((i) => i.id === tehId)).toMatchObject({ stock: null, soldOut: false });
    await say(shop, 970, "/owner off");
  });

  it("asks the customer for stars when completed, and a low rating reaches the owner chats once", async () => {
    const { changeOrderStatus } = await import("@/server/orders");
    const { code } = await createOwnerLinkCode(shop);
    await say(shop, 980, `/owner ${code}`);
    const order = await customerOrders(981);
    for (const st of ["preparing", "ready", "completed"] as const) await changeOrderStatus(shop, order.id, st);
    expect(payloadsTo(981)).toContain(`rate:${order.id}:2`);

    await tap(shop, 982, `rate:${order.id}:1`); // someone else's chat can't rate it
    expect((await getStore().getOrder(DEMO_TENANT_ID, order.id))!.rating ?? null).toBeNull();

    await tap(shop, 981, `rate:${order.id}:2`);
    expect(lastTextTo(981)).toContain("We'll do better");
    expect((await getStore().getOrder(DEMO_TENANT_ID, order.id))!.rating).toBe(2);
    expect(lastTextTo(980)).toContain("2/5 for order");

    await tap(shop, 981, `rate:${order.id}:5`);
    expect(lastTextTo(981)).toContain("already been rated");
    expect((await getStore().getOrder(DEMO_TENANT_ID, order.id))!.rating).toBe(2);
    await say(shop, 980, "/owner off");
  });
});
