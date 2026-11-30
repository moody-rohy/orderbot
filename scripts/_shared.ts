import { existsSync } from "node:fs";
import { configuredAppUrl, env, isSupabaseMode } from "@/server/env";

// Load .env.local for CLI scripts (Next.js does this itself for the app). env() is read lazily, so this runs first.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

export function appUrl(override?: string): string | undefined {
  return override?.replace(/\/+$/, "") ?? configuredAppUrl();
}

export function describeStore(): string {
  return isSupabaseMode() ? "Supabase" : `local file (${env().LOCAL_DB_PATH ?? ".data/local-db.json"})`;
}

export function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}
