import type { Channel } from "./domain";

/*
 * Subscription plans (SALES_KIT tiers). One table, checked on the server:
 * menu editor (item cap), WhatsApp webhook, Sheets sync, and the bot itself (status/trial).
 */

export const PLANS = ["kedai", "restoran", "premium"] as const;
export type Plan = (typeof PLANS)[number];

export const TENANT_STATUSES = ["active", "trial", "suspended"] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export interface PlanLimits {
  label: string;
  /** null = unlimited. */
  maxItems: number | null;
  channels: readonly Channel[];
  sheets: boolean;
  /** Printable "Order here" QR poster. */
  poster: boolean;
  /** Not built yet (later tasks); the flags are here so the table stays the single source. */
  staffLogins: boolean;
  monthlyReport: boolean;
}

export const PLAN_LIMITS: Record<Plan, PlanLimits> = {
  kedai: {
    label: "Kedai",
    maxItems: 40,
    channels: ["telegram", "web"],
    sheets: false,
    poster: false,
    staffLogins: false,
    monthlyReport: false,
  },
  restoran: {
    label: "Restoran",
    maxItems: null,
    channels: ["telegram", "whatsapp", "web"],
    sheets: true,
    poster: true,
    staffLogins: false,
    monthlyReport: false,
  },
  premium: {
    label: "Premium",
    maxItems: null,
    channels: ["telegram", "whatsapp", "web"],
    sheets: true,
    poster: true,
    staffLogins: true,
    monthlyReport: true,
  },
};

export const TRIAL_DAYS = 14;

export interface Billing {
  plan: Plan;
  status: TenantStatus;
  /** ISO time; only meaningful while status is "trial". */
  trialEndsAt: string | null;
  /** Free text for Moody (invoice no., paid until…). Never shown to the owner. */
  billingNote: string;
}

/** Shops that existed before plans keep everything they had. */
export const LEGACY_BILLING: Billing = { plan: "premium", status: "active", trialEndsAt: null, billingNote: "" };

export const newShopBilling = (now: Date): Billing => ({
  plan: "kedai",
  status: "trial",
  trialEndsAt: new Date(now.getTime() + TRIAL_DAYS * 86_400_000).toISOString(),
  billingNote: "",
});

export type ShopAccess =
  | { ok: true; trialDaysLeft: number | null }
  | { ok: false; reason: "suspended" | "trialExpired" };

/** Can customers order from this shop right now? A trial without an end date never expires. */
export function shopAccess(b: Pick<Billing, "status" | "trialEndsAt">, now: Date): ShopAccess {
  if (b.status === "suspended") return { ok: false, reason: "suspended" };
  if (b.status === "trial" && b.trialEndsAt) {
    const msLeft = new Date(b.trialEndsAt).getTime() - now.getTime();
    if (msLeft <= 0) return { ok: false, reason: "trialExpired" };
    return { ok: true, trialDaysLeft: Math.ceil(msLeft / 86_400_000) };
  }
  return { ok: true, trialDaysLeft: null };
}

export const planAllowsChannel = (plan: Plan, channel: Channel) => PLAN_LIMITS[plan].channels.includes(channel);
export const planAllowsSheets = (plan: Plan) => PLAN_LIMITS[plan].sheets;
export const planAllowsPoster = (plan: Plan) => PLAN_LIMITS[plan].poster;

/** Adding one more item: allowed if under the cap. Existing items stay editable after a downgrade. */
export function canAddItem(plan: Plan, currentItemCount: number): boolean {
  const max = PLAN_LIMITS[plan].maxItems;
  return max === null || currentItemCount < max;
}

export const upgradeMessage = (what: string) =>
  `${what} is not included in your plan. Ask OrderBot support to upgrade you to Restoran.`;
