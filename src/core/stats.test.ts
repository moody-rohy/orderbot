import { describe, expect, it } from "vitest";
import type { Order } from "./domain";
import { computeInsights, computeMonthlyReport } from "./stats";
import { addMonths, monthBounds, parseMonthKey } from "./time";

let n = 0;
const order = (createdAt: string, over: Partial<Order> = {}): Order => ({
  id: `o${++n}`,
  tenantId: "t",
  orderNumber: 1000 + n,
  channel: "telegram",
  chatId: "1",
  lang: "en",
  customerName: "A",
  customerPhone: "+60123456789",
  fulfilment: "pickup",
  address: null,
  lines: [{ itemId: "teh", nameEn: "Teh Tarik", nameMs: "Teh Tarik", unitPriceCents: 250, qty: 2 }],
  subtotalCents: 500,
  deliveryFeeCents: 0,
  totalCents: 500,
  status: "completed",
  estimatedReadyAt: createdAt,
  createdAt,
  updatedAt: createdAt,
  ...over,
});

describe("month helpers", () => {
  it("parses, steps and bounds months in Malaysia time", () => {
    expect(parseMonthKey("2026-12")).toBe("2026-12");
    expect(parseMonthKey("2026-13")).toBeNull();
    expect(parseMonthKey("26-1")).toBeNull();
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2026-01", -1)).toBe("2025-12");
    expect(monthBounds("2026-12")).toEqual({
      start: new Date("2026-11-30T16:00:00.000Z"),
      end: new Date("2026-12-31T16:00:00.000Z"),
    });
  });
});

describe("computeMonthlyReport", () => {
  const roti = { itemId: "roti", nameEn: "Roti Canai", nameMs: "Roti Canai", unitPriceCents: 150, qty: 1 };
  const orders = [
    // 1 Dec 00:30 MYT (still 30 Nov in UTC): counts for December, Tuesday 00h.
    order("2026-11-30T16:30:00Z"),
    // 5 Dec 20:10 MYT, delivery on WhatsApp, the best day by revenue.
    order("2026-12-05T12:10:00Z", {
      fulfilment: "delivery",
      channel: "whatsapp",
      lines: [{ ...roti, qty: 4 }],
      subtotalCents: 600,
      deliveryFeeCents: 400,
      totalCents: 1000,
    }),
    order("2026-12-05T13:00:00Z", { channel: "web" }),
    order("2026-12-06T02:00:00Z", { status: "cancelled", totalCents: 9999 }),
    // 30 Nov 23:59 MYT: November, ignored.
    order("2026-11-30T15:59:00Z", { totalCents: 7777 }),
  ];

  it("totals, average, cancelled and the best day", () => {
    const r = computeMonthlyReport(orders, "2026-12");
    expect(r).toMatchObject({ orders: 3, revenueCents: 2000, deliveryFeesCents: 400, avgOrderCents: 667, cancelled: 1 });
    expect(r.days).toHaveLength(31);
    expect(r.days[0]).toEqual({ day: "2026-12-01", orders: 1, revenueCents: 500 });
    expect(r.bestDay).toEqual({ day: "2026-12-05", orders: 2, revenueCents: 1500 });
    expect(r.ratings).toEqual({ count: 0, avg: null });
    const people = computeMonthlyReport(orders.map((o, i) => ({ ...o, customerPhone: ["012-345 6789", "0123456789", "019"][i] ?? "" })), "2026-12");
    expect(people.customers).toEqual({ unique: 2, returning: 1 });
    const rated = computeMonthlyReport(orders.map((o, i) => ({ ...o, rating: [5, 4, null, 2][i] ?? null })), "2026-12");
    expect(rated.ratings.count).toBeGreaterThan(0);
    expect(rated.ratings.avg).toBeGreaterThanOrEqual(1);
  });

  it("top items, hours heatmap and the pickup/delivery and channel splits", () => {
    const r = computeMonthlyReport(orders, "2026-12");
    expect(r.topItems).toEqual([
      { name: "Teh Tarik", qty: 4, revenueCents: 1000 },
      { name: "Roti Canai", qty: 4, revenueCents: 600 },
    ]);
    expect(r.heatmap[2][0]).toBe(1); // Tue 1 Dec, 00h
    expect(r.heatmap[6][20]).toBe(1); // Sat 5 Dec, 20h
    expect(r.heatmap[6][21]).toBe(1);
    expect(r.heatmap.flat().reduce((a, b) => a + b, 0)).toBe(3);
    expect(r.fulfilment).toEqual({ pickup: { orders: 2, revenueCents: 1000 }, delivery: { orders: 1, revenueCents: 1000 } });
    expect(r.channels).toEqual({
      telegram: { orders: 1, revenueCents: 500 },
      whatsapp: { orders: 1, revenueCents: 1000 },
      web: { orders: 1, revenueCents: 500 },
    });
  });

  it("an empty month has zeros and no best day", () => {
    const r = computeMonthlyReport(orders, "2026-02");
    expect(r).toMatchObject({ orders: 0, revenueCents: 0, avgOrderCents: 0, bestDay: null, topItems: [] });
    expect(r.days).toHaveLength(28);
  });
});

describe("computeInsights", () => {
  it("average order, cancelled rate, repeat customers and the hours heatmap", () => {
    const i = computeInsights([
      order("2026-12-01T04:00:00Z", { chatId: "a", totalCents: 1000 }), // Tue 12h MYT
      order("2026-12-02T04:30:00Z", { chatId: "a", totalCents: 500 }), // Wed 12h
      order("2026-12-02T05:00:00Z", { chatId: "b", totalCents: 600 }),
      order("2026-12-02T05:00:00Z", { chatId: "a", channel: "whatsapp", totalCents: 900 }), // a different customer
      order("2026-12-03T05:00:00Z", { chatId: "", totalCents: 1000 }), // anonymised: not a customer
      order("2026-12-03T06:00:00Z", { chatId: "b", status: "cancelled" }),
    ]);
    expect(i).toMatchObject({ orders: 5, avgOrderCents: 800, customers: 3 });
    expect(i.cancelledRate).toBeCloseTo(1 / 6);
    expect(i.repeatRate).toBeCloseTo(1 / 3);
    expect(i.heatmap[2][12]).toBe(1);
    expect(i.heatmap[3][12]).toBe(1);
    expect(i.heatmap[3][13]).toBe(2);
    expect(i.heatmap.flat().reduce((a, b) => a + b, 0)).toBe(5);
  });

  it("is all zeros with no orders", () => {
    expect(computeInsights([])).toMatchObject({ orders: 0, avgOrderCents: 0, cancelledRate: 0, repeatRate: 0, customers: 0 });
  });
});
