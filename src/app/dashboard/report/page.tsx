import Link from "next/link";
import { Heatmap } from "@/components/dashboard/heatmap";
import { PrintButton } from "@/components/dashboard/print-button";
import type { Channel } from "@/core/domain";
import { formatRM } from "@/core/money";
import { PLAN_LIMITS } from "@/core/plans";
import { computeMonthlyReport } from "@/core/stats";
import { addMonths, monthBounds, myMonthKey, parseMonthKey } from "@/core/time";
import { requireTenant } from "@/server/auth";
import { getDashStrings } from "@/server/dash-lang";
import { getStore } from "@/server/store";

export const metadata = { title: "Monthly report — OrderBot" };

const CHANNEL_LABELS: Record<Channel, string> = { telegram: "Telegram", whatsapp: "WhatsApp", web: "Web chat" };

const monthTitle = (month: string, locale: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC" });
const dayTitle = (day: string, locale: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "0%");

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const t = await getDashStrings();
  const tenant = await requireTenant("stats");
  if (!PLAN_LIMITS[tenant.plan].monthlyReport) {
    return (
      <div className="slip max-w-xl p-8">
        <h1 className="display text-3xl">{t.tr("Monthly report")}</h1>
        <p className="mt-3 text-ink/70">{t.tr("The monthly sales report is part of Premium. Ask OrderBot support to upgrade you.")}</p>
      </div>
    );
  }

  const thisMonth = myMonthKey(new Date());
  const month = parseMonthKey((await searchParams).month) ?? thisMonth;
  const { start, end } = monthBounds(month);
  const orders = await getStore().listOrders(tenant.id, { since: start, until: end });
  const r = computeMonthlyReport(orders, month);
  const maxDay = Math.max(1, ...r.days.map((d) => d.revenueCents));

  const figures = [
    { label: t.tr("Orders"), value: String(r.orders) },
    { label: t.tr("Revenue"), value: formatRM(r.revenueCents) },
    { label: t.tr("Average order"), value: formatRM(r.avgOrderCents) },
    { label: t.tr("Customers (came back)"), value: `${r.customers.unique} (${r.customers.returning})` },
    { label: t.tr("Best day"), value: r.bestDay ? `${dayTitle(r.bestDay.day, t.locale)} · ${formatRM(r.bestDay.revenueCents)}` : "—" },
  ];

  return (
    <div className="space-y-6 [print-color-adjust:exact] [-webkit-print-color-adjust:exact]" data-testid="monthly-report">
      <style>{`@page { size: A4; margin: 12mm; }`}</style>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <nav className="flex items-center gap-1 rounded-full bg-white p-1 text-sm font-semibold" aria-label={t.tr("Month")}>
          <Link href={`/dashboard/report?month=${addMonths(month, -1)}`} className="rounded-full px-3 py-1 hover:bg-muted">
            ← {monthTitle(addMonths(month, -1), t.locale)}
          </Link>
          {month < thisMonth && (
            <Link href={`/dashboard/report?month=${addMonths(month, 1)}`} className="rounded-full px-3 py-1 hover:bg-muted">
              {monthTitle(addMonths(month, 1), t.locale)} →
            </Link>
          )}
        </nav>
        <PrintButton />
      </div>

      <header>
        <p className="text-sm font-semibold text-ink/60">{tenant.settings.businessName}</p>
        <h1 className="display text-4xl text-pandan-deep">{t.tr("Sales report")} · {monthTitle(month, t.locale)}</h1>
        <p className="text-sm text-ink/60">
          Malaysia time. Cancelled orders ({r.cancelled}) are left out. Revenue includes delivery fees (
          {formatRM(r.deliveryFeesCents)}).{r.discountsCents > 0 && ` Discounts given: ${formatRM(r.discountsCents)}.`}
          {r.ratings.avg !== null && ` Customer rating: ${r.ratings.avg}/5 from ${r.ratings.count}.`}
          {month === thisMonth && " This month is not over yet."}
        </p>
      </header>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 print:grid-cols-4">
        {figures.map((f) => (
          <div key={f.label} className="rounded-xl border bg-white p-4 break-inside-avoid">
            <dt className="text-xs font-semibold text-ink/60">{f.label}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums" data-testid={`report-${f.label.toLowerCase().replace(" ", "-")}`}>
              {f.value}
            </dd>
          </div>
        ))}
      </dl>

      <section className="rounded-xl border bg-white p-4 break-inside-avoid">
        <h2 className="mb-3 font-semibold">{t.tr("Revenue by day")}</h2>
        <div className="flex h-32 items-end gap-[2px]" role="img" aria-label={t.tr("Revenue by day of the month")}>
          {r.days.map((d) => (
            <div key={d.day} className="flex-1 bg-pandan" style={{ height: `${(d.revenueCents / maxDay) * 100}%` }} title={`${d.day}: ${formatRM(d.revenueCents)}`} />
          ))}
        </div>
        <div className="mt-1 flex justify-between text-[10px] text-ink/50">
          <span>1</span>
          <span>{r.days.length}</span>
        </div>
      </section>

      <div className="grid gap-6 md:grid-cols-2 print:grid-cols-2">
        <section className="rounded-xl border bg-white p-4 break-inside-avoid">
          <h2 className="mb-3 font-semibold">{t.tr("Top 10 items")}</h2>
          {r.topItems.length === 0 ? (
            <p className="text-sm text-ink/60">{t.tr("No orders this month.")}</p>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {r.topItems.map((item, i) => (
                  <tr key={item.name} className="border-t first:border-t-0">
                    <td className="py-1 pr-2 text-ink/50 tabular-nums">{i + 1}</td>
                    <td className="py-1">{item.name}</td>
                    <td className="py-1 text-right tabular-nums">×{item.qty}</td>
                    <td className="py-1 pl-3 text-right tabular-nums">{formatRM(item.revenueCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="space-y-4 rounded-xl border bg-white p-4 break-inside-avoid">
          <Split
            title={t.tr("Pickup vs delivery")}
            rows={[
              { label: t.tr("Pickup"), ...r.fulfilment.pickup },
              { label: t.tr("Delivery"), ...r.fulfilment.delivery },
            ]}
            total={r.orders}
          />
          <Split
            title={t.tr("Channel")}
            rows={(Object.keys(CHANNEL_LABELS) as Channel[]).map((c) => ({ label: CHANNEL_LABELS[c], ...r.channels[c] }))}
            total={r.orders}
          />
        </section>
      </div>

      <section className="rounded-xl border bg-white p-4 break-inside-avoid">
        <h2 className="mb-3 font-semibold">{t.tr("Busy hours (orders by day and hour)")}</h2>
        <div data-testid="report-heatmap">
          <Heatmap t={t} data={r.heatmap} label={t.tr("Orders by day of week and hour")} />
        </div>
      </section>
    </div>
  );
}

function Split({ title, rows, total }: { title: string; rows: Array<{ label: string; orders: number; revenueCents: number }>; total: number }) {
  return (
    <div>
      <h2 className="mb-2 font-semibold">{title}</h2>
      <ul className="space-y-1 text-sm">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center gap-2">
            <span className="w-20">{row.label}</span>
            <span className="h-2 flex-1 overflow-hidden rounded bg-muted">
              <span className="block h-full bg-kunyit" style={{ width: pct(row.orders, total) }} />
            </span>
            <span className="w-24 text-right tabular-nums">
              {row.orders} · {pct(row.orders, total)}
            </span>
            <span className="w-24 text-right tabular-nums">{formatRM(row.revenueCents)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
