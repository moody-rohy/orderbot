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

  NEXT_PUBLIC_SUPABASE_URL: optional,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: optional,
  SUPABASE_SERVICE_ROLE_KEY: optional,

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

/** Supabase is used when its URL + service role key are present; otherwise the local JSON store. */
export function isSupabaseMode(): boolean {
  const e = env();
  return Boolean(e.NEXT_PUBLIC_SUPABASE_URL && e.SUPABASE_SERVICE_ROLE_KEY);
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
  if (isSupabaseMode() && process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be set in production.");
  }
  return DEV_SESSION_SECRET;
}

/** Show "password is demo1234" on the login page: always locally, opt-in when deployed. */
export function showDemoLoginHint(): boolean {
  return !isSupabaseMode() || env().PUBLIC_DEMO_LOGIN === "true";
}
