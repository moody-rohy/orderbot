# OrderBot — Improvement Script for Claude Code

This file is the work plan for improving OrderBot. Put it in the repo root next to `PLAN.md` and give Claude Code one task at a time (see "How to run this" at the bottom).

It is written against the code as of commit `6c65ecf`: Next.js 16.4 App Router, pure engine in `src/core/engine`, `Store` interface with `LocalStore` + `SupabaseStore`, one migration `supabase/migrations/20261201000000_init.sql`, 42 Vitest tests + 4 Playwright tests.

## 0. Ground rules (Claude: read before every task)

1. **Read `AGENTS.md` first.** This is Next.js 16. Check `node_modules/next/dist/docs/` before using any Next API you are unsure of. Middleware is `src/proxy.ts`.
2. **Keep the engine pure.** `src/core/**` must not import Next, Supabase, `fetch`, `fs` or `process.env`. New behaviour goes in as data in `EngineContext` / `deps`, and gets engine unit tests.
3. **Both stores, always.** Every new store method or field is added to `src/server/store/types.ts`, `local-store.ts` and `supabase-store.ts`. `npm run dev` with zero accounts must keep working, and `/demo` must keep working.
4. **Schema changes = new migration file.** Never edit `20261201000000_init.sql`. Add `supabase/migrations/<timestamp>_<name>.sql`, keep RLS on with no policies for new tables, and make sure the PGlite migration test applies it. Update `scripts/generate-seed-sql.ts` if seed data changes.
5. **Bilingual by default.** Every new customer-facing string goes in `src/core/engine/i18n.ts` in English and Bahasa Melayu. Dashboard text can stay English.
6. **Platform limits.** Telegram `callback_data` ≤ 64 bytes. WhatsApp: ≤ 3 reply buttons, ≤ 10 list rows, button titles ≤ 20 chars. Handle in the adapters, test in `server.test.ts`.
7. **Money is integer sen. Time is Malaysia time (UTC+8)** via `src/core/time.ts`.
8. **Security stays as designed:** every page/action/API re-checks the session, the browser never queries tables, realtime stays "empty ping + authenticated refetch", webhook secrets/signatures stay checked.
9. **Definition of done for every task:**
   - `npm run check` passes (lint + typecheck + test + build).
   - New logic has tests (engine tests for bot flows, store tests for persistence, route tests for webhooks/APIs).
   - `npm run test:e2e` still passes if the task touched `/demo` or the dashboard.
   - `DECISIONS.md` gets a short entry for any non-obvious choice. `README.md` feature list is updated if a customer- or owner-visible feature was added.
   - `.env.example` and `SETUP_CREDENTIALS.md` updated for any new env var.
   - One commit per task, message `feat(<area>): <what>` / `fix(...)`.
10. **Don't add heavy dependencies** when a small one or ~50 lines of code will do (same reasoning as the Google Sheets decision). Ask before adding anything over ~1 MB.
11. **Don't touch real secrets, deploy, or push.** Stop and report when a task needs a decision from Moody.

## Phase 1 — Must fix before selling to more shops

### 1.1 Brute-force protection on logins

**Why:** shop slugs are guessable (`kedai-makan-ali`) and `/login` + `/admin` have no attempt limit.

**Do:**

- Add a `login_attempts` table (key text, failed_count int, locked_until timestamptz, updated_at) and store methods `recordLoginFailure(key)`, `clearLoginFailures(key)`, `getLoginLock(key)`.
- Key = `tenant:<slug>` and `ip:<ip>` (read IP from `x-forwarded-for` first value). 5 failures → locked 15 min, doubling to max 24 h.
- Apply in `src/app/login/actions.ts` and `src/app/admin/actions.ts`. Locked → generic "Too many attempts, try again in N minutes". Never reveal whether a slug exists.
- Compare in constant time even when the tenant doesn't exist (hash a dummy password) so timing doesn't leak which slugs exist.

**Accept:** tests for lock after 5, unlock after expiry, success clears count, unknown slug behaves the same as wrong password.

### 1.2 Structured opening hours, "shop closed" and "pause orders"

**Why:** `openingHours` is free text, so the bot takes orders at 3 am and when the shop is closed for Hari Raya.

**Do:**

