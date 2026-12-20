import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "./password";
import { authenticateAdmin, authenticateTenant, clientIp, lockMessage, WRONG_LOGIN } from "./login-guard";
import { LOGIN_POLICY, lockDurationMs, nextLoginLock } from "./login-policy";
import { createClient } from "./seed/seed";
import { LocalStore } from "./store/local-store";

const MIN = 60_000;
const IP = "203.0.113.7";

describe("login lockout policy", () => {
  it("locks from the 5th failure, doubling from 15 min up to 24 h", () => {
    expect(lockDurationMs(4)).toBe(0);
    expect(lockDurationMs(5)).toBe(15 * MIN);
    expect(lockDurationMs(6)).toBe(30 * MIN);
    expect(lockDurationMs(7)).toBe(60 * MIN);
    expect(lockDurationMs(12)).toBe(24 * 60 * MIN);
    expect(lockDurationMs(1_000_000)).toBe(LOGIN_POLICY.maxLockMs);
  });

  it("starts counting again after a quiet day", () => {
    const t0 = new Date("2026-12-01T00:00:00Z");
    const prev = { failedCount: 9, lockedUntil: null, updatedAt: t0.toISOString() };
    expect(nextLoginLock(prev, new Date(t0.getTime() + 60 * MIN)).failedCount).toBe(10);
    expect(nextLoginLock(prev, new Date(t0.getTime() + 25 * 60 * MIN))).toMatchObject({
      failedCount: 1,
      lockedUntil: null,
    });
  });
});

describe("clientIp", () => {
  const h = (v: string | null) => ({ get: () => v });
  it("takes the first x-forwarded-for value", () => {
    expect(clientIp(h("203.0.113.7, 10.0.0.1"))).toBe("203.0.113.7");
    expect(clientIp(h("2001:db8::1"))).toBe("2001:db8::1");
  });
  it("ignores missing or junk values", () => {
    expect(clientIp(h(null))).toBeNull();
    expect(clientIp(h("<script>"))).toBeNull();
  });
});

describe("lockMessage", () => {
  const now = new Date("2026-12-01T00:00:00Z");
  const at = (ms: number) => new Date(now.getTime() + ms);
  it("rounds up to minutes, and to hours for long locks", () => {
    expect(lockMessage(at(15 * MIN), now)).toBe("Too many attempts, try again in 15 minutes.");
    expect(lockMessage(at(10_000), now)).toBe("Too many attempts, try again in 1 minute.");
    expect(lockMessage(at(24 * 60 * MIN), now)).toBe("Too many attempts, try again in 24 hours.");
  });
});

