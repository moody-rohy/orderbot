import type { Order } from "./domain";
import { lastNDayKeys, myDayKey } from "./time";

export interface DashboardStats {
  ordersToday: number;
  revenueTodayCents: number;
  openOrders: number;
  topItems: Array<{ name: string; qty: number; revenueCents: number }>;
  last7Days: Array<{ day: string; orders: number; revenueCents: number }>;
}

/** Cancelled orders are excluded from revenue, counts and top items. */
export function computeStats(orders: Order[], now: Date = new Date()): DashboardStats {
  const today = myDayKey(now);
  const days = lastNDayKeys(7, now);
  const byDay = new Map(days.map((d) => [d, { day: d, orders: 0, revenueCents: 0 }]));
  const items = new Map<string, { name: string; qty: number; revenueCents: number }>();

  let ordersToday = 0;
  let revenueTodayCents = 0;
  let openOrders = 0;

  for (const order of orders) {
    if (["new", "preparing", "ready"].includes(order.status)) openOrders++;
    if (order.status === "cancelled") continue;

    const day = myDayKey(order.createdAt);
    const bucket = byDay.get(day);
    if (!bucket) continue;

    bucket.orders++;
    bucket.revenueCents += order.totalCents;
    if (day === today) {
      ordersToday++;
      revenueTodayCents += order.totalCents;
    }
    for (const line of order.lines) {
      const entry = items.get(line.itemId) ?? { name: line.nameEn, qty: 0, revenueCents: 0 };
      entry.qty += line.qty;
      entry.revenueCents += line.qty * line.unitPriceCents;
      items.set(line.itemId, entry);
    }
  }

  const topItems = [...items.values()].sort((a, b) => b.qty - a.qty || b.revenueCents - a.revenueCents).slice(0, 5);
  return { ordersToday, revenueTodayCents, openOrders, topItems, last7Days: [...byDay.values()] };
}
