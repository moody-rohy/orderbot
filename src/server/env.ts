import { createHmac } from "node:crypto";
import { z } from "zod";

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const envSchema = z.object({
  NODE_ENV: z.string().optional(),
  APP_URL: optional,
  SESSION_SECRET: optional,
  DEMO_TENANT_SLUG: optional,
  LOCAL_DB_PATH: optional,
  /** "true" shows the demo login hint on /login even in Supabase mode (for a public portfolio demo). */
  PUBLIC_DEMO_LOGIN: optional,
  /** Password for /admin (onboard and manage client businesses). Admin is disabled until set. */
  ADMIN_PASSWORD: optional,

  NEXT_PUBLIC_SUPABASE_URL: optional,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: optional,
  SUPABASE_SERVICE_ROLE_KEY: optional,
  // Names used by the Vercel ⇄ Supabase integration and Supabase's newer API keys.
  SUPABASE_URL: optional,
  SUPABASE_SECRET_KEY: optional,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optional,
  // Set automatically by Vercel.
  VERCEL_PROJECT_PRODUCTION_URL: optional,

  WHATSAPP_VERIFY_TOKEN: optional,
  WHATSAPP_APP_SECRET: optional,
  WHATSAPP_PHONE_NUMBER_ID: optional,
  WHATSAPP_ACCESS_TOKEN: optional,
  WHATSAPP_GRAPH_VERSION: optional,

  GOOGLE_SHEETS_ENABLED: optional,
  GOOGLE_SERVICE_ACCOUNT_EMAIL: optional,
  GOOGLE_PRIVATE_KEY: optional,
  GOOGLE_SHEETS_SPREADSHEET_ID: optional,
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function env(): Env {
  cached ??= envSchema.parse(process.env);
  return cached;
}

export interface SupabaseConfig {
  url: string;
  /** Server-only key (service_role JWT or sb_secret_…). */
  serviceKey: string;
  /** Browser key (anon JWT or sb_publishable_…), only used for Realtime pings. */
  publicKey: string | undefined;
}

/** Accepts both hand-set names and the ones the Vercel Supabase integration creates. */
export function supabaseConfig(): SupabaseConfig | null {
  const e = env();
  const url = e.NEXT_PUBLIC_SUPABASE_URL ?? e.SUPABASE_URL;
  const serviceKey = e.SUPABASE_SERVICE_ROLE_KEY ?? e.SUPABASE_SECRET_KEY;
  if (!url || !serviceKey) return null;
  return { url, serviceKey, publicKey: e.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
}

/** Supabase is used when its URL + service key are present; otherwise the local JSON store. */
export function isSupabaseMode(): boolean {
  return supabaseConfig() !== null;
}

/** Public base URL: APP_URL, else Vercel's production domain. */
export function configuredAppUrl(): string | undefined {
  const e = env();
  const url = e.APP_URL ?? (e.VERCEL_PROJECT_PRODUCTION_URL ? `https://${e.VERCEL_PROJECT_PRODUCTION_URL}` : undefined);
  return url?.replace(/\/+$/, "");
}

export function isSheetsEnabled(): boolean {
  const e = env();
  return e.GOOGLE_SHEETS_ENABLED === "true" && Boolean(e.GOOGLE_SERVICE_ACCOUNT_EMAIL && e.GOOGLE_PRIVATE_KEY);
}

export const DEFAULT_DEMO_SLUG = "mamak-corner-bukit-jalil";

export function demoTenantSlug(): string {
  return env().DEMO_TENANT_SLUG ?? DEFAULT_DEMO_SLUG;
}

const DEV_SESSION_SECRET = "orderbot-local-dev-secret-change-me-in-production";

export function sessionSecret(): string {
  const secret = env().SESSION_SECRET;
  if (secret) return secret;
  // In production without SESSION_SECRET, derive one from the (already secret) Supabase server key,
  // so a deploy works with only the Supabase integration's variables.
  const supabase = supabaseConfig();
  if (supabase) return createHmac("sha256", supabase.serviceKey).update("orderbot-session-v1").digest("base64url");
  return DEV_SESSION_SECRET;
}

/** Show "password is demo1234" on the login page: always locally, opt-in when deployed. */
export function showDemoLoginHint(): boolean {
  return !isSupabaseMode() || env().PUBLIC_DEMO_LOGIN === "true";
}
