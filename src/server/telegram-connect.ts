import type { Tenant } from "@/core/domain";
import { setTelegramWebhook } from "./channels/telegram";

export interface ConnectResult {
  ok: boolean;
  message: string;
}

/** Registers this deployment as the bot's webhook. Telegram only accepts public https URLs. */
export async function connectTelegram(tenant: Tenant, baseUrl: string): Promise<ConnectResult> {
  if (!tenant.telegramBotToken) return { ok: false, message: "Paste a Telegram bot token first." };
  if (!baseUrl.startsWith("https://") || /localhost|127\.0\.0\.1/.test(baseUrl)) {
    return { ok: false, message: "Telegram can only connect to a deployed https:// site (not localhost)." };
  }
  try {
    const res = await setTelegramWebhook(
      tenant.telegramBotToken,
      `${baseUrl}/api/webhook/telegram/${tenant.id}`,
      tenant.telegramWebhookSecret,
    );
    return res.ok
      ? { ok: true, message: "Telegram connected ✔ Send /start to your bot." }
      : { ok: false, message: `Telegram refused: ${res.description ?? "unknown error"} (check the token).` };
  } catch {
    return { ok: false, message: "Couldn't reach Telegram. Try again in a minute." };
  }
}
