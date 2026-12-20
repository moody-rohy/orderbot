import { planAllowsChannel, shopAccess } from "@/core/plans";
import { createHash } from "node:crypto";
import { LANGUAGES, type Channel, type Order, type Tenant } from "@/core/domain";
import { handleInput } from "@/core/engine/engine";
import { t } from "@/core/engine/i18n";
import { initialState, type EngineDeps, type Inbound, type OutboundMessage } from "@/core/engine/types";
import { alertAdmin } from "./alerts";
import { ownerCancelAlert } from "@/core/owner";
import { notifyOwners } from "./owner-alerts";
import { ownerRatingAlert, STOCK_MESSAGES, stockAlerts } from "@/core/owner";
import { attachPaymentProof } from "./payments";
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

const isNumeric = (id: string) => /^\d+$/.test(id);

/**
 * Telegram ids increase, so anything at or below the last one is a retry.
 * `exact` skips that ordering check: used after a save conflict, where an older id
 * can be a genuine tap that raced a newer one rather than a stale retry.
 */
function isDuplicate(updateId: string | undefined, last: string | null | undefined, exact = false): boolean {
  if (!updateId || !last) return false;
  if (!exact && isNumeric(updateId) && isNumeric(last)) return BigInt(updateId) <= BigInt(last);
  return updateId === last;
}

/** Keeps lastUpdateId from moving backwards when an older tap is saved after a newer one. */
function laterUpdateId(updateId: string | undefined, last: string | null | undefined): string | null {
  if (!updateId) return last ?? null;
  if (last && isNumeric(updateId) && isNumeric(last) && BigInt(last) > BigInt(updateId)) return last;
  return updateId;
}

/**
 * One key per conversation version: every request that read the same version
 * (racing taps, webhook retries with a new message id) places the same order.
 */
export function orderIdempotencyKey(tenantId: string, channel: Channel, chatId: string, version: number): string {
  return createHash("sha256").update(`${tenantId}|${channel}|${chatId}|${version}`).digest("base64url");
}

/** Load attempts before giving up on a busy conversation. */
const MAX_ATTEMPTS = 2;

/**
 * The single entry point every channel adapter uses:
 * load conversation state from the DB → run the engine → compare-and-swap save → return replies.
 * State lives in the database, so this is safe on stateless serverless functions. If another
 * request saved the same chat in between, the input is re-run once on the fresh state.
 */
/** Suspended shop or expired trial: one message in the customer's language (all three if unknown). Data is kept. */
async function unavailableMessage(tenantId: string, channel: Channel, chatId: string): Promise<OutboundMessage> {
  const lang = (await getStore().getConversation(tenantId, channel, chatId))?.state.lang;
  return { text: lang ? t(lang).shopUnavailable : LANGUAGES.map((l) => t(l).shopUnavailable).join("\n\n") };
}

