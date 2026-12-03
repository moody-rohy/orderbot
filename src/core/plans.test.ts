import { describe, expect, it } from "vitest";
import { canAddItem, LEGACY_BILLING, newShopBilling, PLAN_LIMITS, planAllowsChannel, planAllowsSheets, shopAccess } from "./plans";

const now = new Date("2026-12-05T04:00:00Z");

describe("plans", () => {
  it("caps Kedai at 40 items; the others are unlimited", () => {
    expect(canAddItem("kedai", 39)).toBe(true);
    expect(canAddItem("kedai", 40)).toBe(false);
    expect(canAddItem("kedai", 55)).toBe(false); // downgraded shop keeps its items but can't add
    expect(canAddItem("restoran", 500)).toBe(true);
    expect(canAddItem("premium", 500)).toBe(true);
  });

  it("gates WhatsApp, Sheets and the premium extras by plan", () => {
    expect(planAllowsChannel("kedai", "telegram")).toBe(true);
    expect(planAllowsChannel("kedai", "web")).toBe(true);
    expect(planAllowsChannel("kedai", "whatsapp")).toBe(false);
    expect(planAllowsChannel("restoran", "whatsapp")).toBe(true);
    expect([planAllowsSheets("kedai"), planAllowsSheets("restoran"), planAllowsSheets("premium")]).toEqual([false, true, true]);
    expect(PLAN_LIMITS.restoran.staffLogins).toBe(false);
    expect(PLAN_LIMITS.premium).toMatchObject({ staffLogins: true, monthlyReport: true });
  });

  it("new shops get a 14-day Kedai trial; older shops keep premium", () => {
    const b = newShopBilling(now);
    expect(b).toMatchObject({ plan: "kedai", status: "trial" });
    expect(shopAccess(b, now)).toEqual({ ok: true, trialDaysLeft: 14 });
    expect(LEGACY_BILLING).toMatchObject({ plan: "premium", status: "active" });
  });

  it("blocks suspended shops and expired trials, counting days left up", () => {
    const trial = (hours: number) => ({ status: "trial" as const, trialEndsAt: new Date(now.getTime() + hours * 3_600_000).toISOString() });
    expect(shopAccess(trial(1), now)).toEqual({ ok: true, trialDaysLeft: 1 });
    expect(shopAccess(trial(25), now)).toEqual({ ok: true, trialDaysLeft: 2 });
    expect(shopAccess(trial(0), now)).toEqual({ ok: false, reason: "trialExpired" });
    expect(shopAccess({ status: "trial", trialEndsAt: null }, now)).toEqual({ ok: true, trialDaysLeft: null });
    expect(shopAccess({ status: "suspended", trialEndsAt: null }, now)).toEqual({ ok: false, reason: "suspended" });
    expect(shopAccess({ status: "active", trialEndsAt: trial(-100).trialEndsAt }, now)).toEqual({ ok: true, trialDaysLeft: null });
  });
});
