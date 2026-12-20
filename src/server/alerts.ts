import type { Tenant } from "@/core/domain";
import { TELEGRAM_API, TelegramApiError } from "./channels/telegram";
import { WhatsappApiError } from "./channels/whatsapp";
import { reportError } from "./error-report";
import { getStore } from "./store";

/** What went wrong. Each kind is rate-limited separately per shop. */
export type AlertEvent = "webhook_error" | "token_revoked" | "send_failed" | "sheets_failed" | "order_failed" | "cron_failed";

export const ALERT_LABELS: Record<AlertEvent, string> = {
  webhook_error: "Webhook error",
  token_revoked: "Bot token rejected (revoked?)",
  send_failed: "Could not send a message",
  sheets_failed: "Google Sheets sync failed",
  order_failed: "Order could not be saved",
  cron_failed: "Nightly job failed",
};

/** At most one Telegram ping per shop per event kind in this window. Every occurrence is still counted. */
export const ALERT_WINDOW_MS = 30 * 60 * 1000;
const DETAILS_MAX = 1000;

/** Read on each call (not via the cached env()) so it can be switched on without a cold start, and in tests. */
function alertConfig(): { token: string; chatId: string } | null {
  const token = process.env.ADMIN_ALERT_BOT_TOKEN?.trim();
  const chatId = process.env.ADMIN_ALERT_CHAT_ID?.trim();
  return token && chatId ? { token, chatId } : null;
}

/** Errors already reported closer to their cause, so outer catch blocks don't report them twice. */
const reported = new WeakSet<object>();

export function wasAlerted(err: unknown): boolean {
  return typeof err === "object" && err !== null && reported.has(err);
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Tells the operator (Moody) about a failure: recorded for /admin, and sent to ADMIN_ALERT_CHAT_ID
 * through ADMIN_ALERT_BOT_TOKEN when both are set. Never throws.
 */
export async function alertAdmin(
  event: AlertEvent,
  details: { tenant?: Pick<Tenant, "id" | "slug">; error?: unknown; message?: string },
): Promise<void> {
  if (details.error && typeof details.error === "object") reported.add(details.error);
  const text = [details.message, details.error !== undefined ? describe(details.error) : undefined]
    .filter(Boolean)
    .join(": ")
    .slice(0, DETAILS_MAX);
  try {
    const send = await getStore().recordAdminAlert(
      { scope: details.tenant?.id ?? "global", event, tenantSlug: details.tenant?.slug ?? "", details: text },
      ALERT_WINDOW_MS,
    );
    const config = alertConfig();
    if (!send || !config) return;
    const body = [`⚠️ OrderBot: ${ALERT_LABELS[event]}`, details.tenant ? `Shop: ${details.tenant.slug}` : null, text]
      .filter(Boolean)
      .join("\n");
    // Plain text (no parse_mode): error messages may contain < or * that would break formatting.
    const res = await fetch(`${TELEGRAM_API}/bot${config.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: config.chatId, text: body, disable_web_page_preview: true }),
    });
    if (!res.ok) console.error(`[alerts] Telegram refused the alert: ${res.status}`);
  } catch (err) {
    console.error("[alerts] could not record or send an alert", err);
  }
}

/**
 * Which alert a failed send to a customer or owner deserves. 401 means the shop's token was revoked;
 * 403 means that one person blocked the bot, which is normal and not an alert.
 */
export function sendFailureEvent(err: unknown): AlertEvent | null {
  const status = err instanceof TelegramApiError || err instanceof WhatsappApiError ? err.status : undefined;
  if (status === undefined) return "webhook_error";
  if (status === 403) return null;
  if (status === 401) return "token_revoked";
  return "send_failed";
}

/** For webhook catch blocks: reports the error once, with the right kind. */
export async function alertForError(tenant: Pick<Tenant, "id" | "slug">, err: unknown, message: string): Promise<void> {
  // Caught errors never reach onRequestError, so they are reported here.
  await reportError(err, { shop: tenant.slug, message });
  if (wasAlerted(err)) return;
  const event = sendFailureEvent(err);
  if (event) await alertAdmin(event, { tenant, error: err, message });
}
