/** Malaysia is UTC+8 all year (no DST), so a fixed offset is exact. */
const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;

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

/** "3:45 PM" in Malaysia time. */
export function formatMYTime(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleTimeString("en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "numeric",
    minute: "2-digit",
  });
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
