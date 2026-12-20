import { beforeEach, describe, expect, it } from "vitest";
import type { Order } from "../domain";
import { demoMenu, demoSettings } from "@/server/seed/demo-data";
import { handleInput, lineKey, readyMinutes, statusUpdateMessage } from "./engine";
import { initialState, type ConversationState, type EngineContext, type EngineDeps, type EngineResult } from "./types";

const optionsMenu = demoMenu("tenant-1");
/** Most tests are about the basic flow: one tap adds an item. The options tests use `optionsMenu`. */
const menu = { ...optionsMenu, optionGroups: [], options: [] };
const tehTarik = menu.items.find((i) => i.nameEn === "Teh Tarik")!;
const rotiCanai = menu.items.find((i) => i.nameEn === "Roti Canai")!;
const soldOut = menu.items.find((i) => i.soldOut)!;
const drinks = menu.categories.find((c) => c.nameEn === "Drinks")!;

function harness(overrides: Partial<EngineContext> = {}) {
  let state: ConversationState = initialState();
  const placed: Order[] = [];
  const proofs: Array<{ orderId: string; ref: string }> = [];
  let proofResult: "ok" | "alreadyPaid" | "failed" = "ok";
  let openOrders = 0;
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
    async cancelOrder(orderId) {
      const order = placed.find((o) => o.id === orderId);
      if (!order || order.status !== "new") return "tooLate";
      order.status = "cancelled";
      return "ok";
    },
    async attachPaymentProof(orderId, ref) {
      proofs.push({ orderId, ref });
      return proofResult;
    },
    async openOrderCount() {
      return openOrders;
    },
  };
  let last: EngineResult;
  const send = async (input: string | { button: string } | { photo: string }) => {
    last = await handleInput(
      state,
      typeof input === "string"
        ? { kind: "text", text: input }
        : "photo" in input
          ? { kind: "photo", ref: input.photo }
          : { kind: "button", payload: input.button },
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
  return {
    send,
    tap,
    text,
    payloads,
    lastButtons,
    placed,
    proofs,
    setOpenOrders(n: number) {
      openOrders = n;
    },
    setProofResult(r: typeof proofResult) {
      proofResult = r;
    },
    get state() {
      return state;
    },
    set state(next: ConversationState) {
      state = next;
    },
    ctx,
    deps,
  };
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
      { itemId: tehTarik.id, qty: 2, optionIds: [] },
      { itemId: rotiCanai.id, qty: 1, optionIds: [] },
    ]);

    await bot.tap("cart");
    expect(bot.text()).toContain("2× Teh Tarik — RM 5.00");
    expect(bot.text()).toContain("RM 6.50");

    await bot.tap(`inc:${rotiCanai.id}`);
    await bot.tap(`dec:${tehTarik.id}`);
    expect(bot.state.cart).toEqual([
      { itemId: tehTarik.id, qty: 1, optionIds: [] },
      { itemId: rotiCanai.id, qty: 2, optionIds: [] },
    ]);

    await bot.tap(`rm:${tehTarik.id}`);
    expect(bot.state.cart).toEqual([{ itemId: rotiCanai.id, qty: 2, optionIds: [] }]);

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
    await bot.tap("nonote");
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

  it("adds minutes per open order to the ready time, capped at 4 hours", async () => {
    bot.setOpenOrders(5);
    await bot.tap("lang:en");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.send("Ali");
    await bot.send("0123456789");
    await bot.tap("nonote");
    await bot.tap("confirm");
    const order = bot.placed[0];
    const perOrder = bot.ctx.settings.queueMinutesPerOrder;
    expect(perOrder).toBe(2);
    const minutes = bot.ctx.settings.pickupMinutes + 5 * perOrder;
    expect(new Date(order.estimatedReadyAt).getTime() - bot.ctx.now.getTime()).toBe(minutes * 60_000);
    expect(bot.text()).toContain(`~${minutes} min`);
    expect(readyMinutes(15, 500, 2)).toBe(240);
    expect(readyMinutes(15, 9, 0)).toBe(15);
  });

  describe("busy limit", () => {
    it("holds checkout and confirm while the kitchen has too many open orders, keeping the cart", async () => {
      const b = harness({ settings: { ...demoSettings, busyLimit: 3 } });
      b.setOpenOrders(3);
      await b.tap("lang:en");
      await b.tap(`add:${tehTarik.id}`);
      await b.tap("checkout");
      expect(b.text()).toContain("very busy right now (3 orders ahead)");
      expect(b.state.cart).toHaveLength(1);
      b.setOpenOrders(2);
      await b.tap("checkout");
      await b.tap("ful:pickup");
      await b.send("Ali");
      await b.send("0123456789");
      await b.tap("nonote");
      b.setOpenOrders(5);
      await b.tap("confirm");
      expect(b.placed).toHaveLength(0);
      expect(b.state.step).toBe("confirming");
      b.setOpenOrders(0);
      await b.tap("confirm");
      expect(b.placed).toHaveLength(1);
    });
  });

  describe("loyalty stamps", () => {
    it("makes the Nth portion free for a returning phone number and shows the stamps", async () => {
      const b = harness({ settings: { ...demoSettings, loyalty: { itemId: tehTarik.id, every: 5 } } });
      const asked: string[] = [];
      b.deps.loyaltyBought = async (phone) => {
        asked.push(phone);
        return 4;
      };
      await b.tap("lang:en");
      await b.tap(`add:${tehTarik.id}`);
      await b.tap(`add:${tehTarik.id}`);
      await b.tap("checkout");
      await b.tap("ful:pickup");
      await b.send("Ali");
      await b.send("0123456789");
      await b.tap("nonote");
      expect(b.text()).toContain("Free Teh Tarik (loyalty stamp)");
      await b.tap("confirm");
      expect(asked[0]).toBe("0123456789");
      expect(b.placed[0]).toMatchObject({ discountCents: tehTarik.priceCents, promoCode: "STAMP", totalCents: tehTarik.priceCents });
      expect(b.text()).toContain("Loyalty: 1/5 stamps");
    });

    it("gives nothing free before the Nth portion", async () => {
      const b = harness({ settings: { ...demoSettings, loyalty: { itemId: tehTarik.id, every: 10 } } });
      b.deps.loyaltyBought = async () => 2;
      await b.tap("lang:en");
      await b.tap(`add:${tehTarik.id}`);
      await b.tap("checkout");
      await b.tap("ful:pickup");
      await b.send("Ali");
      await b.send("0123456789");
      await b.tap("nonote");
      await b.tap("confirm");
      expect(b.placed[0].discountCents).toBeUndefined();
      expect(b.text()).toContain("Loyalty: 3/10 stamps");
    });
  });

  describe("delivery zones", () => {
    const deliveryZones = [
      { name: "Bukit Jalil", feeCents: 300 },
      { name: "Sri Petaling", feeCents: 550 },
    ];
    const toZone = async (b: ReturnType<typeof harness>) => {
      await b.tap("lang:en");
      await b.tap(`add:${tehTarik.id}`);
      await b.tap("checkout");
      await b.tap("ful:delivery");
    };

    it("asks for the area, charges its fee and keeps it with the address", async () => {
      const b = harness({ settings: { ...demoSettings, deliveryEnabled: true, freeDeliveryAboveCents: 0, deliveryZones } });
      await toZone(b);
      expect(b.state.step).toBe("choosingZone");
      expect(b.lastButtons().map((x) => x.label)).toEqual(["Bukit Jalil · RM 3.00", "Sri Petaling · RM 5.50", "🏃 Pickup"]);
      await b.tap("zone:1");
      expect(b.state.step).toBe("awaitingAddress");
      await b.send("12 Jalan Kenari 5, Bandar Puchong Jaya");
      await b.send("Ali");
      await b.send("0123456789");
      await b.tap("nonote");
      expect(b.text()).toContain("Area: Sri Petaling");
      await b.tap("confirm");
      expect(b.placed[0]).toMatchObject({ deliveryFeeCents: 550, address: "Sri Petaling: 12 Jalan Kenari 5, Bandar Puchong Jaya" });
    });

    it("asks again when the shop dropped the area before confirm", async () => {
      const b = harness({ settings: { ...demoSettings, deliveryEnabled: true, deliveryZones } });
      await toZone(b);
      await b.tap("zone:0");
      await b.send("12 Jalan Kenari 5, Bandar Puchong Jaya");
      await b.send("Ali");
      await b.send("0123456789");
      await b.tap("nonote");
      b.ctx.settings = { ...b.ctx.settings, deliveryZones: [deliveryZones[1]] };
      await b.tap("confirm");
      expect(b.placed).toHaveLength(0);
      expect(b.state.step).toBe("choosingZone");
      expect(b.text()).toContain("no longer deliver to that area");
    });

    it("without zones, delivery goes straight to the address", async () => {
      const b = harness({ settings: { ...demoSettings, deliveryEnabled: true } });
      await toZone(b);
      expect(b.state.step).toBe("awaitingAddress");
    });
  });

  describe("stock counts", () => {
    const withStock = (n: number) => ({ ...menu, items: menu.items.map((i) => (i.id === tehTarik.id ? { ...i, stock: n } : i)) });

    it("won't add more than what's left", async () => {
      const b = harness({ menu: withStock(2) });
      await b.tap("lang:en");
      await b.tap(`add:${tehTarik.id}`);
      await b.tap(`add:${tehTarik.id}`);
      await b.tap(`add:${tehTarik.id}`);
      expect(b.text()).toContain("only 2 × Teh Tarik left");
      expect(b.state.cart.reduce((n, l) => n + l.qty, 0)).toBe(2);
    });

    it("trims the cart on confirm when others bought the last portions", async () => {
      const b = harness({ menu: withStock(3) });
      await b.tap("lang:en");
      for (let i = 0; i < 3; i++) await b.tap(`add:${tehTarik.id}`);
      await b.tap("checkout");
      await b.tap("ful:pickup");
      await b.send("Ali");
      await b.send("0123456789");
      await b.tap("nonote");
      b.ctx.menu = withStock(1);
      await b.tap("confirm");
      expect(b.placed).toHaveLength(0);
      expect(b.text()).toContain("only 1 × Teh Tarik left");
      expect(b.state.cart.reduce((n, l) => n + l.qty, 0)).toBe(1);
    });
  });

  describe("promo codes", () => {
    const promoCodes = [
      { code: "RAYA10", kind: "percent" as const, value: 10, minSubtotalCents: 0 },
      { code: "BIG", kind: "amount" as const, value: 500, minSubtotalCents: 50_00 },
    ];
    const toSummary = async (b: ReturnType<typeof harness>) => {
      await b.tap("lang:en");
      await b.tap(`add:${tehTarik.id}`);
      await b.tap(`add:${tehTarik.id}`);
      await b.tap("checkout");
      await b.tap("ful:pickup");
      await b.send("Ali");
      await b.send("0123456789");
      await b.tap("nonote");
    };

    it("applies a typed code to the summary and the order", async () => {
      const p = harness({ settings: { ...demoSettings, promoCodes } });
      await toSummary(p);
      expect(p.payloads()).toContain("promo");
      await p.tap("promo");
      expect(p.state.step).toBe("awaitingPromo");
      await p.send(" raya10 ");
      const subtotal = 2 * tehTarik.priceCents;
      const off = Math.floor(subtotal / 10);
      expect(p.text()).toContain("RAYA10");
      expect(p.state.step).toBe("confirming");
      await p.tap("confirm");
      expect(p.placed[0]).toMatchObject({ discountCents: off, promoCode: "RAYA10", subtotalCents: subtotal, totalCents: subtotal - off });
      expect(p.state.promoCode).toBeNull();
    });

    it("refuses wrong codes and codes below their minimum, and skip goes back to the summary", async () => {
      const p = harness({ settings: { ...demoSettings, promoCodes } });
      await toSummary(p);
      await p.tap("promo");
      await p.send("NOPE");
      expect(p.text()).toContain("isn't valid");
      await p.send("BIG");
      expect(p.text()).toContain("at least RM 50.00");
      expect(p.state.step).toBe("awaitingPromo");
      await p.tap("nopromo");
      expect(p.state.step).toBe("confirming");
      await p.tap("confirm");
      expect(p.placed[0].discountCents).toBeUndefined();
    });

    it("drops a code the shop removed before confirm, and shows no button without codes", async () => {
      const p = harness({ settings: { ...demoSettings, promoCodes } });
      await toSummary(p);
      await p.tap("promo");
      await p.send("RAYA10");
      p.ctx.settings = { ...p.ctx.settings, promoCodes: [] };
      await p.tap("confirm");
      expect(p.placed).toHaveLength(0);
      expect(p.text()).toContain("no longer applies");
      expect(p.payloads()).not.toContain("promo");
    });
  });

  describe("pre-orders", () => {
    const toNote = async (b: ReturnType<typeof harness>) => {
      await b.tap("lang:en");
      await b.tap(`add:${tehTarik.id}`);
      await b.tap("checkout");
      await b.tap("ful:pickup");
      await b.send("Ali");
      await b.send("0123456789");
      await b.tap("nonote");
    };

    it("offers times later today and places the order for the chosen time", async () => {
      const pre = harness({ settings: { ...demoSettings, preOrders: true } }); // 12:00 pm MYT, open 24/7
      await toNote(pre);
      expect(pre.state.step).toBe("choosingTime");
      const labels = pre.lastButtons().map((b) => b.label);
      expect(labels[0]).toBe("⚡ As soon as possible (~15 min)");
      expect(labels.slice(1, 3)).toEqual(["12:30 pm", "1:00 pm"]);
      expect(labels).toHaveLength(9);
      expect(pre.payloads()).toContain("when:780");

      await pre.tap("when:780");
      expect(pre.state.step).toBe("confirming");
      expect(pre.text()).toContain("For: *1:00 pm*");
      await pre.tap("confirm");
      expect(pre.placed[0]).toMatchObject({ scheduledFor: "2026-12-01T05:00:00.000Z", estimatedReadyAt: "2026-12-01T05:00:00.000Z" });
      expect(pre.text()).toContain("ready at *1:00 pm*");
      expect(pre.state.scheduledFor).toBeNull();
    });

    it("asks again for a time that has gone, and as soon as possible is a normal order", async () => {
      const pre = harness({ settings: { ...demoSettings, preOrders: true } });
      await toNote(pre);
      await pre.tap("when:600"); // 10:00 am, already past
      expect(pre.state.step).toBe("choosingTime");
      expect(pre.text()).toContain("no longer available");
      await pre.tap("when:asap");
      await pre.tap("confirm");
      expect(pre.placed[0].scheduledFor).toBeNull();
      expect(pre.text()).toContain("~15 min");
    });

    it("is skipped when off, or when no time is left today", async () => {
      await toNote(bot);
      expect(bot.state.step).toBe("confirming");
      const late = harness({ settings: { ...demoSettings, preOrders: true }, now: new Date("2026-12-01T15:40:00Z") }); // 11:40 pm
      await toNote(late);
      expect(late.state.step).toBe("confirming");
    });
  });

  it("does not place an order when confirm is tapped twice", async () => {
    await bot.tap("lang:en");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.send("Ali");
    await bot.send("0123456789");
    await bot.tap("nonote");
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
    await bot.tap("nonote");
    await bot.tap("confirm");

    await bot.tap(`add:${rotiCanai.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    // Straight to the note: name and phone are remembered, the note isn't.
    expect(bot.state.step).toBe("awaitingNote");
    await bot.tap("nonote");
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
    await bot.tap("nonote");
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

  it("offers a three-way language picker when Mandarin is on", async () => {
    const tri = harness({ settings: { ...demoSettings, languages: ["en", "ms", "zh"] } });
    await tri.send("hi");
    expect(tri.payloads()).toEqual(["lang:en", "lang:ms", "lang:zh"]);
    await tri.tap("lang:zh");
    expect(tri.text()).toMatch(/[一-鿿]/);
    expect(tri.payloads()).toContain("switchlang");
    await tri.tap("switchlang");
    expect(tri.payloads()).toEqual(["lang:en", "lang:ms", "lang:zh"]);
  });

  it("shows English item names in Mandarin when no Chinese name is set", async () => {
    const tri = harness({ settings: { ...demoSettings, languages: ["en", "ms", "zh"] } });
    await tri.tap("lang:zh");
    await tri.tap("menu");
    await tri.tap(`cat:${drinks.id}`);
    expect(JSON.stringify(tri.lastButtons())).toContain("Teh Tarik");
  });

  it("ignores a language the shop has not turned on", async () => {
    await bot.tap("lang:zh");
    expect(bot.payloads()).toEqual(["lang:en", "lang:ms"]);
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
    await bot.tap("nonote");
    tehTarik.soldOut = true;
    try {
      await bot.tap("confirm");
      expect(bot.placed).toHaveLength(0);
      expect(bot.text()).toContain("Teh Tarik is sold out");
      expect(bot.state.cart).toEqual([{ itemId: rotiCanai.id, qty: 1, optionIds: [] }]);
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

describe("order notes", () => {
  let bot: ReturnType<typeof harness>;
  async function toNote(lang: "en" | "ms" = "en") {
    await bot.tap(`lang:${lang}`);
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.send("Ali");
    await bot.send("0123456789");
  }
  beforeEach(() => {
    bot = harness();
  });

  it("asks for an optional note before the summary and puts it on the order", async () => {
    await toNote();
    expect(bot.state.step).toBe("awaitingNote");
    expect(bot.text()).toContain("Add a note for the kitchen?");
    expect(bot.lastButtons()).toEqual([{ label: "⏭ Skip", payload: "nonote" }]);

    await bot.send("Hi, *less* sweet_please, [extra] ice");
    expect(bot.state.step).toBe("confirming");
    // Markup stripped like names; a note starting with "hi" is still a note, not a greeting.
    expect(bot.text()).toContain("📝 Note: Hi, less sweetplease, extra ice");

    await bot.tap("confirm");
    expect(bot.placed[0].note).toBe("Hi, less sweetplease, extra ice");
    expect(bot.state.note).toBeNull();
  });

  it("Skip places the order without a note, and the summary has no note line", async () => {
    await toNote();
    await bot.tap("nonote");
    expect(bot.text()).not.toContain("Note");
    await bot.tap("confirm");
    expect(bot.placed[0].note).toBeNull();
  });

  it("refuses notes over 200 characters and keeps asking", async () => {
    await toNote();
    await bot.send("x".repeat(201));
    expect(bot.text()).toBe("That note is a bit long. Please keep it under 200 characters:");
    expect(bot.state.step).toBe("awaitingNote");
    await bot.send("y".repeat(200));
    expect(bot.state.note).toHaveLength(200);
  });

  it("asks again on the next order instead of reusing the last note", async () => {
    await toNote();
    await bot.send("No sugar");
    await bot.tap("confirm");
    await bot.tap(`add:${rotiCanai.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    expect(bot.state).toMatchObject({ step: "awaitingNote", note: null });
    await bot.tap("nonote");
    await bot.tap("confirm");
    expect(bot.placed.map((o) => o.note)).toEqual(["No sugar", null]);
  });

  it("a slash command still escapes the note step; a stale Skip does nothing harmful", async () => {
    await toNote();
    await bot.send("/start");
    expect(bot.payloads()).toEqual(["lang:en", "lang:ms"]);
    await bot.tap("lang:en");
    await bot.tap("nonote");
    expect(bot.text()).toBe("What would you like to do?");
    expect(bot.placed).toHaveLength(0);
  });

  it("speaks Bahasa Melayu", async () => {
    await toNote("ms");
    expect(bot.text()).toContain("Ada pesanan untuk dapur?");
    expect(bot.lastButtons()[0].label).toBe("⏭ Langkau");
    await bot.send("Kurang pedas");
    expect(bot.text()).toContain("📝 Nota: Kurang pedas");
  });
});

