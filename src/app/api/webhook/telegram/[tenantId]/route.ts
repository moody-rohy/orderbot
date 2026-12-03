import { alertForError } from "@/server/alerts";
import { answerCallbackQuery, parseTelegramUpdate, sendTelegramMessages, telegramUpdateSchema } from "@/server/channels/telegram";
import { processIncoming } from "@/server/conversation";
import { safeEqual } from "@/server/crypto-utils";
import { handleOwnerUpdate } from "@/server/owner-alerts";
import { getStore } from "@/server/store";

/**
 * Telegram webhook, one URL per business: /api/webhook/telegram/<tenantId>.
 * Telegram signs each call with the secret we registered (X-Telegram-Bot-Api-Secret-Token).
 */
export async function POST(request: Request, ctx: RouteContext<"/api/webhook/telegram/[tenantId]">) {
  const { tenantId } = await ctx.params;
  const tenant = await getStore().getTenant(tenantId);
  if (!tenant) return new Response("Unknown business", { status: 404 });

  if (!safeEqual(request.headers.get("x-telegram-bot-api-secret-token"), tenant.telegramWebhookSecret)) {
    return new Response("Unauthorized", { status: 401 });
  }
  if (!tenant.telegramBotToken) {
    console.warn(`[telegram] update for ${tenant.slug} but no bot token is configured`);
    return new Response("ok");
  }

  const body = telegramUpdateSchema.safeParse(await request.json().catch(() => null));
  const update = body.success ? parseTelegramUpdate(body.data) : null;
  if (!update) return new Response("ok"); // ignore stickers, edits, channel posts…

  try {
    if (update.callbackQueryId) await answerCallbackQuery(tenant.telegramBotToken, update.callbackQueryId);
    // Owner commands, owner buttons and owner chats never reach the customer conversation.
    const ownerReplies = await handleOwnerUpdate(tenant, update);
    if (ownerReplies) {
      await sendTelegramMessages(tenant.telegramBotToken, update.chatId, ownerReplies);
      return new Response("ok");
    }
    const replies = await processIncoming({
      tenant,
      channel: "telegram",
      chatId: update.chatId,
      input: update.input,
      updateId: update.updateId,
    });
    await sendTelegramMessages(tenant.telegramBotToken, update.chatId, replies);
  } catch (err) {
    // Still 200: the update id is recorded, and a retry storm wouldn't help the customer.
    console.error(`[telegram] failed to handle update ${update.updateId} for ${tenant.slug}`, err);
    await alertForError(tenant, err, `Telegram update ${update.updateId}`);
  }
  return new Response("ok");
}
