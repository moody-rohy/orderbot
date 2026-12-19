import { fileStorage } from "./files";
import { getStore } from "./store";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * PDPA retention: for each shop, deletes payment-proof screenshots on orders older than its
 * retentionDays, then anonymises those orders. Files go first: if the delete fails the job
 * throws before the paths are cleared, so tomorrow's run retries instead of orphaning them.
 */
export async function runRetention(now = new Date()): Promise<{ tenants: number; anonymised: number; proofsDeleted: number }> {
  const store = getStore();
  const tenants = await store.listTenants();
  let anonymised = 0;
  let proofsDeleted = 0;
  for (const tenant of tenants) {
    const before = new Date(now.getTime() - tenant.settings.retentionDays * DAY_MS);
    const proofs = await store.proofPathsBefore(tenant.id, before);
    if (proofs.length > 0) {
      await fileStorage().remove("payment-proofs", proofs);
      proofsDeleted += proofs.length;
    }
    anonymised += await store.anonymiseOrdersBefore(tenant.id, before);
  }
  // Web chat rate-limit windows last minutes; anything a day old is dead weight.
  await store.pruneRateLimits(new Date(now.getTime() - DAY_MS));
  return { tenants: tenants.length, anonymised, proofsDeleted };
}
