# OrderBot backlog

Everything from IMPROVEMENTS.md and the later audits is done and live. This list is what's left.
Effort: **S** about an hour · **M** half a day to a day · **L** several days.

## Bugs and risks

| # | Item | Effort | Notes |
|---|------|--------|-------|
| B1 | Check the demo lock on the live site | S | Log in to /demo's shop and try editing the menu: you should see the yellow banner. Covered by unit tests, but nobody has tried it live yet. |
| B2 | Native-speaker review of the 中文 bot text | S | Machine-drafted, in `src/core/engine/i18n.ts`. Needs a person, not code. |
| B3 | ~~Login lockout behind mobile carriers (CGNAT)~~ ✅ done (IP pauses after 30 failures for 15 min; accounts still after 5) | S | Many customers share one IP, so the 5-try IP limit could lock out real owners. Raise the IP threshold if anyone reports it. |
| B4 | ~~Telegram webhook after a domain change~~ ✅ done | S | If APP_URL or the Vercel domain changes, every shop's webhook still points at the old URL. Add an `/admin` "re-register all webhooks" button. |
| B5 | No staging environment | M | Every push goes straight to the one live Supabase. A Vercel preview environment with its own Supabase project would let risky changes (migrations) be tried first. |
| B6 | Migrations are run by hand | M | They're pasted into the SQL editor. A GitHub Action using the Supabase CLI could apply new ones on merge, with the access token as a secret. |

## Improvements to what exists

| # | Item | Effort | Notes |
|---|------|--------|-------|
| I1 | ~~Dashboard in Bahasa Melayu~~ ✅ done | M | Customers get EN/BM/中文, but the owner dashboard is English only. Many owners would rather use BM. |
| I2 | ~~Ready-time estimate that follows the queue~~ ✅ done | S | Today it's a fixed number of minutes. Add a few minutes per order still open, so a busy lunch gives honest times. |
| I3 | ~~Stock counts instead of only "sold out"~~ ✅ done (migration 20261209000000 run on Supabase 2026-12-20) | M | "10 nasi lemak left": the count goes down per order, and the item sells out by itself at 0. |
| I4 | ~~Order search and date filter on the board~~ ✅ done | S | Find an order by number, name or phone; see yesterday's orders. |
| I5 | ~~Kitchen print~~ ✅ done (/print/<id>, ?w=58 for 58 mm) | S | A printable slip per order (browser print, 58/80 mm receipt size) for shops with a thermal printer. |
| I6 | ~~Owner end-of-day summary on Telegram~~ ✅ done | S | At closing time: orders, revenue, top items, cancelled. The data and the owner chat link already exist. |
| I7 | ~~Auto-merge Dependabot patch updates~~ ✅ done (auto-merge on; main requires check and e2e) | S | Merge patch-level PRs when CI is green. Needs "Allow auto-merge" turned on in the GitHub repo settings. |
| I8 | ~~Error tracking with stack traces~~ ✅ done without the SDK (set SENTRY_DSN in Vercel to turn on) | S | Alerts carry a message only. Sentry (free tier) would show where it broke. Needs an account and a new dependency, so ask first. |
| I9 | ~~Split `engine.ts`~~ ✅ done (five flow files, see DECISIONS) | L | 1,190 lines in one class. Only worth it if it keeps growing (see DECISIONS). |
| I11 | Move crons to Vercel Schedules (⏸ waiting: Schedules is Beta and its docs don't say how path requests are authenticated; see DECISIONS) | S | Vercel now marks Cron Jobs as legacy. Schedules would also allow a per-shop summary time (I6 sends at a fixed 10:30 pm). |
| I12 | ~~BM for screen-reader labels and dates~~ ✅ done (login page still English) | S | I1 translated what owners see. Aria labels in the menu editor, and dates on stats and the report, are still English. |
| I10 | ~~E2e for owner Telegram commands~~ ✅ done (fake Telegram server in e2e/fake-telegram.mjs) | M | Fake the Telegram API in e2e so `/owner`, `/orders` and similar are tested end to end. Unit tests cover them today. |

## New features (ideas)

| # | Item | Effort | Notes |
|---|------|--------|-------|
| F1 | ~~Pre-orders for a set time~~ ✅ done (same day; migration 20261207000000 run on Supabase 2026-12-20) | M | "Pickup at 12:30": the customer picks a slot, and the board shows it in time order. Good for office lunch orders. |
| F2 | Online payment | L | A DuitNow dynamic QR or FPX through a Malaysian gateway (Billplz, ToyyibPay, Stripe FPX), so "paid" is set automatically. Needs a merchant account. |
| F3 | ~~Promo codes~~ ✅ done (% or RM off, min spend; migration 20261208000000 run on Supabase 2026-12-20). Happy-hour prices and time windows not built | M | Percent or RM off, minimum spend, time windows. |
| F4 | ~~Loyalty stamps~~ ✅ done (one item, every Nth free, per phone; no migration) | M | "Every 10th teh tarik free", tracked per phone number. |
| F5 | ~~Delivery zones~~ ✅ done (areas with their own fee; settings only, no migration) | M | Fee by area or distance instead of one flat fee; refuse addresses outside the zone. |
| F6 | Multiple outlets | L | Designed in DECISIONS (3.5), not built. |
| F7 | WhatsApp go-live | S (code) | Built and tested. Needs a WhatsApp Business number and a Meta app, which is the owner's step. |
| F8 | Tamil as a fourth language | M | Same pattern as 中文; needs a translator. |
| F9 | ~~Shop data export~~ ✅ done (export only) | S | One JSON or CSV bundle of menu, settings and orders, for backups or moving off the platform. |
| F10 | Plan billing | L | Plans exist, but upgrades are set by hand in `/admin`. Add recurring billing through a payment gateway. |

## Suggested order
1. B1, B2: quick, and need you rather than code.
2. ~~I2, I4, I6~~ and ~~I1~~: done (December 2026).
3. ~~F1 (pre-orders)~~: done. Run its migration on Supabase.
4. B5, B6 once a second shop or a risky migration comes along.
- 2026-12-20: migrations 20261210 (item descriptions) and 20261211 (order ratings) run on live Supabase.
