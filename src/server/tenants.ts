import type { Tenant } from "@/core/domain";
import { currentSession } from "./auth";
import { demoTenantSlug } from "./env";
import { getStore } from "./store";

async function demoTenant(): Promise<Tenant | null> {
  const store = getStore();
  return (await store.getTenantBySlug(demoTenantSlug())) ?? (await store.listTenants())[0] ?? null;
}

/**
 * Shop for the public web chat (/demo and /api/simulator). Anyone may use the demo shop; any other
 * shop (?tenant=slug) only for someone signed in to that shop's dashboard (owner, staff or an
 * admin support login). Otherwise a stranger who guesses a slug could put fake orders on a real
 * shop's board. A refused or unknown slug falls back to the demo shop, with `denied` set.
 */
export async function resolveChatTenant(slug?: string | null): Promise<{ tenant: Tenant | null; denied: boolean }> {
  const demo = await demoTenant();
  if (!slug || slug === demo?.slug) return { tenant: demo, denied: false };
  const session = await currentSession();
  if (session?.tenant.slug === slug) return { tenant: session.tenant, denied: false };
  return { tenant: demo, denied: true };
}

/** Same as resolveChatTenant, when the caller only needs the shop. */
export async function resolveDemoTenant(slug?: string | null): Promise<Tenant | null> {
  return (await resolveChatTenant(slug)).tenant;
}
