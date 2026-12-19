import type { Tenant } from "@/core/domain";
import { PLAN_LIMITS, shopAccess } from "@/core/plans";
import type { DashStrings } from "@/lib/dash-i18n";

/** Shown on every dashboard page: blocked shops (red) and running trials (amber). Data is always kept. */
export function PlanBanner({ tenant, t, now = new Date() }: { tenant: Tenant; t: DashStrings; now?: Date }) {
  const access = shopAccess(tenant, now);
  if (!access.ok) {
    return (
      <div role="alert" data-testid="plan-banner" className="border-b border-red-300 bg-red-50 px-4 py-2 text-center text-sm text-red-900">
        {access.reason === "suspended" ? t.suspended : t.trialEnded} {t.dataKept}
      </div>
    );
  }
  if (access.trialDaysLeft !== null) {
    return (
      <div data-testid="plan-banner" className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm text-amber-950">
        {t.trialLeft(PLAN_LIMITS[tenant.plan].label, access.trialDaysLeft)}
      </div>
    );
  }
  return null;
}
