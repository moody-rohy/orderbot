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
    expect(rls.rows.map((r) => r.relname).sort()).toEqual([
      "admin_alerts",
      "audit_log",
      "categories",
      "conversations",
      "login_attempts",
      "menu_items",
      "option_groups",
      "options",
      "orders",
      "owner_chats",
      "owner_link_codes",
      "rate_limits",
      "tenant_users",
      "tenants",
      "web_outbox",
    ]);
    expect(rls.rows.every((r) => r.relrowsecurity)).toBe(true);

    await expect(db.query(`insert into orders (tenant_id, order_number, channel, chat_id, lang, customer_name, customer_phone, fulfilment, lines, subtotal_cents, total_cents, estimated_ready_at, status)
      values ($1, 9, 'fax', 'x', 'en', 'a', 'b', 'pickup', '[]', 0, 0, now(), 'new')`, [tenantId])).rejects.toThrow();
    // Mandarin orders are allowed (20261205030000_chinese.sql).
    await db.query(`insert into orders (tenant_id, order_number, channel, chat_id, lang, customer_name, customer_phone, fulfilment, lines, subtotal_cents, total_cents, estimated_ready_at, status)
      values ($1, 9, 'telegram', 'x', 'zh', 'a', 'b', 'pickup', '[]', 0, 0, now(), 'new')`, [tenantId]);
    // The generated demo seed applies on top and is idempotent.
    const seed = readFileSync(join(__dirname, "seed.sql"), "utf8");
    await db.exec(seed);
    await db.exec(seed);
    const counts = await db.query<{ n: number }>(
      `select count(*)::int as n from orders where tenant_id = '00000000-0000-4000-8000-000000000001'`,
    );
    expect(counts.rows[0].n).toBe(60);
    const optionCounts = await db.query<{ groups: number; options: number }>(
      `select (select count(*)::int from option_groups) as groups, (select count(*)::int from options) as options`,
    );
    expect(optionCounts.rows[0]).toEqual({ groups: 3, options: 7 });
    // Existing shops (the seeded demo) default to premium + active; bad values are refused.
    const demo = await db.query<{ plan: string; status: string }>(`select plan, status from tenants where id = '00000000-0000-4000-8000-000000000001'`);
    expect(demo.rows[0]).toEqual({ plan: "premium", status: "active" });
    await expect(db.query(`update tenants set plan = 'gold' where id = $1`, [tenantId])).rejects.toThrow();
    await expect(db.query(`update tenants set status = 'paused' where id = $1`, [tenantId])).rejects.toThrow();
    // Bot usernames are plain Telegram usernames only (they end up in a poster link).
    await db.query(`update tenants set telegram_bot_username = 'Kedai_Ali_Bot' where id = $1`, [tenantId]);
    await expect(db.query(`update tenants set telegram_bot_username = 'x/../y' where id = $1`, [tenantId])).rejects.toThrow();

    // Operator alerts: the first occurrence is sent, repeats inside the window are only counted.
    const alert = async (scope: string, window = 1800) =>
      (await db.query<{ send: boolean }>(`select record_admin_alert($1, 'send_failed', 'kedai-ali', 'boom', $2) as send`, [scope, window])).rows[0].send;
    expect(await alert(tenantId)).toBe(true);
    expect(await alert(tenantId)).toBe(false);
    expect(await alert("global")).toBe(true);
    await db.query(`update admin_alerts set last_sent_at = now() - interval '31 minutes' where scope = $1`, [tenantId]);
    expect(await alert(tenantId)).toBe(true);
    expect((await db.query<{ count: number }>(`select count from admin_alerts where scope = $1`, [tenantId])).rows[0].count).toBe(3);
    await db.close();
  });

  it("option groups and options check their ranges and go with their item", async () => {
    const db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;`);
    const dir = join(__dirname, "migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(join(dir, file), "utf8"));
    }
    const tenantId = (
      await db.query<{ id: string }>(
        `insert into tenants (slug, settings, dashboard_password_hash, telegram_webhook_secret)
         values ('kedai-ali', '{}'::jsonb, 'x', 'y') returning id`,
      )
    ).rows[0].id;
    const categoryId = (
      await db.query<{ id: string }>(`insert into categories (tenant_id, name_en, name_ms) values ($1, 'Drinks', 'Minuman') returning id`, [
        tenantId,
      ])
    ).rows[0].id;
    const itemId = (
      await db.query<{ id: string }>(
        `insert into menu_items (tenant_id, category_id, name_en, name_ms, price_cents) values ($1, $2, 'Teh', 'Teh', 250) returning id`,
        [tenantId, categoryId],
      )
    ).rows[0].id;
    const groupId = (
      await db.query<{ id: string }>(
        `insert into option_groups (tenant_id, item_id, name_en, name_ms, min_select, max_select) values ($1, $2, 'Ice', 'Ais', 1, 1) returning id`,
        [tenantId, itemId],
      )
    ).rows[0].id;
    await db.query(
      `insert into options (tenant_id, group_id, name_en, name_ms, price_delta_cents) values ($1, $2, 'Ice', 'Ais', 50)`,
      [tenantId, groupId],
    );

    // min can't exceed max; prices can't be negative.
    await expect(
      db.query(
        `insert into option_groups (tenant_id, item_id, name_en, name_ms, min_select, max_select) values ($1, $2, 'x', 'x', 3, 2)`,
        [tenantId, itemId],
      ),
    ).rejects.toThrow();
    await expect(
      db.query(`insert into options (tenant_id, group_id, name_en, name_ms, price_delta_cents) values ($1, $2, 'x', 'x', -1)`, [
        tenantId,
        groupId,
      ]),
    ).rejects.toThrow();

    await db.query(`delete from menu_items where id = $1`, [itemId]);
    const left = await db.query<{ n: number }>(
      `select (select count(*) from option_groups)::int + (select count(*) from options)::int as n`,
    );
    expect(left.rows[0].n).toBe(0);
    await db.close();
  });

  it("create_order is idempotent per key and conversations carry a version", async () => {
    const db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;`);
    const dir = join(__dirname, "migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(join(dir, file), "utf8"));
    }
    const tenantId = (
      await db.query<{ id: string }>(
        `insert into tenants (slug, settings, dashboard_password_hash, telegram_webhook_secret)
         values ('kedai-ali', '{}'::jsonb, 'x', 'y') returning id`,
      )
    ).rows[0].id;
    const order = (key: string | null) =>
      JSON.stringify({
        channel: "whatsapp",
        chat_id: "60123",
        lang: "en",
        customer_name: "Ali",
        customer_phone: "0123456789",
        fulfilment: "pickup",
        address: null,
        lines: [],
        subtotal_cents: 0,
        delivery_fee_cents: 0,
        total_cents: 0,
        estimated_ready_at: new Date().toISOString(),
        idempotency_key: key,
      });
    const place = async (key: string | null) =>
      (await db.query<{ id: string; order_number: number }>(`select * from create_order($1, $2::jsonb)`, [tenantId, order(key)]))
        .rows[0];

    const first = await place("k1");
    const again = await place("k1");
    expect(again).toMatchObject({ id: first.id, order_number: 1001 });
    // The duplicate didn't use up an order number; keyless orders still work.
    expect((await place("k2")).order_number).toBe(1002);
    expect((await place(null)).order_number).toBe(1003);
    expect((await place(null)).order_number).toBe(1004);
    // Another tenant may reuse the same key.
    const other = (
      await db.query<{ id: string }>(
        `insert into tenants (slug, settings, dashboard_password_hash, telegram_webhook_secret)
         values ('kedai-abu', '{}'::jsonb, 'x', 'y') returning id`,
      )
    ).rows[0].id;
    const otherOrder = await db.query<{ order_number: number }>(`select * from create_order($1, $2::jsonb)`, [other, order("k1")]);
    expect(otherOrder.rows[0].order_number).toBe(1001);

    // Notes are stored by create_order; orders without one get null; the column caps the length.
    const withNote = (note: string) => JSON.stringify({ ...JSON.parse(order(null)), note });
    const noted = await db.query<{ note: string | null }>(`select * from create_order($1, $2::jsonb)`, [tenantId, withNote("Kurang pedas")]);
    expect(noted.rows[0].note).toBe("Kurang pedas");
    expect((await db.query<{ note: string | null }>(`select note from orders where idempotency_key = 'k1' and tenant_id = $1`, [tenantId])).rows[0].note).toBeNull();
    await expect(db.query(`select * from create_order($1, $2::jsonb)`, [tenantId, withNote("x".repeat(201))])).rejects.toThrow();

    // Pre-orders keep the chosen time; ordinary orders get null.
    expect(noted.rows[0]).toMatchObject({ scheduled_for: null });
    const pre = JSON.stringify({ ...JSON.parse(order(null)), scheduled_for: "2026-12-21T04:30:00Z" });
    const scheduled = await db.query<{ scheduled_for: Date }>(`select * from create_order($1, $2::jsonb)`, [tenantId, pre]);
    expect(new Date(scheduled.rows[0].scheduled_for).toISOString()).toBe("2026-12-21T04:30:00.000Z");

    // Promo codes: the discount and code are kept; orders without one get 0 and null.
    expect(noted.rows[0]).toMatchObject({ discount_cents: 0, promo_code: null });
    const promo = JSON.stringify({ ...JSON.parse(order(null)), discount_cents: 150, promo_code: "RAYA10" });
    const promoted = await db.query(`select * from create_order($1, $2::jsonb)`, [tenantId, promo]);
    expect(promoted.rows[0]).toMatchObject({ discount_cents: 150, promo_code: "RAYA10" });

    // New orders start unpaid; seeded/older rows stay null ("not tracked"); bad values are refused.
    expect(noted.rows[0]).toMatchObject({ payment_status: "unpaid", payment_proof_path: null });
    await db.query(`insert into orders (tenant_id, order_number, channel, chat_id, lang, customer_name, customer_phone, fulfilment, lines, subtotal_cents, total_cents, estimated_ready_at)
      values ($1, 5, 'web', 'x', 'en', 'a', 'b', 'pickup', '[]', 0, 0, now())`, [tenantId]);
    expect((await db.query<{ payment_status: string | null }>(`select payment_status from orders where order_number = 5`)).rows[0].payment_status).toBeNull();
    await expect(db.query(`update orders set payment_status = 'refunded' where tenant_id = $1`, [tenantId])).rejects.toThrow();

    await db.query(`insert into conversations (tenant_id, channel, chat_id, state) values ($1, 'web', 'c', '{}')`, [tenantId]);
    const convo = await db.query<{ version: number }>(`select version from conversations where tenant_id = $1`, [tenantId]);
    expect(convo.rows[0].version).toBe(0);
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
  it("rate_limit_hit counts per key in a fixed window shared by every caller", async () => {
    const db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;`);
    const dir = join(__dirname, "migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(join(dir, file), "utf8"));
    }
    const hit = async (key: string) =>
      (await db.query<{ ok: boolean }>(`select rate_limit_hit($1, 3, 60) as ok`, [key])).rows[0].ok;

    const results = [];
    for (let i = 0; i < 5; i++) results.push(await hit("chat:203.0.113.7"));
    expect(results).toEqual([true, true, true, false, false]);
    expect(await hit("chat:203.0.113.8")).toBe(true);

    // Once the window has passed, the next hit starts a new one.
    await db.query(`update rate_limits set window_start = now() - interval '61 seconds' where key = $1`, ["chat:203.0.113.7"]);
    expect(await hit("chat:203.0.113.7")).toBe(true);
    expect((await db.query<{ count: number }>(`select count from rate_limits where key = $1`, ["chat:203.0.113.7"])).rows[0].count).toBe(1);
    await db.close();
  });

  it("take_stock counts portions down per tenant and sells out at 0", async () => {
    const db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;`);
    const dir = join(__dirname, "migrations");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(readFileSync(join(dir, file), "utf8"));
    }
    const tenant = async (slug: string) =>
      (await db.query<{ id: string }>(`insert into tenants (slug, settings, dashboard_password_hash, telegram_webhook_secret) values ($1, '{}'::jsonb, 'x', 'y') returning id`, [slug])).rows[0].id;
    const [a, b] = [await tenant("kedai-a"), await tenant("kedai-b")];
    const item = async (t: string, stock: number | null) => {
      const cat = (await db.query<{ id: string }>(`insert into categories (tenant_id, name_en, name_ms) values ($1, 'Food', 'Makanan') returning id`, [t])).rows[0].id;
      return (await db.query<{ id: string }>(`insert into menu_items (tenant_id, category_id, name_en, name_ms, price_cents, stock) values ($1, $2, 'Nasi', 'Nasi', 500, $3) returning id`, [t, cat, stock])).rows[0].id;
    };
    const [counted, uncounted, other] = [await item(a, 3), await item(a, null), await item(b, 5)];
    // Item descriptions are capped at 200 characters.
    const described = await item(a, null);
    await db.query(`update menu_items set description_en = 'Rice, sambal, egg' where id = $1`, [described]);
    await expect(db.query(`update menu_items set description_ms = $2 where id = $1`, [described, "x".repeat(201)])).rejects.toThrow();
    // Ratings are 1–5.
    const ratingCol = await db.query<{ data_type: string }>(`select data_type from information_schema.columns where table_name = 'orders' and column_name = 'rating'`);
    expect(ratingCol.rows[0]?.data_type).toBe("smallint");
    const take = (t: string, lines: Array<{ item_id: string; qty: number }>) => db.query(`select take_stock($1, $2::jsonb)`, [t, JSON.stringify(lines)]);
    const row = async (id: string) => (await db.query<{ stock: number | null; sold_out: boolean }>(`select stock, sold_out from menu_items where id = $1`, [id])).rows[0];

    await take(a, [{ item_id: counted, qty: 1 }, { item_id: counted, qty: 1 }, { item_id: uncounted, qty: 4 }, { item_id: other, qty: 2 }]);
    expect(await row(counted)).toEqual({ stock: 1, sold_out: false });
    expect(await row(uncounted)).toEqual({ stock: null, sold_out: false });
    expect(await row(other)).toEqual({ stock: 5, sold_out: false }); // another shop's item is untouched
    await take(a, [{ item_id: counted, qty: 2 }]);
    expect(await row(counted)).toEqual({ stock: 0, sold_out: true });
    await expect(db.query(`update menu_items set stock = -1 where id = $1`, [counted])).rejects.toThrow();
    await db.close();
  });
});
