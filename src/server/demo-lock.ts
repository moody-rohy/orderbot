import type { Tenant } from "@/core/domain";
import { demoTenantSlug, env } from "./env";

export const DEMO_LOCKED_MESSAGE =
  "This is the public demo shop, so menu and settings changes are switched off. Orders, Preparing/Ready, sold-out and pause still work.";

/**
 * The demo shop is read-only for menu and settings whenever its login is public
 * (PUBLIC_DEMO_LOGIN=true, as on the live site): anyone can sign in with the shown password,
 * so edits would be seen by every later visitor. Local dev and e2e keep it editable.
 */
export function isLockedDemo(tenant: Pick<Tenant, "slug">): boolean {
  return env().PUBLIC_DEMO_LOGIN === "true" && tenant.slug === demoTenantSlug();
}

/** For server actions: a refusal to return as-is, or null when the change may go ahead. */
export function demoLocked(tenant: Pick<Tenant, "slug">): { ok: false; message: string } | null {
  return isLockedDemo(tenant) ? { ok: false, message: DEMO_LOCKED_MESSAGE } : null;
}
