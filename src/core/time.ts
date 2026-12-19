import type { OpeningSlot, TenantSettings } from "./domain";

/** Malaysia is UTC+8 all year (no DST), so a fixed offset is exact. */
const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_MINUTES = 24 * 60;

/** Calendar day in Malaysia time, as YYYY-MM-DD. */
export function myDayKey(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return new Date(d.getTime() + MYT_OFFSET_MS).toISOString().slice(0, 10);
}

/** The last `n` Malaysia-time day keys, oldest first, ending with today. */
export function lastNDayKeys(n: number, now: Date = new Date()): string[] {
  const keys: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    keys.push(myDayKey(new Date(now.getTime() - i * 24 * 60 * 60 * 1000)));
  }
  return keys;
}

/** Start of the Malaysia-time day `daysAgo` days before `now`, as a UTC Date. */
export function myStartOfDay(now: Date = new Date(), daysAgo = 0): Date {
  const key = myDayKey(new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000));
  return new Date(new Date(`${key}T00:00:00.000Z`).getTime() - MYT_OFFSET_MS);
}

/** "YYYY-MM" for a month in Malaysia time. */
export type MonthKey = string;

/** The Malaysia-time month of `date`, as YYYY-MM. */
export function myMonthKey(date: Date | string): MonthKey {
  return myDayKey(date).slice(0, 7);
}

/** A valid YYYY-MM, or null. */
export function parseMonthKey(value: string | undefined | null): MonthKey | null {
  return value && /^[0-9]{4}-(0[1-9]|1[0-2])$/.test(value) ? value : null;
}

/** The month `delta` months from `month` ("2026-12", 1 → "2027-01"). */
export function addMonths(month: MonthKey, delta: number): MonthKey {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** First instant of the month in Malaysia time, and of the next month, as UTC Dates. */
export function monthBounds(month: MonthKey): { start: Date; end: Date } {
  const at = (key: MonthKey) => new Date(new Date(`${key}-01T00:00:00.000Z`).getTime() - MYT_OFFSET_MS);
  return { start: at(month), end: at(addMonths(month, 1)) };
}

/** Day of week (0 = Sunday) and hour (0–23) of an instant, in Malaysia time. */
export function myWeekdayHour(date: Date | string): { weekday: number; hour: number } {
  const d = new Date(new Date(date).getTime() + MYT_OFFSET_MS);
  return { weekday: d.getUTCDay(), hour: d.getUTCHours() };
}

/** "3:45 PM" in Malaysia time. */
export function formatMYTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleTimeString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Day of week in Malaysia time: 0 = Sunday … 6 = Saturday. */
export function myWeekday(date: Date): number {
  return new Date(date.getTime() + MYT_OFFSET_MS).getUTCDay();
}

const clockMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** A slot as [start, end) minutes after its own day's midnight; `end` may pass 1440 (after midnight). */
function slotRange(slot: OpeningSlot): [number, number] {
  const open = clockMinutes(slot.open);
  const close = clockMinutes(slot.close);
  if (close === open) return [open, open + DAY_MINUTES];
  return [open, close > open ? close : close + DAY_MINUTES];
}

/** "18:00" → "6:00 pm", matching formatMYTime's style. */
export function formatClock(hhmm: string): string {
  const minutes = clockMinutes(hhmm);
  const h = Math.floor(minutes / 60);
  return `${h % 12 || 12}:${hhmm.slice(3, 5)} ${h < 12 ? "am" : "pm"}`;
}

/**
 * Whether the shop is open at `now` by its weekly hours and closed dates (ignores `ordersPaused`).
 * A period that runs past midnight belongs to the day it started: Saturday 18:00–02:00 is still
 * open at 01:00 on Sunday, and closing Saturday (a closed date) closes that whole period.
 */
export function isOpenNow(settings: Pick<TenantSettings, "weeklyHours" | "closedDates">, now: Date): boolean {
  const closed = new Set(settings.closedDates.map((d) => d.date));
  const today = myDayKey(now);
  if (!settings.weeklyHours) return !closed.has(today);

  const weekday = myWeekday(now);
  const minutes = Math.floor((now.getTime() - myStartOfDay(now).getTime()) / 60_000);
  const inSlot = (slots: OpeningSlot[], m: number) =>
    slots.some((slot) => {
      const [start, end] = slotRange(slot);
      return m >= start && m < end;
    });

  if (!closed.has(today) && inSlot(settings.weeklyHours[weekday], minutes)) return true;
  const yesterday = myDayKey(new Date(now.getTime() - DAY_MS));
  return !closed.has(yesterday) && inSlot(settings.weeklyHours[(weekday + 6) % 7], minutes + DAY_MINUTES);
}

/**
 * Pre-order times offered at checkout: every 30 minutes, starting at least `leadMinutes` + 15
 * after `now`, only while the shop is open, same Malaysia day, at most `max`.
 */
export function preorderSlots(
  settings: Pick<TenantSettings, "weeklyHours" | "closedDates">,
  now: Date,
  leadMinutes: number,
  max = 8,
): Date[] {
  const step = 30 * 60_000;
  const first = Math.ceil((now.getTime() + (leadMinutes + 15) * 60_000) / step) * step;
  const today = myDayKey(now);
  const slots: Date[] = [];
  for (let t = first; slots.length < max; t += step) {
    const slot = new Date(t);
    if (myDayKey(slot) !== today) break;
    if (isOpenNow(settings, slot)) slots.push(slot);
  }
  return slots;
}

/**
 * When the shop next opens: `now` if it's open, else the start of the next opening period
 * within two weeks, or null if there is none (e.g. every day is closed).
 */
export function nextOpening(settings: Pick<TenantSettings, "weeklyHours" | "closedDates">, now: Date): Date | null {
  if (isOpenNow(settings, now)) return now;
  const closed = new Set(settings.closedDates.map((d) => d.date));
  const todayStart = myStartOfDay(now).getTime();

  for (let i = 0; i <= 14; i++) {
    const dayStart = todayStart + i * DAY_MS;
    if (closed.has(myDayKey(new Date(dayStart)))) continue;
    if (!settings.weeklyHours) {
      if (dayStart > now.getTime()) return new Date(dayStart);
      continue;
    }
    const starts = settings.weeklyHours[myWeekday(new Date(dayStart))]
      .map((slot) => dayStart + slotRange(slot)[0] * 60_000)
      .filter((start) => start > now.getTime())
      .sort((a, b) => a - b);
    if (starts.length) return new Date(starts[0]);
  }
  return null;
}

export type OrderingStatus =
  | { open: true }
  | { open: false; reason: "paused" }
  | { open: false; reason: "closed"; nextOpen: Date | null };

/** Can customers order right now? Paused wins over closed, since it's the owner's live switch. */
export function orderingStatus(settings: TenantSettings, now: Date): OrderingStatus {
  if (settings.ordersPaused) return { open: false, reason: "paused" };
  if (isOpenNow(settings, now)) return { open: true };
  return { open: false, reason: "closed", nextOpen: nextOpening(settings, now) };
}

export function formatMYDateTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}
