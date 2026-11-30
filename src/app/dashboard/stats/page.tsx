import { Download } from "lucide-react";
import { RevenueChart } from "@/components/dashboard/bar-chart";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatRM } from "@/core/money";
import { computeStats } from "@/core/stats";
import { myStartOfDay } from "@/core/time";
import { requireTenant } from "@/server/auth";
import { getStore } from "@/server/store";

export const metadata = { title: "Stats — OrderBot" };

export default async function StatsPage() {
  const tenant = await requireTenant();
  const now = new Date();
  const orders = await getStore().listOrders(tenant.id, { since: myStartOfDay(now, 6) });
  const stats = computeStats(orders, now);
  const weekRevenue = stats.last7Days.reduce((s, d) => s + d.revenueCents, 0);
  const weekOrders = stats.last7Days.reduce((s, d) => s + d.orders, 0);

  const cards = [
    { label: "Orders today", value: String(stats.ordersToday) },
    { label: "Revenue today", value: formatRM(stats.revenueTodayCents) },
    { label: "Orders (7 days)", value: String(weekOrders) },
    { label: "Avg. order (7 days)", value: formatRM(weekOrders ? Math.round(weekRevenue / weekOrders) : 0) },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Stats</h1>
        <Button asChild variant="outline" size="sm">
          <a href="/api/orders/export">
            <Download /> Export all orders (CSV)
          </a>
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <Card key={c.label} className="py-4">
            <CardContent>
              <p className="text-sm text-muted-foreground">{c.label}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums">{c.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Revenue, last 7 days</CardTitle>
            <CardDescription>Malaysia time · cancelled orders excluded · {formatRM(weekRevenue)} total</CardDescription>
          </CardHeader>
          <CardContent>
            <RevenueChart data={stats.last7Days} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Top 5 items</CardTitle>
            <CardDescription>By quantity sold, last 7 days</CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="space-y-3">
              {stats.topItems.map((item, i) => (
                <li key={item.name} className="flex items-center gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold">
                    {i + 1}
                  </span>
                  <span className="flex-1 truncate">{item.name}</span>
                  <span className="text-right text-sm tabular-nums">
                    <span className="font-semibold">{item.qty}</span> sold
                    <span className="block text-xs text-muted-foreground">{formatRM(item.revenueCents)}</span>
                  </span>
                </li>
              ))}
              {stats.topItems.length === 0 && <p className="text-sm text-muted-foreground">No sales yet.</p>}
            </ol>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
