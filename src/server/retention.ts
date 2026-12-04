import { getStore } from "./store";

const DAY_MS = 24 * 60 * 60 * 1000;

/** PDPA retention: anonymise each shop's orders older than its retentionDays. */
export async function runRetention(now = new Date()): Promise<{ tenants: number; anonymised: number }> {
  const store = getStore();
  const tenants = await store.listTenants();
  let anonymised = 0;
  for (const tenant of tenants) {
    const before = new Date(now.getTime() - tenant.settings.retentionDays * DAY_MS);
    anonymised += await store.anonymiseOrdersBefore(tenant.id, before);
  }
  return { tenants: tenants.length, anonymised };
}
