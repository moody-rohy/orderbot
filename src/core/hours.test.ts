import { describe, expect, it } from "vitest";
import type { OpeningSlot, TenantSettings } from "./domain";
import { formatClock, isOpenNow, myWeekday, nextOpening, orderingStatus } from "./time";
import { demoSettings } from "@/server/seed/demo-data";

/** A Malaysia-time wall clock as a Date. 2026-12-05 is a Saturday, 2026-12-06 a Sunday. */
const myt = (local: string) => new Date(`${local}:00+08:00`);
const every = (...slots: OpeningSlot[]) => Array.from({ length: 7 }, () => slots);
const settings = (patch: Partial<TenantSettings>): TenantSettings => ({ ...demoSettings, ...patch });

describe("myWeekday", () => {
  it("uses Malaysia time, not UTC", () => {
    expect(myWeekday(myt("2026-12-05T23:30"))).toBe(6); // Sat in MYT, still Sat in UTC
    expect(myWeekday(myt("2026-12-06T01:00"))).toBe(0); // Sun in MYT, Sat 17:00 in UTC
  });
});

describe("formatClock", () => {
  it("formats like formatMYTime", () => {
    expect(formatClock("00:30")).toBe("12:30 am");
    expect(formatClock("08:00")).toBe("8:00 am");
    expect(formatClock("12:00")).toBe("12:00 pm");
    expect(formatClock("18:45")).toBe("6:45 pm");
  });
});

describe("opening hours", () => {
  it("treats no weekly hours as open 24/7, except closed dates", () => {
    const s = settings({ weeklyHours: null, closedDates: [{ date: "2026-12-06", reason: "Family day" }] });
    expect(isOpenNow(s, myt("2026-12-05T03:00"))).toBe(true);
    expect(isOpenNow(s, myt("2026-12-06T12:00"))).toBe(false);
    expect(nextOpening(s, myt("2026-12-06T12:00"))).toEqual(myt("2026-12-07T00:00"));
  });

  it("opens and closes on a normal day", () => {
    const s = settings({ weeklyHours: every({ open: "08:00", close: "22:00" }) });
    expect(isOpenNow(s, myt("2026-12-05T07:59"))).toBe(false);
    expect(isOpenNow(s, myt("2026-12-05T08:00"))).toBe(true);
    expect(isOpenNow(s, myt("2026-12-05T21:59"))).toBe(true);
    expect(isOpenNow(s, myt("2026-12-05T22:00"))).toBe(false);
    expect(nextOpening(s, myt("2026-12-05T06:00"))).toEqual(myt("2026-12-05T08:00"));
    expect(nextOpening(s, myt("2026-12-05T23:00"))).toEqual(myt("2026-12-06T08:00"));
    expect(nextOpening(s, myt("2026-12-05T12:00"))).toEqual(myt("2026-12-05T12:00")); // open now
  });

  it("handles mamak hours past midnight (18:00–02:00)", () => {
    const s = settings({ weeklyHours: every({ open: "18:00", close: "02:00" }) });
    expect(isOpenNow(s, myt("2026-12-05T17:59"))).toBe(false);
    expect(isOpenNow(s, myt("2026-12-05T23:30"))).toBe(true);
    expect(isOpenNow(s, myt("2026-12-06T01:59"))).toBe(true);
    expect(isOpenNow(s, myt("2026-12-06T02:00"))).toBe(false);
    expect(nextOpening(s, myt("2026-12-06T03:00"))).toEqual(myt("2026-12-06T18:00"));
  });

  it("a period past midnight belongs to the day it started", () => {
    const base = { weeklyHours: every({ open: "18:00", close: "02:00" }) };
    // Saturday closed: its night (incl. Sunday 01:00) is closed, Sunday evening opens as usual.
    const satClosed = settings({ ...base, closedDates: [{ date: "2026-12-05", reason: "" }] });
    expect(isOpenNow(satClosed, myt("2026-12-05T20:00"))).toBe(false);
    expect(isOpenNow(satClosed, myt("2026-12-06T01:00"))).toBe(false);
    expect(nextOpening(satClosed, myt("2026-12-05T20:00"))).toEqual(myt("2026-12-06T18:00"));
    // Sunday closed: Saturday night still runs until 02:00 Sunday.
    const sunClosed = settings({ ...base, closedDates: [{ date: "2026-12-06", reason: "" }] });
    expect(isOpenNow(sunClosed, myt("2026-12-06T01:00"))).toBe(true);
    expect(isOpenNow(sunClosed, myt("2026-12-06T20:00"))).toBe(false);
    expect(nextOpening(sunClosed, myt("2026-12-06T20:00"))).toEqual(myt("2026-12-07T18:00"));
  });

  it("skips days with no hours and supports split shifts", () => {
    const week = every({ open: "07:00", close: "11:00" }, { open: "17:00", close: "23:00" });
    week[1] = []; // closed Mondays
    const s = settings({ weeklyHours: week });
    expect(isOpenNow(s, myt("2026-12-05T12:00"))).toBe(false); // between shifts
    expect(nextOpening(s, myt("2026-12-05T12:00"))).toEqual(myt("2026-12-05T17:00"));
    expect(nextOpening(s, myt("2026-12-06T23:30"))).toEqual(myt("2026-12-08T07:00")); // Sun night → Tue
  });

  it("treats open = close as 24 hours", () => {
    const s = settings({ weeklyHours: every({ open: "06:00", close: "06:00" }) });
    expect(isOpenNow(s, myt("2026-12-05T05:00"))).toBe(true); // Friday's 24h until 06:00 Sat
    expect(isOpenNow(s, myt("2026-12-05T23:00"))).toBe(true);
  });

  it("returns null when it never opens", () => {
    expect(nextOpening(settings({ weeklyHours: every() }), myt("2026-12-05T12:00"))).toBeNull();
  });

  it("paused beats open, and closed reports the next opening", () => {
    const s = settings({ weeklyHours: every({ open: "08:00", close: "22:00" }) });
    expect(orderingStatus(s, myt("2026-12-05T12:00"))).toEqual({ open: true });
    expect(orderingStatus({ ...s, ordersPaused: true }, myt("2026-12-05T12:00"))).toEqual({ open: false, reason: "paused" });
    expect(orderingStatus(s, myt("2026-12-05T23:00"))).toEqual({
      open: false,
      reason: "closed",
      nextOpen: myt("2026-12-06T08:00"),
    });
  });
});
