import { lineLabel, NEXT_STATUSES, type Order, type OrderStatus } from "./domain";
import type { Button, OutboundMessage } from "./engine/types";
import { formatOrderNumber } from "./engine/i18n";
import { formatRM } from "./money";
import { formatMYTime, myDayKey } from "./time";

/*
 * Messages and payloads for the owner's own Telegram chat (order alerts with status buttons).
 * Owner-facing, so English only, like the dashboard.
 */

/** One letter per status keeps `own:<s>:<uuid>` at 42 bytes, under Telegram's 64-byte limit. */
const STATUS_CODE: Record<OrderStatus, string> = { new: "n", preparing: "p", ready: "r", completed: "d", cancelled: "c" };
const CODE_STATUS = Object.fromEntries(Object.entries(STATUS_CODE).map(([s, c]) => [c, s])) as Record<string, OrderStatus>;

const STATUS_LABEL: Record<OrderStatus, string> = {
  new: "New",
  preparing: "Preparing",
  ready: "Ready",
  completed: "Completed",
  cancelled: "Cancelled",
};
const STATUS_BUTTON: Record<OrderStatus, string> = {
  new: "New",
  preparing: "👨‍🍳 Preparing",
  ready: "✅ Ready",
  completed: "🏁 Completed",
  cancelled: "❌ Cancel",
};

export const OWNER_PAYLOAD_PREFIX = "own:";

export function ownerStatusPayload(status: OrderStatus, orderId: string): string {
  return `${OWNER_PAYLOAD_PREFIX}${STATUS_CODE[status]}:${orderId}`;
}

export function parseOwnerPayload(payload: string): { status: OrderStatus; orderId: string } | null {
  const m = /^own:([a-z]):([0-9a-zA-Z-]{1,64})$/.exec(payload);
  const status = m && CODE_STATUS[m[1]];
  return status ? { status, orderId: m[2] } : null;
}

export type OwnerCommand = { kind: "link"; code: string } | { kind: "off" } | { kind: "help" };

/** `/owner ABC123`, `/owner off`, `/owner` (also `/owner@MyShopBot …` as Telegram sends in groups). */
export function parseOwnerCommand(text: string): OwnerCommand | null {
  const m = /^\/owner(?:@\w+)?(?:\s+(\S+))?\s*$/i.exec(text.trim());
  if (!m) return null;
  const arg = m[1];
  if (!arg) return { kind: "help" };
  if (arg.toLowerCase() === "off") return { kind: "off" };
  return { kind: "link", code: arg.toUpperCase() };
}

/** "012-345 6789" is stored as 0123456789; +60… makes Telegram show it as a tappable number. */
export function internationalPhone(phone: string): string {
  if (phone.startsWith("+")) return phone;
  if (phone.startsWith("60")) return `+${phone}`;
  if (phone.startsWith("0")) return `+60${phone.slice(1)}`;
  return phone;
}

/** Buttons for the statuses the order can move to next (same rules as the dashboard). */
export function ownerStatusButtons(order: Order): Button[][] {
  const next = NEXT_STATUSES[order.status];
  const forward = next.filter((s) => s !== "cancelled").map((s) => ({ label: STATUS_BUTTON[s], payload: ownerStatusPayload(s, order.id) }));
  const rows: Button[][] = [];
  if (forward.length) rows.push(forward);
  if (next.includes("cancelled")) rows.push([{ label: STATUS_BUTTON.cancelled, payload: ownerStatusPayload("cancelled", order.id) }]);
  return rows;
}

const CHANNEL_LABEL: Record<Order["channel"], string> = { telegram: "Telegram", whatsapp: "WhatsApp", web: "web chat" };

/** Sent to owner chats when a customer cancels their own order from the bot. */
/**
 * End-of-day message for the owner chats: orders and revenue (cancelled excluded), pickup vs
 * delivery, cancellations, anything still open, and the top 3 items. Null when there were no orders.
 */
