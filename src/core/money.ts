/** Prices are stored as integer sen (1 RM = 100 sen) to avoid float rounding. */
export function formatRM(cents: number): string {
  return `RM ${(cents / 100).toFixed(2)}`;
}

/** Parses "4.50", "RM 4.50" or "4" into sen. Returns null for invalid input. */
export function parseRM(input: string): number | null {
  const cleaned = input.replace(/rm/i, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  return Math.round(parseFloat(cleaned) * 100);
}
