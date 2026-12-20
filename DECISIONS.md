# Decisions log

Choices I made without asking, and why.

## Platform & framework
- **Next.js 16.4 (latest at build time), not 15.** `create-next-app@latest` gave 16. Middleware is now `src/proxy.ts`, and route types come from `next typegen`, so `npm run typecheck` runs it first.
- **`cacheComponents: false`.** Every page is per-request data (sessions, live orders), so the classic dynamic model is simpler and avoids Suspense-everywhere build errors. Dashboard pages also set `dynamic = "force-dynamic"`.
- **System font stack instead of `next/font/google`.** Builds don't need network access to Google Fonts, which matters for CI and offline demos.
- **shadcn/ui components are vendored by hand** (`src/components/ui`, plus `components.json`) instead of running the `shadcn` CLI, which needs network access to its registry. They follow the new-york source. Forms use native `<select>`/checkbox variants, so plain server-action forms submit without client JS.
- **Dev indicator disabled** so screen recordings are clean.

## Data
- **Prices are integer sen**, which avoids float rounding. Malaysia time is a fixed UTC+8 (no DST) for "today" and the 7-day stats.
- **Local mode uses a JSON file, not SQLite.** `better-sqlite3` needs a native build that often breaks on Windows and student laptops. The JSON store (`.data/local-db.json`) seeds itself on first use and reloads when the file changes, so `npm run new-client` and the dev server can share it. On a read-only filesystem it falls back to memory.
- **Order numbers are per business, starting at 1001.** Supabase assigns them atomically in the `create_order` SQL function.
- **Order lines snapshot the name and price** at order time, so later menu edits don't rewrite history.
- **Demo seed is deterministic** (seeded PRNG): 60 orders over 7 days. The 3 newest are still open so the board isn't empty. These open orders use the `web` channel so changing their status doesn't try to message fake Telegram chats.

## Security
- **RLS is enabled on every table with zero policies.** The browser never queries tables; only the server's service-role key does.
- **Realtime uses Broadcast pings, not Postgres Changes.** Postgres Changes would need anon `select` policies on `orders`, which would leak customer phone numbers. The server broadcasts an empty `changed` event on `orders:<tenantId>`, and the dashboard refetches via the cookie-authenticated `/api/orders`. Polling is the fallback: 2.5 s in local mode, 15 s with Supabase.
- **Dashboard auth is per-business password + HMAC-signed cookie** (scrypt hashes, 7-day expiry). Supabase Auth would add email flows that SME owners don't need. `proxy.ts` is only an optimistic redirect; every page, action and API route re-verifies.
- **Telegram webhooks** check a random per-tenant `secret_token`. **WhatsApp webhooks** check `X-Hub-Signature-256` when `WHATSAPP_APP_SECRET` is set.
- **Webhook idempotency:** the last processed update id is stored with the conversation, and retried updates are ignored. Handlers always return 200 after logging errors, so platforms don't retry-storm.
- **Concurrent messages on one chat** (`src/server/conversation.ts`):
  - `conversations.version` makes saves compare-and-swap. On a conflict, `processIncoming` reloads and re-runs the input once. If it still conflicts, it replies with the main menu and saves nothing. Sheets sync and the dashboard ping only fire for the attempt that saved.
  - On the re-run, an older Telegram update id isn't treated as a retry, because it was a real tap racing a newer one. `lastUpdateId` never moves backwards.
  - **Order idempotency key = hash(tenant, channel, chat, conversation version loaded)**, not "cart + update id" as first planned. Racing Confirm taps and WhatsApp retries carry *different* update ids, so a key built from them wouldn't stop a duplicate. Every request that read the same version gets the same key. A genuine repeat order later reads a newer version and gets a new key.
  - The key is added by the runtime in `deps.placeOrder`, so the engine and its saved state are unchanged. `create_order` returns the existing order for a repeated key without using up an order number. LocalStore keeps keys in a separate `orderKeys` map so they never appear on `Order` objects.
  - LocalStore's `getConversation` now returns a copy. It used to return the live object, so the engine could change stored state before the save.
- **CSV export** neutralises spreadsheet formula injection (`=`, `+`, `-`, `@`).
- **Login lockout** (`src/server/login-guard.ts`, `login_attempts` table). Failures count against `tenant:<slug>` (or `admin`) and `ip:<first x-forwarded-for>`. Locks start at 5 failures for 15 min and double per further failure, up to 24 h. A key that's quiet for 24 h starts from zero. Choices:
  - Unknown slugs get rows and locks too, and are checked against a dummy scrypt hash, so neither messages, lockouts nor timing reveal which business IDs exist.
  - A success clears only the account key, not the IP key, so one valid login can't reset an IP that is guessing other shops.
  - The lock check runs before the password check, so a locked account rejects even the right password.
  - The count and lock are set atomically in SQL (`record_login_failure`). The policy numbers live in TS (`login-policy.ts`) and are passed in. The PGlite test checks the SQL against the TS policy.
  - Known trade-off: anyone can lock a shop (or `/admin`) out for a while by guessing its slug. That's the usual cost of account lockout. The IP key uses the same 5-try limit as the spec says, but mobile carriers put many users behind one IP (CGNAT), so raise the IP threshold if owners report false lockouts.

