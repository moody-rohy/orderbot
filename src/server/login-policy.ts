/**
 * Login lockout policy, shared by both stores. LocalStore applies it with
 * `nextLoginLock`; SupabaseStore passes the same numbers to the
 * `record_login_failure` SQL function, which mirrors this logic atomically.
 */
export const LOGIN_POLICY = {
  /** Failures before the first lock. */
  threshold: 5,
  /** First lock length; doubles with every further failure. */
  baseLockMs: 15 * 60_000,
  maxLockMs: 24 * 60 * 60_000,
  /** A key with no failures for this long starts counting from zero again. */
  resetAfterMs: 24 * 60 * 60_000,
  /**
   * Failures from one IP before it is paused. Much higher than an account's 5, because many
   * phones on one mobile carrier share an IP (CGNAT): real owners there mustn't be locked out
   * by strangers' typos. Each account still locks after 5 on its own.
   */
  ipThreshold: 30,
  /** An IP over its threshold is paused this long after its latest failure (no doubling). */
  ipLockMs: 15 * 60_000,
} as const;

export type LoginPolicy = typeof LOGIN_POLICY;

export interface LoginLock {
  failedCount: number;
  /** ISO time, or null when not locked. */
  lockedUntil: string | null;
  updatedAt: string;
}

/** Lock length after `failedCount` failures: 0 below the threshold, then 15 min doubling to 24 h. */
export function lockDurationMs(failedCount: number, policy: LoginPolicy = LOGIN_POLICY): number {
  if (failedCount < policy.threshold) return 0;
  const doublings = Math.min(failedCount - policy.threshold, 20); // 2^20 × 15 min is far past the cap
  return Math.min(policy.baseLockMs * 2 ** doublings, policy.maxLockMs);
}

/** When an IP's pause ends, or null: only past ipThreshold, and a flat 15 min from its latest failure. */
export function ipLockedUntil(lock: LoginLock | null, policy: LoginPolicy = LOGIN_POLICY): string | null {
  if (!lock || lock.failedCount < policy.ipThreshold) return null;
  return new Date(Date.parse(lock.updatedAt) + policy.ipLockMs).toISOString();
}

/** State after one more failed attempt at `now`. */
export function nextLoginLock(prev: LoginLock | null, now: Date, policy: LoginPolicy = LOGIN_POLICY): LoginLock {
  const stale = !prev || now.getTime() - Date.parse(prev.updatedAt) > policy.resetAfterMs;
  const failedCount = (stale ? 0 : prev.failedCount) + 1;
  const lockMs = lockDurationMs(failedCount, policy);
  return {
    failedCount,
    lockedUntil: lockMs ? new Date(now.getTime() + lockMs).toISOString() : null,
    updatedAt: now.toISOString(),
  };
}