describe("item options", () => {
  /** A fresh copy per test, so tests can mark things sold out. */
  let opts: typeof optionsMenu;
  let bot: ReturnType<typeof harness>;
  const option = (en: string) => opts.options.find((o) => o.nameEn === en)!;
  beforeEach(async () => {
    opts = structuredClone(optionsMenu);
    bot = harness({ menu: opts });
    await bot.tap("lang:en");
  });

  it("asks each required choice in turn, then adds the line with its price", async () => {
    await bot.tap(`add:${tehTarik.id}`);
    expect(bot.state.step).toBe("choosingOptions");
    expect(bot.text()).toBe("*Teh Tarik* · Temperature\nChoose one:");
    // Required single choice: no Skip or Done, just the options and Back.
    expect(bot.lastButtons()).toEqual([
      { label: "Hot", payload: "opt:0:0" },
      { label: "Ice (+RM 0.50)", payload: "opt:0:1" },
      { label: "⬅️ Back", payload: "optback" },
    ]);
    expect(bot.state.cart).toEqual([]);

    await bot.tap("opt:0:1");
    expect(bot.text()).toBe("*Teh Tarik* · Sugar\nChoose one:");
    await bot.tap("opt:1:1");
    expect(bot.text()).toContain("Added Teh Tarik (Ice, Less sweet) ✅ (now ×1)");
    expect(bot.text()).toContain("RM 3.00");
    expect(bot.state.step).toBe("browsing");
    expect(bot.state.pendingLine).toBeNull();
    expect(bot.state.cart).toEqual([
      { itemId: tehTarik.id, qty: 1, optionIds: [option("Ice").id, option("Less sweet").id].sort() },
    ]);
  });

  it("merges the same choices into one line and keeps different ones apart", async () => {
    const order = async (temp: string, sugar: string) => {
      await bot.tap(`add:${tehTarik.id}`);
      await bot.tap(temp);
      await bot.tap(sugar);
    };
    await order("opt:0:1", "opt:1:0");
    await order("opt:0:1", "opt:1:0");
    await order("opt:0:0", "opt:1:2");
    expect(bot.state.cart.map((l) => l.qty)).toEqual([2, 1]);

    await bot.tap("cart");
    expect(bot.text()).toContain("2× Teh Tarik (Ice, Normal) — RM 6.00");
    expect(bot.text()).toContain("1× Teh Tarik (Hot, No sugar) — RM 2.50");
    expect(bot.text()).toContain("Subtotal: *RM 8.50*");

    // Cart buttons name the line by a short key, not the item id.
    const iced = bot.state.cart[0];
    const key = lineKey(iced);
    expect(bot.payloads()).toEqual(expect.arrayContaining([`dec:${key}`, `inc:${key}`, `rm:${key}`]));
    expect(bot.payloads()).not.toContain(`inc:${tehTarik.id}`);
    for (const p of bot.payloads()) expect(new TextEncoder().encode(p).length).toBeLessThanOrEqual(64);
    expect(bot.lastButtons().map((b) => b.label)).toContain("➕ Teh Tarik (Ice, Normal)");

    await bot.tap(`inc:${key}`);
    expect(bot.state.cart.map((l) => l.qty)).toEqual([3, 1]);
    // A bare item id doesn't touch lines that have options.
    await bot.tap(`rm:${tehTarik.id}`);
    expect(bot.state.cart).toHaveLength(2);
    await bot.tap(`rm:${key}`);
    expect(bot.state.cart).toEqual([expect.objectContaining({ qty: 1 })]);
  });

  it("lets optional add-ons be toggled, then Done — or skipped", async () => {
    await bot.tap(`add:${rotiCanai.id}`);
    expect(bot.text()).toBe("*Roti Canai* · Add-ons\nChoose up to 2, then tap Done:");
    expect(bot.lastButtons().map((b) => b.label)).toEqual([
      "Extra egg (+RM 1.50)",
      "Extra onion (+RM 0.50)",
      "⏭ Skip",
      "⬅️ Back",
    ]);

    await bot.tap("opt:0:0");
    await bot.tap("opt:0:1");
    expect(bot.lastButtons().map((b) => b.label)).toEqual([
      "✅ Extra egg (+RM 1.50)",
      "✅ Extra onion (+RM 0.50)",
      "✅ Done",
      "⬅️ Back",
    ]);
    await bot.tap("opt:0:1"); // tap again to remove
    expect(bot.lastButtons()[1].label).toBe("Extra onion (+RM 0.50)");
    await bot.tap("optdone:0");
    expect(bot.text()).toContain("Added Roti Canai (Extra egg)");
    expect(bot.text()).toContain("RM 3.00");

    await bot.tap(`add:${rotiCanai.id}`);
    await bot.tap("optdone:0"); // Skip
    expect(bot.text()).toContain("Added Roti Canai ✅");
    expect(bot.state.cart.map((l) => l.optionIds.length)).toEqual([1, 0]);
  });

  it("refuses more than the maximum and fewer than the minimum", async () => {
    const addons = opts.optionGroups.find((g) => g.nameEn === "Add-ons")!;
    opts.options.push({ ...option("Extra onion"), id: "opt-cheese", nameEn: "Cheese", nameMs: "Keju", sortOrder: 2 });
    addons.min = 1;
    await bot.tap(`add:${rotiCanai.id}`);
    expect(bot.text()).toContain("Choose 1 to 2, then tap Done:");
    await bot.tap("optdone:0");
    expect(bot.text()).toContain("Please choose at least 1.");
    await bot.tap("opt:0:0");
    await bot.tap("opt:0:1");
    await bot.tap("opt:0:2");
    expect(bot.text()).toContain("You can choose up to 2.");
    expect(bot.state.pendingLine?.optionIds).toHaveLength(2);
  });

  it("Back, or any other button, abandons the item without adding it", async () => {
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("opt:0:0");
    await bot.tap("optback");
    expect(bot.state).toMatchObject({ step: "browsing", pendingLine: null, cart: [] });
    expect(bot.payloads()).toContain(`add:${tehTarik.id}`); // back on the Drinks list

    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("cart");
    expect(bot.state).toMatchObject({ step: "browsing", pendingLine: null, cart: [] });
    // A late tap on the old option message does nothing harmful.
    await bot.tap("opt:1:0");
    expect(bot.state.cart).toEqual([]);
  });

  it("re-asks the current question when an old option message is tapped", async () => {
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("opt:1:0"); // a Sugar button, but we're still on Temperature
    expect(bot.text()).toBe("*Teh Tarik* · Temperature\nChoose one:");
    expect(bot.state.pendingLine).toMatchObject({ groupIdx: 0, optionIds: [] });
  });

  it("handles sold-out options, and items whose required choice has nothing left", async () => {
    option("Ice").soldOut = true;
    await bot.tap(`add:${tehTarik.id}`);
    expect(bot.lastButtons()[1].label).toBe("Ice (+RM 0.50) (sold out)");
    await bot.tap("opt:0:1");
    expect(bot.text()).toContain("Sorry, Ice is sold out");
    expect(bot.state.pendingLine?.optionIds).toEqual([]);

    option("Hot").soldOut = true;
    await bot.tap(`cat:${drinks.id}`);
    expect(bot.lastButtons().map((b) => b.label)).toContain("Teh Tarik · RM 2.50 (sold out)");
    await bot.tap(`add:${tehTarik.id}`);
    expect(bot.text()).toContain("Sorry, Teh Tarik is sold out");
    expect(bot.state.step).not.toBe("choosingOptions");
  });

  it("drops a line at checkout if one of its options sold out meanwhile", async () => {
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("opt:0:1");
    await bot.tap("opt:1:0");
    await bot.tap(`add:${rotiCanai.id}`);
    await bot.tap("optdone:0");
    option("Ice").soldOut = true;
    await bot.tap("checkout");
    expect(bot.text()).toContain("Teh Tarik is sold out");
    expect(bot.state.cart).toEqual([{ itemId: rotiCanai.id, qty: 1, optionIds: [] }]);
  });

  it("drops a line whose options no longer fit the item (owner changed the choices)", async () => {
    await bot.tap(`add:${rotiCanai.id}`);
    await bot.tap("optdone:0");
    opts.optionGroups.find((g) => g.nameEn === "Add-ons")!.min = 1;
    await bot.tap("cart");
    expect(bot.state.cart).toEqual([]);
  });

  it("puts the options and the full unit price on the order", async () => {
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("opt:0:1");
    await bot.tap("opt:1:2");
    await bot.tap(`add:${rotiCanai.id}`);
    await bot.tap("opt:0:0");
    await bot.tap("opt:0:1");
    await bot.tap("optdone:0");
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.send("Ali");
    await bot.send("0123456789");
    await bot.tap("nonote");
    expect(bot.text()).toContain("1× Teh Tarik (Ice, No sugar) — RM 3.00");
    expect(bot.text()).toContain("1× Roti Canai (Extra egg, Extra onion) — RM 3.50");
    await bot.tap("confirm");

    const [order] = bot.placed;
    expect(order.subtotalCents).toBe(650);
    expect(order.lines).toEqual([
      {
        itemId: tehTarik.id,
        nameEn: "Teh Tarik",
        nameMs: "Teh Tarik",
        unitPriceCents: 300,
        qty: 1,
        options: [
          { nameEn: "Ice", nameMs: "Ais", priceDeltaCents: 50 },
          { nameEn: "No sugar", nameMs: "Kosong", priceDeltaCents: 0 },
        ],
      },
      {
        itemId: rotiCanai.id,
        nameEn: "Roti Canai",
        nameMs: "Roti Canai",
        unitPriceCents: 350,
        qty: 1,
        options: [
          { nameEn: "Extra egg", nameMs: "Tambah telur", priceDeltaCents: 150 },
          { nameEn: "Extra onion", nameMs: "Tambah bawang", priceDeltaCents: 50 },
        ],
      },
    ]);
  });

  it("speaks Bahasa Melayu in the option questions", async () => {
    await bot.tap("lang:ms");
    await bot.tap(`add:${rotiCanai.id}`);
    expect(bot.text()).toBe("*Roti Canai* · Tambahan\nPilih sehingga 2, kemudian tekan Selesai:");
    expect(bot.lastButtons().map((b) => b.label)).toEqual([
      "Tambah telur (+RM 1.50)",
      "Tambah bawang (+RM 0.50)",
      "⏭ Langkau",
      "⬅️ Kembali",
    ]);
    await bot.tap("opt:0:0");
    await bot.tap("optdone:0");
    expect(bot.text()).toContain("Roti Canai (Tambah telur) ditambah");
  });

  it("still reads conversations saved before options existed", async () => {
    const legacy = { ...initialState(), lang: "en", cart: [{ itemId: tehTarik.id, qty: 2 }] } as unknown as ConversationState;
    delete (legacy as Partial<ConversationState>).pendingLine;
    const plain = harness();
    plain.state = legacy;
    await plain.tap("cart");
    expect(plain.text()).toContain("2× Teh Tarik — RM 5.00");
    await plain.tap(`inc:${tehTarik.id}`); // a button from before the update
    expect(plain.state.cart).toEqual([{ itemId: tehTarik.id, qty: 3, optionIds: [] }]);
    expect(plain.state.pendingLine).toBeNull();
  });

  it("gives the same line key whatever the option order", () => {
    expect(lineKey({ itemId: "a", optionIds: ["x", "y"] })).toBe(lineKey({ itemId: "a", optionIds: ["y", "x"] }));
    expect(lineKey({ itemId: "a", optionIds: [] })).not.toBe(lineKey({ itemId: "a", optionIds: ["x"] }));
    expect(lineKey({ itemId: "a", optionIds: ["x"] })).toMatch(/^[0-9a-z]{1,7}$/);
  });
});

