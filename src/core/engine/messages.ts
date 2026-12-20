import type { Order } from "../domain";
import { formatOrderNumber, t } from "./i18n";
import type { OutboundMessage } from "./types";

/** Message sent to a customer when the owner changes their order's status. */
export function statusUpdateMessage(order: Order): OutboundMessage {
  const s = t(order.lang);
  const statusText =
    order.status === "ready"
      ? order.fulfilment === "delivery"
        ? s.statusReadyDelivery
        : s.statusReadyPickup
      : s.status[order.status];
  return {
    text: s.statusUpdate(formatOrderNumber(order.orderNumber), statusText),
    buttons: [[{ label: s.btnTrack, payload: "track" }], [{ label: s.btnMainMenu, payload: "home" }]],
  };
}

/** Sent to the customer when the owner marks an order paid. */
export function paymentReceivedMessage(order: Order): OutboundMessage {
  const s = t(order.lang);
  return { text: s.paymentReceived(formatOrderNumber(order.orderNumber)), buttons: [[{ label: s.btnTrack, payload: "track" }]] };
}