- Add to `tenantSettingsSchema`: `weeklyHours` (7 days × list of `{open:"HH:MM", close:"HH:MM"}`, support closing after midnight e.g. 18:00–02:00 for mamak), `closedDates` (list of `YYYY-MM-DD` with optional reason), `ordersPaused` (boolean), `pausedMessageEn/Ms`. Default existing tenants to "always open" so nothing breaks.
- Pure helper `isOpenNow(settings, now)` + `nextOpening(settings, now)` in `src/core/time.ts` with thorough tests (midnight crossing, closed day, closed date).
- Engine: menu stays browsable when closed, but checkout/confirm is blocked with "We're closed now, we open again <day> <time>" (EN/BM). Paused → owner's paused message. Re-check at confirm (shop may close mid-conversation).
- Hours FAQ answer is generated from `weeklyHours` (keep the free-text field as an optional extra note).
- Dashboard: hours editor in Settings, and a big **Pause orders** toggle on the orders page header (busy-hour switch).

**Accept:** engine tests for closed/paused/open, open-past-midnight, confirm blocked if shop closed between checkout and confirm.

### 1.3 Concurrent message race in the conversation runtime

**Why:** `processIncoming` does load → engine → save. Two quick taps (or a WhatsApp retry with a different id) can both read the same state and one cart change is lost, or an order is placed twice.

**Do:**

- Add `version int` to `conversations`. `saveConversation` becomes compare-and-swap (`where version = expected`), return conflict. On conflict reload and re-run once; if still conflicting, reply with the current menu instead of failing.
- Make order placement idempotent: store a `placingOrderKey` in state (hash of cart + updateId) and a unique index on `orders(tenant_id, idempotency_key)`; `create_order` returns the existing order on duplicate.

**Accept:** test that fires two `processIncoming` calls in parallel on the same chat with LocalStore and asserts one consistent result and at most one order.

### 1.4 Error alerts to Moody

**Why:** if a client's bot breaks, Moody should know before the shop owner calls.

**Do:**

- `src/server/alerts.ts`: `alertAdmin(event, details)` sends a Telegram message to `ADMIN_ALERT_CHAT_ID` using `ADMIN_ALERT_BOT_TOKEN` (both optional; no-op when unset). Rate-limit to 1 alert per tenant per error type per 30 min (store it).
- Call it from webhook catch blocks, Telegram/WhatsApp send failures (e.g. 401 = token revoked, 403 = bot blocked is NOT an alert), Sheets failures, and `create_order` errors.
- Admin page shows the last 20 alerts.

**Accept:** tests with mocked fetch: alert sent, rate-limited, no-op when unconfigured.

### 1.5 PDPA basics (Malaysia Personal Data Protection Act)

**Why:** the bot stores customer names, phone numbers and addresses for the shop. Shops will ask.

**Do:**

- One-line privacy notice shown once before the name/phone step (EN/BM), with the shop name as data user. Configurable link in settings (`privacyUrl`, optional).
- Customer command `/forgetme` (and button in FAQ): clears remembered name/phone/address from conversation state.
- Retention: setting `retentionDays` (default 365). `GET /api/cron/retention` protected by `CRON_SECRET` header anonymises name/phone/address on orders older than that (keeps totals for stats). Add the Vercel cron to `vercel.json`.

**Accept:** engine test for notice + forget; route test for retention (auth required, only old orders changed).

## Phase 2 — Features shops will ask for (sales drivers)

### 2.1 New-order alert to the owner's own Telegram ⭐ (do this first in Phase 2)

**Why:** owners don't keep the dashboard open. This is the feature that sells.

**Do:**

- Settings → "Get order alerts on Telegram" shows a one-time code (6 chars, 10 min expiry). Owner sends `/owner <code>` to their own shop bot; that chat is saved as an owner chat (`owner_chats` table, multiple allowed).
- On new order: send the owner chat a summary (order no., items, total, pickup/delivery, address, phone as a `tel:` link) with inline buttons **Preparing / Ready / Cancel** that call the same `updateOrderStatus` service (so the customer still gets notified). Callback must verify the chat is a registered owner chat of that tenant.
- `/owner off` unlinks. Owner chats never enter the customer flow.

**Accept:** engine/runtime tests for linking, expired code, wrong tenant, status change via owner button notifies the customer, customer can't trigger owner callbacks.

### 2.2 Item options / modifiers (kurang manis, ais, extra telur)

**Why:** the biggest gap for mamak and café clients. Without it customers type notes or call.

**Do:**

