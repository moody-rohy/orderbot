import Link from "next/link";
import { PrintButton } from "@/components/dashboard/print-button";
import type { Channel } from "@/core/domain";
import { formatRM } from "@/core/money";
import { PLAN_LIMITS } from "@/core/plans";
import { computeMonthlyReport } from "@/core/stats";
import { addMonths, monthBounds, myMonthKey, parseMonthKey } from "@/core/time";
import { requireTenant } from "@/server/auth";
import { getStore } from "@/server/store";

export const metadata = { title: "Monthly report — OrderBot" };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const CHANNEL_LABELS: Record<Channel, string> = { telegram: "Telegram", whatsapp: "WhatsApp", web: "Web chat" };

const monthTitle = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-MY", { month: "long", year: "numeric", timeZone: "UTC" });
const dayTitle = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-MY", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "0%");

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const tenant = await requireTenant("stats");
  if (!PLAN_LIMITS[tenant.plan].monthlyReport) {
    return (
      <div className="slip max-w-xl p-8">
        <h1 className="display text-3xl">Monthly report</h1>
        <p className="mt-3 text-ink/70">The monthly sales report is part of Premium. Ask OrderBot support to upgrade you.</p>
      </div>
    );
  }

  const thisMonth = myMonthKey(new Date());
  const month = parseMonthKey((await searchParams).month) ?? thisMonth;
  const { start, end } = monthBounds(month);
  const orders = await getStore().listOrders(tenant.id, { since: start, until: end });
  const r = computeMonthlyReport(orders, month);
  const maxDay = Math.max(1, ...r.days.map((d) => d.revenueCents));
  const maxCell = Math.max(1, ...r.heatmap.flat());

  const figures = [
    { label: "Orders", value: String(r.orders) },
    { label: "Revenue", value: formatRM(r.revenueCents) },
    { label: "Average order", value: formatRM(r.avgOrderCents) },
    { label: "Best day", value: r.bestDay ? `${dayTitle(r.bestDay.day)} · ${formatRM(r.bestDay.revenueCents)}` : "—" },
  ];

  return (
    <div className="space-y-6 [print-color-adjust:exact] [-webkit-print-color-adjust:exact]" data-testid="monthly-report">
      <style>{`@page { size: A4; margin: 12mm; }`}</style>
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <nav className="flex items-center gap-1 rounded-full bg-white p-1 text-sm font-semibold" aria-label="Month">
          <Link href={`/dashboard/report?month=${addMonths(month, -1)}`} className="rounded-full px-3 py-1 hover:bg-muted">
            ← {monthTitle(addMonths(month, -1))}
          </Link>
          {month < thisMonth && (
            <Link href={`/dashboard/report?month=${addMonths(month, 1)}`} className="rounded-full px-3 py-1 hover:bg-muted">
              {monthTitle(addMonths(month, 1))} →
            </Link>
          )}
        </nav>
        <PrintButton />
      </div>

      <header>
        <p className="text-sm font-semibold text-ink/60">{tenant.settings.businessName}</p>
        <h1 className="display text-4xl text-pandan-deep">Sales report · {monthTitle(month)}</h1>
        <p className="text-sm text-ink/60">
          Malaysia time. Cancelled orders ({r.cancelled}) are left out. Revenue includes delivery fees (
          {formatRM(r.deliveryFeesCents)}).{month === thisMonth && " This month is not over yet."}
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
        <h2 className="mb-3 font-semibold">Revenue by day</h2>
        <div className="flex h-32 items-end gap-[2px]" role="img" aria-label="Revenue by day of the month">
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
          <h2 className="mb-3 font-semibold">Top 10 items</h2>
          {r.topItems.length === 0 ? (
            <p className="text-sm text-ink/60">No orders this month.</p>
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
            title="Pickup vs delivery"
            rows={[
              { label: "Pickup", ...r.fulfilment.pickup },
              { label: "Delivery", ...r.fulfilment.delivery },
            ]}
            total={r.orders}
          />
          <Split
            title="Channel"
            rows={(Object.keys(CHANNEL_LABELS) as Channel[]).map((c) => ({ label: CHANNEL_LABELS[c], ...r.channels[c] }))}
            total={r.orders}
          />
        </section>
      </div>

      <section className="rounded-xl border bg-white p-4 break-inside-avoid">
        <h2 className="mb-3 font-semibold">Busy hours (orders by day and hour)</h2>
        <table className="w-full table-fixed text-[10px]" data-testid="report-heatmap">
          <thead>
            <tr>
              <th className="w-10" />
              {Array.from({ length: 24 }, (_, h) => (
                <th key={h} className="font-normal text-ink/50">
                  {h % 3 === 0 ? h : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {r.heatmap.map((row, wd) => (
              <tr key={wd}>
                <th className="pr-1 text-left font-normal text-ink/60">{WEEKDAYS[wd]}</th>
                {row.map((count, h) => (
                  <td
                    key={h}
                    className="h-5 border border-white text-center text-white"
                    style={{ backgroundColor: count ? `rgba(21, 94, 63, ${0.15 + (0.85 * count) / maxCell})` : "#f3f1ec" }}
                    title={`${WEEKDAYS[wd]} ${h}:00 · ${count} orders`}
                  >
                    {count || ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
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
