import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Tenant } from "@/core/domain";
import { can, type Permission, type Role } from "@/core/permissions";
import { PLAN_LIMITS } from "@/core/plans";
import type { StaffUser } from "./store/types";
import { sessionSecret } from "./env";
import { createSessionToken, passwordTag, readSessionToken, SESSION_TTL_MS } from "./session";
import { getStore } from "./store";

export const SESSION_COOKIE = "orderbot_session";

/** Owner session, or a staff session when `staff` is given. */
export async function startSession(tenantId: string, staff?: StaffUser | null): Promise<void> {
  const who = staff ? { user: staff.id, tag: passwordTag(staff.passwordHash) } : undefined;
  (await cookies()).set(SESSION_COOKIE, createSessionToken(tenantId, sessionSecret(), Date.now(), SESSION_TTL_MS, who), {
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
  /** Support logins act as the owner. */
  role: Role;
  /** "owner", or the staff username. */
  username: string;
}

export async function currentSession(): Promise<DashboardSession | null> {
  const jar = await cookies();
  const support = readSessionToken(jar.get(SUPPORT_COOKIE)?.value, supportSecret());
  if (support) {
    const tenant = await getStore().getTenant(support.tenantId);
    if (tenant) return { tenant, support: true, expiresAt: support.exp, role: "owner", username: "owner" };
  }
  const session = readSessionToken(jar.get(SESSION_COOKIE)?.value, sessionSecret());
  if (!session) return null;
  const tenant = await getStore().getTenant(session.tenantId);
  if (!tenant) return null;
  if (!session.user) return { tenant, support: false, expiresAt: session.exp, role: "owner", username: "owner" };
  // Staff: re-checked on every request, so removing them, resetting their password or the shop
  // leaving Premium ends their session at once.
  if (!PLAN_LIMITS[tenant.plan].staffLogins) return null;
  const staff = await getStore().getStaff(tenant.id, { id: session.user });
  if (!staff || passwordTag(staff.passwordHash) !== session.tag) return null;
  return { tenant, support: false, expiresAt: session.exp, role: "staff", username: staff.username };
}

/** For pages and server actions: the session, or /login; without `permission`, back to /dashboard. */
export async function requireSession(permission: Permission): Promise<DashboardSession> {
  const session = await currentSession();
  if (!session) redirect("/login");
  if (!can(session.role, permission)) redirect("/dashboard");
  return session;
}

/** For API routes: the session if it has `permission`, else a 401/403 status. */
export async function sessionFor(permission: Permission): Promise<DashboardSession | 401 | 403> {
  const session = await currentSession();
  if (!session) return 401;
  return can(session.role, permission) ? session : 403;
}



/** For pages and server actions: the tenant, if this login has `permission` (see requireSession). */
export async function requireTenant(permission: Permission): Promise<Tenant> {
  return (await requireSession(permission)).tenant;
}
