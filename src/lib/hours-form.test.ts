import { describe, expect, it } from "vitest";
import { closedDatesText, hourField, parseHoursForm } from "./hours-form";

const form = (fields: Record<string, string>) => (name: string) => fields[name] ?? "";

describe("hours form", () => {
  it("returns null weekly hours for 24/7, keeping closed dates", () => {
    const parsed = parseHoursForm(form({ open247: "on", closedDates: "2026-12-25 Christmas\n\n2026-03-20" }));
    expect(parsed).toEqual({
      ok: true,
      weeklyHours: null,
      closedDates: [
        { date: "2026-03-20", reason: "" },
        { date: "2026-12-25", reason: "Christmas" },
      ],
    });
  });

  it("reads up to two periods per day; empty days are closed", () => {
    const parsed = parseHoursForm(
      form({
        [hourField(1, 0, "open")]: "07:00",
        [hourField(1, 0, "close")]: "11:00",
        [hourField(1, 1, "open")]: "17:00",
        [hourField(1, 1, "close")]: "23:00:00",
        [hourField(6, 0, "open")]: "18:00",
        [hourField(6, 0, "close")]: "02:00",
      }),
    );
    expect(parsed.ok && parsed.weeklyHours).toEqual([
      [],
      [
        { open: "07:00", close: "11:00" },
        { open: "17:00", close: "23:00" },
      ],
      [],
      [],
      [],
      [],
      [{ open: "18:00", close: "02:00" }],
    ]);
  });

  it("rejects half-filled periods, a week with no hours and bad dates", () => {
    expect(parseHoursForm(form({ [hourField(2, 0, "open")]: "08:00" }))).toEqual({
      ok: false,
      message: "Tuesday: set both an opening and a closing time.",
    });
    expect(parseHoursForm(form({})).ok).toBe(false);
    expect(parseHoursForm(form({ open247: "on", closedDates: "next Friday" })).ok).toBe(false);
  });

  it("round-trips closed dates for the textarea", () => {
    expect(closedDatesText([{ date: "2026-12-25", reason: "Christmas" }, { date: "2026-12-26", reason: "" }])).toBe(
      "2026-12-25 Christmas\n2026-12-26",
    );
  });
});