export function ownerDailySummary(orders: Order[], dayKey: string, businessName: string): OutboundMessage | null {
  const day = orders.filter((o) => myDayKey(o.createdAt) === dayKey);
  if (day.length === 0) return null;
  const done = day.filter((o) => o.status !== "cancelled");
  const revenue = done.reduce((sum, o) => sum + o.totalCents, 0);
  const discounts = done.reduce((sum, o) => sum + (o.discountCents ?? 0), 0);
  const delivery = done.filter((o) => o.fulfilment === "delivery").length;
  const open = day.filter((o) => o.status === "new" || o.status === "preparing" || o.status === "ready").length;
  const items = new Map<string, { name: string; qty: number }>();
  for (const o of done) {
    for (const l of o.lines) {
      const e = items.get(l.itemId) ?? { name: l.nameEn, qty: 0 };
      e.qty += l.qty;
      items.set(l.itemId, e);
    }
  }
  const top = [...items.values()].sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name)).slice(0, 3);
  const date = new Date(`${dayKey}T12:00:00+08:00`).toLocaleDateString("en-MY", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kuala_Lumpur" });
  const lines = [
    `📊 *Today at ${businessName}* (${date})`,
    `Orders: *${done.length}* · Revenue: *${formatRM(revenue)}*`,
    `🏃 Pickup ${done.length - delivery} · 🛵 Delivery ${delivery}`,
    ...(discounts > 0 ? [`🏷 Discounts given: ${formatRM(discounts)}`] : []),
    ...(day.length > done.length ? [`❌ Cancelled: ${day.length - done.length}`] : []),
    ...(open > 0 ? [`⏳ Still open: ${open}`] : []),
    ...(top.length ? ["", "Top items:", ...top.map((t, i) => `${i + 1}. ${t.name} ×${t.qty}`)] : []),
  ];
  return { text: lines.join("\n") };
}

export function ownerCancelAlert(order: Order): OutboundMessage {
  return { text: `❌ *Order ${formatOrderNumber(order.orderNumber)} was cancelled by the customer* (${order.customerName}, ${formatRM(order.totalCents)}).` };
}

export function ownerOrderAlert(order: Order): OutboundMessage {
  const lines = [
    `🔔 *New order ${formatOrderNumber(order.orderNumber)}*`,
    ...order.lines.map((l) => `${l.qty}× ${lineLabel(l, "en")} · ${formatRM(l.unitPriceCents * l.qty)}`),
    ...(order.discountCents ? [`🏷 ${order.promoCode ?? "Promo"} · -${formatRM(order.discountCents)}`] : []),
    ...(order.deliveryFeeCents > 0 ? [`Delivery fee · ${formatRM(order.deliveryFeeCents)}`] : []),
    `*Total: ${formatRM(order.totalCents)}*`,
    ...(order.note ? ["", `📝 Note: ${order.note}`] : []),
    "",
    order.fulfilment === "delivery" ? `🛵 Delivery to: ${order.address ?? ""}` : "🏃 Pickup",
    order.scheduledFor ? `⏰ *Pre-order for ${formatMYTime(order.scheduledFor)}*` : `⏱ Ready by ${formatMYTime(order.estimatedReadyAt)}`,
    `👤 ${order.customerName} · ${internationalPhone(order.customerPhone)}`,
    `via ${CHANNEL_LABEL[order.channel]}`,
  ];
  return { text: lines.join("\n"), buttons: ownerStatusButtons(order) };
}

export function ownerStatusChanged(order: Order, customerNotified: boolean): OutboundMessage {
  const text = [
    `${formatOrderNumber(order.orderNumber)} → *${STATUS_LABEL[order.status]}*`,
    customerNotified ? "The customer has been told." : "⚠️ The customer could not be messaged.",
  ].join("\n");
  const buttons = ownerStatusButtons(order);
  return buttons.length ? { text, buttons } : { text };
}

export function ownerStatusRefused(order: Order): OutboundMessage {
  return {
    text: `${formatOrderNumber(order.orderNumber)} is already *${STATUS_LABEL[order.status]}*.`,
    ...(ownerStatusButtons(order).length ? { buttons: ownerStatusButtons(order) } : {}),
  };
}

export const OWNER_MESSAGES = {
  linked: (businessName: string) =>
    `✅ This chat will now get new-order alerts for *${businessName}*, with buttons to update each order.\nSend /owner off to stop.`,
  badCode: "That code is wrong or has expired. Get a new one in the dashboard: Settings → Order alerts on Telegram.",
  unlinked: "🔕 Order alerts are off for this chat. Get a new code in the dashboard to turn them back on.",
  notLinked: "This chat isn't getting order alerts.",
  help: "To get order alerts here, open the dashboard → Settings → Order alerts on Telegram, then send /owner <code>.",
  ownerChatHelp: "This chat gets order alerts for your shop. Send /owner off to stop them.",
  notAllowed: "Only the shop's linked owner chats can update orders.",
  orderNotFound: "That order wasn't found.",
} as const;