## Conversation design
- **Button payloads are short strings** (`add:<uuid>`, `inc:`, `faq:hours`) and fit Telegram's 64-byte `callback_data` limit.
- **WhatsApp limits** (3 reply buttons or 10 list rows) are handled in the adapter: up to 3 options become buttons, more become a list. On big carts the ➖/🗑 buttons are dropped first and ➕ and Checkout are kept. Anything still over 10 (a long category, or many options) is sent as several lists of 10, the later ones titled "More / Lagi (2/3)", instead of being cut off. `toWhatsappPayloads` returns an array for this.
- **Item options** (`option_groups` and `options` tables, migration `20261203030000`):
  - A group has `min`/`max` (stored as `min_select`/`max_select`). 1/1 is "pick one" (Hot / Ice), 0/2 is "optional, up to 2" (add-ons). Option prices are a non-negative delta added to the item price.
  - The engine asks one group at a time (step `choosingOptions`, `pendingLine` in state). Single-choice groups advance on tap. Multi-choice groups toggle with ✅ and need Done, or Skip when nothing is picked and the group is optional. Back returns to the category. Any other button drops the half-chosen item, so the customer is never stuck.
  - Option buttons are `opt:<group index>:<option index>` (sold-out options are kept in the list so indices stay stable). A tap from an older message (the wrong group index) just re-shows the current question.
  - Sold-out options show "(sold out)" and can't be picked. If a required group has fewer available options than its minimum, the whole item counts as sold out.
  - **A cart line is item + sorted option ids.** The same choices merge, different ones are separate lines. Cart buttons use a short FNV-1a key of that (`inc:1x2y3z`), well under 64 bytes. `inc:<itemId>` from before this change still works for lines without options.
  - Lines are re-validated at cart, checkout and confirm: an option that sold out, was deleted, or no longer fits its group's min/max drops the line with the usual sold-out message.
  - **Orders snapshot each option's names and delta** in `lines[].options`, and `unitPriceCents` includes the deltas. Dashboard, owner alerts, CSV and Sheets show "Teh Tarik (Ice, Less sweet)" via `lineLabel`. Older orders have no `options` and display as before.
  - Stats stay per item (all Teh Tarik variants count as Teh Tarik).
  - Saved conversations from before options get `optionIds: []` and `pendingLine: null` when loaded.
  - The Supabase store refuses to upsert a group/option id that belongs to another tenant. (The older `saveMenuItem`/`saveCategory` upserts don't have this check yet.)
- **Telegram gets HTML parse mode.** The engine's `*bold*` is converted after escaping, so customer-typed text can't break formatting. The engine also strips markup characters from names and addresses.
- **Returning customers skip name/phone** because they're remembered in the conversation state.
- **Sold-out or hidden items are pruned at checkout and again at confirm**, with a message, so an order can't include something the owner just marked sold out.
- **Order notes** (`orders.note`, migration `20261203040000`): asked after name/phone on every order (Skip button `nonote`), never remembered between orders. Max 200 chars (the column checks it too), markup stripped like names. While the question is open, any typed text is the note, even "hi, no ice", so only a `/` command escapes. Note is the **last** CSV/Sheets column, so sheets set up earlier stay aligned. Sheets rows now get the same formula guard as the CSV (`neutraliseFormula`), since `USER_ENTERED` would run a note like `=…`.
- **Payments are text only** (DuitNow / TNG / cash), as specified. No payment processing.
- **Opening hours** (`isOpenNow` / `nextOpening` / `orderingStatus` in `src/core/time.ts`):
  - `weeklyHours: null` means open 24/7. That's the default, so existing tenants and the 24-hour demo keep working. New clients start with 08:00–22:00 daily, matching the old placeholder text.
  - A period whose close is earlier than its open runs past midnight and **belongs to the day it started**. Closing Saturday also closes Saturday 18:00–Sunday 02:00, but closing Sunday leaves Saturday night alone. Open = close means 24 h.
  - Paused wins over closed, because it's the owner's live switch and comes with their own message.
  - The menu stays browsable while closed. Checkout and confirm are refused, and confirm is re-checked because the shop may close mid-conversation. The cart and saved details are kept, so ordering resumes quickly.
  - The hours FAQ is generated from the structured hours, plus closed dates in the next 60 days and the free-text note. The old `openingHours` text became that note. The demo's note is now "Including public holidays." so it doesn't repeat "24 hours".
  - The pause toggle is a plain server-action form that sends the target value, not "flip", so a double-click can't undo itself. The settings form keeps `ordersPaused` as it is.
  - LocalStore runs stored settings through the schema when it loads, so old `.data/local-db.json` files pick up the new defaults. Supabase already parsed settings on read.

## Owner order alerts (Telegram)
- **Owner traffic is routed before the customer conversation** in the Telegram webhook (`handleOwnerUpdate`). `/owner …` commands, `own:` buttons and *any* message from a linked owner chat never reach `processIncoming`, so an owner can't accidentally start an order in their alert chat.
- **Link codes:** 6 characters from a 32-symbol alphabet without 0/O or 1/I, valid 10 minutes, and one active code per shop (a new one replaces the old). The check and delete happen in one step (`consumeOwnerLinkCode`), so a code can't be used twice. Wrong codes go through the same lockout as logins (key `owner-link:<tenantId>`): after 5 wrong tries, linking is locked for 15 min. The catch is that someone guessing can briefly block the owner from linking, but never link themselves.
- **Owner buttons** are `own:<status letter>:<order uuid>` (42 bytes). Every press checks that the chat is a registered owner chat **of this shop**, and the order is loaded by shop, so another shop's owner can't change it. The status change goes through `changeOrderStatus`, the same path as the dashboard, so the customer message and the dashboard update behave the same.
- **Phone shown as `+60…` text, not a `tel:` link.** Telegram makes phone numbers tappable by itself. As far as I know it rejects `tel:` links in messages, which would make the whole alert fail. That hasn't been checked against a real bot.
- **Owner messages are English only**, like the dashboard.
- **Alerts are sent from `onOrderPlaced`**, which only runs for the attempt that saved (see the concurrency notes above), so retries and races can't alert twice. Orders from WhatsApp and the web simulator alert too, as long as the shop has a Telegram bot. Failures are logged and never block the order. A chat that answers 403 (blocked the bot) is unlinked.

## Integrations
- **Google Sheets calls the REST API directly** with a service-account JWT signed by `node:crypto`, instead of the ~50 MB `googleapis` package. It's behind `GOOGLE_SHEETS_ENABLED`, and failures are logged and never block ordering.
- **WhatsApp Graph API version** defaults to `v24.0`, configurable through `WHATSAPP_GRAPH_VERSION`.
- **The web simulator** gets replies in the HTTP response and status notifications through a DB outbox it polls every 2 s. No WebSocket server is needed on Vercel.

## Testing
- **Vitest**: engine flows, i18n, stats/time, CSV, sessions, login lockout, Telegram/WhatsApp adapters, local store, webhook routes end to end with mocked `fetch`, and the **SQL migrations applied to real Postgres via PGlite**.
- **Playwright** (3 smoke tests) runs against `next dev` with a fresh local store. Set `PW_CHANNEL=chrome` to use an installed Chrome instead of downloading Chromium.

## Git / delivery
- Commits are authored as `Mohamed Dewidar <moody-rohy@users.noreply.github.com>`. Change this with `git config user.email` if you want them linked to a different email.
- `gh` and the Vercel CLI weren't authenticated in the build environment, so the repo wasn't created or pushed and nothing was deployed. The exact commands are in SETUP_CREDENTIALS.md.
- **Suggested pricing** in SALES_KIT.md is a starting point based on typical Malaysian SME software pricing. It's not market research, so adjust after your first few conversations.

## Plans, trials and suspension
- **One table, `PLAN_LIMITS` in `src/core/plans.ts`:** Kedai = 40 items, Telegram (+ web demo) only, no Sheets; Restoran = unlimited items, WhatsApp, Sheets; Premium = Restoran + staff logins + monthly report (flags only until those features are built).
- **Defaults:** shops that existed before plans (and the demo) are **premium + active** via the column defaults, so nothing switches off. New shops from `new-client` or `/admin` start as **kedai + 14-day trial**.
- **Enforced on the server:** `saveMenuItemAction` refuses a *new* item over the cap (existing items stay editable after a downgrade); `processIncoming` returns nothing for a channel the plan lacks (WhatsApp on Kedai stays silent, webhook still 200); `appendOrderToSheet` skips plans without Sheets.
- **Suspended or trial expired:** checked first in `processIncoming`, before the conversation is loaded or saved. Every customer message gets "temporarily unavailable" (in the chat's language, or both if unknown); no state change, no orders. The dashboard stays usable with a red banner; all data is kept. Owner Telegram commands still work.
- A trial with no end date never expires; `status = active` ignores `trialEndsAt`. Trial end dates are entered as a Malaysian date and run to 23:59 MYT that day.
- **Billing note** is admin-only free text (≤ 500 chars) and never shown to the owner. Payments themselves stay manual.

## Error alerts to the operator
- **`alertAdmin(event, details)` in `src/server/alerts.ts`.** Kinds: webhook error, bot token rejected (401), send failed, Sheets failed, order not saved. Called from both webhook catch blocks, the customer status-update and owner-alert sends, Sheets append, and `createOrder` (that error is marked so the webhook catch doesn't report it twice).
- **403 is not an alert:** it means one customer or owner blocked the bot, which is normal.
- **Rate limit in the database:** one `admin_alerts` row per (shop, kind). `record_admin_alert` bumps the count and returns true at most once per 30 min, atomically, so concurrent serverless calls can't double-send. Repeats never add rows.
- **Always recorded, sent only when configured:** `/admin` lists the last 20 under "Recent problems" even without a bot. Telegram is used when `ADMIN_ALERT_BOT_TOKEN` and `ADMIN_ALERT_CHAT_ID` are both set (read per call, not cached). Plain text, no parse mode.
- **No personal data in alerts:** no chat ids, phone numbers or bot tokens; just the shop slug, the order number or update id, and the error message.
- Alerting never throws, so a broken alert bot can't break ordering.

## Payment: DuitNow QR + proof of payment
- **Opt-in per shop:** Settings has the QR image and a "require payment proof" switch. It only takes effect when a QR is set (`paymentProofEnabled`). The demo shop has a sample QR but the switch is off, so the demo flow is unchanged.
- **Flow:** after confirm, the bot sends the QR with the total and waits (step `awaitingPaymentProof`). A photo then is the proof; "Pay at counter" or any other action ends the wait. Photos at other times get a polite fallback.
- **The engine stays pure:** a photo arrives as `{kind: "photo", ref}` (`tg:<file_id>`, `wa:<media_id>`, `web:<base64>`), and the engine hands the ref to `deps.attachPaymentProof`. The runtime (`src/server/payments.ts`) downloads, checks and stores it. Only the chat that placed the order can attach proof to it.
- **Files:**
  - Only JPG, PNG and WebP under 2 MB, identified by their first bytes and not by name or declared type. Downloads stop as soon as they pass the limit.
  - Stored at `payment-proofs/<tenantId>/<orderId>.<ext>` in a private Supabase bucket (`.data/files/` locally). A second screenshot replaces the first.
  - `/api/orders/[id]/receipt` checks the signed-in shop owns the order (lookup scoped by tenant), then redirects to a 60-second signed URL. The QR goes in the public `shop-assets` bucket under a new name on each upload, so phones don't show a cached old QR.
  - The migration creates both buckets in a guarded block (plain Postgres has no `storage` schema).
- **Status:** `paymentStatus` is `unpaid → proof_sent → paid`, set by conditional updates (`updatePayment(from, …)`), so a proof after Mark paid changes nothing and Mark paid can't run twice. Orders from before this feature are `null` ("not tracked") and show no badge. Mark paid messages the customer.
- **Channels:** Telegram uses `sendPhoto` with the text as caption. WhatsApp sends an image message and then the text. Both need a public `https://` image; otherwise the text goes alone, which is how the local demo's relative QR path is handled. The simulator shows images and has a 📎 button.
- **Known limit:** anyone using `/demo` against a shop with the switch on can upload a 2 MB image, but only for an order placed from that chat, and it overwrites the same file.
- Server actions allow 2 MB bodies (`next.config.ts`) so the QR upload fits; the action itself caps the QR at 1 MB.
- No payment processing and no card data: the owner checks their bank app and taps Mark paid.

## Printable QR poster
- **`/dashboard/poster`** (Restoran + Premium; Kedai sees an upgrade note). A4 or A5 via `?size=`, with `@page` set on that page only and the dashboard header and banner hidden in print. Shows the shop name, "Order here / Pesan di sini", the welcome line, and one or two QR codes.
- **Links:** `t.me/<bot username>` and/or `wa.me/<number>`. The WhatsApp QR is skipped on Kedai, which has no WhatsApp.
  - **Bot username:** comes from `getMe` and is stored in `tenants.telegram_bot_username`. Saving a token clears it, in both stores, whichever path saved it (Settings, `/admin`, scripts). The poster fetches it again the first time it's needed, so it can't point at an old bot.
  - **WhatsApp number:** Meta's phone number ID can't be used in a `wa.me` link, so the customer-facing number is a new setting (`whatsappNumber`, digits only).
- **Nothing connected yet** (e.g. the local demo): the poster previews the web chat link (`/demo?tenant=…`) with a notice, so it can still be tried.
- **QR encoding:** `qrcode-generator` (no dependencies, ~0.5 MB unpacked, chosen over `qrcode`, which pulls in yargs and pngjs). Rendered server-side as a single SVG path (`src/lib/qr.ts`) with error correction M and a quiet zone, so it prints sharp at any size. No JavaScript needed except the Print button.

## Reorder and customer cancel
- **🔁 Order again** is in the main menu for returning customers (those who have given their name before). It rebuilds the cart from the chat's last order using today's menu and prices.
  - Order lines keep option *names*, not ids, so options are matched by English name within the item. A line whose item or option is hidden, sold out or gone, or no longer fits the groups (`validLine`), is left out, and the customer is told which ones.
- The order status message's second button now opens the main menu, which includes Order again. The old "Order again" button only opened the menu, so two buttons with the same words did different things.
- **❌ Cancel order** appears in Track while the order is `new` and younger than `cancelWindowMinutes` (a setting, default 5; 0 turns it off). The customer confirms first.
- **The cancel is one conditional update** (`cancelNewOrder`: this tenant, this chat, still `new`, created inside the window), so it can't race the owner tapping Preparing. A stale button gets "can't be cancelled any more".
- On a cancel, the dashboard gets a realtime ping and each linked owner Telegram chat gets "❌ Order #… was cancelled by the customer".

## Minimum order and free delivery
- **Settings:** `minOrderCents` and `freeDeliveryAboveCents`, both measured on the subtotal (items only, before the delivery fee). 0 turns either off, and shops saved before they existed default to 0.
- **Minimum order:** checked at checkout, and again at confirm in case a sold-out item dropped out or the owner raised the minimum. The customer is told the shortfall ("add RM 7.50 more") and kept at the cart, which shows the same hint.
- **Free delivery:** the fee becomes 0 once the subtotal reaches the threshold. The summary says "Delivery fee: FREE (orders from RM X)", and the cart shows how much more is needed, but only when delivery is on and normally costs something. The order stores the fee actually charged (0), so the dashboard, CSV and Sheets need no changes.

## PDPA basics
- **Notice:** shown once per chat (`privacyNoticeShown` in the conversation state), just before the first name question, naming the shop as the data user. Returning customers who are not asked for their name don't see it again. `privacyUrl` is optional and must be http(s).
- **/forgetme** (also "forget me" / "padam saya", and a button under the FAQ answers when something is saved) clears name, phone, address and delivery choice from the conversation state and keeps the cart. Orders already placed are not touched: the shop needs them, and the retention job handles them later.
- **Retention:** `retentionDays` (30–3650, default 365). `GET /api/cron/retention` needs `Authorization: Bearer $CRON_SECRET` (what Vercel cron sends) and is closed when `CRON_SECRET` is unset. Per shop, one update blanks customer name, phone, address, note and chat id (the WhatsApp chat id is a phone number) on orders created before the cut-off. Lines, totals and status stay, so stats and revenue don't change. Running it again is a no-op.
- **Schedule:** `vercel.json` runs it daily at 19:00 UTC (03:00 MYT). No migration was needed: the columns already allow `''`/null.
- **Payment proofs:** the retention job deletes the screenshot files on expired orders first, then clears `payment_proof_path` while anonymising. If the storage delete fails the job throws before any path is cleared, so the next night retries rather than leaving orphaned files. The cron response now also reports `proofsDeleted`.

## Admin overview and support login
- **Attention** is pure (`src/core/admin-overview.ts`): trial ending in 3 days or less (or already ended), no orders in 3 days (counted from creation for a new shop, so it gets 3 days' grace), or bot not connected. Suspended shops are off on purpose and never flagged. Shops with the most reasons come first, then by name.
- **Bot connected** means a Telegram token that `getMe` accepts, or WhatsApp credentials being set. Meta has no cheap equivalent of `getMe`, so WhatsApp isn't checked live. The `getMe` result is cached in memory per token for 10 minutes, with a 5-second timeout, so `/admin` doesn't call Telegram on every load.
- **Orders and revenue over 7 days** leave out cancelled orders.
- **Support session:** its own cookie (`orderbot_support`), signed with its own key (`SESSION_SECRET:support`), lasting 30 minutes, httpOnly and SameSite=Strict. Only `openSupportSessionAction` can mint one, and it runs `requireAdmin` first. While the cookie is valid it wins over an owner session in the same browser, and every dashboard page and API (`currentTenant`) sees the supported shop.
- **Red banner** with the shop name and end time. "End support login", and Log out during support, POST to `/admin/end-support`. That is a route handler answering with a 303, because a server-action redirect renders `/admin` inside the dashboard request, where the `/admin`-scoped admin cookie isn't sent.
- **Audit log:** a new `audit_log` table (migration `20261205000000_audit_log.sql`). The app grants only select and insert, so it's append-only. It records `support_login` (with shop slug and IP) and `support_logout`. A support session that simply expires has no logout row.
- **Not limited:** support can do anything the owner can, including settings. That is what support needs, and the audit log covers it.

## Menu photos
- **Storage:** `menu_items.image_url` (migration `20261205010000_menu_images.sql`, plus a public `menu-images` bucket limited to 1 MB and jpg/png/webp).
- **Upload:** only in the item's edit form, so the item already has an id. The path is `<tenantId>/<itemId>-<timestamp>.<ext>`, not the plain `<itemId>.webp` the spec gave. A new name on each upload stops Telegram and phones showing a cached old photo, the same reason as for the QR. Old files stay in the bucket.
- **Resize in the browser, not the server:** a canvas shrinks the photo to 1024 px and WebP, stepping quality down until it is under 1 MB. That keeps phone photos (3–5 MB) under both the bucket limit and the 2 MB server-action body limit, with no image library on the server. The server still checks the real bytes (JPG/PNG/WebP) and the 1 MB limit. If a browser can't encode WebP, the original is sent and the server explains.
- **Local mode:** paste a link. It must be https, or a site-relative `/path`, which only shows in the simulator. Leaving the field out keeps the current photo; empty removes it.
- **Where it shows:** on the first reply after a customer taps the item: the first option question, or "added to cart" for items without options. It is not on every step, and not on the category list (a list can't carry one image per row).
- **Telegram:** `sendPhoto` with caption and buttons. This already worked for the QR, for https links with captions up to 1024 characters; otherwise it falls back to text.
- **WhatsApp:** reply-button messages (3 buttons or fewer) carry the photo as an image header, in one message. Lists can't have image headers, so the photo is sent first as before. This also changes the DuitNow QR message to a single message with the QR as its header.

## Staff logins (Premium)
- **The owner is not moved into `tenant_users`** (differs from the spec). The owner keeps `tenants.dashboard_password_hash` and signs in as the reserved username `owner` (or a blank username). `tenant_users` (migration `20261205020000_tenant_users.sql`) holds staff only, with role `staff` and usernames unique per shop. Nothing is copied, so a half-run migration can't lock an owner out, existing sessions and the admin's "Reset password" keep working, and the login form stays the same for owners.
- **Permissions** live in one table (`src/core/permissions.ts`). Staff: orders, orderStatus, payments, soldOut. The owner: everything.
  - Payments (Mark paid, View receipt) is allowed for staff because counter staff check transfers.
  - The busy-hour pause, menu editing and the poster are owner only.
- **Enforcement:** `requireTenant(permission)` / `requireSession(permission)` for pages and server actions (no session goes to /login, the wrong role goes to /dashboard), and `sessionFor(permission)` for API routes (401/403). The permission argument is required, so every call site had to choose one. `toggleMenuItemAction` needs soldOut for the sold-out field and menu for anything else.
- **Staff never see revenue:** the orders API and page send `revenueTodayCents: null`. The nav, Export CSV, the pause switch and the menu editing controls are hidden too, but that's only cosmetic.
- **Staff sessions** carry the staff user id and a 16-character fingerprint of their password hash (in the signed token). Every request reloads the staff row, so a new password, removal, or the shop leaving Premium ends their session at once. Support logins act as the owner.
- **Login:** one scrypt check whatever is wrong (dummy hash for an unknown shop or user), the same error message, and one throttle key per shop shared by all its usernames. Staff can't log in below Premium even if rows exist.
- **Limits:** up to 10 staff. Usernames are 3–30 of a–z, 0–9, `_ . -`. Passwords are generated (`randomToken(9)`) and shown once. A shop's staff rows are deleted with the shop.
- **Not done:** changing the owner's password doesn't end the owner's other sessions (as before).

## Monthly sales report (Premium)
- **Pure:** `computeMonthlyReport(orders, month)` in `src/core/stats.ts`, unit-tested, with month helpers in `src/core/time.ts`. Months, days, weekdays and hours are all Malaysia time: an order at 00:30 MYT on 1 Dec counts for December even though it is still 30 Nov in UTC.
- **What counts:** cancelled orders are left out of every figure and only shown as a count. Revenue is order totals including delivery fees, the same as the Stats page, and the fees are shown separately in the subtitle.
  - The best day is the highest revenue, then most orders, then the earliest.
  - Top items are by quantity, then revenue, matching Stats' top 5.
- **Query:** `listOrders` gained an `until` filter (both stores), so the page loads exactly one month, not everything since the month began.
- **Printing:** `@page A4`, colour-exact printing, cards that don't split across pages, and the dashboard header, plan banner and month switcher hidden in print. The charts are plain HTML/CSS (bars and a 7×24 table), so they print without a chart library.
- **Access:** the `stats` permission (owners only) plus the `monthlyReport` plan flag (Premium). The current month is labelled "not over yet". There is no "next" link past the current month.

## Keywords and the call-the-shop fallback (4.4)
- **Still buttons first:** keywords only map whole intents to existing buttons (menu, cart, track, FAQ). There is no free-text ordering.
  - Added BM/Manglish variants: nak/nk/mau order/pesan/makan/beli, menu ape, ada apa, brp/berapa/bape harga, dah siap / siap ke / ready tak / where is my order, bukak, pukul berapa.
  - "order saya…" is checked before "order", so it tracks instead of opening the menu.
  - While the bot is waiting for an answer (name, phone, address, note), typed text is still that answer, as before.
- **Misses:** `state.misses` counts unrecognised messages in a row. Anything understood, a button or a keyword, resets it to 0.
  - From the second miss, if `shopPhone` is set, the fallback adds "📞 Still stuck? Call the shop: …".
  - It's shown as text: Telegram buttons can't dial, and WhatsApp and Telegram both make phone numbers tappable anyway.
- **`shopPhone`** is kept as the owner types it (digits, spaces, + - and brackets). It's optional and off by default.

## Multiple outlets (3.5): design note, not built
- **Status:** not started on purpose. It's a large change, to be built when a paying Premium client needs it.
- **Proposed shape:** a new `outlets` table (tenant_id, name, slug, settings overrides: hours, location, delivery, pause), with `outlet_id` on orders and conversations. The tenant stays the billing and login unit.
- **Menu:** keep one menu per tenant, with an optional per-outlet availability table (`outlet_item_overrides`: sold_out, hidden, price override), so a chain edits once and each branch only toggles stock.
- **Bot:** one bot per tenant asks "Which outlet?" first (skipped when there is only one), stored in the conversation state. Alternatively, each outlet has its own bot or number, mapped by webhook path `/api/webhook/telegram/<tenantId>/<outletId>`.
- **Dashboard:** an outlet switcher on Orders, with staff logins optionally limited to one outlet (`tenant_users.outlet_id`). Stats and the monthly report get an outlet filter.
- **Migration path:** create one default outlet per tenant and backfill `outlet_id`. Every existing query then adds `outlet_id` where it's set. Order numbers stay per tenant.

## Better stats (4.3)
- **`computeInsights(orders)`** in `src/core/stats.ts` (pure, tested), shown as "Last 30 days" on the Stats page. A week is too short for repeat customers to mean much.
- **Repeat-customer rate:** customers with 2 or more non-cancelled orders in the window, divided by all customers. A customer is channel + chat id, so the same person on Telegram and WhatsApp counts twice. Anonymised orders (PDPA retention, empty chat id) count towards order figures but not as customers.
- **Cancelled rate:** cancelled divided by all orders placed in the window. Cancelled orders are left out of every other figure.
- **The "Paid only" filter** applies to the insights too, so with it on the cancelled rate is naturally 0.
- **The heatmap** is one shared component (`components/dashboard/heatmap.tsx`), used by Stats and the monthly report. The report keeps its own copy of the data (`computeMonthlyReport`) for one calendar month.

## Installable dashboard (4.2)
- **`app/manifest.ts`:** standalone, starts on `/dashboard`, pandan theme colour (the viewport theme colour too). `appleWebApp` metadata covers iPhone "Add to Home Screen".
- **Icons:** drawn by `app/pwa-icon/[size]` with `next/og` at build time (192 and 512, also listed as maskable: the logo sits in the middle 50%), so there are no binary icon files to keep in sync with the logo.
- **No service worker:** Chrome no longer needs one to install, and the dashboard is useless offline (live orders, server actions), so caching would only risk stale order lists.
- **Sound:** one shared AudioContext. While the browser keeps it suspended (no tap yet), the orders page shows "🔔 Tap to enable sound". The tap resumes it and plays a sample chime. The chime never tries to play while suspended.
- **Mobile:** the e2e test checks the orders page at 375 px has no horizontal scroll. Headless browsers allow audio, so the test starts the AudioContext suspended, like a phone.

## Mandarin (4.1)
- `zh` is a third language beside `en` and `ms`, off by default; the owner turns it on in Settings. With two languages the bot keeps the one-tap "🌐 other language" button; with three it shows a picker.
- Menu names get an optional `nameZh` (categories, items, option groups, options). If it is blank, customers see the English name, so a shop can switch Mandarin on before translating anything.
- Order lines keep `nameZh` in their snapshot, and `orders.lang` now accepts `'zh'` (migration `20261205030000_chinese.sql`).
- The demo menu has no Chinese names and the demo shop keeps two languages, so the /demo flow and e2e tests are unchanged.
- The Chinese bot strings were machine-drafted (Simplified Chinese). A native speaker should review them before a shop goes live with Mandarin.

## Launch video (homepage "See it in 20 seconds")
- **The file lives in `public/brag.mp4`** (2.4 MB, H.264 + AAC, 1920×1080, 20 s) with `public/brag.jpg` as poster, so the homepage and README can link to it without a CDN. The render sources stay in the git-ignored `brag-output/`; only the finished video is committed.
- **Autoplay rules:** `components/brand/brag-video.tsx` plays the video muted and looping only while at least half of it is on screen, and never autoplays for `prefers-reduced-motion` visitors (they get the poster and the browser's own controls). Sound only ever starts from the "Play with sound" button.
- **Frames come from the real app:** the video page uses the compiled stylesheet and fonts from `next build` and the product's real UI strings. Story numbers (the "47 unread" counter, the demo shop's stats) are labelled "illustrative" on screen.

## Security headers
- Every response gets a CSP plus HSTS, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, a `Permissions-Policy` that turns off camera, mic, location and payment, and `Cross-Origin-Opener-Policy: same-origin`. They are built in `src/lib/security-headers.ts` and set from `next.config.ts` `headers()`.
- **Static CSP, not nonces.** A nonce means rendering every page per request and running the proxy on every route. Without one, Next's inline bootstrap needs `script-src 'unsafe-inline'`. React already escapes what it renders, so the CSP mostly does the rest: `frame-ancestors 'none'`, `object-src 'none'`, `base-uri` and `form-action 'self'`, and `connect-src` limited to this site and the Supabase project (https + wss for realtime). Move to nonces if a page ever renders untrusted HTML.
- `img-src` allows any `https:` because owners paste their own links for menu photos and the DuitNow QR.
- `'unsafe-eval'` is added only under `next dev`, where React needs it; production never gets it.
- `connect-src` reads `NEXT_PUBLIC_SUPABASE_URL` (or `SUPABASE_URL`) at **build** time, so changing the Supabase project needs a redeploy, or realtime falls back to polling.

## CI
- `.github/workflows/ci.yml` runs `npm run check` and the Playwright smoke tests (bundled Chromium) on every push to main and every pull request. It needs no secrets: without Supabase env vars the app uses the local JSON store, and the migration tests use PGlite.
- **Production waits for CI.** Vercel Deployment Checks (Project → Settings → Build and Deployment) require the GitHub `check` and `e2e` jobs before a build is promoted to production. A push still builds a deployment straight away, but orderbot-phi.vercel.app only switches to it once both jobs pass; if either fails, the site stays on the last good version. No GitHub branch protection, so direct pushes to `main` still work.
- `brag-output/` (local launch-video working files, gitignored) is in the eslint ignores, so `npm run check` passes when it exists.

## Board polling in hidden tabs
- The orders board polls every 2.5 s without Realtime and every 15 s with it (a safety net; Realtime pings trigger refetches). When the tab is hidden it slows to 10 s and 60 s, and refetches immediately when shown again.
- It never stops: owners keep the board in a background tab and rely on the ding. With Realtime on, a hidden tab still refetches on every ping, so new orders still chime at once.

## Retention cron alerts
- Webhook, send, Sheets and order failures already alerted. The nightly retention job didn't: a failure (now more likely, since it deletes Storage files) only showed in Vercel's log. It now raises `cron_failed` through `alertAdmin` (shown in `/admin` and sent to the operator's Telegram when configured) and returns 500 so Vercel marks the run failed. The next night retries.

## Splitting the big files
- `supabase-store.ts` (801 lines) is now two files. The Postgres row types and the row↔domain mappers moved to `supabase-rows.ts`; the store class (queries only) stays put. This was a pure move, with no behaviour change.
- The engine (`src/core/engine/`) was one 1,244-line `Session` class; it is now split along its flows as a chain of classes, so the methods still share the turn state (`state`, replies, menu) with no rewrite to free functions: `session-base.ts` (state, `say`, fallback) → `menu-flow.ts` (categories, options, cart) → `checkout-flow.ts` (checkout to confirm and payment) → `after-order-flow.ts` (tracking, cancel, reorder, FAQ, forget-me) → `engine.ts` (`handleInput`, dispatch, main menu). Pure helpers are in `helpers.ts`, out-of-turn messages in `messages.ts`. Methods that an earlier layer calls but a later one defines (`greet`, `mainMenu`, `mainMenuButtons`, `cartLabel`, `cartThresholdLines`) are declared `abstract` in the base. `engine.ts` re-exports the old public names, so no import changed. The split was mechanical (moved line ranges, `private` → `protected`); behaviour is unchanged and the 231 unit tests and the e2e suite pass as before.

## Web chat and the public demo
- **Other shops' web chat needs their login.** `/demo?tenant=<slug>` and `/api/simulator` serve the demo shop to anyone. Any other shop is served only to someone signed in to that shop's dashboard (owner, staff or an admin support login). Otherwise a stranger who guessed a slug, which is just the shop name, could put fake orders on a real board. A refused slug falls back to the demo shop, and `/demo` says why. The dashboard's "Test your bot" link and the poster preview still work for the signed-in owner.
- **The public demo is read-only for menu and settings.** When `PUBLIC_DEMO_LOGIN=true` (the live site shows the demo password), every menu and settings action refuses changes on the demo shop, including categories, items, options, hide, settings, the QR upload, Telegram, owner alerts and staff. A yellow banner explains it. Orders, Preparing/Ready, sold-out, pause, stats and export still work, so the demo stays fully clickable. Local dev and e2e leave `PUBLIC_DEMO_LOGIN` unset, so the demo is editable there.
- **Web chat rate limit.** `/api/simulator` allows 40 messages a minute and 6 photos per 10 minutes per IP, then answers 429 with a "please wait" bot reply. A first in-memory version did nothing on Vercel, where requests spread across instances (45 rapid messages all got through), so the count now lives in Postgres: `rate_limits` plus the atomic `rate_limit_hit(key, limit, window)` function (migration `20261206000000_rate_limits.sql`). The local store keeps an in-memory counter, which is exact in one process. A failed check lets the message through, so a database hiccup does not take the demo down. The nightly retention job deletes windows older than a day. Requests with no `x-forwarded-for`, or a loopback one (local dev, e2e), are not limited.
- **Order lists page past 1000 rows.** PostgREST returns at most 1000 rows per request, so on Supabase `listOrders` was silently capped: the CSV export stopped at 1000 orders, and a shop doing more than about 33 orders a day got cut-off 30-day stats. It now reads in pages of 1000 (ordered by `created_at`, then `id`, so pages never overlap) until the rows run out. Without an explicit `limit`, both stores return everything up to a 50,000 safety cap, and the export has no limit of its own.

## Dependabot and uptime
- `.github/dependabot.yml` opens a weekly PR (Monday 9 am MYT) with minor and patch npm updates grouped together; majors come as separate PRs, and GitHub Actions versions are checked monthly. CI runs on each PR, so a green one is safe to merge. Merging stays a click for the owner; no auto-merge.
- `.github/workflows/uptime.yml` requests `/`, `/demo` and `/login` every hour, with two retries. A failed run makes GitHub email the repo owner. It's separate from the 3-day Supabase keep-alive.

## Ready time follows the queue (I2)
- The estimate is the shop's pickup or delivery minutes plus `queueMinutesPerOrder` (default 2, setting "Extra min per order in the kitchen") for each order still New or Preparing, capped at 4 hours. `0` keeps the old fixed estimate.
- The engine stays pure: it asks an optional `deps.openOrderCount()`, which the server answers from the last 24 hours' orders. Older open orders were forgotten rather than still cooking, so they don't inflate the estimate.

## Board search and day filter (I4)
- A search box and a day picker above the board. Search matches the order number, the phone (spaces, dashes and +60/60/0 ignored; 3+ digits) or the name (`src/core/order-search.ts`). The day picker offers the last 7 Malaysia days, which is what the board already loads. Both narrow the rail, the tab counts and the history list together. It all runs in the browser, so it needs no new API.
- Older orders are still in the CSV export and the monthly report. Searching beyond 7 days would need a server query; add one if owners ask.

## End-of-day summary (I6)
- `/api/cron/daily-summary` runs at 22:30 Malaysia time (`30 14 * * *` UTC in `vercel.json`) behind the same `CRON_SECRET`. For each shop with a bot, linked owner chats and the new **dailySummary** setting (on by default; a checkbox under Settings → Connections), it sends today's orders and revenue (cancelled excluded), pickup vs delivery, cancellations, anything still open, and the top 3 items. Days with no orders send nothing.
- **One fixed time, not each shop's closing time.** Vercel's Hobby plan only runs a cron once a day, so per-shop timing would need an hourly job (Pro, or an external scheduler). 22:30 fits most kedai. If a shop closes later, its late orders just miss that night's summary.
- A chat that blocked the bot is unlinked, as for order alerts. Any other failure raises the `cron_failed` alert (label now "Nightly job failed", shared with retention).

## Owner dashboard in Bahasa Melayu (I1)
- An EN | BM switch in the dashboard header. The choice is a cookie (`orderbot_dash_lang`, one year), set by a server action, so each owner or staff member picks their own on each device. The server reads it in the layout and passes it to a client provider, so server and client components render in the same language.
- Dashboard text is separate from the customer languages (`src/core/engine/i18n.ts`). Core board words have keys in `src/lib/dash-i18n.ts` (statuses, actions, the board, the header). Everything else goes through `t.tr("English phrase")`, looked up in `src/lib/dash-phrases-ms.ts`. A missing phrase shows in English, and `dash-i18n.test.ts` scans the dashboard for `tr("…")` and `<Field label=…>` and fails until it's added.
- Server action messages are translated where they're shown (`t.tr(result.message)`), so `actions.ts` stays English. Messages with numbers or names in them stay English for now.
- Later (I12): screen-reader labels in the menu editor, chart labels and dates (`t.locale` = `ms-MY`) are translated too. E2e runs in English, so its label selectors are unchanged. The login page stays English: it runs before the cookie is known. 中文 for the dashboard would be a third column in the same tables.

## Pre-orders for a set time (F1)
- New setting **preOrders** (off by default; checkbox in Settings → Pickup & delivery). When it's on, after the note the bot asks "When would you like it?" with an "As soon as possible (~N min)" button and up to 8 half-hour times later the same day. Times start at least the pickup or delivery minutes plus 15 from now, and only fall within opening hours (`preorderSlots` in `src/core/time.ts`). With no time left today, the question is skipped.
- Button payloads are minutes since Malaysia midnight (`when:780` = 1:00 pm): short for Telegram's 64-byte limit, and not ambiguous the way a 12-hour clock would be. A time that has passed by the time it's tapped is asked again.
- The order stores `scheduledFor` (new column `orders.scheduled_for`, migration `20261207000000_preorders.sql`), and `estimatedReadyAt` is set to the same time. If the queue estimate is already later than the chosen time when the customer confirms, the order becomes a normal "as soon as possible" order.
- The board slip shows a yellow "⏰ Pre-order for 1:00 pm" badge, and the owner's Telegram alert shows that time instead of "Ready by". Same day only. Days ahead would need a date picker and fit the poster less well; left for later.
- Safe to deploy before the migration runs: the old `create_order` ignores the extra key. Until then, pre-orders are saved without their chosen time.

## Reconnect all Telegram bots (B4)
- `/admin` → "Telegram webhooks" has one button that re-registers every shop's webhook at the current request's address (`reconnectAllTelegram`). Use it after APP_URL or the Vercel domain changes. It runs one shop at a time and lists the shops that failed, with Telegram's reason. Shops without a token are skipped.

## Shop data export (F9)
- Settings → "Download all shop data (JSON)" calls `/api/shop/export` (owner only, `settings` permission). It returns one file: `{ format: "orderbot-shop-export", version: 1, shop: { slug, plan, createdAt, settings }, menu, orders }`. Bot tokens, webhook secrets and password hashes live on the tenant, not in settings, so they are never in it. A test checks that.
- JSON rather than a zip of CSVs, so menu options and order lines keep their shape. The CSV export is still there for spreadsheets. There's no import yet: the `version` field is there for when one is built.

## Dependabot auto-merge (I7)
- `.github/workflows/dependabot-automerge.yml` turns on auto-merge (squash) for Dependabot PRs that are semver **patch** updates, so they merge once `check` and `e2e` pass. Minor and major updates wait for a person. Production deploys still go through Vercel's Deployment Checks.
- **Needs Moody:** GitHub → Settings → General → "Allow auto-merge", plus branch protection on `main` that requires `check` and `e2e`. Without the first, the step fails harmlessly. Without the second, auto-merge would merge straight away, so add both.
- Grouped Dependabot PRs (the weekly minor+patch group) count as minor if any update in them is minor, so most weeks still need a click.

## Promo codes (BACKLOG F3)

- Codes live in the shop's settings (`promoCodes`, at most 20), edited as one textarea line each (`RAYA10 10%`, `JIMAT5 RM5 min RM30`), parsed by `src/core/promo.ts`. No new table: a shop has a handful of codes, and settings are already validated and saved as one object.
- The customer taps "Promo code" on the summary (shown only when the shop has codes) and types it; case and spaces don't matter. Wrong codes and codes below their minimum spend say so and offer Skip.
- The discount is taken off the subtotal only: percent rounds down to the sen, RM off is capped at the subtotal. Minimum order and free delivery still look at the subtotal before the discount.
- The code is re-checked on Confirm; if the shop removed it or the cart fell below its minimum, it is dropped with a message and the new summary is shown, so the customer never pays a total they didn't see.
- Orders store `discount_cents` and `promo_code` (migration 20261208000000). Not built yet: usage limits, expiry dates and happy-hour time windows. They need a per-code use count, which means a table.

## Error tracking (BACKLOG I8)

- Sentry without the SDK: `src/server/error-report.ts` posts one envelope per error with `fetch` when `SENTRY_DSN` is set. The `@sentry/nextjs` SDK is several MB and wraps the build; this needs no dependency and no build change.
- `src/instrumentation.ts` `onRequestError` reports uncaught server errors (pages, route handlers, server actions). `alertForError` also reports, because caught errors (a failed webhook update) never reach that hook.
- Privacy: only the error type, message, stack, path without its query string, method, route and shop slug are sent. No headers, cookies, bodies or customer details.
- Reporting never throws and gives up after 3 s. Browser errors are not reported (the dashboard is small and server-rendered; it can be added later with a tiny `window.onerror` route).

## Vercel Schedules (BACKLOG I11): not yet

- Checked 2026-12-20: Cron Jobs are "legacy" and "will be migrated to Schedules in the future", with no end date. Schedules is Beta. It uses a `schedules` object in vercel.json (`"schedule"`, `"path"`, `"requestMethod": "GET"`; POST by default) and adds `timezone` and `jitter`.
- Its docs don't say whether path requests carry the `CRON_SECRET` bearer token our cron routes check. Switching blind could make both nightly jobs fail with 401. So the crons stay as they are, and Vercel says it will migrate them itself.
- Revisit when Schedules leaves Beta and documents auth. Then `"timezone": "Asia/Kuala_Lumpur"` would let the times read 3 am / 10:30 pm directly.

## Stock counts (BACKLOG I3)

- `menu_items.stock` (null = not counted). Taken off after the order is saved, in `onOrderPlaced`, which runs once per order (only the conversation save that committed fires side effects), so a retried turn can't count twice.
- Supabase: `take_stock(tenant, lines)` subtracts and sells out at 0 in one `update`, so two orders at once can't both take the last portion's count. LocalStore does the same inside its write lock.
- The engine stops customers adding more than the count, and trims the cart on Confirm if others bought the last portions meanwhile (the customer sees the trimmed cart before ordering). Two customers confirming the very last portion at the same instant can both get it; the count stops at 0 rather than going negative. For a hawker stall that's an apology, not a bug worth a lock across the whole checkout.
- Setting the count to 0 also ticks Sold out. Restocking means typing the new count and unticking Sold out.

## Delivery zones (BACKLOG F5)

- Named areas with a fee (`deliveryZones` in settings, edited as `Bukit Jalil RM3` lines, parsed by `src/core/zones.ts`). No maps or distance: Malaysian stalls deliver by taman/area name, and a geocoder would add an API key and a cost.
- When a shop lists areas, delivery asks for one first (buttons, plus Pickup) and only those areas are offered; with none listed it's the old flat fee to any address.
- The area is saved at the front of the order's address (`Sri Petaling: 12 Jalan…`), so the slip, owner alert and exports show it with no new column.
- Re-checked on Confirm: an area the shop removed meanwhile is asked again. Free delivery above a subtotal still applies on top of area fees.

## Loyalty stamps (BACKLOG F4)

- One stamp item per shop (`settings.loyalty = { itemId, every }`): "every 10th teh tarik free". Counted from the shop's own orders by phone number over the last 365 days (the retention window), skipping cancelled orders, so there is no stamp table to keep in sync and nothing new to delete for PDPA.
- Free portions = floor((before + now) / N) − floor(before / N), at the item's base price (options still paid). Free portions count as bought, so every block of N has one free.
- The engine's steps are synchronous, so the count is loaded once at the start of a turn, and only on the steps that lead to the summary or Confirm.
- The discount is stored in the existing `discount_cents`, with `promo_code` "STAMP" (or "RAYA10+STAMP" with a promo), so no migration. The slip and owner alert show it as a discount line.
- Phone numbers are a weak identity (anyone can type a regular's number). That's acceptable for a free drink; it's how paper stamp cards work too.

## Menu commands and stock alerts on Telegram

- Linked owner chats can send `/soldout <item>`, `/available <item>` and `/stock <item> <count>` (BM `/habis`, `/ada`, `/stok`). The item is matched by English or BM name: an exact name wins, otherwise all names containing the words; more than one match asks the owner to type more. Other chats' commands are ignored (they fall through to the customer flow).
- `/available` on an item whose count is 0 also clears the count, or it would sell out again on the next order.
- After each order, owner chats get a heads-up when the order took a counted item from above 3 to 3 or fewer ("only 3 left") or to 0 ("just sold out"). Crossing only, so they get one message per item, not one per order.
- Exports gained Discount, Promo, Pre-order for and Payment columns, appended after Note so existing Google Sheets keep their columns. The nightly summary and monthly report show discounts given.

## Busy limit

- `busyLimit` (0 = off): while that many orders are New or Preparing, Checkout and Confirm reply "very busy, N orders ahead" and keep the cart and details, so the customer can tap again later. Counted only on those two taps (one query), using the same open-order count as the queue-based ready time.
- Automatic, not a switch the owner has to remember: the manual Pause orders button is still there for closing outright.

## Public menu page

- `/m/<slug>`: read-only, no login, for Instagram bios and WhatsApp status. Hidden categories and items are left out; sold-out items show crossed out. Suspended or expired shops return 404, like an unknown slug. It shows no customer data and takes no orders: ordering stays in the chat.
- Rendered per request (no cache) so sold-out changes show at once; it is one menu query, the same cost as a customer opening the bot.

## Item descriptions and star ratings

- Item descriptions: optional, one line (max 200) in EN and BM; BM falls back to EN and 中文 uses EN. The bot lists them as text above the category buttons (button labels stay short for WhatsApp limits); sold-out items are left out.
- Ratings: the Completed status message carries 1–5 star buttons (`rate:<orderId>:<n>`). The store saves once, only for the same chat and a completed order (one conditional UPDATE). 3 stars or fewer notify owner chats with the customer contact. The monthly report shows the average.
