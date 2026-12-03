import { z } from "zod";
import type { Inbound, OutboundMessage } from "@/core/engine/types";

const API = "https://api.telegram.org";

export const telegramUpdateSchema = z.object({
  update_id: z.number(),
  message: z
    .object({
      chat: z.object({ id: z.number() }),
      text: z.string().optional(),
      from: z.object({ id: z.number(), first_name: z.string().optional() }).optional(),
    })
    .optional(),
  callback_query: z
    .object({
      id: z.string(),
      data: z.string().optional(),
      message: z.object({ chat: z.object({ id: z.number() }) }).optional(),
      from: z.object({ id: z.number(), first_name: z.string().optional() }),
    })
    .optional(),
});
export type TelegramUpdate = z.infer<typeof telegramUpdateSchema>;

export interface ParsedTelegramUpdate {
  updateId: string;
  chatId: string;
  input: Inbound;
  callbackQueryId?: string;
  /** Sender's Telegram first name, if given (used to label owner chats). */
  senderName?: string;
}

/** Maps a Telegram update to an engine input. Returns null for updates we ignore (stickers, edits…). */
export function parseTelegramUpdate(update: TelegramUpdate): ParsedTelegramUpdate | null {
  const updateId = String(update.update_id);
  if (update.callback_query?.data) {
    const cq = update.callback_query;
    return {
      updateId,
      chatId: String(cq.message?.chat.id ?? cq.from.id),
      input: { kind: "button", payload: cq.data! },
      callbackQueryId: cq.id,
      senderName: cq.from.first_name,
    };
  }
  if (update.message) {
    return {
      updateId,
      chatId: String(update.message.chat.id),
      senderName: update.message.from?.first_name,
      // Non-text messages (photos, stickers) fall through to the friendly fallback.
      input: { kind: "text", text: update.message.text ?? "?" },
    };
  }
  return null;
}

/** Engine text uses *bold*; Telegram gets HTML so user-typed characters can't break formatting. */
export function toTelegramHtml(text: string): string {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return escaped.replace(/\*([^*\n]+)\*/g, "<b>$1</b>");
}

export function toTelegramPayload(chatId: string, message: OutboundMessage) {
  return {
    chat_id: chatId,
    text: toTelegramHtml(message.text),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...(message.buttons?.length
      ? {
          reply_markup: {
            inline_keyboard: message.buttons.map((row) =>
              row.map((b) => ({ text: b.label, callback_data: b.payload.slice(0, 64) })),
            ),
          },
        }
      : {}),
  };
}

export class TelegramApiError extends Error {
  constructor(
    readonly method: string,
    readonly status: number,
    body: string,
  ) {
    super(`Telegram ${method} failed: ${status} ${body}`);
  }
}

async function call(token: string, method: string, body: unknown): Promise<void> {
  const res = await fetch(`${API}/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new TelegramApiError(method, res.status, await res.text());
  }
}

export async function sendTelegramMessages(token: string, chatId: string, messages: OutboundMessage[]) {
  for (const message of messages) {
    await call(token, "sendMessage", toTelegramPayload(chatId, message));
  }
}

export async function answerCallbackQuery(token: string, callbackQueryId: string) {
  await call(token, "answerCallbackQuery", { callback_query_id: callbackQueryId }).catch(() => {});
}

export async function setTelegramWebhook(token: string, url: string, secretToken: string) {
  const res = await fetch(`${API}/bot${token}/setWebhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      url,
      secret_token: secretToken,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: true,
    }),
  });
  return (await res.json()) as { ok: boolean; description?: string };
}
