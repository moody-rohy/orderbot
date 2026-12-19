import { NextResponse } from "next/server";
import { ownerDailySummary } from "@/core/owner";
import { myDayKey, myStartOfDay } from "@/core/time";
import { alertAdmin } from "@/server/alerts";
import { sendTelegramMessages, TelegramApiError } from "@/server/channels/telegram";
import { safeEqual } from "@/server/crypto-utils";
import { getStore } from "@/server/store";

export const dynamic = "force-dynamic";

/**
 * Nightly end-of-day summary (Vercel cron, 22:30 Malaysia time). For each shop with a bot, linked
 * owner chats and the setting on, sends today's orders, revenue and top items. Skips days with no
 * orders. Same CRON_SECRET check as the retention job.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const store = getStore();
  const now = new Date();
  let sent = 0;
  let failed = 0;
  for (const tenant of await store.listTenants()) {
    if (!tenant.telegramBotToken || !tenant.settings.dailySummary) continue;
    try {
      const chats = await store.listOwnerChats(tenant.id);
      if (chats.length === 0) continue;
      const orders = await store.listOrders(tenant.id, { since: myStartOfDay(now) });
      const message = ownerDailySummary(orders, myDayKey(now), tenant.settings.businessName);
      if (!message) continue;
      for (const chat of chats) {
        try {
          await sendTelegramMessages(tenant.telegramBotToken, chat.chatId, [message]);
          sent++;
        } catch (err) {
          // A chat that blocked the bot is unlinked, as for order alerts.
          if (err instanceof TelegramApiError && err.status === 403) await store.removeOwnerChat(tenant.id, chat.chatId).catch(() => {});
          else throw err;
        }
      }
    } catch (err) {
      failed++;
      console.error(`[cron] daily summary for ${tenant.slug} failed`, err);
      await alertAdmin("cron_failed", { tenant, error: err, message: "Daily summary" });
    }
  }
  return NextResponse.json({ sent, failed });
}
