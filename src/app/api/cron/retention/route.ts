import { NextResponse } from "next/server";
import { safeEqual } from "@/server/crypto-utils";
import { runRetention } from "@/server/retention";

export const dynamic = "force-dynamic";

/**
 * Daily PDPA retention job (Vercel cron). Vercel sends `Authorization: Bearer $CRON_SECRET`;
 * without CRON_SECRET set the route is closed.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await runRetention());
}
