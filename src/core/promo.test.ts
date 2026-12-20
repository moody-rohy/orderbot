import { describe, expect, it } from "vitest";
import { describePromo, findPromo, formatPromoCodes, parsePromoCodes, promoDiscount } from "./promo";

describe("promo codes", () => {
  const parsed = parsePromoCodes("raya10 10%\nJIMAT5 RM5\nBIG RM10.50 min RM50\n\n");
  const codes = parsed.ok ? parsed.codes : [];

  it("parses the settings text and round-trips it", () => {
    expect(codes).toEqual([
      { code: "RAYA10", kind: "percent", value: 10, minSubtotalCents: 0 },
      { code: "JIMAT5", kind: "amount", value: 500, minSubtotalCents: 0 },
      { code: "BIG", kind: "amount", value: 1050, minSubtotalCents: 5000 },
    ]);
    expect(formatPromoCodes(codes)).toBe("RAYA10 10%\nJIMAT5 RM5\nBIG RM10.50 min RM50");
  });

  it("refuses bad lines with a message", () => {
    for (const bad of ["RAYA10", "RAYA 95%", "A 10%", "X1 RM0", "DUP 5%\ndup 6%", "SALE 10% off"]) {
      expect(parsePromoCodes(bad).ok, bad).toBe(false);
    }
  });

  it("finds codes in any case and spacing", () => {
    expect(findPromo(codes, " raya 10 ")?.code).toBe("RAYA10");
    expect(findPromo(codes, "NOPE")).toBeUndefined();
  });

  it("works out the discount, capped at the subtotal and 0 below the minimum", () => {
    expect(promoDiscount(codes[0], 1999)).toBe(199); // rounds down to the sen
    expect(promoDiscount(codes[1], 300)).toBe(300);
    expect(promoDiscount(codes[2], 4999)).toBe(0);
    expect(promoDiscount(codes[2], 5000)).toBe(1050);
    expect(describePromo(codes[2])).toBe("RM 10.50 off (min RM 50.00)");
  });
});
