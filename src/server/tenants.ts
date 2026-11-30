import type { Tenant } from "@/core/domain";
import { demoTenantSlug } from "./env";
import { getStore } from "./store";

/** Tenant for the public /demo simulator: ?tenant=slug, else the configured demo tenant, else the first one. */
export async function resolveDemoTenant(slug?: string | null): Promise<Tenant | null> {
  const store = getStore();
  if (slug) {
    const bySlug = await store.getTenantBySlug(slug);
    if (bySlug) return bySlug;
  }
  return (await store.getTenantBySlug(demoTenantSlug())) ?? (await store.listTenants())[0] ?? null;
}
