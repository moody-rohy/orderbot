import "server-only";
import type { Tenant } from "@/core/domain";
import { getBotUsername } from "./channels/telegram";

/** getMe results, cached per token for 10 minutes so /admin doesn't call Telegram on every load. */
const TTL_MS = 10 * 60_000;
const cache = new Map<string, { ok: boolean; at: number }>();

async function telegramTokenWorks(token: string): Promise<boolean> {
  const hit = cache.get(token);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.ok;
  const ok = (await getBotUsername(token)) !== null;
  cache.set(token, { ok, at: Date.now() });
  return ok;
}

/**
 * True when the shop can receive orders on a chat channel: a Telegram token that getMe accepts,
 * or WhatsApp credentials (not checked live: Meta has no cheap equivalent of getMe).
 */
export async function botConnected(tenant: Tenant): Promise<boolean> {
  if (tenant.telegramBotToken && (await telegramTokenWorks(tenant.telegramBotToken))) return true;
  return Boolean(tenant.whatsappPhoneNumberId && tenant.whatsappAccessToken);
}
