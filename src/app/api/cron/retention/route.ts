import { NextResponse } from "next/server";
import { alertAdmin } from "@/server/alerts";
import { safeEqual } from "@/server/crypto-utils";
import { runRetention } from "@/server/retention";

export const dynamic = "force-dynamic";

/**
 * Daily PDPA retention job (Vercel cron). Vercel sends `Authorization: Bearer $CRON_SECRET`;
 * without CRON_SECRET set the route is closed. A failure alerts the operator and returns 500,
 * so it also shows as failed in Vercel's cron log; the next night's run retries.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await runRetention());
  } catch (err) {
    console.error("[cron] retention failed", err);
    await alertAdmin("cron_failed", { error: err, message: "Retention" });
    return NextResponse.json({ error: "Retention failed" }, { status: 500 });
  }
}