describe("opening hours, closed days and paused orders", () => {
  /** Malaysia wall-clock time. 2026-12-05 is a Saturday. */
  const myt = (local: string) => new Date(`${local}:00+08:00`);
  const daily = (open: string, close: string) => Array.from({ length: 7 }, () => [{ open, close }]);
  const shop = (patch: Partial<typeof demoSettings>, now: string) =>
    harness({ settings: { ...demoSettings, ...patch }, now: myt(now) });

  async function toCheckout(b: ReturnType<typeof harness>, lang: "en" | "ms" = "en") {
    await b.tap(`lang:${lang}`);
    await b.tap(`add:${tehTarik.id}`);
    await b.tap("checkout");
  }

  it("lets customers browse when closed but blocks checkout with the next opening time", async () => {
    const b = shop({ weeklyHours: daily("08:00", "22:00") }, "2026-12-05T23:30");
    await b.tap("lang:en");
    await b.tap("menu");
    expect(b.payloads()).toContain(`cat:${drinks.id}`);
    await b.tap(`add:${tehTarik.id}`);
    expect(b.state.cart).toEqual([{ itemId: tehTarik.id, qty: 1, optionIds: [] }]);

    await b.tap("checkout");
    expect(b.text()).toBe("Sorry, we're closed now 🙏 We open again tomorrow at 8:00 am. You can still browse the menu.");
    expect(b.state.step).toBe("browsing");
    expect(b.payloads()).toContain("menu");
    expect(b.state.cart).toHaveLength(1);
  });

  it("says when it reopens in Bahasa Melayu, naming the day after tomorrow", async () => {
    const week = daily("08:00", "22:00");
    week[0] = []; // closed Sundays
    const b = shop({ weeklyHours: week }, "2026-12-05T23:00"); // Saturday night
    await toCheckout(b, "ms");
    expect(b.text()).toContain("Kami buka semula Isnin pukul 8:00 am.");
  });

  it("is closed all day on a closed date", async () => {
    const b = shop({ weeklyHours: null, closedDates: [{ date: "2026-12-05", reason: "Hari Raya" }] }, "2026-12-05T12:00");
    await toCheckout(b);
    expect(b.text()).toContain("We open again tomorrow at 12:00 am.");
  });

  it("takes orders after midnight for shops open past it", async () => {
    const b = shop({ weeklyHours: daily("18:00", "02:00") }, "2026-12-06T01:00");
    await toCheckout(b);
    expect(b.text()).toBe("Pickup or delivery?");
  });

  it("shows the owner's paused message, or a default", async () => {
    const custom = shop({ ordersPaused: true, pausedMessageEn: "Kitchen full! Back in 20 min 🙏", pausedMessageMs: "Dapur penuh!" }, "2026-12-05T12:00");
    await toCheckout(custom);
    expect(custom.text()).toBe("Kitchen full! Back in 20 min 🙏");

    const fallback = shop({ ordersPaused: true }, "2026-12-05T12:00");
    await toCheckout(fallback, "ms");
    expect(fallback.text()).toBe("Maaf, kami tidak menerima pesanan buat masa ini 🙏 Sila cuba sebentar lagi.");
  });

  it("re-checks at confirm: no order if the shop closed mid-conversation", async () => {
    const b = shop({ weeklyHours: daily("08:00", "22:00") }, "2026-12-05T21:58");
    await toCheckout(b);
    await b.tap("ful:pickup");
    await b.send("Ali");
    await b.send("0123456789");
    await b.tap("nonote");
    expect(b.state.step).toBe("confirming");

    b.ctx.now = myt("2026-12-05T22:01");
    await b.tap("confirm");
    expect(b.placed).toHaveLength(0);
    expect(b.text()).toContain("we're closed now");
    expect(b.state).toMatchObject({ step: "browsing", cart: [{ itemId: tehTarik.id, qty: 1, optionIds: [] }] });

    // Next morning the saved details are reused and the order goes through.
    b.ctx.now = myt("2026-12-06T09:00");
    await b.tap("checkout");
    await b.tap("ful:pickup");
    await b.tap("nonote");
    await b.tap("confirm");
    expect(b.placed).toHaveLength(1);
  });

  it("re-checks at confirm: no order if the owner paused mid-conversation", async () => {
    const b = shop({}, "2026-12-05T12:00");
    await toCheckout(b);
    await b.tap("ful:pickup");
    await b.send("Ali");
    await b.send("0123456789");
    await b.tap("nonote");
    b.ctx.settings = { ...b.ctx.settings, ordersPaused: true };
    await b.tap("confirm");
    expect(b.placed).toHaveLength(0);
  });

  it("builds the hours answer from the weekly hours, closed dates and note", async () => {
    const week = daily("08:00", "22:00");
    week[6] = [{ open: "18:00", close: "02:00" }];
    week[0] = [];
    const b = shop(
      {
        weeklyHours: week,
        closedDates: [
          { date: "2026-12-25", reason: "Christmas" },
          { date: "2026-01-01", reason: "past, not shown" },
        ],
        openingHours: "Kitchen closes 30 min earlier.",
      },
      "2026-12-05T12:00",
    );
    await b.tap("lang:en");
    await b.tap("faq:hours");
    expect(b.text()).toBe(
      [
        "🕒 *Opening hours*",
        "🔴 Closed now · opens today at 6:00 pm",
        "Mon–Fri: 8:00 am – 10:00 pm",
        "Sat: 6:00 pm – 2:00 am",
        "Sun: Closed",
        "",
        "Closed on:",
        "• Fri, 25 Dec (Christmas)",
        "",
        "Kitchen closes 30 min earlier.",
      ].join("\n"),
    );
  });

  it("describes a 24/7 shop in Bahasa Melayu", async () => {
    const b = shop({}, "2026-12-05T12:00");
    await b.tap("lang:ms");
    await b.tap("faq:hours");
    expect(b.text()).toBe("🕒 *Waktu operasi*\n🟢 Sedang buka\nBuka 24 jam, setiap hari\n\nIncluding public holidays.");
  });
});

