import { LiveOrders } from "@/components/dashboard/live-orders";
import { computeStats } from "@/core/stats";
import { myStartOfDay } from "@/core/time";
import { requireTenant } from "@/server/auth";
import { supabaseConfig } from "@/server/env";
import { getStore } from "@/server/store";

export const metadata = { title: "Orders — OrderBot" };

export default async function OrdersPage() {
  const tenant = await requireTenant();
  const now = new Date();
  const week = await getStore().listOrders(tenant.id, { since: myStartOfDay(now, 6) });
  const { ordersToday, revenueTodayCents, openOrders } = computeStats(week, now);
  const supabase = supabaseConfig();
  const realtime = supabase?.publicKey ? { url: supabase.url, anonKey: supabase.publicKey } : null;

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
