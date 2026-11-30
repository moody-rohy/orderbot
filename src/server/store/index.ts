import { env, isSupabaseMode } from "../env";
import { seedDemoTenant } from "../seed/seed";
import { LocalStore } from "./local-store";
import { SupabaseStore } from "./supabase-store";
import type { Store } from "./types";

export type { Store } from "./types";

const globalForStore = globalThis as unknown as { __orderbotStore?: Store };

/** One store per process. Supabase when configured, otherwise a seeded local JSON file. */
export function getStore(): Store {
  if (globalForStore.__orderbotStore) return globalForStore.__orderbotStore;

  const e = env();
  const store: Store = isSupabaseMode()
    ? new SupabaseStore(e.NEXT_PUBLIC_SUPABASE_URL!, e.SUPABASE_SERVICE_ROLE_KEY!)
    : new LocalStore(e.LOCAL_DB_PATH ?? ".data/local-db.json", async (s) => {
        await seedDemoTenant(s);
      });

  globalForStore.__orderbotStore = store;
  return store;
}
