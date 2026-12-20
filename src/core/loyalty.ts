/**
 * "Every 10th teh tarik free": how many of this order's portions are free, given how many the
 * customer bought before (free ones included, so every block of `every` has one free).
 */
export function freePortions(boughtBefore: number, qtyNow: number, every: number): number {
  if (every < 2 || qtyNow <= 0) return 0;
  return Math.floor((boughtBefore + qtyNow) / every) - Math.floor(boughtBefore / every);
}

/** Stamps toward the next free portion after this order, e.g. 3 of 10. */
export function stampsAfter(boughtBefore: number, qtyNow: number, every: number): number {
  return (boughtBefore + qtyNow) % every;
}
