import { formatRM } from "./money";
import type { PromoCode } from "./domain";

/** Most codes a shop can have at once. */
export const PROMO_MAX = 20;
const CODE = /^[A-Z0-9]{3,20}$/;

/** Money off the subtotal (before delivery), never more than the subtotal; 0 below the minimum spend. */
export function promoDiscount(promo: PromoCode, subtotalCents: number): number {
  if (subtotalCents < promo.minSubtotalCents) return 0;
  const off = promo.kind === "percent" ? Math.floor((subtotalCents * promo.value) / 100) : promo.value;
  return Math.max(0, Math.min(off, subtotalCents));
}

/** Customers type codes in any case and with stray spaces. */
export function findPromo(codes: PromoCode[], typed: string): PromoCode | undefined {
  const code = typed.replace(/\s+/g, "").toUpperCase();
  return codes.find((p) => p.code === code);
}

/** "10% off", "RM 5.00 off", plus "(min RM 30.00)". */
export function describePromo(p: PromoCode): string {
  const off = p.kind === "percent" ? `${p.value}% off` : `${formatRM(p.value)} off`;
  return p.minSubtotalCents > 0 ? `${off} (min ${formatRM(p.minSubtotalCents)})` : off;
}

const toCents = (s: string) => Math.round(Number(s) * 100);

/**
 * Settings textarea, one code per line: `RAYA10 10%`, `JIMAT5 RM5`, `BIG RM10 min RM50`.
 * Returns the codes, or the first problem as a message for the owner.
 */
export function parsePromoCodes(text: string): { ok: true; codes: PromoCode[] } | { ok: false; message: string } {
  const codes: PromoCode[] = [];
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const m = /^(\S+)\s+(?:(\d{1,3})\s*%|RM\s*(\d+(?:\.\d{1,2})?))(?:\s+min\s+RM\s*(\d+(?:\.\d{1,2})?))?$/i.exec(line);
    if (!m) return { ok: false, message: `Promo code line "${line}": write it like RAYA10 10% or JIMAT5 RM5 (optionally "min RM30").` };
    const code = m[1].toUpperCase();
    if (!CODE.test(code)) return { ok: false, message: `Promo code "${m[1]}": 3 to 20 letters or digits.` };
    if (codes.some((c) => c.code === code)) return { ok: false, message: `Promo code ${code} is listed twice.` };
    const percent = m[2] !== undefined;
    const value = percent ? Number(m[2]) : toCents(m[3]);
    if (percent ? value < 1 || value > 90 : value < 1 || value > 1000_00) {
      return { ok: false, message: `Promo code ${code}: use 1% to 90%, or RM 0.01 to RM 1,000.` };
    }
    codes.push({ code, kind: percent ? "percent" : "amount", value, minSubtotalCents: m[4] ? toCents(m[4]) : 0 });
  }
  if (codes.length > PROMO_MAX) return { ok: false, message: `At most ${PROMO_MAX} promo codes.` };
  return { ok: true, codes };
}

/** The textarea text for saved codes (round-trips through parsePromoCodes). */
export function formatPromoCodes(codes: PromoCode[]): string {
  const rm = (c: number) => (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2));
  return codes
    .map((p) => `${p.code} ${p.kind === "percent" ? `${p.value}%` : `RM${rm(p.value)}`}${p.minSubtotalCents ? ` min RM${rm(p.minSubtotalCents)}` : ""}`)
    .join("\n");
}
