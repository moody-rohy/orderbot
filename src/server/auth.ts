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

/*
 * Support login ("Open dashboard as this shop" in /admin): its own cookie, signing key and a
 * 30-minute life. Only startSupportSession, called after requireAdmin, can mint one. While it is
 * valid it wins over the owner session, and the dashboard shows a red banner.
 */
export const SUPPORT_COOKIE = "orderbot_support";
export const SUPPORT_TTL_MS = 30 * 60 * 1000;
const supportSecret = () => `${sessionSecret()}:support`;

export async function startSupportSession(tenantId: string): Promise<void> {
  (await cookies()).set(SUPPORT_COOKIE, createSessionToken(tenantId, supportSecret(), Date.now(), SUPPORT_TTL_MS), {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SUPPORT_TTL_MS / 1000,
  });
}

export async function endSupportSession(): Promise<void> {
  (await cookies()).delete(SUPPORT_COOKIE);
}

export interface DashboardSession {
  tenant: Tenant;
  /** True when the platform admin is looking at this shop through a support login. */
  support: boolean;
  /** Unix ms when the session ends (support sessions only matter here). */
  expiresAt: number;
}

export async function currentSession(): Promise<DashboardSession | null> {
  const jar = await cookies();
  const support = readSessionToken(jar.get(SUPPORT_COOKIE)?.value, supportSecret());
  if (support) {
    const tenant = await getStore().getTenant(support.tenantId);
    if (tenant) return { tenant, support: true, expiresAt: support.exp };
  }
  const session = readSessionToken(jar.get(SESSION_COOKIE)?.value, sessionSecret());
  if (!session) return null;
  const tenant = await getStore().getTenant(session.tenantId);
  return tenant ? { tenant, support: false, expiresAt: session.exp } : null;
}

/** Returns the logged-in tenant (or the one being supported) or null. */
export async function currentTenant(): Promise<Tenant | null> {
  return (await currentSession())?.tenant ?? null;
}

/** For pages and server actions: the logged-in tenant, or redirect to /login. */
export async function requireTenant(): Promise<Tenant> {
  const tenant = await currentTenant();
  if (!tenant) redirect("/login");
  return tenant;
}