describe("statusUpdateMessage", () => {
  it("speaks the customer's language and distinguishes pickup vs delivery", () => {
    const base = { orderNumber: 1042, lang: "ms", fulfilment: "delivery", status: "ready" } as Order;
    expect(statusUpdateMessage(base).text).toContain("sedang dihantar");
    expect(statusUpdateMessage({ ...base, lang: "en", fulfilment: "pickup" }).text).toContain("ready for pickup");
    expect(statusUpdateMessage({ ...base, lang: "en", status: "preparing" }).text).toContain("#1042");
  });

  it("asks for a 1–5 star rating once the order is completed, unless already rated", () => {
    const done = { id: "o-1", orderNumber: 1042, lang: "en", fulfilment: "pickup", status: "completed" } as Order;
    const msg = statusUpdateMessage(done);
    expect(msg.text).toContain("How was your order?");
    expect(msg.buttons![0].map((b) => b.payload)).toEqual([1, 2, 3, 4, 5].map((n) => `rate:o-1:${n}`));
    expect(statusUpdateMessage({ ...done, rating: 5 }).text).not.toContain("How was your order?");
  });
});

describe("ratings", () => {
  it("thanks the customer, or says it was already rated", async () => {
    const bot = harness();
    const saved: Array<[string, number]> = [];
    bot.deps.rateOrder = async (id, n) => {
      if (saved.length) return false;
      saved.push([id, n]);
      return true;
    };
    await bot.tap("lang:en");
    expect((await bot.tap("rate:o-1:5")).replies[0].text).toContain("Glad you enjoyed it");
    expect(saved).toEqual([["o-1", 5]]);
    expect((await bot.tap("rate:o-1:2")).replies[0].text).toContain("already been rated");
    expect((await bot.tap("rate:o-1:9")).replies[0].text).not.toContain("rated"); // bad payload → menu
  });
});

