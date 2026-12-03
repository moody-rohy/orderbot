import { lineLabel, type Order } from "./domain";
import { formatOrderNumber } from "./engine/i18n";

const HEADERS = [
  "Order",
  "Created (MYT)",
  "Status",
  "Channel",
  "Customer",
  "Phone",
  "Fulfilment",
  "Address",
  "Items",
  "Subtotal (RM)",
  "Delivery fee (RM)",
  "Total (RM)",
];

export function orderToRow(order: Order): string[] {
  return [
    formatOrderNumber(order.orderNumber),
    new Date(order.createdAt).toLocaleString("en-GB", { timeZone: "Asia/Kuala_Lumpur" }),
    order.status,
    order.channel,
    order.customerName,
    order.customerPhone,
    order.fulfilment,
    order.address ?? "",
    order.lines.map((l) => `${l.qty}x ${lineLabel(l, "en")}`).join("; "),
    (order.subtotalCents / 100).toFixed(2),
    (order.deliveryFeeCents / 100).toFixed(2),
    (order.totalCents / 100).toFixed(2),
  ];
}

function escapeCell(value: string): string {
  // Neutralise spreadsheet formula injection, then RFC 4180 quoting.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function ordersToCsv(orders: Order[]): string {
  const rows = [HEADERS, ...orders.map(orderToRow)];
  return rows.map((row) => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}

export const CSV_HEADERS = HEADERS;