- Model: `OptionGroup { id, itemId, nameEn, nameMs, min, max, sortOrder }`, `Option { id, groupId, nameEn, nameMs, priceDeltaCents, soldOut }`. Single choice = max 1; required = min 1. New migration + both stores + seed (give Teh Tarik: Hot/Ice (+RM0.50) required, Sugar: Normal/Kurang manis/Kosong; Roti Canai: Extra egg +RM1.50 optional).
- `CartLine` gains `optionIds: string[]`; identical item + identical options merge, otherwise separate lines. `OrderLine` snapshots option names + deltas. Unit price = base + deltas.
- Engine: after **Add**, step `choosingOptions` walks each group (buttons with ✅ for selected in multi-select, **Done** when min satisfied). Payloads must use short indices, not UUIDs, to stay under 64 bytes (e.g. `opt:<lineIdx>:<g>:<o>`), resolved via state.
- Cart, summary, dashboard order card, CSV, Sheets and stats show options ("Teh Tarik (Ice, Kurang manis) ×2").
- Menu editor: options UI per item.
- Sold-out option is shown but not selectable; re-validate options at confirm like items.

**Accept:** engine tests for required/optional/multi, price math, merge rules, sold-out option, WhatsApp adapter with >10 options (paginate list), CSV output.

### 2.3 Order notes

**Do:** optional "Add a note for the kitchen?" step before the summary (Skip button). Max 200 chars, markup stripped like names. Shown on dashboard, owner alert, CSV, Sheets.

### 2.4 Menu photos

**Do:**

- `imageUrl` on `MenuItem`. Supabase mode: upload in the menu editor to a public Supabase Storage bucket `menu-images/<tenantId>/<itemId>.webp` via a server action (resize/limit 1 MB, accept jpg/png/webp only). Local mode: paste a URL.
- Telegram: item detail uses `sendPhoto` with caption + buttons. WhatsApp: image header on the interactive message. Simulator: show the image.
- Items without photos behave exactly as today.

### 2.5 Payment: DuitNow QR + proof of payment

**Why:** "text only" payment means owners chase transfers.

**Do:**

- Setting `duitnowQrImageUrl` (uploaded like 2.4) and `requirePaymentProof` (bool).
- After confirm, if enabled: bot sends the QR image + total and asks the customer to send a screenshot. Telegram photo / WhatsApp image is stored (Supabase Storage, private bucket; dashboard gets a short-lived signed URL).
- `Order.paymentStatus`: `unpaid | proof_sent | paid`. Dashboard shows a badge, a "View receipt" button and **Mark paid**. Stats can filter paid.
- No real payment processing, no card data.

**Accept:** runtime tests for photo inbound on both channels, status transitions, signed-URL only for the owning tenant.

### 2.6 Reorder and customer cancel

**Do:** "🔁 Order again" in the main menu for returning customers (rebuilds cart from the last order, drops sold-out/hidden items with a message). "❌ Cancel order" in Track while status is `new` and within `cancelWindowMinutes` (setting, default 5); notifies dashboard + owner chat.

### 2.7 Minimum order and free delivery threshold

**Do:** settings `minOrderCents`, `freeDeliveryAboveCents`. Engine blocks checkout under minimum with the shortfall shown; delivery fee becomes 0 above threshold; summary explains it.

### 2.8 Printable QR poster

**Why:** promised in SALES_KIT (Restoran + Premium).

**Do:** `/dashboard/poster` with A4 + A5 print CSS: shop name, "Order here / Pesan di sini", QR for `t.me/<botUsername>` and/or `wa.me/<number>`, the shop's welcome line. Generate the QR as SVG server-side (small dependency such as `qrcode`, or a tiny encoder). Fetch the bot username via `getMe` when the token is saved and store it.

## Phase 3 — Running it as a business (Moody's side)

### 3.1 Plans, trials and suspension

**Why:** SALES_KIT has 3 tiers but the code has none of it.

**Do:**

- Tenant fields: `plan` (`kedai | restoran | premium`), `trialEndsAt`, `status` (`active | trial | suspended`), `billingNote`.
- One `PLAN_LIMITS` table in `src/core/plans.ts`: kedai = 40 items, Telegram only, no Sheets; restoran = unlimited items, WhatsApp, Sheets; premium = + staff logins, monthly report.
- Enforce on the server: menu editor refuses item 41 on kedai with an upgrade message; WhatsApp webhook and Sheets sync check the plan.
- `suspended` or trial expired: bot replies "This shop's ordering is temporarily unavailable" (EN/BM) and dashboard shows a banner; data is kept.
- Admin page: edit plan/status/trial per shop.

