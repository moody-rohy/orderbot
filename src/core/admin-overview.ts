import { shopAccess, type Billing } from "./plans";

/** What the /admin shop table needs per shop. Pure, so the sort is unit-tested. */
export interface ShopHealth extends Pick<Billing, "status" | "trialEndsAt"> {
  name: string;
  createdAt: string;
  botConnected: boolean;
  lastOrderAt: string | null;
}

export const ATTENTION_LABELS = {
  trialEnding: "Trial ends in ≤ 3 days",
  trialEnded: "Trial ended",
  noOrders: "No orders in 3 days",
  botDisconnected: "Bot not connected",
} as const;
export type AttentionReason = keyof typeof ATTENTION_LABELS;

const DAY_MS = 86_400_000;

/** Why a shop needs a look. Suspended shops are switched off on purpose, so they never do. */
export function attentionReasons(shop: ShopHealth, now: Date): AttentionReason[] {
  if (shop.status === "suspended") return [];
  const reasons: AttentionReason[] = [];
  const access = shopAccess(shop, now);
  if (!access.ok) reasons.push("trialEnded");
  else if (access.trialDaysLeft !== null && access.trialDaysLeft <= 3) reasons.push("trialEnding");
  // A brand-new shop gets 3 days before "no orders" counts.
  const since = shop.lastOrderAt ?? shop.createdAt;
  if (now.getTime() - Date.parse(since) > 3 * DAY_MS) reasons.push("noOrders");
  if (!shop.botConnected) reasons.push("botDisconnected");
  return reasons;
}

/** Shops needing attention first (most reasons first), then by name. */
export function sortByAttention<T extends ShopHealth>(shops: T[], now: Date): Array<T & { attention: AttentionReason[] }> {
  return shops
    .map((s) => ({ ...s, attention: attentionReasons(s, now) }))
    .sort((a, b) => b.attention.length - a.attention.length || a.name.localeCompare(b.name));
}
