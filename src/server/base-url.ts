import "server-only";
import { headers } from "next/headers";
import { configuredAppUrl } from "./env";

/** Public URL of this deployment: APP_URL / Vercel's domain, else the current request's host. */
export async function requestBaseUrl(): Promise<string> {
  const configured = configuredAppUrl();
  if (configured) return configured;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
}
