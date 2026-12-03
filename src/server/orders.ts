import { NEXT_STATUSES, type Order, type OrderStatus, type Tenant } from "@/core/domain";
import { statusUpdateMessage } from "@/core/engine/engine";
import { alertForError } from "./alerts";
import { sendToCustomer } from "./channels";
import { broadcastOrdersChanged } from "./realtime";
import { getStore } from "./store";

export class InvalidTransitionError extends Error {}

export interface StatusChangeResult {
  order: Order;
  /** False when the customer couldn't be messaged (e.g. bot token missing). The status still changes. */
  notified: boolean;
}

/** Owner moves an order along New → Preparing → Ready → Completed (or Cancelled); the customer is told. */
export async function changeOrderStatus(tenant: Tenant, orderId: string, status: OrderStatus): Promise<StatusChangeResult> {
  const store = getStore();
  const current = await store.getOrder(tenant.id, orderId);
  if (!current) throw new InvalidTransitionError("Order not found");
  if (!NEXT_STATUSES[current.status].includes(status)) {
    throw new InvalidTransitionError(`Cannot move an order from ${current.status} to ${status}`);
  }

  const order = await store.updateOrderStatus(tenant.id, orderId, status);
  let notified = true;
  try {
    await sendToCustomer(tenant, order.channel, order.chatId, [statusUpdateMessage(order)]);
  } catch (err) {
    notified = false;
    console.warn(`[orders] could not notify customer for order ${order.orderNumber}:`, err);
    await alertForError(tenant, err, `Status update for order #${order.orderNumber}`);
  }
  await broadcastOrdersChanged(tenant.id);
  return { order, notified };
}