describe("payment proof", () => {
  const qrSettings = { ...demoSettings, requirePaymentProof: true, duitnowQrImageUrl: "https://cdn.example/qr.png" };

  async function orderWithQr(bot: ReturnType<typeof harness>) {
    await bot.tap("lang:en");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.send("Moody");
    await bot.send("012-345 6789");
    await bot.tap("nonote");
    return bot.tap("confirm");
  }

  it("shows the QR and total after confirm, then stores a photo for that order", async () => {
    const bot = harness({ settings: qrSettings });
    const result = await orderWithQr(bot);
    const qr = result.replies.at(-1)!;
    expect(qr.imageUrl).toBe("https://cdn.example/qr.png");
    expect(qr.text).toContain("RM 2.50");
    expect(bot.payloads()).toContain("paylater");
    expect(bot.state).toMatchObject({ step: "awaitingPaymentProof", paymentOrderId: "order-1" });

    await bot.send({ photo: "tg:file-1" });
    expect(bot.proofs).toEqual([{ orderId: "order-1", ref: "tg:file-1" }]);
    expect(bot.text()).toContain("payment screenshot for order *#1001* was sent");
    expect(bot.state).toMatchObject({ step: "browsing", paymentOrderId: null });

    // A later photo isn't taken as proof.
    await bot.send({ photo: "tg:file-2" });
    expect(bot.proofs).toHaveLength(1);
    expect(bot.text()).toContain("I can only read buttons and text");
  });

  it("keeps asking after a failed upload, and Pay at counter ends the wait", async () => {
    const bot = harness({ settings: qrSettings });
    await orderWithQr(bot);
    bot.setProofResult("failed");
    await bot.send({ photo: "wa:media-1" });
    expect(bot.text()).toContain("couldn't save that photo");
    expect(bot.state.step).toBe("awaitingPaymentProof");
    await bot.tap("paylater");
    expect(bot.text()).toContain("pay when you collect");
    expect(bot.state).toMatchObject({ step: "browsing", paymentOrderId: null });
  });

  it("says so when the order is already paid", async () => {
    const bot = harness({ settings: qrSettings });
    await orderWithQr(bot);
    bot.setProofResult("alreadyPaid");
    await bot.send({ photo: "web:abc" });
    expect(bot.text()).toContain("already marked as paid");
  });

  it("is off without a QR image, even when switched on", async () => {
    const bot = harness({ settings: { ...qrSettings, duitnowQrImageUrl: "" } });
    const result = await orderWithQr(bot);
    expect(result.replies.some((r) => r.imageUrl)).toBe(false);
    expect(bot.state.step).toBe("browsing");
  });
});

