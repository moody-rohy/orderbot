import { describe, expect, it } from "vitest";
import { formatMYTime, preorderSlots } from "./time";

describe("preorderSlots", () => {
  const hours = (open: string, close: string) => Array.from({ length: 7 }, () => [{ open, close }]);
  const fmt = (ds: Date[]) => ds.map((d) => formatMYTime(d));

  it("offers half-hour times from lead + 15 min, only while open, same day", () => {
    const settings = { weeklyHours: hours("08:00", "14:00"), closedDates: [] };
    const slots = preorderSlots(settings, new Date("2026-12-01T03:10:00Z"), 15); // 11:10 am
    expect(fmt(slots)).toEqual(["12:00 pm", "12:30 pm", "1:00 pm", "1:30 pm"]);
    expect(preorderSlots(settings, new Date("2026-12-01T05:40:00Z"), 15)).toEqual([]); // 1:40 pm
  });

  it("stops at the 8th time and at midnight", () => {
    const always = { weeklyHours: null, closedDates: [] };
    expect(preorderSlots(always, new Date("2026-12-01T04:00:00Z"), 15)).toHaveLength(8);
    expect(fmt(preorderSlots(always, new Date("2026-12-01T14:50:00Z"), 15))).toEqual(["11:30 pm"]); // 10:50 pm
  });
});