export async function processIncoming(msg: IncomingMessage): Promise<OutboundMessage[]> {
  const store = getStore();
  const { tenant, channel, chatId } = msg;

  // Plan checks come first: a blocked shop never touches the conversation or places orders.
  if (!planAllowsChannel(tenant.plan, channel)) return [];
  if (!shopAccess(tenant, new Date()).ok) return [await unavailableMessage(tenant.id, channel, chatId)];

  const run = async (attempt: number) => {
    const [menu, stored] = await Promise.all([store.getMenu(tenant.id), store.getConversation(tenant.id, channel, chatId)]);
    const version = stored?.version ?? 0;
    const deps: EngineDeps = {
      placeOrder: (order) =>
        store
          .createOrder({
            ...order,
            tenantId: tenant.id,
            idempotencyKey: orderIdempotencyKey(tenant.id, channel, chatId, version),
          })
          .catch(async (err) => {
            await alertAdmin("order_failed", { tenant, error: err, message: `${channel} order` });
            throw err;
          }),
      findLatestOrder: () => store.latestOrderForChat(tenant.id, channel, chatId),
      cancelOrder: async (orderId) => {
        const windowMs = tenant.settings.cancelWindowMinutes * 60_000;
        const cancelled = await store.cancelNewOrder(tenant.id, orderId, { channel, chatId }, new Date(Date.now() - windowMs));
        if (!cancelled) return "tooLate";
        await Promise.all([broadcastOrdersChanged(tenant.id), notifyOwners(tenant, cancelled, ownerCancelAlert(cancelled))]);
        return "ok";
      },
      attachPaymentProof: (orderId, ref) => attachPaymentProof(tenant, channel, chatId, orderId, ref),
      rateOrder: async (orderId, rating) => {
        const rated = await store.rateOrder(tenant.id, orderId, { channel, chatId }, rating);
        if (!rated) return false;
        // Low ratings reach the owner while they can still make it right.
        if (rating <= 3) await notifyOwners(tenant, rated, { text: ownerRatingAlert(rated) });
        await broadcastOrdersChanged(tenant.id);
        return true;
      },
      // Open orders from the last day: older ones still open were forgotten, not cooking.
      loyaltyBought: async (phone, itemId) =>
        (await store.listOrders(tenant.id, { since: new Date(Date.now() - 365 * 24 * 60 * 60_000) }))
          .filter((o) => o.customerPhone === phone && o.status !== "cancelled")
          .reduce((n, o) => n + o.lines.filter((l) => l.itemId === itemId).reduce((q, l) => q + l.qty, 0), 0),
      openOrderCount: async () =>
        (await store.listOrders(tenant.id, { since: new Date(Date.now() - 24 * 60 * 60_000) })).filter(
          (o) => o.status === "new" || o.status === "preparing",
        ).length,
    };
    const ctx = { settings: tenant.settings, menu, channel, chatId, now: new Date() };
    return { stored, version, deps, ctx, duplicate: isDuplicate(msg.updateId, stored?.lastUpdateId, attempt > 0) };
  };

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const { stored, version, deps, ctx, duplicate } = await run(attempt);
    if (duplicate) return [];

    const result = await handleInput(stored?.state ?? initialState(), msg.input, ctx, deps);
    const saved = await store.saveConversation(
      tenant.id,
      channel,
      chatId,
      { state: result.state, lastUpdateId: laterUpdateId(msg.updateId, stored?.lastUpdateId) },
      version,
    );
    if (saved) {
      // Only the attempt that committed fires side effects, so they happen once.
      if (result.placedOrder) await onOrderPlaced(tenant, result.placedOrder);
      return result.replies;
    }
  }

  // Still racing: show the main menu from the latest state, without saving anything.
  console.warn(`[conversation] ${tenant.slug}/${channel}/${chatId}: save conflict persisted, replying with the menu`);
  const { stored, deps, ctx } = await run(MAX_ATTEMPTS);
  const fallback = await handleInput(stored?.state ?? initialState(), { kind: "button", payload: "home" }, ctx, deps);
  return fallback.replies;
}

async function onOrderPlaced(tenant: Tenant, order: Order): Promise<void> {
  // Before the broadcast, so the board and the next customer see the new counts.
  await getStore()
    .takeStock(tenant.id, order.lines.map((l) => ({ itemId: l.itemId, qty: l.qty })))
    .catch((err) => console.error(`[stock] ${tenant.slug}: couldn't update stock for order ${order.orderNumber}`, err));
  // Heads-up to the owner chats when this order left an item low or sold out.
  if (order.lines.length) {
    const { items } = await getStore().getMenu(tenant.id);
    for (const a of stockAlerts(order, items)) await notifyOwners(tenant, order, { text: STOCK_MESSAGES.low(a.name, a.left) });
  }
  await Promise.all([broadcastOrdersChanged(tenant.id), appendOrderToSheet(tenant, order), notifyOwners(tenant, order)]);
}
