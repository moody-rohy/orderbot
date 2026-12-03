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
