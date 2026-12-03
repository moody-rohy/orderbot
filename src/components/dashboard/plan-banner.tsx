import type { Tenant } from "@/core/domain";
import { PLAN_LIMITS, shopAccess } from "@/core/plans";

/** Shown on every dashboard page: blocked shops (red) and running trials (amber). Data is always kept. */
export function PlanBanner({ tenant, now = new Date() }: { tenant: Tenant; now?: Date }) {
  const access = shopAccess(tenant, now);
  if (!access.ok) {
    return (
      <div role="alert" data-testid="plan-banner" className="border-b border-red-300 bg-red-50 px-4 py-2 text-center text-sm text-red-900">
        {access.reason === "suspended"
          ? "This shop is suspended: the bot is not taking orders."
          : "Your free trial has ended: the bot is not taking orders."}{" "}
        Your menu and orders are kept. Contact OrderBot support to continue.
      </div>
    );
  }
  if (access.trialDaysLeft !== null) {
    return (
      <div data-testid="plan-banner" className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm text-amber-950">
        Free trial ({PLAN_LIMITS[tenant.plan].label} plan): {access.trialDaysLeft} day{access.trialDaysLeft === 1 ? "" : "s"} left.
      </div>
    );
  }
  return null;
}
