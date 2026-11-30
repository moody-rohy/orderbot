import type { NextRequest } from "next/server";
import { ORDER_STATUSES, type OrderStatus } from "@/core/domain";
import { computeStats } from "@/core/stats";
import { myStartOfDay } from "@/core/time";
import { currentTenant } from "@/server/auth";
import { getStore } from "@/server/store";

/** Live feed for the dashboard: recent orders + headline stats. Polled, and refetched on realtime pings. */
export async function GET(request: NextRequest) {
  const tenant = await currentTenant();
  if (!tenant) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const status = request.nextUrl.searchParams.get("status");
  const filter = ORDER_STATUSES.includes(status as OrderStatus) ? (status as OrderStatus) : undefined;

  const now = new Date();
  const week = await getStore().listOrders(tenant.id, { since: myStartOfDay(now, 6) });
  const orders = (filter ? week.filter((o) => o.status === filter) : week).slice(0, 100);
  const { ordersToday, revenueTodayCents, openOrders } = computeStats(week, now);

  return Response.json(
    { orders, stats: { ordersToday, revenueTodayCents, openOrders } },
    { headers: { "Cache-Control": "no-store" } },
  );
}
