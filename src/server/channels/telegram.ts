import { z } from "zod";
import type { Inbound, OutboundMessage } from "@/core/engine/types";

/**
 * Telegram's API. The e2e tests point TELEGRAM_API_URL at a local fake; production always
 * uses the real one, so a stray env var can't send bot tokens anywhere else.
 */
export const TELEGRAM_API =
  process.env.NODE_ENV !== "production" && process.env.TELEGRAM_API_URL ? process.env.TELEGRAM_API_URL : "https://api.telegram.org";
const API = TELEGRAM_API;

export const telegramUpdateSchema = z.object({
  update_id: z.number(),
  message: z
    .object({
      chat: z.object({ id: z.number() }),
      text: z.string().optional(),
      caption: z.string().optional(),
      photo: z.array(z.object({ file_id: z.string(), file_size: z.number().optional() })).optional(),
      document: z.object({ file_id: z.string(), mime_type: z.string().optional() }).optional(),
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
    const m = update.message;
    // Photos (or images sent "as file") become a photo input; the largest size Telegram offers is fetched later.
    const photoId = m.photo?.length
      ? m.photo[m.photo.length - 1].file_id
      : m.document?.mime_type?.startsWith("image/")
        ? m.document.file_id
        : undefined;
    if (photoId) {
      return { updateId, chatId: String(m.chat.id), senderName: m.from?.first_name, input: { kind: "photo", ref: `tg:${photoId}` } };
    }
    return {
      updateId,
      chatId: String(update.message.chat.id),
      senderName: update.message.from?.first_name,
      // Other non-text messages (stickers, voice) fall through to the friendly fallback.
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

/** Telegram fetches images itself, so only public https URLs can be sent as photos. */
export const isPublicImageUrl = (url: string | undefined): url is string => Boolean(url && url.toLowerCase().startsWith("https://"));

/** A photo with caption when the message has a public image and the caption fits (1024 chars). */
export function toTelegramCall(chatId: string, message: OutboundMessage): { method: string; body: Record<string, unknown> } {
  const payload = toTelegramPayload(chatId, message);
  if (isPublicImageUrl(message.imageUrl) && payload.text.length <= 1024) {
    // sendPhoto has a caption instead of text, and no link previews.
    const { text, disable_web_page_preview, ...rest } = payload;
    void disable_web_page_preview;
    return { method: "sendPhoto", body: { ...rest, photo: message.imageUrl, caption: text } };
  }
  return { method: "sendMessage", body: payload };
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
    const { method, body } = toTelegramCall(chatId, message);
    await call(token, method, body);
  }
}

export async function answerCallbackQuery(token: string, callbackQueryId: string) {
  await call(token, "answerCallbackQuery", { callback_query_id: callbackQueryId }).catch(() => {});
}

/** The bot's @username (without @), or null if Telegram can't be reached or rejects the token. */
export async function getBotUsername(token: string): Promise<string | null> {
  try {
    const res = await fetch(`${API}/bot${token}/getMe`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { result?: { username?: string } };
    const username = body.result?.username;
    return username && /^[A-Za-z0-9_]{5,64}$/.test(username) ? username : null;
  } catch {
    return null;
  }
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
