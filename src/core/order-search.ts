import type { Order } from "./domain";
import { myDayKey } from "./time";

/**
 * Board search: digits match the order number or the phone (ignoring spaces, dashes and a
 * leading +60/60/0), anything else matches the customer name. Case-insensitive; blank matches all.
 */
export function matchesOrderSearch(order: Pick<Order, "orderNumber" | "customerName" | "customerPhone">, query: string): boolean {
  const q = query.trim().toLowerCase().replace(/^#/, "");
  if (!q) return true;
  const digits = q.replace(/[\s-]/g, "");
  if (/^\+?\d+$/.test(digits)) {
    const wanted = digits.replace(/^\+?(60|0)/, "");
    const phone = order.customerPhone.replace(/\D/g, "").replace(/^(60|0)/, "");
    return String(order.orderNumber).includes(digits.replace(/^\+/, "")) || (wanted.length >= 3 && phone.includes(wanted));
  }
  return order.customerName.toLowerCase().includes(q);
}

/** "all", or one Malaysia-time day key (YYYY-MM-DD). */
export function matchesDay(order: Pick<Order, "createdAt">, day: string): boolean {
  return day === "all" || myDayKey(order.createdAt) === day;
}
