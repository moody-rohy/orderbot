import type { Channel, Order, Tenant } from "@/core/domain";
import { handleInput } from "@/core/engine/engine";
import { initialState, type Inbound, type OutboundMessage } from "@/core/engine/types";
import { broadcastOrdersChanged } from "./realtime";
import { appendOrderToSheet } from "./sheets";
import { getStore } from "./store";

export interface IncomingMessage {
  tenant: Tenant;
  channel: Channel;
  chatId: string;
  input: Inbound;
  /** Platform message/update id, used to ignore webhook retries. */
  updateId?: string;
}

function isDuplicate(updateId: string | undefined, last: string | null | undefined): boolean {
  if (!updateId || !last) return false;
  if (/^\d+$/.test(updateId) && /^\d+$/.test(last)) return BigInt(updateId) <= BigInt(last);
  return updateId === last;
}

/**
 * The single entry point every channel adapter uses:
 * load conversation state from the DB → run the engine → persist → return replies.
 * State lives in the database, so this is safe on stateless serverless functions.
 */
export async function processIncoming(msg: IncomingMessage): Promise<OutboundMessage[]> {
  const store = getStore();
  const { tenant, channel, chatId } = msg;
  const [menu, stored] = await Promise.all([store.getMenu(tenant.id), store.getConversation(tenant.id, channel, chatId)]);

  if (isDuplicate(msg.updateId, stored?.lastUpdateId)) return [];

  const result = await handleInput(
    stored?.state ?? initialState(),
    msg.input,
    { settings: tenant.settings, menu, channel, chatId, now: new Date() },
    {
      placeOrder: (order) => store.createOrder({ ...order, tenantId: tenant.id }),
      findLatestOrder: () => store.latestOrderForChat(tenant.id, channel, chatId),
    },
  );

  await store.saveConversation(tenant.id, channel, chatId, {
    state: result.state,
    lastUpdateId: msg.updateId ?? stored?.lastUpdateId ?? null,
  });

  if (result.placedOrder) await onOrderPlaced(tenant, result.placedOrder);
  return result.replies;
}

async function onOrderPlaced(tenant: Tenant, order: Order): Promise<void> {
  await Promise.all([broadcastOrdersChanged(tenant.id), appendOrderToSheet(tenant, order)]);
}
