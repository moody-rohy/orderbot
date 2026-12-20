import { alertForError } from "./alerts";
import { randomBytes } from "node:crypto";
import type { Order, Tenant } from "@/core/domain";
import type { Inbound, OutboundMessage } from "@/core/engine/types";
import {
  OWNER_MESSAGES,
  OWNER_PAYLOAD_PREFIX,
  ownerOrderAlert,
  ownerStatusChanged,
  ownerStatusRefused,
  parseOwnerCommand,
  parseOwnerPayload,
  matchItems,
  parseStockCommand,
  STOCK_MESSAGES,
} from "@/core/owner";
import { sendTelegramMessages, TelegramApiError } from "./channels/telegram";
import { withLoginThrottle } from "./login-guard";
import { changeOrderStatus, InvalidTransitionError } from "./orders";
import { getStore } from "./store";

/*
 * New-order alerts to the owner's own Telegram chat (IMPROVEMENTS 2.1).
 * Owner traffic is handled before the customer conversation, so owner chats never order.
 */

export const OWNER_CODE_TTL_MS = 10 * 60_000;
/** 32 symbols without look-alikes (no 0/O, 1/I); 256 is a multiple of 32, so bytes map without bias. */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newOwnerLinkCode(): string {
  return Array.from(randomBytes(6), (b) => CODE_ALPHABET[b % 32]).join("");
}

/** Shown once in Settings; replaces any earlier code for the business. */
export async function createOwnerLinkCode(tenant: Tenant, now = new Date()): Promise<{ code: string; expiresAt: Date }> {
  const code = newOwnerLinkCode();
  const expiresAt = new Date(now.getTime() + OWNER_CODE_TTL_MS);
  await getStore().createOwnerLinkCode(tenant.id, code, expiresAt);
  return { code, expiresAt };
}

async function isOwnerChat(tenantId: string, chatId: string): Promise<boolean> {
  return (await getStore().listOwnerChats(tenantId)).some((c) => c.chatId === chatId);
}

export interface OwnerUpdate {
  chatId: string;
  input: Inbound;
  senderName?: string;
}

/**
 * Handles `/owner …` commands, owner status buttons and anything sent from an owner chat.
 * Returns the replies, or null when the update belongs to the customer flow.
 */
