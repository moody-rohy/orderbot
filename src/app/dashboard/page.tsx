import { LiveOrders } from "@/components/dashboard/live-orders";
import { PauseOrders } from "@/components/dashboard/pause-orders";
import { computeStats } from "@/core/stats";
import { formatMYDateTime, myStartOfDay, orderingStatus } from "@/core/time";
import { can } from "@/core/permissions";
import { requireSession } from "@/server/auth";
import { getDashStrings } from "@/server/dash-lang";
import { supabaseConfig } from "@/server/env";
import { getStore } from "@/server/store";

export const metadata = { title: "Orders — OrderBot" };

export default async function OrdersPage() {
  const { tenant, role } = await requireSession("orders");
  const now = new Date();
  const week = await getStore().listOrders(tenant.id, { since: myStartOfDay(now, 6) });
  const { ordersToday, revenueTodayCents, openOrders } = computeStats(week, now);
  const supabase = supabaseConfig();
  const realtime = supabase?.publicKey ? { url: supabase.url, anonKey: supabase.publicKey } : null;

  const ordering = orderingStatus(tenant.settings, now);
  const t = await getDashStrings();
  const nextOpenText = !ordering.open && ordering.reason === "closed" && ordering.nextOpen ? formatMYDateTime(ordering.nextOpen) : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="display text-4xl text-pandan-deep">{t.ordersTitle}</h1>
        {can(role, "pause") && <PauseOrders status={ordering} nextOpenText={nextOpenText} t={t} />}
      </div>
      <LiveOrders
        initialOrders={week.slice(0, 100)}
        initialStats={{ ordersToday, revenueTodayCents: can(role, "stats") ? revenueTodayCents : null, openOrders }}
        canExport={can(role, "export")}
        tenantId={tenant.id}
        realtime={realtime}
      />
    </div>
  );
}
