import { myStartOfDay } from "../time";


/** Small pure helpers shared by the conversation flows. */

export const GREETINGS = /^(\/start|hi+|hello|helo|hey|hai|salam|assalamualaikum|start|mula)\b/i;
/**
 * Typed words that act like a button. First match wins, so the order matters: "order saya"
 * (track) is checked before "order" (menu). BM and Manglish variants included; free-text
 * ordering stays out of scope, buttons are the product.
 */
export const KEYWORDS: Array<[RegExp, string]> = [
  [/^(track|jejak|status)\b/i, "track"],
  [/\b(dah siap|siap ke|siap tak|siap belum|ready ke|ready tak|mana order|order (saya|aku|i) (mana|dah))\b|\bwhere('?s| is)? my order\b/i, "track"],
  [/^(menu|order|oder|pesan|makan)\b/i, "menu"],
  [/^(nak|mau|nk|want to|i want to) (order|oder|pesan|makan|beli|buy)\b/i, "menu"],
  [/\b(menu (apa|ape)|ada (apa|ape)|apa ada|(brp|berapa|bape) harga|harga (brp|berapa|bape)|price list|how much)\b/i, "menu"],
  [/^(cart|troli|bakul|basket)\b/i, "cart"],
  [/^(forgetme|forget me|padam saya)$/i, "forgetme"],
  [/\b(hours?|open|opening|waktu|buka|bukak|tutup|pukul (brp|berapa))\b/i, "faq:hours"],
  [/\b(location|lokasi|where|mana|address|alamat kedai)\b/i, "faq:location"],
  [/\b(pay|payment|bayar|bayaran|duitnow|tng|touch ?n ?go|cash|tunai)\b/i, "faq:payment"],
];

/** Longest kitchen note; the orders.note column checks the same limit. */
export const NOTE_MAX = 200;

/** Strips characters that would break the *bold* markup used by the adapters. */
export const clean = (s: string) => s.replace(/[*_`[\]]/g, "").replace(/\s+/g, " ").trim();

/** The shop's usual time plus a few minutes per order ahead in the kitchen, at most 4 hours. */
export function readyMinutes(baseMinutes: number, openOrders: number, minutesPerOrder: number): number {
  return Math.min(baseMinutes + Math.max(0, openOrders) * minutesPerOrder, 240);
}

/** Minutes since Malaysia midnight ("750" = 12:30 pm): short and unambiguous for a button payload. */
export function hhmm(date: Date): string {
  return String(Math.round((date.getTime() - myStartOfDay(date).getTime()) / 60_000));
}

/**
 * Short, stable id for a cart line (item + chosen options), used in cart buttons.
 * FNV-1a, base36: keeps `inc:<key>` far under Telegram's 64-byte callback limit.
 */
export function lineKey(line: { itemId: string; optionIds: string[] }): string {
  const text = `${line.itemId}|${[...line.optionIds].sort().join(",")}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

export function splitPayload(payload: string): [string, string] {
  const i = payload.indexOf(":");
  return i === -1 ? [payload, ""] : [payload.slice(0, i), payload.slice(i + 1)];
}

export function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}
