import type { Tenant } from "@/core/domain";
import { OWNER_USERNAME } from "@/core/permissions";
import { PLAN_LIMITS } from "@/core/plans";
import { hashPassword, randomToken, verifyPassword } from "./password";
import { ipLockedUntil, type LoginLock } from "./login-policy";
import type { StaffUser, Store } from "./store/types";

/*
 * Brute-force protection for /login and /admin. Kept free of Next imports so it
 * can be unit-tested with a LocalStore; the server actions pass in the client IP.
 */

export const WRONG_LOGIN = "Wrong business ID, username or password.";

/** Verified against when the slug doesn't exist, so unknown slugs cost the same scrypt time. */
const DUMMY_HASH = hashPassword(randomToken());

/** First `x-forwarded-for` value (Vercel sets it), or null if missing or malformed. */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first && first.length <= 64 && /^[0-9a-fA-F:.]+$/.test(first) ? first : null;
}

export function lockMessage(until: Date, now: Date): string {
  const minutes = Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000));
  if (minutes >= 120) return `Too many attempts, try again in ${Math.ceil(minutes / 60)} hours.`;
  return `Too many attempts, try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

type Guarded<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Runs `attempt` unless `accountKey` or the IP is locked. A failure counts against
 * both keys; a success clears only the account key, so one valid login can't wipe
 * an IP's record of guessing other accounts.
 */
export async function withLoginThrottle<T>(
  store: Store,
  accountKey: string,
  ip: string | null,
  wrongMessage: string,
  attempt: () => Promise<T | null>,
  now: () => Date = () => new Date(),
): Promise<Guarded<T>> {
  const keys = ip ? [accountKey, `ip:${ip}`] : [accountKey];

  // The IP key uses its own, looser rule (ipLockedUntil); the account key the stored lock.
  const until = (key: string, lock: LoginLock | null) => (key === accountKey ? (lock?.lockedUntil ?? null) : ipLockedUntil(lock));
  const locks = await Promise.all(keys.map((k) => store.getLoginLock(k)));
  const lockedUntil = latestLock(locks.map((l, i) => until(keys[i], l)), now());
  if (lockedUntil) return { ok: false, error: lockMessage(lockedUntil, now()) };

  const value = await attempt();
  if (value !== null) {
    await store.clearLoginFailures(accountKey);
    return { ok: true, value };
  }

  const after = await Promise.all(keys.map((k) => store.recordLoginFailure(k)));
  const newLock = latestLock(after.map((l, i) => until(keys[i], l)), now());
  return { ok: false, error: newLock ? lockMessage(newLock, now()) : wrongMessage };
}

function latestLock(untils: Array<string | null>, now: Date): Date | null {
  const active = untils
    .filter((u): u is string => Boolean(u))
    .map((u) => new Date(u))
    .filter((d) => d.getTime() > now.getTime());
  return active.length ? new Date(Math.max(...active.map((d) => d.getTime()))) : null;
}

/** Business dashboard login. Unknown slugs and wrong passwords are indistinguishable. */
/**
 * Dashboard login. Username "" or "owner" is the shop owner (tenants.dashboard_password_hash);
 * anything else is a staff user, allowed only while the shop's plan has staff logins.
 * Exactly one scrypt check runs whatever is wrong, so timing doesn't reveal which part was.
 * All usernames of one shop share the shop's throttle key.
 */
export async function authenticateTenant(
  store: Store,
  slug: string,
  username: string,
  password: string,
  ip: string | null,
  now?: () => Date,
): Promise<Guarded<{ tenant: Tenant; staff: StaffUser | null }>> {
  const user = username.trim().toLowerCase() || OWNER_USERNAME;
  return withLoginThrottle(
    store,
    `tenant:${slug}`,
    ip,
    WRONG_LOGIN,
    async () => {
      const tenant = await store.getTenantBySlug(slug);
      if (user === OWNER_USERNAME) {
        const valid = verifyPassword(password, tenant?.dashboardPasswordHash ?? DUMMY_HASH);
        return tenant && valid ? { tenant, staff: null } : null;
      }
      const staff = tenant && PLAN_LIMITS[tenant.plan].staffLogins ? await store.getStaff(tenant.id, { username: user }) : null;
      const valid = verifyPassword(password, staff?.passwordHash ?? DUMMY_HASH);
      return tenant && staff && valid ? { tenant, staff } : null;
    },
    now,
  );
}

/** Platform admin login; `check` compares against ADMIN_PASSWORD. */
export async function authenticateAdmin(
  store: Store,
  password: string,
  ip: string | null,
  check: (password: string) => boolean,
  now?: () => Date,
): Promise<Guarded<true>> {
  return withLoginThrottle(store, "admin", ip, "Wrong admin password.", async () => (check(password) ? true : null), now);
}
