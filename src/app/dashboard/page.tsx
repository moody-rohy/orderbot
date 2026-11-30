import { LiveOrders } from "@/components/dashboard/live-orders";
import { computeStats } from "@/core/stats";
import { myStartOfDay } from "@/core/time";
import { requireTenant } from "@/server/auth";
import { env, isSupabaseMode } from "@/server/env";
import { getStore } from "@/server/store";

export const metadata = { title: "Orders — OrderBot" };

export default async function OrdersPage() {
  const tenant = await requireTenant();
  const now = new Date();
  const week = await getStore().listOrders(tenant.id, { since: myStartOfDay(now, 6) });
  const { ordersToday, revenueTodayCents, openOrders } = computeStats(week, now);
  const e = env();
  const realtime =
    isSupabaseMode() && e.NEXT_PUBLIC_SUPABASE_ANON_KEY
      ? { url: e.NEXT_PUBLIC_SUPABASE_URL!, anonKey: e.NEXT_PUBLIC_SUPABASE_ANON_KEY }
      : null;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Orders</h1>
      <LiveOrders
        initialOrders={week.slice(0, 100)}
        initialStats={{ ordersToday, revenueTodayCents, openOrders }}
        tenantId={tenant.id}
        realtime={realtime}
      />
    </div>
  );
}