describe("login brute-force protection", () => {
  const dir = mkdtempSync(join(tmpdir(), "orderbot-login-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  let store: LocalStore;
  let slug: string;
  let password: string;
  let n = 0;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T02:00:00Z"));
    store = new LocalStore(join(dir, `db-${n++}.json`));
    const client = await createClient(store, { name: "Kedai Makan Ali" });
    slug = client.tenant.slug;
    password = client.password;
  });
  afterEach(() => vi.useRealTimers());

  const advance = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));
  const login = (s: string, pw: string, ip: string | null = IP, user = "") => authenticateTenant(store, s, user, pw, ip);
  const fail = async (times: number, s = slug, ip: string | null = IP) => {
    const errors: string[] = [];
    for (let i = 0; i < times; i++) {
      const r = await login(s, "wrong-password", ip);
      expect(r.ok).toBe(false);
      if (!r.ok) errors.push(r.error);
    }
    return errors;
  };

  it("logs in with the right password", async () => {
    const r = await login(slug, password);
    expect(r.ok && r.value.tenant.slug).toBe(slug);
    expect(r.ok && r.value.staff).toBeNull();
    const asOwner = await login(slug, password, IP, " Owner ");
    expect(asOwner.ok && asOwner.value.staff).toBeNull();
  });

  it("staff log in with their own username and password, only on Premium", async () => {
    // A fresh IP per attempt: this test is about who may log in, not the IP throttle.
    let k = 20;
    const ip = () => `198.51.100.${k++}`;
    const tenant = (await store.getTenantBySlug(slug))!;
    const staff = (await store.createStaff(tenant.id, "aminah", hashPassword("staff-pass-1")))!;
    expect(await store.createStaff(tenant.id, "aminah", hashPassword("x"))).toBeNull(); // unique per shop

    // Kedai trial: no staff logins yet.
    expect(await login(slug, "staff-pass-1", ip(), "aminah")).toEqual({ ok: false, error: WRONG_LOGIN });
    await store.updateTenant(tenant.id, { plan: "premium" });
    const ok = await login(slug, "staff-pass-1", ip(), "AMINAH");
    expect(ok.ok && ok.value.staff?.id).toBe(staff.id);

    // Wrong password, unknown user, the owner's password under a staff name: all the same error.
    expect(await login(slug, "wrong", ip(), "aminah")).toEqual({ ok: false, error: WRONG_LOGIN });
    expect(await login(slug, "staff-pass-1", ip(), "nobody")).toEqual({ ok: false, error: WRONG_LOGIN });
    expect(await login(slug, password, ip(), "aminah")).toEqual({ ok: false, error: WRONG_LOGIN });
    // The staff password doesn't open the owner account.
    expect(await login(slug, "staff-pass-1", ip())).toEqual({ ok: false, error: WRONG_LOGIN });

    // Another shop's staff name doesn't work here.
    const other = await createClient(store, { name: "Kedai Lain" });
    await store.updateTenant(other.tenant.id, { plan: "premium" });
    expect(await login(other.tenant.slug, "staff-pass-1", ip(), "aminah")).toEqual({ ok: false, error: WRONG_LOGIN });

    await store.deleteStaff(tenant.id, staff.id);
    expect((await login(slug, "staff-pass-1", ip(), "aminah")).ok).toBe(false);
  });

  it("locks after 5 failures, even for the right password", async () => {
    const errors = await fail(5);
    expect(errors.slice(0, 4)).toEqual(Array(4).fill(WRONG_LOGIN));
    expect(errors[4]).toBe("Too many attempts, try again in 15 minutes.");
    expect(await login(slug, password)).toEqual({ ok: false, error: "Too many attempts, try again in 15 minutes." });
    expect((await store.getLoginLock(`tenant:${slug}`))?.failedCount).toBe(5);
  });

  it("unlocks after the lock expires, then doubles the next lock", async () => {
    await fail(5);
    advance(14 * MIN);
    expect(await login(slug, password)).toEqual({ ok: false, error: "Too many attempts, try again in 1 minute." });
    advance(1 * MIN + 1);
    expect(await fail(1)).toEqual(["Too many attempts, try again in 30 minutes."]);
    advance(30 * MIN + 1);
    expect((await login(slug, password)).ok).toBe(true);
  });

  it("clears the count on success", async () => {
    await fail(4);
    expect((await login(slug, password)).ok).toBe(true);
    expect(await store.getLoginLock(`tenant:${slug}`)).toBeNull();
    // Use a fresh IP so only the account count is under test.
    expect(await fail(4, slug, "198.51.100.1")).toEqual(Array(4).fill(WRONG_LOGIN));
  });

  it("treats an unknown business ID exactly like a wrong password", async () => {
    const known = await fail(6, slug, "198.51.100.1");
    const unknown = await fail(6, "kedai-tak-wujud", "198.51.100.2");
    expect(unknown).toEqual(known);
    expect((await store.getLoginLock("tenant:kedai-tak-wujud"))?.failedCount).toBe(5);
    // Locked or not, the unknown slug never logs in.
    advance(25 * 60 * MIN); // past the lock and the reset window
    expect(await login("kedai-tak-wujud", password, "198.51.100.3")).toEqual({ ok: false, error: WRONG_LOGIN });
  });

  it("locks an IP that guesses across many business IDs", async () => {
    // A shared mobile IP (CGNAT) survives a lot of strangers' typos…
    for (let i = 0; i < 29; i++) await fail(1, `kedai-${i}`);
    expect((await login(slug, password)).ok).toBe(true);
    // …but 30 failures pause it for 15 minutes.
    await fail(1, "kedai-29");
    expect(await login(slug, password)).toEqual({ ok: false, error: "Too many attempts, try again in 15 minutes." });
    // Another IP can still log in to the same shop.
    expect((await login(slug, password, "198.51.100.9")).ok).toBe(true);
    // ...and that success doesn't clear the guessing IP's record.
    expect((await store.getLoginLock(`ip:${IP}`))?.failedCount).toBe(30);
  });

  it("still works without an IP header (local dev)", async () => {
    expect(await fail(5, slug, null)).toContain("Too many attempts, try again in 15 minutes.");
    expect((await login(slug, password, null)).ok).toBe(false);
  });

  it("locks the admin login too", async () => {
    const check = (pw: string) => pw === "admin-secret";
    for (let i = 0; i < 4; i++) {
      expect(await authenticateAdmin(store, "nope", IP, check)).toEqual({ ok: false, error: "Wrong admin password." });
    }
    expect((await authenticateAdmin(store, "nope", IP, check)).ok).toBe(false);
    expect(await authenticateAdmin(store, "admin-secret", "198.51.100.4", check)).toEqual({
      ok: false,
      error: "Too many attempts, try again in 15 minutes.",
    });
    advance(15 * MIN + 1);
    expect(await authenticateAdmin(store, "admin-secret", "198.51.100.4", check)).toEqual({ ok: true, value: true });
    expect(await store.getLoginLock("admin")).toBeNull();
  });
});
