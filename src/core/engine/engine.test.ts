import { beforeEach, describe, expect, it } from "vitest";
import type { Order } from "../domain";
import { demoMenu, demoSettings } from "@/server/seed/demo-data";
import { handleInput, statusUpdateMessage } from "./engine";
import { initialState, type ConversationState, type EngineContext, type EngineDeps, type EngineResult } from "./types";

const menu = demoMenu("tenant-1");
const tehTarik = menu.items.find((i) => i.nameEn === "Teh Tarik")!;
const rotiCanai = menu.items.find((i) => i.nameEn === "Roti Canai")!;
const soldOut = menu.items.find((i) => i.soldOut)!;
const drinks = menu.categories.find((c) => c.nameEn === "Drinks")!;

function harness(overrides: Partial<EngineContext> = {}) {
  let state: ConversationState = initialState();
  const placed: Order[] = [];
  const ctx: EngineContext = {
    settings: demoSettings,
    menu,
    channel: "web",
    chatId: "chat-1",
    now: new Date("2026-12-01T04:00:00Z"),
    ...overrides,
  };
  const deps: EngineDeps = {
    async placeOrder(o) {
      const order: Order = {
        ...o,
        tenantId: "tenant-1",
        id: `order-${placed.length + 1}`,
        orderNumber: 1001 + placed.length,
        status: "new",
        createdAt: ctx.now.toISOString(),
        updatedAt: ctx.now.toISOString(),
      };
      placed.push(order);
      return order;
    },
    async findLatestOrder() {
      return placed.at(-1) ?? null;
    },
  };
  let last: EngineResult;
  const send = async (input: string | { button: string }) => {
    last = await handleInput(
      state,
      typeof input === "string" ? { kind: "text", text: input } : { kind: "button", payload: input.button },
      ctx,
      deps,
    );
    state = last.state;
    return last;
  };
  const tap = (payload: string) => send({ button: payload });
  const text = () => last.replies.map((r) => r.text).join("\n---\n");
  const lastButtons = () => last.replies.flatMap((r) => r.buttons?.flat() ?? []);
  const payloads = () => lastButtons().map((b) => b.payload);
  return { send, tap, text, payloads, lastButtons, placed, get state() { return state; }, ctx };
}

