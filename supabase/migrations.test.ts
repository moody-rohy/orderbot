import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { LOGIN_POLICY, lockDurationMs } from "../src/server/login-policy";

/** Applies the real migrations to an in-process Postgres (PGlite) and exercises create_order. */
describe("supabase migrations", () => {
  it("apply cleanly and number orders per tenant atomically", async () => {
    const db = new PGlite();
    // Roles that exist on every Supabase project.
    await db.exec(`create role anon; create role authenticated; create role service_role;`);

    const dir = join(__dirname, "migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(join(dir, file), "utf8"));
    }

    const tenant = await db.query<{ id: string }>(
      `insert into tenants (slug, settings, dashboard_password_hash, telegram_webhook_secret)
       values ('kedai-ali', '{}'::jsonb, 'x', 'y') returning id`,
    );
    const tenantId = tenant.rows[0].id;
    const order = {
      channel: "telegram",
      chat_id: "42",
      lang: "ms",
      customer_name: "Ali",
      customer_phone: "0123456789",
      fulfilment: "pickup",
      address: null,
      lines: [{ itemId: "x", nameEn: "Teh", nameMs: "Teh", unitPriceCents: 250, qty: 2 }],
      subtotal_cents: 500,
      delivery_fee_cents: 0,
      total_cents: 500,
      estimated_ready_at: new Date().toISOString(),
    };

    const first = await db.query<{ order_number: number; status: string; lines: unknown }>(
      `select * from create_order($1, $2::jsonb)`,
      [tenantId, JSON.stringify(order)],
    );
    const second = await db.query<{ order_number: number }>(`select * from create_order($1, $2::jsonb)`, [
      tenantId,
      JSON.stringify(order),
    ]);
    expect(first.rows[0]).toMatchObject({ order_number: 1001, status: "new" });
    expect(second.rows[0].order_number).toBe(1002);

    const rls = await db.query<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`,
    );
    expect(rls.rows.length).toBe(7);
    expect(rls.rows.every((r) => r.relrowsecurity)).toBe(true);

    await expect(db.query(`insert into orders (tenant_id, order_number, channel, chat_id, lang, customer_name, customer_phone, fulfilment, lines, subtotal_cents, total_cents, estimated_ready_at, status)
      values ($1, 9, 'fax', 'x', 'en', 'a', 'b', 'pickup', '[]', 0, 0, now(), 'new')`, [tenantId])).rejects.toThrow();
    // The generated demo seed applies on top and is idempotent.
    const seed = readFileSync(join(__dirname, "seed.sql"), "utf8");
    await db.exec(seed);
    await db.exec(seed);
    const counts = await db.query<{ n: number }>(
      `select count(*)::int as n from orders where tenant_id = '00000000-0000-4000-8000-000000000001'`,
    );
    expect(counts.rows[0].n).toBe(60);
    await db.close();
  });

  it("record_login_failure locks like LOGIN_POLICY", async () => {
    const db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;`);
    const dir = join(__dirname, "migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(join(dir, file), "utf8"));
    }
    const fail = async (key: string) =>
      (
        await db.query<{ failed_count: number; lock_seconds: number | null }>(
          `select failed_count, extract(epoch from locked_until - updated_at)::int as lock_seconds
           from record_login_failure($1, $2, $3, $4, $5)`,
          [key, LOGIN_POLICY.threshold, LOGIN_POLICY.baseLockMs / 1000, LOGIN_POLICY.maxLockMs / 1000, LOGIN_POLICY.resetAfterMs / 1000],
        )
      ).rows[0];

    const results = [];
    for (let i = 0; i < 7; i++) results.push(await fail("tenant:kedai-ali"));
    expect(results.map((r) => r.failed_count)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(results.map((r) => r.lock_seconds)).toEqual([
      null,
      null,
      null,
      null,
      ...[5, 6, 7].map((n) => lockDurationMs(n) / 1000),
    ]);

    // Huge counts stay capped instead of overflowing.
    await db.query(`update login_attempts set failed_count = 100000 where key = 'tenant:kedai-ali'`);
    expect((await fail("tenant:kedai-ali")).lock_seconds).toBe(LOGIN_POLICY.maxLockMs / 1000);

    // A key idle for longer than the reset window starts again from 1, unlocked.
    await db.query(`update login_attempts set updated_at = now() - interval '25 hours' where key = 'tenant:kedai-ali'`);
    expect(await fail("tenant:kedai-ali")).toEqual({ failed_count: 1, lock_seconds: null });
    await db.close();
  });
});
