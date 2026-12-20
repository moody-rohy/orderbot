import { describe, expect, it } from "vitest";
import { demoOrders } from "@/server/seed/demo-data";
import { neutraliseFormula, ordersToCsv, orderToRow } from "./csv";
import { malaysianPhoneSchema, slugify, type Order } from "./domain";
import { formatRM, parseRM } from "./money";
import { computeStats } from "./stats";
import { lastNDayKeys, myDayKey, myStartOfDay } from "./time";

describe("money", () => {
  it("formats and parses ringgit", () => {
    expect(formatRM(250)).toBe("RM 2.50");
    expect(formatRM(10050)).toBe("RM 100.50");
    expect(parseRM("RM 4.5")).toBe(450);
    expect(parseRM("12")).toBe(1200);
    expect(parseRM("abc")).toBeNull();
  });
});

describe("time (Malaysia, UTC+8)", () => {
  it("rolls the day over at midnight MYT, not UTC", () => {
    expect(myDayKey("2026-12-01T15:59:00Z")).toBe("2026-12-01");
    expect(myDayKey("2026-12-01T16:00:00Z")).toBe("2026-12-02");
  });
  it("computes start of day and the last 7 days", () => {
    const now = new Date("2026-12-01T02:00:00Z"); // 10am MYT
    expect(myStartOfDay(now).toISOString()).toBe("2026-11-30T16:00:00.000Z");
    expect(lastNDayKeys(7, now)).toEqual([
      "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01",
    ]);
  });
});

