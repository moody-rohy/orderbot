import type { DashStrings } from "@/lib/dash-i18n";

/** Orders by weekday (rows) and hour (columns), Malaysia time. Plain table, so it prints. */
export function Heatmap({ data, label, t }: { data: number[][]; label: string; t: DashStrings }) {
  const WEEKDAYS = t.weekdaysShort;
  const max = Math.max(1, ...data.flat());
  return (
    <table className="w-full table-fixed text-[10px]" data-testid="heatmap" aria-label={label}>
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
        {data.map((row, wd) => (
          <tr key={wd}>
            <th className="pr-1 text-left font-normal text-ink/60">{WEEKDAYS[wd]}</th>
            {row.map((count, h) => (
              <td
                key={h}
                className="h-5 border border-white text-center text-white"
                style={{ backgroundColor: count ? `rgba(21, 94, 63, ${0.15 + (0.85 * count) / max})` : "#f3f1ec" }}
                title={t.ordersAt(`${WEEKDAYS[wd]} ${h}:00`, count)}
              >
                {count || ""}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
