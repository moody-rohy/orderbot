import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { safeEqual } from "./crypto-utils";
import { env, sessionSecret } from "./env";
import { createSessionToken, readSessionToken, SESSION_TTL_MS } from "./session";

/*
 * Platform-owner access for /admin. Separate cookie and signing key from business dashboards,
 * so a business login can never reach admin and vice versa.
 */
const ADMIN_COOKIE = "orderbot_admin";
const ADMIN_SUBJECT = "platform-admin";
const adminSecret = () => `${sessionSecret()}:admin`;

export function isAdminConfigured(): boolean {
  return Boolean(env().ADMIN_PASSWORD);
}

export function checkAdminPassword(password: string): boolean {
  return safeEqual(password, env().ADMIN_PASSWORD);
}

export async function startAdminSession(): Promise<void> {
  (await cookies()).set(ADMIN_COOKIE, createSessionToken(ADMIN_SUBJECT, adminSecret()), {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/admin",
    maxAge: SESSION_TTL_MS / 1000 / 7, // 1 day
  });
}

export async function endAdminSession(): Promise<void> {
  (await cookies()).delete({ name: ADMIN_COOKIE, path: "/admin" });
}

export async function isAdmin(): Promise<boolean> {
  if (!isAdminConfigured()) return false;
  const session = readSessionToken((await cookies()).get(ADMIN_COOKIE)?.value, adminSecret());
  return session?.tenantId === ADMIN_SUBJECT;
}

export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) redirect("/admin");
}