describe("reorder and customer cancel", () => {
  async function placeOrder(bot: ReturnType<typeof harness>, ...items: string[]) {
    await bot.tap("lang:en");
    for (const id of items) await bot.tap(`add:${id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    if (!bot.state.customerName) {
      await bot.send("Moody");
      await bot.send("012-345 6789");
    }
    await bot.tap("nonote");
    await bot.tap("confirm");
    return bot.placed.at(-1)!;
  }

  it("offers Order again to returning customers and rebuilds the cart", async () => {
    const bot = harness();
    await bot.tap("lang:en");
    await bot.tap("home");
    expect(bot.payloads()).not.toContain("reorder");
    await placeOrder(bot, tehTarik.id, tehTarik.id, rotiCanai.id);
    await bot.tap("home");
    expect(bot.payloads()).toContain("reorder");
    await bot.tap("reorder");
    expect(bot.text()).toContain("Your last order (*#1001*) is in the cart");
    expect(bot.state.cart).toEqual([
      { itemId: tehTarik.id, qty: 2, optionIds: [] },
      { itemId: rotiCanai.id, qty: 1, optionIds: [] },
    ]);
  });

  it("leaves out items that are now sold out or hidden", async () => {
    const bot = harness();
    await placeOrder(bot, tehTarik.id, rotiCanai.id);
    bot.ctx.menu = {
      ...menu,
      items: menu.items.map((i) => (i.id === rotiCanai.id ? { ...i, soldOut: true } : i.id === tehTarik.id ? { ...i, hidden: true } : i)),
    };
    await bot.tap("reorder");
    expect(bot.text()).toContain("nothing from your last order is available");
    expect(bot.state.cart).toEqual([]);
  });

  it("matches options by name and drops a line whose option is gone", async () => {
    const bot = harness({ menu: optionsMenu });
    const teh = optionsMenu.items.find((i) => i.nameEn === "Teh Tarik")!;
    const opt = (name: string) => optionsMenu.options.find((o) => o.nameEn === name)!;
    await bot.tap("lang:en");
    bot.state = { ...bot.state, cart: [{ itemId: teh.id, qty: 1, optionIds: [opt("Ice").id, opt("Less sweet").id].sort() }], customerName: "Moody", customerPhone: "0123456789" };
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
    await bot.tap("nonote");
    await bot.tap("confirm");
    await bot.tap("reorder");
    expect(bot.state.cart).toEqual([{ itemId: teh.id, qty: 1, optionIds: [opt("Ice").id, opt("Less sweet").id].sort() }]);

    bot.ctx.menu = { ...optionsMenu, options: optionsMenu.options.map((o) => (o.nameEn === "Ice" ? { ...o, soldOut: true } : o)) };
    bot.state = { ...bot.state, cart: [] };
    await bot.tap("reorder");
    expect(bot.state.cart).toEqual([]);
    expect(bot.text()).toContain("nothing from your last order");
  });

  it("lets the customer cancel a new order within the window, after confirming", async () => {
    const bot = harness();
    const order = await placeOrder(bot, tehTarik.id);
    await bot.tap("track");
    expect(bot.payloads()).toContain(`ocancel:${order.id}`);
    await bot.tap(`ocancel:${order.id}`);
    expect(bot.text()).toContain("Cancel order *#1001*?");
    expect(order.status).toBe("new");
    await bot.tap(`ocancelok:${order.id}`);
    expect(bot.text()).toContain("Order *#1001* is cancelled");
    expect(order.status).toBe("cancelled");
  });

  it("hides Cancel after the window or once the shop started, and refuses a stale tap", async () => {
    const bot = harness();
    const order = await placeOrder(bot, tehTarik.id);
    bot.ctx.now = new Date(bot.ctx.now.getTime() + 6 * 60_000);
    await bot.tap("track");
    expect(bot.payloads()).not.toContain(`ocancel:${order.id}`);
    await bot.tap(`ocancelok:${order.id}`);
    expect(bot.text()).toContain("can't be cancelled any more");
    expect(order.status).toBe("new");

    const bot2 = harness();
    const order2 = await placeOrder(bot2, tehTarik.id);
    order2.status = "preparing";
    await bot2.tap("track");
    expect(bot2.payloads()).not.toContain(`ocancel:${order2.id}`);
  });

  it("can be switched off with a 0-minute window", async () => {
    const bot = harness({ settings: { ...demoSettings, cancelWindowMinutes: 0 } });
    const order = await placeOrder(bot, tehTarik.id);
    await bot.tap("track");
    expect(bot.payloads()).not.toContain(`ocancel:${order.id}`);
  });
});

describe("minimum order and free delivery", () => {
  // Teh Tarik is RM 2.50, Roti Canai RM 1.50 in the demo menu; delivery fee RM 4.00.
  async function toCheckout(bot: ReturnType<typeof harness>, ...items: string[]) {
    await bot.tap("lang:en");
    for (const id of items) await bot.tap(`add:${id}`);
    return bot.tap("checkout");
  }

  it("blocks checkout under the minimum and shows the shortfall", async () => {
    const bot = harness({ settings: { ...demoSettings, minOrderCents: 1000 } });
    await toCheckout(bot, tehTarik.id);
    expect(bot.text()).toContain("The minimum order is *RM 10.00*. Please add *RM 7.50* more");
    expect(bot.payloads()).not.toContain("ful:pickup");
    await bot.tap("cart");
    expect(bot.text()).toContain("Minimum order RM 10.00: add RM 7.50 more");
    for (let i = 0; i < 3; i++) await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("checkout");
    expect(bot.payloads()).toContain("ful:pickup");
  });

  it("re-checks the minimum at confirm (e.g. the shop raised it meanwhile)", async () => {
    const bot = harness();
    await toCheckout(bot, tehTarik.id);
    await bot.tap("ful:pickup");
    await bot.send("Moody");
    await bot.send("012-345 6789");
    await bot.tap("nonote");
    bot.ctx.settings = { ...bot.ctx.settings, minOrderCents: 500 };
    await bot.tap("confirm");
    expect(bot.placed).toHaveLength(0);
    expect(bot.text()).toContain("minimum order");
    expect(bot.state.step).toBe("browsing");
  });

  it("makes delivery free from the threshold and says so", async () => {
    const settings = { ...demoSettings, freeDeliveryAboveCents: 500 };
    const bot = harness({ settings });
    await toCheckout(bot, tehTarik.id, tehTarik.id);
    await bot.tap("ful:delivery");
    await bot.send("Block C, Arena Green Apartments, Bukit Jalil");
    await bot.send("Moody");
    await bot.send("012-345 6789");
    await bot.tap("nonote");
    expect(bot.text()).toContain("Delivery fee: *FREE* 🎉 (orders from RM 5.00)");
    expect(bot.text()).toContain("Total: RM 5.00");
    await bot.tap("confirm");
    expect(bot.placed[0]).toMatchObject({ deliveryFeeCents: 0, totalCents: 500 });
  });

  it("charges the fee below the threshold and hints how much is left", async () => {
    const bot = harness({ settings: { ...demoSettings, freeDeliveryAboveCents: 3000 } });
    await bot.tap("lang:en");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("cart");
    expect(bot.text()).toContain("Add RM 27.50 more for free delivery");
    await bot.tap("checkout");
    await bot.tap("ful:delivery");
    await bot.send("Block C, Arena Green Apartments, Bukit Jalil");
    await bot.send("Moody");
    await bot.send("012-345 6789");
    await bot.tap("nonote");
    expect(bot.text()).toContain("Delivery fee: RM 4.00");
    expect(bot.text()).not.toContain("FREE");
  });
});

describe("PDPA notice and /forgetme", () => {
  async function order(bot: ReturnType<typeof harness>) {
    await bot.tap(`add:${tehTarik.id}`);
    await bot.tap("checkout");
    await bot.tap("ful:pickup");
  }

  it("shows the privacy notice once, before the first name question, with the shop's link", async () => {
    const bot = harness({ settings: { ...demoSettings, privacyUrl: "https://example.com/privacy" } });
    await bot.tap("lang:en");
    await order(bot);
    expect(bot.text()).toContain(`🔒 ${demoSettings.businessName} keeps your name, phone and address only to handle your orders`);
    expect(bot.text()).toContain("Privacy notice: https://example.com/privacy");
    expect(bot.text()).toContain("What name should we put on the order?");

    await bot.tap("forgetme"); // forget, then order again: name is asked again, notice is not
    await order(bot);
    expect(bot.text()).toContain("What name should we put on the order?");
    expect(bot.text()).not.toContain("🔒");
  });

  it("/forgetme erases the remembered name, phone and address but keeps the cart", async () => {
    const bot = harness();
    await bot.tap("lang:en");
    await order(bot);
    await bot.send("Moody");
    await bot.send("012-345 6789");
    await bot.tap("nonote");
    await bot.tap("confirm");
    expect(bot.state.customerName).toBe("Moody");

    await bot.tap("faq:hours");
    expect(bot.payloads()).toContain("forgetme");
    await bot.tap(`add:${tehTarik.id}`);
    await bot.send("/forgetme");
    expect(bot.text()).toContain("erased from this chat");
    expect(bot.state).toMatchObject({ customerName: null, customerPhone: null, address: null });
    expect(bot.state.cart).toHaveLength(1);
    expect(bot.payloads()).not.toContain("reorder");

    await bot.send("/forgetme");
    expect(bot.text()).toContain("don't have any of your details");
    await bot.tap("faq:hours");
    expect(bot.payloads()).not.toContain("forgetme");
  });
});

describe("item descriptions", () => {
  it("lists descriptions under the category, in BM with an English fallback, skipping sold-out items", async () => {
    const described = {
      ...menu,
      items: menu.items.map((i) =>
        i.id === tehTarik.id ? { ...i, descriptionEn: "Pulled milk tea", descriptionMs: "Teh susu tarik" } : i.id === rotiCanai.id ? { ...i, descriptionEn: "Flaky flatbread" } : i,
      ),
    };
    const en = harness({ menu: described });
    await en.tap("lang:en");
    const drinksReply = await en.tap(`cat:${tehTarik.categoryId}`);
    expect(drinksReply.replies[0].text).toContain("*Teh Tarik*: Pulled milk tea");
    const ms = harness({ menu: described });
    await ms.tap("lang:ms");
    expect((await ms.tap(`cat:${tehTarik.categoryId}`)).replies[0].text).toContain("Teh susu tarik");
    expect((await ms.tap(`cat:${rotiCanai.categoryId}`)).replies[0].text).toContain("Flaky flatbread");
    const gone = harness({ menu: { ...described, items: described.items.map((i) => (i.id === tehTarik.id ? { ...i, soldOut: true } : i)) } });
    await gone.tap("lang:en");
    expect((await gone.tap(`cat:${tehTarik.categoryId}`)).replies[0].text).not.toContain("Pulled milk tea");
  });
});

describe("menu photos", () => {
  const photo = "https://cdn.example.com/teh.webp";
  const withPhoto = <T extends { items: Array<{ id: string }> }>(m: T) => ({
    ...m,
    items: m.items.map((i) => (i.id === tehTarik.id ? { ...i, imageUrl: photo } : i)),
  });

  it("puts the item's photo on the 'added' reply, and items without photos are unchanged", async () => {
    const bot = harness({ menu: withPhoto(menu) });
    await bot.tap("lang:en");
    const added = await bot.tap(`add:${tehTarik.id}`);
    expect(added.replies[0].imageUrl).toBe(photo);
    const plain = await bot.tap(`add:${rotiCanai.id}`);
    expect(plain.replies.every((r) => r.imageUrl === undefined)).toBe(true);
  });

  it("with options, the photo goes on the first option question only", async () => {
    const bot = harness({ menu: withPhoto(optionsMenu) });
    await bot.tap("lang:en");
    const first = await bot.tap(`add:${tehTarik.id}`);
    expect(first.replies).toHaveLength(1);
    expect(first.replies[0].imageUrl).toBe(photo);
    expect(first.replies[0].buttons?.flat().some((b) => b.payload.startsWith("opt:0:"))).toBe(true);
    const next = await bot.tap("opt:0:0");
    expect(next.replies.every((r) => r.imageUrl === undefined)).toBe(true);
  });
});

describe("BM/Manglish keywords and the call-the-shop fallback", () => {
  it.each([
    ["nak order", "menu"],
    ["Nak makan", "menu"],
    ["menu ape", "menu"],
    ["brp harga teh tarik", "menu"],
    ["dah siap ke?", "track"],
    ["order saya dah siap?", "track"],
    ["where is my order", "track"],
    ["bukak pukul berapa", "hours"],
  ])("%s → %s", async (text, expected) => {
    const bot = harness();
    await bot.tap("lang:en");
    await bot.send(text);
    if (expected === "menu") expect(bot.payloads().some((p) => p.startsWith("cat:"))).toBe(true);
    if (expected === "track") expect(bot.text()).not.toContain("didn't quite get that");
    if (expected === "hours") expect(bot.text()).toContain("Opening hours");
    expect(bot.state.misses).toBe(0);
  });

  it("offers the shop phone from the second miss in a row, and resets once understood", async () => {
    const bot = harness({ settings: { ...demoSettings, shopPhone: "03-1234 5678" } });
    await bot.tap("lang:en");
    await bot.send("asdf");
    expect(bot.text()).not.toContain("Call the shop");
    await bot.send("qwerty");
    expect(bot.text()).toContain("📞 Still stuck? Call the shop: 03-1234 5678");
    await bot.send("menu");
    expect(bot.state.misses).toBe(0);
    await bot.send("zzz");
    expect(bot.text()).not.toContain("Call the shop");

    const noPhone = harness();
    await noPhone.tap("lang:en");
    await noPhone.send("asdf");
    await noPhone.send("qwerty");
    expect(noPhone.text()).not.toContain("📞");
  });
});