export async function handleOwnerUpdate(tenant: Tenant, update: OwnerUpdate, now = () => new Date()): Promise<OutboundMessage[] | null> {
  const store = getStore();
  const { chatId, input } = update;

  if (input.kind === "text") {
    const command = parseOwnerCommand(input.text);
    if (command?.kind === "link") {
      // Wrong codes count against the business like failed logins: 5 tries, then a lockout.
      const result = await withLoginThrottle(
        store,
        `owner-link:${tenant.id}`,
        null,
        OWNER_MESSAGES.badCode,
        async () => ((await store.consumeOwnerLinkCode(tenant.id, command.code, now())) ? true : null),
        now,
      );
      // Either "wrong or expired" or "Too many attempts, try again in N minutes."
      if (!result.ok) return [{ text: result.error }];
      await store.addOwnerChat(tenant.id, chatId, (update.senderName ?? "").replace(/[*_`[\]<>]/g, "").slice(0, 60));
      return [{ text: OWNER_MESSAGES.linked(tenant.settings.businessName) }];
    }
    if (command?.kind === "off") {
      if (!(await isOwnerChat(tenant.id, chatId))) return [{ text: OWNER_MESSAGES.notLinked }];
      await store.removeOwnerChat(tenant.id, chatId);
      return [{ text: OWNER_MESSAGES.unlinked }];
    }
    if (command?.kind === "help") {
      return [{ text: (await isOwnerChat(tenant.id, chatId)) ? OWNER_MESSAGES.ownerChatHelp : OWNER_MESSAGES.help }];
    }
  }

  // Menu commands from a linked owner chat: /soldout, /available, /stock.
  if (input.kind === "text" && /^\/(soldout|habis|available|ada|stock|stok)\b/i.test(input.text.trim()) && (await isOwnerChat(tenant.id, chatId))) {
    return [{ text: await runStockCommand(tenant, input.text) }];
  }

  if (input.kind === "button" && input.payload.startsWith(OWNER_PAYLOAD_PREFIX)) {
    // Owner buttons only work from this business's linked owner chats.
    if (!(await isOwnerChat(tenant.id, chatId))) return [{ text: OWNER_MESSAGES.notAllowed }];
    const action = parseOwnerPayload(input.payload);
    const order = action && (await store.getOrder(tenant.id, action.orderId));
    if (!action || !order) return [{ text: OWNER_MESSAGES.orderNotFound }];
    try {
      const result = await changeOrderStatus(tenant, order.id, action.status);
      return [ownerStatusChanged(result.order, result.notified)];
    } catch (err) {
      if (err instanceof InvalidTransitionError) return [ownerStatusRefused(order)];
      throw err;
    }
  }

  if (await isOwnerChat(tenant.id, chatId)) return [{ text: OWNER_MESSAGES.ownerChatHelp }];
  return null;
}

/**
 * Sends the new-order alert to every linked owner chat. Never throws: ordering must not fail
 * because an alert couldn't be sent. A chat that blocked the bot (403) is unlinked.
 */
export async function notifyOwners(tenant: Tenant, order: Order, message: OutboundMessage = ownerOrderAlert(order)): Promise<void> {
  if (!tenant.telegramBotToken) return;
  const store = getStore();
  const chats = await store.listOwnerChats(tenant.id).catch((err) => {
    console.error(`[owner-alerts] could not list owner chats for ${tenant.slug}`, err);
    return [];
  });
  await Promise.all(
    chats.map(async (chat) => {
      try {
        await sendTelegramMessages(tenant.telegramBotToken!, chat.chatId, [message]);
      } catch (err) {
        if (err instanceof TelegramApiError && err.status === 403) {
          console.warn(`[owner-alerts] owner chat ${chat.chatId} of ${tenant.slug} blocked the bot; unlinking it`);
          await store.removeOwnerChat(tenant.id, chat.chatId).catch(() => {});
          return;
        }
        console.error(`[owner-alerts] alert for order ${order.orderNumber} to ${tenant.slug} failed`, err);
        await alertForError(tenant, err, `Owner alert for order #${order.orderNumber}`);
      }
    }),
  );
}

async function runStockCommand(tenant: Tenant, text: string): Promise<string> {
  const command = parseStockCommand(text);
  if (!command) return STOCK_MESSAGES.usage;
  const store = getStore();
  const { items } = await store.getMenu(tenant.id);
  const found = matchItems(items, command.query);
  if (found.length === 0) return STOCK_MESSAGES.notFound(command.query);
  if (found.length > 1) return STOCK_MESSAGES.ambiguous(found.map((i) => i.nameEn));
  const item = found[0];
  const base = {
    id: item.id,
    categoryId: item.categoryId,
    nameEn: item.nameEn,
    nameMs: item.nameMs,
    nameZh: item.nameZh ?? null,
    priceCents: item.priceCents,
    hidden: item.hidden,
    sortOrder: item.sortOrder,
  };
  if (command.kind === "stock") {
    await store.saveMenuItem(tenant.id, { ...base, soldOut: command.count === 0, stock: command.count });
    return STOCK_MESSAGES.stock(item.nameEn, command.count);
  }
  const soldOut = command.kind === "soldout";
  // Back on sale with a counted stock of 0 would sell out again at once, so the count is cleared.
  await store.saveMenuItem(tenant.id, { ...base, soldOut, ...(!soldOut && item.stock === 0 ? { stock: null } : {}) });
  return soldOut ? STOCK_MESSAGES.soldOut(item.nameEn) : STOCK_MESSAGES.available(item.nameEn);
}
