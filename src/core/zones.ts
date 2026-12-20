import type { DeliveryZone } from "./domain";

/** Most delivery areas a shop can list. */
export const ZONES_MAX = 20;

/**
 * Settings textarea, one area per line: `Bukit Jalil RM3`, `Sri Petaling RM5.50`, `Kinrara RM0`.
 * The name is everything before the last "RM…". Returns the zones, or the first problem.
 */
export function parseZones(text: string): { ok: true; zones: DeliveryZone[] } | { ok: false; message: string } {
  const zones: DeliveryZone[] = [];
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^(.+?)\s+RM\s*(\d+(?:\.\d{1,2})?)$/i.exec(line);
    if (!m) return { ok: false, message: `Delivery area line "${line}": write it like Bukit Jalil RM3.` };
    const name = m[1].replace(/\s+/g, " ").replace(/[*_`[\]]/g, "");
    if (name.length < 2 || name.length > 40) return { ok: false, message: `Delivery area "${name}": 2 to 40 characters.` };
    if (zones.some((z) => z.name.toLowerCase() === name.toLowerCase())) return { ok: false, message: `Delivery area ${name} is listed twice.` };
    const feeCents = Math.round(Number(m[2]) * 100);
    if (feeCents > 100_00) return { ok: false, message: `Delivery area ${name}: fee at most RM 100.` };
    zones.push({ name, feeCents });
  }
  if (zones.length > ZONES_MAX) return { ok: false, message: `At most ${ZONES_MAX} delivery areas.` };
  return { ok: true, zones };
}

/** The textarea text for saved zones (round-trips through parseZones). */
export function formatZones(zones: DeliveryZone[]): string {
  return zones.map((z) => `${z.name} RM${z.feeCents % 100 === 0 ? z.feeCents / 100 : (z.feeCents / 100).toFixed(2)}`).join("\n");
}