describe("domain helpers", () => {
  it("validates Malaysian phone numbers", () => {
    for (const ok of ["012-345 6789", "+6012 345 6789", "011-1234 5678", "03-1234 5678"]) {
      expect(malaysianPhoneSchema.safeParse(ok).success, ok).toBe(true);
    }
    for (const bad of ["12345", "phone", "+1 415 555 0100"]) {
      expect(malaysianPhoneSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
  it("slugifies business names", () => {
    expect(slugify("Kedai Makan Ali")).toBe("kedai-makan-ali");
    expect(slugify("Mamak Corner @ Bukit Jalil")).toBe("mamak-corner-bukit-jalil");
  });
});

describe("demo seed + stats", () => {
  const now = new Date("2026-12-01T10:00:00Z"); // 6pm MYT
  const { orders, lastOrderNumber } = demoOrders(now);

  it("creates ~60 orders across the last 7 days, none in the future", () => {
    expect(orders).toHaveLength(60);
    expect(lastOrderNumber).toBe(1060);
    expect(new Set(orders.map((o) => myDayKey(o.createdAt))).size).toBe(7);
    expect(orders.every((o) => new Date(o.createdAt) <= now)).toBe(true);
    expect(orders.filter((o) => ["new", "preparing", "ready"].includes(o.status))).toHaveLength(3);
  });

  it("computes today's numbers, top items and a 7-day series", () => {
    const stats = computeStats(orders, now);
    expect(stats.last7Days).toHaveLength(7);
    expect(stats.last7Days.reduce((n, d) => n + d.orders, 0)).toBe(orders.filter((o) => o.status !== "cancelled").length);
    expect(stats.ordersToday).toBeGreaterThan(0);
    expect(stats.revenueTodayCents).toBeGreaterThan(0);
    expect(stats.topItems).toHaveLength(5);
    expect(stats.topItems[0].qty).toBeGreaterThanOrEqual(stats.topItems[4].qty);
    expect(stats.openOrders).toBe(3);
  });

  it("excludes cancelled orders from revenue", () => {
    const one = { ...orders[orders.length - 1], status: "cancelled" as const };
    expect(computeStats([one], now).revenueTodayCents).toBe(0);
  });
});

describe("CSV export", () => {
  it("quotes cells and neutralises formula injection", () => {
    const order = {
      orderNumber: 1001,
      createdAt: "2026-12-01T04:00:00Z",
      status: "new",
      channel: "telegram",
      customerName: "=HYPERLINK(\"evil\")",
      customerPhone: "0123456789",
      fulfilment: "delivery",
      address: "No 1, Jalan \"Test\"",
      lines: [
        { itemId: "x", nameEn: "Teh Tarik", nameMs: "Teh Tarik", unitPriceCents: 250, qty: 2 },
        {
          itemId: "y",
          nameEn: "Roti Canai",
          nameMs: "Roti Canai",
          unitPriceCents: 300,
          qty: 1,
          options: [{ nameEn: "Extra egg", nameMs: "Tambah telur", priceDeltaCents: 150 }],
        },
      ],
      subtotalCents: 800,
      deliveryFeeCents: 400,
      totalCents: 1200,
    } as Order;
    const csv = ordersToCsv([order]);
    const [header, row] = csv.trim().split("\r\n");
    expect(header.startsWith("Order,Created (MYT),Status")).toBe(true);
    expect(row).toContain("#1001");
    expect(row).toContain(`"'=HYPERLINK(""evil"")"`);
    expect(row).toContain(`"No 1, Jalan ""Test"""`);
    expect(row).toContain("2x Teh Tarik; 1x Roti Canai (Extra egg)");
    // Orders from before notes have an empty Note cell; later columns are appended after it.
    expect(header.endsWith(",Total (RM),Note,Discount (RM),Promo,Pre-order for (MYT),Payment")).toBe(true);
    expect(row).toContain("8.00,4.00,12.00,,0.00,,,");

    const noted = ordersToCsv([{ ...order, note: "=1+1, less spicy" }]).trim().split("\r\n")[1];
    expect(noted).toContain(`12.00,"'=1+1, less spicy",0.00`);
    const promoted = orderToRow({ ...order, note: "Less ice", discountCents: 120, promoCode: "RAYA10", paymentStatus: "paid" });
    expect(promoted.slice(12)).toEqual(["Less ice", "1.20", "RAYA10", "", "paid"]);
    // The same guard is applied to the Google Sheets row (sent as USER_ENTERED).
    expect(neutraliseFormula("+60123456789")).toBe("'+60123456789");
    expect(neutraliseFormula("Less ice")).toBe("Less ice");
  });
});

import { matchItems, parseStockCommand, stockAlerts } from "./owner";
describe("owner stock commands", () => {
  it("parses /soldout, /available and /stock (BM too)", () => {
    expect(parseStockCommand("/soldout Nasi Lemak")).toEqual({ kind: "soldout", query: "Nasi Lemak" });
    expect(parseStockCommand("/habis nasi")).toEqual({ kind: "soldout", query: "nasi" });
    expect(parseStockCommand("/ada teh")).toEqual({ kind: "available", query: "teh" });
    expect(parseStockCommand("/stock nasi lemak 20")).toEqual({ kind: "stock", query: "nasi lemak", count: 20 });
    expect(parseStockCommand("/stock nasi lemak")).toBeNull();
    expect(parseStockCommand("/soldout")).toBeNull();
  });

  it("matches an exact name first, then any name containing the words", () => {
    const items = [
      { nameEn: "Teh Tarik", nameMs: "Teh Tarik" },
      { nameEn: "Teh O Ais", nameMs: "Teh O Ais" },
      { nameEn: "Nasi Lemak", nameMs: "Nasi Lemak" },
    ];
    expect(matchItems(items, "teh tarik")).toHaveLength(1);
    expect(matchItems(items, "teh")).toHaveLength(2);
    expect(matchItems(items, "roti")).toHaveLength(0);
  });

  it("alerts only when an order crosses into low stock or sells out", () => {
    const order = { lines: [{ itemId: "a", qty: 2 } as never, { itemId: "b", qty: 1 } as never] };
    expect(stockAlerts(order, [{ id: "a", nameEn: "A", stock: 3 }, { id: "b", nameEn: "B", stock: 0 }, { id: "c", nameEn: "C", stock: 1 }])).toEqual([
      { name: "A", left: 3 },
      { name: "B", left: 0 },
    ]);
    expect(stockAlerts(order, [{ id: "a", nameEn: "A", stock: 1 }])).toEqual([]); // 3 → 1: already low before this order
  });
});