describe("conversation engine", () => {
  let bot: ReturnType<typeof harness>;
  beforeEach(() => {
    bot = harness();
  });

  it("greets with the business name and asks for a language", async () => {
    await bot.send("hi");
    expect(bot.text()).toContain("Mamak Corner @ Bukit Jalil");
    expect(bot.payloads()).toEqual(["lang:en", "lang:ms"]);
  });

  it("asks for a language before anything else, even if the first message is random", async () => {
    await bot.send("asdfgh");
    expect(bot.payloads()).toEqual(["lang:en", "lang:ms"]);
  });

  it("shows the main menu in Bahasa Melayu", async () => {
    await bot.send("/start");
    await bot.tap("lang:ms");
    expect(bot.text()).toBe("Apa yang anda mahu buat?");
    expect(bot.payloads()).toEqual(expect.arrayContaining(["menu", "cart", "track", "faq:hours"]));
  });

  it("lists categories, then items with RM prices", async () => {
    await bot.tap("lang:en");
    await bot.tap("menu");
    expect(bot.payloads()).toContain(`cat:${drinks.id}`);
    await bot.tap(`cat:${drinks.id}`);
    expect(bot.payloads()).toContain(`add:${tehTarik.id}`);
    const labels = bot.lastButtons().map((b) => b.label);
    expect(labels).toContain("Teh Tarik · RM 2.50");
  });

  it("adds, increments, decrements and removes cart items", async () => {
    await bot.tap("lang:en");
    await bot.tap(`add:${tehTarik.id}`);
    expect(bot.text()).toContain("Added Teh Tarik");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap(`add:${rotiCanai.id}`);
    expect(bot.state.cart).toEqual([
      { itemId: tehTarik.id, qty: 2 },
      { itemId: rotiCanai.id, qty: 1 },
    ]);

    await bot.tap("cart");
    expect(bot.text()).toContain("2× Teh Tarik — RM 5.00");
    expect(bot.text()).toContain("RM 6.50");

    await bot.tap(`inc:${rotiCanai.id}`);
    await bot.tap(`dec:${tehTarik.id}`);
    expect(bot.state.cart).toEqual([
      { itemId: tehTarik.id, qty: 1 },
      { itemId: rotiCanai.id, qty: 2 },
    ]);

    await bot.tap(`rm:${tehTarik.id}`);
    expect(bot.state.cart).toEqual([{ itemId: rotiCanai.id, qty: 2 }]);

    await bot.tap(`dec:${rotiCanai.id}`);
    await bot.tap(`dec:${rotiCanai.id}`);
    expect(bot.state.cart).toEqual([]);
    expect(bot.text()).toContain("Your cart is empty");
  });

  it("refuses sold-out items", async () => {
    await bot.tap("lang:en");
    await bot.tap(`add:${soldOut.id}`);
    expect(bot.text()).toContain("sold out");
    expect(bot.state.cart).toEqual([]);
  });

  it("completes a delivery order end to end", async () => {
    await bot.tap("lang:en");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap(`add:${rotiCanai.id}`);
    await bot.tap("checkout");
    expect(bot.payloads()).toEqual(expect.arrayContaining(["ful:pickup", "ful:delivery"]));

    await bot.tap("ful:delivery");
    expect(bot.state.step).toBe("awaitingAddress");
    await bot.send("short");
    expect(bot.text()).toContain("too short");
    await bot.send("Block C, Arena Green Apartments, Bukit Jalil");
    expect(bot.state.step).toBe("awaitingName");

    await bot.send("Moody");
    await bot.send("12345");
    expect(bot.text()).toContain("doesn't look like a Malaysian phone number");
    await bot.send("012-345 6789");
    expect(bot.state.step).toBe("confirming");
    expect(bot.text()).toContain("Delivery fee: RM 4.00");
    expect(bot.text()).toContain("Total: RM 8.00");

    await bot.tap("confirm");
    expect(bot.placed).toHaveLength(1);
    const order = bot.placed[0];
    expect(order).toMatchObject({
      customerName: "Moody",
      customerPhone: "0123456789",
      fulfilment: "delivery",
      address: "Block C, Arena Green Apartments, Bukit Jalil",
      subtotalCents: 400,
      deliveryFeeCents: 400,
      totalCents: 800,
      channel: "web",
      chatId: "chat-1",
    });
    expect(new Date(order.estimatedReadyAt).getTime() - bot.ctx.now.getTime()).toBe(35 * 60_000);
    expect(bot.text()).toContain("#1001");
    expect(bot.state.cart).toEqual([]);
  });

  it("does not place an order when confirm is tapped twice", async () => {
    await bot.tap("lang:en");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.send("Ali");
    await bot.send("0123456789");
    await bot.tap("confirm");
    await bot.tap("confirm");
    expect(bot.placed).toHaveLength(1);
  });

  it("remembers returning customers' name and phone", async () => {
    await bot.tap("lang:en");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.send("Siti");
    await bot.send("+60 12-888 9999");
    await bot.tap("confirm");

    await bot.tap(`add:${rotiCanai.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    expect(bot.state.step).toBe("confirming");
    expect(bot.text()).toContain("Siti");
  });

  it("tracks the latest order and its status", async () => {
    await bot.tap("lang:en");
    await bot.tap("track");
    expect(bot.text()).toContain("don't have any orders");

    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.send("Raj");
    await bot.send("0198765432");
    await bot.tap("confirm");
    bot.placed[0].status = "preparing";

    await bot.tap("track");
    expect(bot.text()).toContain("#1001");
    expect(bot.text()).toContain("Being prepared");
  });

  it("answers FAQs from buttons and keywords", async () => {
    await bot.tap("lang:en");
    await bot.tap("faq:hours");
    expect(bot.text()).toContain("Open 24 hours");
    await bot.send("where are you located?");
    expect(bot.text()).toContain("Jalan Jalil Perkasa");
    await bot.send("can I pay with duitnow");
    expect(bot.text()).toContain("DuitNow QR");
  });

  it("falls back politely on unknown input and shows the main menu", async () => {
    await bot.tap("lang:en");
    await bot.send("do you sell iphones");
    expect(bot.text()).toContain("didn't quite get that");
    expect(bot.payloads()).toContain("menu");
    await bot.tap("garbage:payload");
    expect(bot.text()).toContain("didn't quite get that");
  });

  it("skips the language question for single-language businesses", async () => {
    const solo = harness({ settings: { ...demoSettings, languages: ["ms"] } });
    await solo.send("hi");
    expect(solo.payloads()).toContain("menu");
    expect(solo.text()).toContain(demoSettings.welcomeMs);
  });

  it("goes straight to pickup when delivery is disabled", async () => {
    const pickupOnly = harness({ settings: { ...demoSettings, deliveryEnabled: false } });
    await pickupOnly.tap("lang:en");
    await pickupOnly.tap(`add:${tehTarik.id}`);
    await pickupOnly.tap("checkout");
    expect(pickupOnly.state.fulfilment).toBe("pickup");
    expect(pickupOnly.state.step).toBe("awaitingName");
  });

  it("drops items that became unavailable before confirming", async () => {
    await bot.tap("lang:en");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap(`add:${rotiCanai.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.send("Ali");
    await bot.send("0123456789");
    tehTarik.soldOut = true;
    try {
      await bot.tap("confirm");
      expect(bot.placed).toHaveLength(0);
      expect(bot.text()).toContain("Teh Tarik is sold out");
      expect(bot.state.cart).toEqual([{ itemId: rotiCanai.id, qty: 1 }]);
    } finally {
      tehTarik.soldOut = false;
    }
  });

  it("strips markup characters from customer-typed text", async () => {
    await bot.tap("lang:en");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.send("*Bold* _Name_");
    expect(bot.state.customerName).toBe("Bold Name");
  });
});

describe("statusUpdateMessage", () => {
  it("speaks the customer's language and distinguishes pickup vs delivery", () => {
    const base = { orderNumber: 1042, lang: "ms", fulfilment: "delivery", status: "ready" } as Order;
    expect(statusUpdateMessage(base).text).toContain("sedang dihantar");
    expect(statusUpdateMessage({ ...base, lang: "en", fulfilment: "pickup" }).text).toContain("ready for pickup");
    expect(statusUpdateMessage({ ...base, lang: "en", status: "preparing" }).text).toContain("#1042");
  });
});
