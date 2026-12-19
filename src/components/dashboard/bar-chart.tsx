import type { DashStrings } from "@/lib/dash-i18n";
import { formatRM } from "@/core/money";

interface Point {
  day: string;
  orders: number;
  revenueCents: number;
}

/** Dependency-free SVG bar chart: revenue bars, order counts on top. */
export function RevenueChart({ data, t }: { data: Point[]; t: DashStrings }) {
  const width = 640;
  const height = 240;
  const pad = { top: 28, bottom: 36, left: 8, right: 8 };
  const max = Math.max(1, ...data.map((d) => d.revenueCents));
  const slot = (width - pad.left - pad.right) / data.length;
  const barW = slot * 0.6;
  const plotH = height - pad.top - pad.bottom;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label={t.tr("Revenue for the last 7 days")}>
      {data.map((d, i) => {
        const h = (d.revenueCents / max) * plotH;
        const x = pad.left + i * slot + (slot - barW) / 2;
        const y = pad.top + plotH - h;
        const label = new Date(`${d.day}T00:00:00Z`).toLocaleDateString(t.locale, {
          weekday: "short",
          day: "numeric",
          timeZone: "UTC",
        });
        const isToday = i === data.length - 1;
        return (
          <g key={d.day}>
            <title>{`${label}: ${d.orders} orders, ${formatRM(d.revenueCents)}`}</title>
            <rect
              x={x}
              y={y}
              width={barW}
              height={Math.max(h, 1)}
              rx={6}
              className={isToday ? "fill-kunyit" : "fill-pandan/70"}
            />
            <text x={x + barW / 2} y={y - 8} textAnchor="middle" className="fill-foreground text-[12px] font-medium">
              {formatRM(d.revenueCents).replace("RM ", "RM")}
            </text>
            <text x={x + barW / 2} y={height - 18} textAnchor="middle" className="fill-muted-foreground text-[12px]">
              {label}
            </text>
            <text x={x + barW / 2} y={height - 4} textAnchor="middle" className="fill-muted-foreground text-[11px]">
              {d.orders} orders
            </text>
          </g>
        );
      })}
    </svg>
  );
}
