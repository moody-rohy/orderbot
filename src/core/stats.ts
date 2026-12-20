import type { Channel, Fulfilment, Order } from "./domain";
import { lastNDayKeys, monthBounds, myDayKey, myMonthKey, myWeekdayHour, type MonthKey } from "./time";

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

export interface MonthlyReport {
  month: MonthKey;
  orders: number;
  revenueCents: number;
  /** Delivery fees included in revenue. */
  deliveryFeesCents: number;
  /** Promo and loyalty discounts given (already taken off revenue). */
  discountsCents: number;
  /** Customer star ratings on this month's orders; avg is null with none. */
  ratings: { count: number; avg: number | null };
  /** Distinct phone numbers this month, and how many of them ordered 2+ times. Anonymised orders are left out. */
  customers: { unique: number; returning: number };
  avgOrderCents: number;
  /** Not counted anywhere else. */
  cancelled: number;
  /** Every day of the month, oldest first. */
  days: Array<{ day: string; orders: number; revenueCents: number }>;
  /** Highest revenue (then most orders, then earliest); null with no orders. */
  bestDay: { day: string; orders: number; revenueCents: number } | null;
  topItems: Array<{ name: string; qty: number; revenueCents: number }>;
  /** heatmap[weekday 0=Sun][hour 0–23] = orders, Malaysia time. */
  heatmap: number[][];
  fulfilment: Record<Fulfilment, { orders: number; revenueCents: number }>;
  channels: Record<Channel, { orders: number; revenueCents: number }>;
}

/**
 * The monthly sales report for one Malaysia-time month. Orders outside the month are ignored,
 * so the caller may pass a wider range. Cancelled orders are counted separately only.
 */
export function computeMonthlyReport(orders: Order[], month: MonthKey): MonthlyReport {
  const { start, end } = monthBounds(month);
  const dayCount = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  const days = Array.from({ length: dayCount }, (_, i) => ({
    day: `${month}-${String(i + 1).padStart(2, "0")}`,
    orders: 0,
    revenueCents: 0,
  }));
  const heatmap = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const items = new Map<string, { name: string; qty: number; revenueCents: number }>();
  const split = () => ({ orders: 0, revenueCents: 0 });
  const fulfilment: MonthlyReport["fulfilment"] = { pickup: split(), delivery: split() };
  const channels: MonthlyReport["channels"] = { telegram: split(), whatsapp: split(), web: split() };
  let count = 0;
  let revenueCents = 0;
  let deliveryFeesCents = 0;
  let discountsCents = 0;
  const perPhone = new Map<string, number>();
  let ratingSum = 0;
  let ratingCount = 0;
  let cancelled = 0;

  for (const order of orders) {
    if (myMonthKey(order.createdAt) !== month) continue;
    if (order.status === "cancelled") {
      cancelled++;
      continue;
    }
    count++;
    revenueCents += order.totalCents;
    deliveryFeesCents += order.deliveryFeeCents;
    discountsCents += order.discountCents ?? 0;
    const phone = order.customerPhone?.replace(/\D/g, "");
    if (phone) perPhone.set(phone, (perPhone.get(phone) ?? 0) + 1);
    if (order.rating != null) {
      ratingSum += order.rating;
      ratingCount++;
    }
    const day = days[Number(myDayKey(order.createdAt).slice(8, 10)) - 1];
    day.orders++;
    day.revenueCents += order.totalCents;
    const { weekday, hour } = myWeekdayHour(order.createdAt);
    heatmap[weekday][hour]++;
    for (const bucket of [fulfilment[order.fulfilment], channels[order.channel]]) {
      if (!bucket) continue;
      bucket.orders++;
      bucket.revenueCents += order.totalCents;
    }
    for (const line of order.lines) {
      const entry = items.get(line.itemId) ?? { name: line.nameEn, qty: 0, revenueCents: 0 };
      entry.qty += line.qty;
      entry.revenueCents += line.qty * line.unitPriceCents;
      items.set(line.itemId, entry);
    }
  }

  const bestDay = days.reduce<MonthlyReport["bestDay"]>(
    (best, d) => (d.orders > 0 && (!best || d.revenueCents > best.revenueCents || (d.revenueCents === best.revenueCents && d.orders > best.orders)) ? d : best),
    null,
  );
  return {
    month,
    orders: count,
    revenueCents,
    deliveryFeesCents,
    discountsCents,
    customers: { unique: perPhone.size, returning: [...perPhone.values()].filter((n) => n >= 2).length },
    ratings: { count: ratingCount, avg: ratingCount ? Math.round((ratingSum / ratingCount) * 10) / 10 : null },
    avgOrderCents: count ? Math.round(revenueCents / count) : 0,
    cancelled,
    days,
    bestDay,
    topItems: [...items.values()].sort((a, b) => b.qty - a.qty || b.revenueCents - a.revenueCents).slice(0, 10),
    heatmap,
    fulfilment,
    channels,
  };
}

export interface Insights {
  orders: number;
  avgOrderCents: number;
  /** Cancelled ÷ all orders placed, 0–1. */
  cancelledRate: number;
  /** Customers (channel + chat id) with 2+ orders in the window ÷ all customers, 0–1. */
  repeatRate: number;
  customers: number;
  /** heatmap[weekday 0=Sun][hour 0–23] = orders, Malaysia time. */
  heatmap: number[][];
}

/**
 * Stats-page insights over a window of orders (the caller picks it, e.g. 30 days). Cancelled
 * orders only count towards the cancelled rate. Anonymised orders (PDPA retention: empty chat id)
 * aren't customers.
 */
export function computeInsights(orders: Order[]): Insights {
  const heatmap = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  const perCustomer = new Map<string, number>();
  let count = 0;
  let revenueCents = 0;
  let cancelled = 0;
  for (const order of orders) {
    if (order.status === "cancelled") {
      cancelled++;
      continue;
    }
    count++;
    revenueCents += order.totalCents;
    const { weekday, hour } = myWeekdayHour(order.createdAt);
    heatmap[weekday][hour]++;
    if (order.chatId) {
      const key = `${order.channel}:${order.chatId}`;
      perCustomer.set(key, (perCustomer.get(key) ?? 0) + 1);
    }
  }
  const customers = perCustomer.size;
  const repeaters = [...perCustomer.values()].filter((n) => n >= 2).length;
  return {
    orders: count,
    avgOrderCents: count ? Math.round(revenueCents / count) : 0,
    cancelledRate: orders.length ? cancelled / orders.length : 0,
    repeatRate: customers ? repeaters / customers : 0,
    customers,
    heatmap,
  };
}
