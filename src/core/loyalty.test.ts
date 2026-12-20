import { describe, expect, it } from "vitest";
import { freePortions, stampsAfter } from "./loyalty";

describe("loyalty stamps", () => {
  it("makes every Nth portion free across orders", () => {
    expect(freePortions(0, 9, 10)).toBe(0);
    expect(freePortions(9, 1, 10)).toBe(1); // the 10th
    expect(freePortions(8, 3, 10)).toBe(1);
    expect(freePortions(5, 25, 10)).toBe(3); // 10th, 20th, 30th
    expect(freePortions(0, 0, 10)).toBe(0);
    expect(stampsAfter(8, 3, 10)).toBe(1);
  });
});
