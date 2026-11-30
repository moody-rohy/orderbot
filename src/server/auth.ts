import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Tenant } from "@/core/domain";
import { sessionSecret } from "./env";
import { createSessionToken, readSessionToken, SESSION_TTL_MS } from "./session";
import { getStore } from "./store";

export const SESSION_COOKIE = "orderbot_session";

export async function startSession(tenantId: string): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, createSessionToken(tenantId, sessionSecret()), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Returns the logged-in tenant or null. */
export async function currentTenant(): Promise<Tenant | null> {
  const session = readSessionToken((await cookies()).get(SESSION_COOKIE)?.value, sessionSecret());
  if (!session) return null;
  return getStore().getTenant(session.tenantId);
}

/** For pages and server actions: the logged-in tenant, or redirect to /login. */
export async function requireTenant(): Promise<Tenant> {
  const tenant = await currentTenant();
  if (!tenant) redirect("/login");
  return tenant;
}
