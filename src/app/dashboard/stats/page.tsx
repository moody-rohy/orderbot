import { Download } from "lucide-react";
import Link from "next/link";
import { RevenueChart } from "@/components/dashboard/bar-chart";
import { Heatmap } from "@/components/dashboard/heatmap";
import { Button } from "@/components/ui/button";
import { formatRM } from "@/core/money";
import { computeInsights, computeStats } from "@/core/stats";
import { myStartOfDay } from "@/core/time";
import { requireTenant } from "@/server/auth";
import { getDashStrings } from "@/server/dash-lang";
import { getStore } from "@/server/store";

export const metadata = { title: "Stats — OrderBot" };

export default async function StatsPage({ searchParams }: { searchParams: Promise<{ paid?: string }> }) {
  const t = await getDashStrings();
  const tenant = await requireTenant("stats");
  const now = new Date();
  const paidOnly = (await searchParams).paid === "1";
  // 30 days for the insights; the first 7 of them feed the headline stats.
  const month = await getStore().listOrders(tenant.id, { since: myStartOfDay(now, 29) });
  const week = month.filter((o) => o.createdAt >= myStartOfDay(now, 6).toISOString());
  // Paid only: orders the owner marked paid (shops using QR payment proof).
  const orders = paidOnly ? week.filter((o) => o.paymentStatus === "paid") : week;
  const stats = computeStats(orders, now);
  const insights = computeInsights(paidOnly ? month.filter((o) => o.paymentStatus === "paid") : month);
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const weekRevenue = stats.last7Days.reduce((s, d) => s + d.revenueCents, 0);
  const weekOrders = stats.last7Days.reduce((s, d) => s + d.orders, 0);

  const cards = [
    { label: t.tr("Orders today"), value: String(stats.ordersToday) },
    { label: t.tr("Revenue today"), value: formatRM(stats.revenueTodayCents) },
    { label: t.tr("Orders (7 days)"), value: String(weekOrders) },
    { label: t.tr("Avg. order (7 days)"), value: formatRM(weekOrders ? Math.round(weekRevenue / weekOrders) : 0) },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="display text-4xl text-pandan-deep">{t.tr("Stats")}</h1>
        <nav className="flex gap-1 rounded-full bg-white p-1 text-sm font-semibold" aria-label={t.tr("Which orders")} data-testid="stats-filter">
          <Link href="/dashboard/stats" className={`rounded-full px-3 py-1 ${paidOnly ? "text-ink/60" : "bg-pandan text-white"}`} aria-current={!paidOnly ? "page" : undefined}>
            {t.tr("All orders")}
          </Link>
          <Link href="/dashboard/stats?paid=1" className={`rounded-full px-3 py-1 ${paidOnly ? "bg-pandan text-white" : "text-ink/60"}`} aria-current={paidOnly ? "page" : undefined}>
            {t.tr("Paid only")}
          </Link>
        </nav>
        <Button asChild variant="outline" size="sm" className="ml-auto">
          <Link href="/dashboard/report">{t.tr("Monthly report")}</Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <a href="/api/orders/export">
            <Download /> Export all orders (CSV)
          </a>
        </Button>
      </div>

      <dl className="grid overflow-hidden rounded-2xl bg-ink text-white sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c, i) => (
          <div key={c.label} className="border-white/10 px-6 py-5 sm:border-l sm:first:border-l-0">
            <dt className="text-sm text-white/60">{c.label}</dt>
            <dd className={`display mt-1 text-4xl tabular-nums ${i === 1 ? "text-kunyit" : ""}`}>{c.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="rounded-2xl bg-white p-6">
          <h2 className="display text-2xl">{t.tr("Revenue, last 7 days")}</h2>
          <p className="text-sm text-ink/60">
            {formatRM(weekRevenue)} in total, Malaysia time, cancelled orders left out.
          </p>
          <div className="mt-4">
            <RevenueChart data={stats.last7Days} t={t} />
          </div>
        </section>

        {/* Styled like the menu board above a mamak counter. */}
        <section className="rounded-2xl border-[6px] border-[#5b3a1e] bg-pandan-deep p-6 text-white shadow-[inset_0_0_40px_rgba(0,0,0,0.25)]">
          <h2 className="display text-2xl text-kunyit">{t.tr("Top 5 this week")}</h2>
          <ol className="mt-5 space-y-4">
            {stats.topItems.map((item, i) => (
              <li key={item.name} className="flex items-baseline gap-3">
                <span className="display w-5 text-lg text-white/50">{i + 1}</span>
                <span className="flex-1 truncate text-lg font-semibold">{item.name}</span>
                <span className="text-right">
                  <span className="display text-xl text-kunyit tabular-nums">{item.qty}</span>
                  <span className="text-sm text-white/60"> {t.tr("sold")}</span>
                  <span className="block text-xs text-white/50 tabular-nums">{formatRM(item.revenueCents)}</span>
                </span>
              </li>
            ))}
            {stats.topItems.length === 0 && <p className="text-white/70">{t.tr("No sales yet this week.")}</p>}
          </ol>
        </section>
      </div>

      <section className="rounded-2xl bg-white p-6" data-testid="insights">
        <h2 className="display text-2xl">{t.tr("Last 30 days")}</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-4">
          {[
            { label: t.tr("Orders"), value: String(insights.orders) },
            { label: t.tr("Average order"), value: formatRM(insights.avgOrderCents) },
            { label: t.tr("Repeat customers"), value: pct(insights.repeatRate), hint: `${insights.customers} customers, 2+ orders` },
            { label: t.tr("Cancelled"), value: pct(insights.cancelledRate), hint: "of all orders placed" },
          ].map((f) => (
            <div key={f.label}>
              <dt className="text-sm text-ink/60">{f.label}</dt>
              <dd className="display text-3xl tabular-nums" data-testid={`insight-${f.label.toLowerCase().replace(" ", "-")}`}>
                {f.value}
              </dd>
              {f.hint && <p className="text-xs text-ink/50">{f.hint}</p>}
            </div>
          ))}
        </dl>
        <h3 className="mt-6 mb-2 font-semibold">{t.tr("Busy hours (orders by day and hour, Malaysia time)")}</h3>
        <Heatmap t={t} data={insights.heatmap} label={t.tr("Orders in the last 30 days by day of week and hour")} />
      </section>
    </div>
  );
}
