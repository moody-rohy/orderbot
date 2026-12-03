import type { ClosedDate, OpeningSlot, TenantSettings } from "@/core/domain";

/*
 * Field names for the hours editor in Settings. Plain inputs so the form works without client JS:
 *   open247                       checkbox "Open 24 hours, every day"
 *   h_<day>_<slot>_open / _close  <input type="time">, day 0 = Sunday … 6 = Saturday, slot 0–1
 *   closedDates                   textarea, one "YYYY-MM-DD optional reason" per line
 */
export const HOUR_SLOTS_PER_DAY = 2;
export const hourField = (day: number, slot: number, edge: "open" | "close") => `h_${day}_${slot}_${edge}`;

type Get = (name: string) => string;
type Parsed = { ok: true; weeklyHours: TenantSettings["weeklyHours"]; closedDates: ClosedDate[] } | { ok: false; message: string };

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function parseHoursForm(get: Get): Parsed {
  const closed = parseClosedDates(get("closedDates"));
  if (!closed.ok) return closed;

  if (get("open247") === "on") return { ok: true, weeklyHours: null, closedDates: closed.closedDates };

  const weeklyHours: OpeningSlot[][] = [];
  for (let day = 0; day < 7; day++) {
    const slots: OpeningSlot[] = [];
    for (let slot = 0; slot < HOUR_SLOTS_PER_DAY; slot++) {
      const open = get(hourField(day, slot, "open")).slice(0, 5);
      const close = get(hourField(day, slot, "close")).slice(0, 5);
      if (!open && !close) continue;
      if (!open || !close) return { ok: false, message: `${DAY_NAMES[day]}: set both an opening and a closing time.` };
      slots.push({ open, close });
    }
    weeklyHours.push(slots);
  }
  if (weeklyHours.every((d) => d.length === 0)) {
    return { ok: false, message: 'Add opening hours for at least one day, or tick "Open 24 hours".' };
  }
  return { ok: true, weeklyHours, closedDates: closed.closedDates };
}

function parseClosedDates(raw: string): { ok: true; closedDates: ClosedDate[] } | { ok: false; message: string } {
  const closedDates: ClosedDate[] = [];
  for (const line of raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const m = /^(\d{4}-\d{2}-\d{2})\s*(.*)$/.exec(line);
    if (!m || Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`))) {
      return { ok: false, message: `Closed dates: "${line.slice(0, 40)}" should start with a date like 2026-03-31.` };
    }
    closedDates.push({ date: m[1], reason: m[2].replace(/[*_`[\]]/g, "").slice(0, 100) });
  }
  closedDates.sort((a, b) => a.date.localeCompare(b.date));
  return { ok: true, closedDates };
}

/** Inverse of parseClosedDates, for the textarea's default value. */
export function closedDatesText(dates: ClosedDate[]): string {
  return dates.map((d) => `${d.date}${d.reason ? ` ${d.reason}` : ""}`).join("\n");
}
