import { env, supabaseConfig } from "../env";
import { seedDemoTenant } from "../seed/seed";
import { LocalStore } from "./local-store";
import { SupabaseStore } from "./supabase-store";
import type { Store } from "./types";

export type { Store } from "./types";

const globalForStore = globalThis as unknown as { __orderbotStore?: Store };

/** One store per process. Supabase when configured, otherwise a seeded local JSON file. */
export function getStore(): Store {
  if (globalForStore.__orderbotStore) return globalForStore.__orderbotStore;

  const supabase = supabaseConfig();
  const store: Store = supabase
    ? new SupabaseStore(supabase.url, supabase.serviceKey)
    : new LocalStore(env().LOCAL_DB_PATH ?? ".data/local-db.json", async (s) => {
        await seedDemoTenant(s);
      });

  globalForStore.__orderbotStore = store;
  return store;
}