**Accept:** unit tests for limits; route test that a suspended tenant's webhook returns 200 and sends the unavailable message without creating orders.

### 3.2 Admin overview + support login

**Do:**

- `/admin` table per shop: plan, status, trial days left, bot connected (token valid via cached `getMe`), orders last 7 days, revenue last 7 days, last order time. Sort by "needs attention" (trial ending ≤ 3 days, no orders in 3 days, bot disconnected).
- "Open dashboard as this shop" for support: sets a separate short-lived (30 min) impersonation session, shows a red banner, and is written to an `audit_log` table.

### 3.3 Staff logins (Premium)

**Do:** `tenant_users` (username, password hash, role `owner|staff`). Login becomes shop slug + username + password (owner's existing password migrates to user `owner`). Staff can see orders, change status and toggle sold-out; cannot see settings, tokens, stats revenue or CSV export. Enforced in every server action and API route, not only by hiding UI.

### 3.4 Monthly sales report (Premium)

**Do:** `/dashboard/report?month=YYYY-MM`: printable page with total orders, revenue, average order value, best day, top 10 items, hours heatmap, pickup vs delivery split, channel split. Print-to-PDF friendly. Built from `src/core/stats.ts` (pure + tested).

### 3.5 Multiple outlets — DO NOT START

Large change (menus, hours and orders per outlet). Only start when a paying Premium client needs it. Leave a design note in `DECISIONS.md`.

## Phase 4 — Polish

### 4.1 Mandarin (中文)

Add `zh` to `LANGUAGES`, a full `zh` block in i18n, optional `nameZh` on categories/items/options (falls back to English). Language picker shows the shop's enabled languages. Many KL customers will use it.

### 4.2 Dashboard as an installable app (PWA)

`manifest.webmanifest`, icons, theme colour, standalone display. Keep the chime; add a "tap to enable sound" prompt since browsers block autoplay. Mobile layout check of orders page at 375 px width.

### 4.3 Better stats

Peak-hours heatmap (day × hour), average order value, repeat-customer rate (by chat id), cancelled rate. All in `src/core/stats.ts` with tests.

### 4.4 Engine hardening

- Free-text order understanding stays out of scope (buttons are the product). But improve the keyword map in `engine.ts` (now `engine/helpers.ts`): BM/Manglish variants ("nak order", "menu ape", "brp harga", "dah siap ke").
- Fallback after 2 unrecognised messages offers "Call the shop" with the shop phone (new setting `shopPhone`).

## Suggested order

1.1 → 1.3 → 1.2 → 2.1 → 2.2 → 2.3 → 3.1 → 1.4 → 2.5 → 2.8 → 2.6 → 2.7 → 1.5 → 3.2 → 2.4 → 3.3 → 3.4 → 4.x

Reason: security and data-loss fixes first, then the two features that win shops (owner alerts, modifiers), then plans so you can actually charge, then the rest.

## How to run this with Claude Code

One-time setup in the repo:

1. Copy this file to the repo root as `IMPROVEMENTS.md`.
2. Create `CLAUDE.md` in the repo root containing:

   ```
   @AGENTS.md
   Work plan: IMPROVEMENTS.md. Follow section 0 (ground rules) for every task.
   Always finish with `npm run check`.
   ```

3. `npm install` and make sure `npm run check` passes before starting.

Per task, start a fresh session and paste:

```
Do task 2.2 from IMPROVEMENTS.md.
First read section 0 and every file you will change, then show me a short plan
(files, schema changes, new tests) and wait for my OK.
After I approve: implement, run `npm run check` (and `npm run test:e2e` if /demo or
the dashboard changed), fix everything until it passes, update DECISIONS.md/README,
and make one commit. At the end tell me what to click in /demo to see it working.
```

Use the "show me a plan first" step for the big tasks (1.3, 2.1, 2.2, 2.5, 3.1, 3.3). For small ones (2.3, 2.6, 2.7) you can drop it.

After each task: run `npm run dev`, try it in `/demo` and the dashboard yourself, then push and let Vercel deploy. Run any new migration in the Supabase SQL editor before deploying.
