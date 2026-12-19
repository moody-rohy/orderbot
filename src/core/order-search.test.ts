import { describe, expect, it } from "vitest";
import { matchesDay, matchesOrderSearch } from "./order-search";

const order = { orderNumber: 1062, customerName: "Aisyah Rahman", customerPhone: "0123456789", createdAt: "2026-12-20T04:00:00Z" };

describe("order search", () => {
  it("matches order numbers, phones in any local format, and names", () => {
    for (const q of ["", "  ", "1062", "#1062", "106", "012-345 6789", "+60 12 345 6789", "6789", "aisyah", "RAHMAN"]) {
      expect(matchesOrderSearch(order, q), q).toBe(true);
    }
    for (const q of ["1063", "999", "siti", "0199"]) expect(matchesOrderSearch(order, q), q).toBe(false);
  });

  it("filters by Malaysia-time day", () => {
    expect(matchesDay(order, "all")).toBe(true);
    expect(matchesDay(order, "2026-12-20")).toBe(true);
    expect(matchesDay({ createdAt: "2026-12-19T17:30:00Z" }, "2026-12-20")).toBe(true); // 01:30 MYT
    expect(matchesDay(order, "2026-12-19")).toBe(false);
  });
});
