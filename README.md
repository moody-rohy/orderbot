# OrderBot 🫖

**A chat ordering bot for Malaysian SMEs.** Customers order on Telegram or WhatsApp in English, Bahasa Melayu or Mandarin (中文), and the owner sees every order live on a dashboard.

**Live demo: [orderbot-phi.vercel.app/demo](https://orderbot-phi.vercel.app/demo)** (dashboard password `demo1234`).

**Watch it in 20 seconds:** [the launch video](https://orderbot-phi.vercel.app/#see-it) (also in this repo as [`public/brag.mp4`](public/brag.mp4)).

One deployment serves many businesses. You can demo it end to end with **zero external accounts**: run `npm run dev` and open `/demo`.

| Customer chat (web simulator) | Live order board |
| --- | --- |
| ![Simulator](docs/screenshots/demo-simulator.png) | ![Orders](docs/screenshots/dashboard-orders.png) |
| **Customer notified on status change** | **Stats** |
| ![Status update](docs/screenshots/demo-status-update.png) | ![Stats](docs/screenshots/dashboard-stats.png) |

> Screenshots are taken from the local demo. Swap in your own from a live deployment once it's up.

---

## Features

**Customer bot** (button-driven, almost no typing)
- Greets with the business name, then the customer picks English, Bahasa Melayu or 中文 (Mandarin is optional per shop; blank Chinese menu names fall back to English)
- Menu → categories → items with RM prices; sold-out items are shown but can't be added
- **Item options**: e.g. Teh Tarik asks Hot / Ice (+RM 0.50), then Normal / Kurang manis / Kosong; Roti Canai offers optional add-ons. Required or optional, pick one or several, with extra prices
- Cart: add, ➕/➖ quantity, remove, clear (the same item with different options is a separate line)
- Optional **minimum order** (checkout shows how much more to add) and **free delivery above** an amount (cart shows how close the customer is)
- Pickup or delivery (with address + delivery fee), name, Malaysian phone validation, an optional **note for the kitchen** (shown on the dashboard, owner alert, CSV and Sheets), order summary, confirm
- Order number + estimated ready time; **Track my order** shows the live status
- **🔁 Order again** for returning customers (rebuilds the cart from the last order, leaving out anything sold out) and **❌ Cancel order** while the order is still New, within a few minutes (setting, default 5); the dashboard and owner's Telegram are told
- **DuitNow QR payment proof** (optional per shop): after confirming, the bot shows the shop's QR and the total and asks for a screenshot; a photo on Telegram, WhatsApp or the simulator is stored privately against the order
- Automatic message when the owner changes the order status
- FAQ: opening hours, location (+ Maps link), payment methods (DuitNow / TNG / cash, shown as text only)
- Unrecognised input gets a friendly fallback and the main menu. Returning customers skip the name and phone steps.

**Owner dashboard** (password-protected; logins lock for 15 min after 5 wrong tries, doubling up to 24 h)
- Live order board: new orders pop in with a chime. Filter by status, move orders New → Preparing → Ready → Completed / Cancelled
- Menu editor: categories, items, bilingual names, prices, one-tap **Sold out**, hide or delete. Each item's **Options** button manages its choices (e.g. Sugar: pick 1) and their options, with extra prices and a sold-out toggle per option
- **Opening hours**: weekly hours (incl. past-midnight mamak hours and split shifts), closed dates (Hari Raya, etc.) and a big **Pause orders** switch for busy hours. When closed or paused, customers can still browse the menu, but the bot won't take orders and says when it reopens. The hours FAQ is generated from these settings.
- **New-order alerts on the owner's own Telegram**: Settings gives a one-time code, the owner sends `/owner <code>` to their shop bot, and each new order arrives on their phone with **Preparing / Ready / Cancel** buttons. The customer is notified exactly as from the dashboard. Several owner chats are allowed, and `/owner off` stops them.
- **Menu from Telegram**: owner chats can send `/soldout nasi lemak`, `/available nasi lemak` or `/stock nasi lemak 20` (BM: `/habis`, `/ada`, `/stok`), and get a heads-up when an order leaves an item at 3 or fewer, or sells it out.
- **End-of-day summary**: at 10:30 pm the owner chats get the day's orders, revenue, cancellations and top items (switch off in Settings).
- **Board search**: find an order by number, name or phone, and filter the last 7 days by day.
- **Dashboard in English or Bahasa Melayu**: an EN | BM switch in the header, remembered per device.
- **Star ratings**: when an order is marked Completed, the customer gets 1–5 star buttons. Ratings show on the slip and as a monthly average in the report; 3 stars or fewer alert the owner chats on Telegram.
- **Public menu page**: `/m/<business-id>` shows the menu with photos, prices, what's sold out, whether the shop is open, and buttons to order on Telegram or WhatsApp. No login; good for Instagram bios. Linked from the dashboard Menu page.
- **Busy limit**: optional. While that many orders are New or Preparing, checkout says the shop is busy and keeps the cart, so a rush can't bury the kitchen.
- **Pre-orders**: customers can pick a time later today (setting, off by default); the board and owner alert show it.
- **Loyalty stamps**: pick one item and N in Settings; every Nth portion is free for the same phone number (counted over the last year). The summary shows the free portion and the order confirmation shows the stamps, e.g. 3/10.
- **Delivery areas**: list areas with their own fee in Settings (`Bukit Jalil RM3`). Customers pick one before typing the address, only those areas get delivery, and the area is kept at the front of the order's address.
- **Stock counts**: an item can have a count ("10 left"). Each order takes its portions off, customers can't add more than what's left, and the item sells out by itself at 0. Blank = not counted.
- **Kitchen print**: "🖨 Print slip" on each order opens a black-and-white slip sized for an 80 mm thermal printer (`?w=58` for 58 mm) and the print dialog opens by itself.
- **Promo codes**: the owner lists codes in Settings (`RAYA10 10%`, `JIMAT5 RM5 min RM30`); customers tap "Promo code" at the order summary and type one. The discount comes off the subtotal (delivery fee and free-delivery threshold unchanged) and shows on the slip and the owner alert.
- **Honest ready times**: the estimate adds a few minutes (setting, default 2) per order already New or Preparing.
- Settings: name, hours, location, welcome messages, languages, delivery fee/time, bot tokens, password
- Stats: orders and revenue today, a 7-day revenue chart, top 5 items, and for the last 30 days the average order, repeat-customer rate, cancelled rate and a busy-hours heatmap
- Payments: each order shows **Unpaid / Proof sent / Paid**, **View receipt** opens the customer's screenshot through a 60-second signed link, and **Mark paid** tells the customer. Stats can show paid orders only
- **Understands BM/Manglish shortcuts** like "nak order", "menu ape", "brp harga" and "dah siap ke". After two messages in a row it doesn't understand, it offers the shop's phone number (Settings: Shop phone)
- **Monthly sales report** (Premium): `/dashboard/report?month=YYYY-MM` (linked from Stats) shows the month's orders, revenue, average order, best day, revenue by day, top 10 items, a busy-hours heatmap, the pickup/delivery split and the channel split. It is laid out for A4 printing, and "Print / Save as PDF" turns it into a PDF to send the boss
- **Staff logins** (Premium): the owner adds staff in Settings (username plus a one-time generated password). Staff sign in with the business ID, their username and password, and see orders, change status, mark paid and toggle sold-out, but not settings, stats, revenue, exports, the poster or menu editing. This is enforced on the server in every page, action and API route
- **Menu photos**: upload a photo per item in the menu editor (Supabase mode; resized in the browser to a WebP under 1 MB) or paste an https link. Tapping the item in Telegram shows the photo with its caption and buttons; WhatsApp shows it as the message header; the simulator shows it inline. Items without photos work as before
- **Printable QR poster** (A4/A5): shop name, "Order here / Pesan di sini" and QR codes for the shop's Telegram bot and WhatsApp number, ready for the counter (Restoran and Premium)
- **Installable**: "Add to Home Screen" (Android Chrome or iPhone Safari) opens the dashboard full screen on the live orders, with its own icon. A "Tap to enable sound" bar appears until the browser allows the new-order chime
- CSV export (Excel-friendly UTF-8) and optional **Google Sheets** sync
- **PDPA basics**: a one-time privacy notice (EN/BM, optional link to the shop's own policy) before the bot asks for a name; customers can type `/forgetme` (or tap "Forget my details" under Hours/Location/Payment) to erase their saved details; a daily job blanks name, phone and address and deletes payment screenshots on orders older than the shop's retention period (default 365 days), keeping totals for stats

**Built to resell**
- Multi-tenant: each business is one row with its own bot token, menu, settings and password
- `npm run new-client -- --name "Kedai Makan Ali"` onboards a client in one command
- **Admin overview**: per shop, the plan and trial days left, whether the bot is connected (Telegram `getMe`, cached for 10 minutes), orders and revenue over 7 days and the last order time. Shops needing attention (trial ends in 3 days or less, no orders in 3 days, bot not connected) are listed first with red tags
- **Support login**: "Open as shop" opens that shop's dashboard for 30 minutes under a red banner. Every start and end is written to an append-only audit log shown in `/admin`
- **Error alerts**: webhook, send, Sheets, order and nightly retention-job failures appear under "Recent problems" in `/admin`, and on your own Telegram if `ADMIN_ALERT_BOT_TOKEN` + `ADMIN_ALERT_CHAT_ID` are set (max one per shop per kind every 30 min; a revoked bot token is flagged, a customer blocking the bot is not)
- **Plans** Kedai / Restoran / Premium with limits enforced on the server (Kedai: 40 items, Telegram only). New shops get a 14-day trial; `/admin` changes a shop's plan, status (active / trial / suspended), trial end and a private billing note. Suspended or expired shops keep their data, but the bot politely stops taking orders.
- Channel-agnostic engine with three adapters: **Telegram** (working), **WhatsApp Cloud API** (fully coded, works once its env vars are added) and the **Web Simulator**

## Architecture

```mermaid
flowchart LR
  subgraph Customers
    TG[Telegram]
    WA[WhatsApp]
    WEB["/demo web simulator"]
  end

  subgraph APP["Next.js on Vercel"]
    TGW["/api/webhook/telegram/:tenantId"]
    WAW["/api/webhook/whatsapp/:tenantId"]
    SIM["/api/simulator"]
    RT["conversation runtime<br/>load state → engine → save"]
    ENG[["Conversation engine<br/>pure TypeScript state machine"]]
    ORD["order service<br/>status → notify customer"]
    DASH["Owner dashboard<br/>server actions + /api/orders"]
  end

  DB[("Supabase Postgres<br/>or local JSON file")]
  BC{{"Supabase Realtime<br/>broadcast"}}
  GS[(Google Sheets)]

  TG --> TGW --> RT
  WA --> WAW --> RT
  WEB --> SIM --> RT
  RT <--> ENG
  RT <--> DB
  RT -- new order --> BC & GS
  DASH <--> DB
  DASH --> ORD --> DB
  ORD -- Bot API / Cloud API / outbox --> Customers
  BC -. ping .-> DASH
```

**Key design choices**
- **The engine is pure.** `src/core/engine` takes `(state, input, context)` and returns `(newState, replies)`. It has no Telegram, WhatsApp or database code, so it's unit-tested in milliseconds and every channel behaves the same.
- **State lives in the database**, not in memory, so it's safe on serverless functions. Webhook retries are de-duplicated by update/message id.
- **Two stores, one interface.** `SupabaseStore` runs in production. `LocalStore` is a JSON file that seeds itself, so `npm run dev` works with no setup.
- **Security.** RLS is on for every table with no policies; only the server's service-role key can read data. Realtime uses *broadcast pings* with no order data. The dashboard refetches through an authenticated API, so no table is exposed to the anon key. Telegram webhooks check a per-tenant secret, and WhatsApp webhooks check Meta's HMAC signature. `/login` and `/admin` lock out brute-force guessing per business ID and per IP, without revealing which business IDs exist. Every response carries a CSP (no framing, no plugins, connections only to this site and Supabase), HSTS and the usual hardening headers.

More detail is in [DECISIONS.md](DECISIONS.md).

## Tech stack

Next.js 16 (App Router, TypeScript) · Tailwind CSS v4 · shadcn/ui · Supabase (Postgres, Realtime, RLS) · Zod · Vitest · Playwright · Vercel

## Run it locally (no accounts needed)

```bash
git clone https://github.com/moody-rohy/orderbot.git
cd orderbot
npm install
npm run dev
```

- Customer chat: http://localhost:3000/demo
- Owner dashboard: http://localhost:3000/dashboard (business `mamak-corner-bukit-jalil`, password `demo1234`)

The first request seeds **Mamak Corner @ Bukit Jalil**: 21 menu items across Drinks, Roti, Rice, Noodles and Snacks, plus 60 past orders over the last 7 days. Delete `.data/` to reset.

| Command | What it does |
| --- | --- |
| `npm test` | Vitest: engine, adapters, stores, webhooks, SQL migration (runs on in-process Postgres via PGlite) |
| `npm run test:e2e` | Playwright smoke tests: order in /demo → appears live on dashboard → status update reaches the customer, plus BM and 中文 orders, menu options, DuitNow proof, staff and admin flows, and owner Telegram commands against a local fake Telegram (run `npx playwright install chromium` once) |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm run build` | Production build |
| `npm run seed` | Seed the demo business into Supabase (or the local file) |
| `npm run new-client -- --name "…"` | Onboard a new business |
| `npm run set-telegram-webhook` | Point Telegram bots at your deployment |

## Deploy (Supabase + Vercel)

The click-by-click version is in **[SETUP_CREDENTIALS.md](SETUP_CREDENTIALS.md)**. Short version:

1. Create a Supabase project and run `supabase/migrations/*.sql` in the SQL editor.
2. Put the Supabase URL and keys, `SESSION_SECRET` and `APP_URL` in `.env.local`, then run `npm run seed`.
3. Import the GitHub repo into Vercel, add the same env vars plus `CRON_SECRET` (any long random string; Vercel cron sends it to `/api/cron/retention` every night) and deploy. Optional: `SENTRY_DSN` (a free Sentry project's DSN) sends server errors with stack traces to Sentry.
4. CI (`.github/workflows/ci.yml`) runs `npm run check` and the e2e tests on every push and pull request; no secrets needed. Vercel Deployment Checks hold each production deploy until both CI jobs pass.
5. In the dashboard **Settings**, paste the BotFather token and save — the webhook is registered automatically (or use `npm run set-telegram-webhook`).
6. Message your bot `/start` on Telegram.

## Add a new client in 2 minutes

**No terminal:** set `ADMIN_PASSWORD` in Vercel once, then open `/admin`, type the shop's name and click **Add shop**. You get the owner's login to send them. Paste their BotFather token there too (or they add it in Settings) and the bot is connected.

**Or from a terminal:**

```bash
# 1. Create the business (prints its dashboard password and webhook URLs)
npm run new-client -- --name "Kedai Makan Ali"

# 2. Connect their Telegram bot (token from @BotFather)
npm run set-telegram-webhook -- --tenant kedai-makan-ali --token 123456789:AA...
```

3. Log in at `/login` as `kedai-makan-ali` and replace the starter menu, hours, location and welcome text.
4. Hand the owner their password and bot link. Done.

To customise per client, see the checklist in [SALES_KIT.md](SALES_KIT.md#what-to-customise-per-client).

## Project structure

```
src/core/          pure domain + conversation engine (no I/O)
src/server/        stores, channel adapters, auth, Sheets, realtime
src/app/           pages (/, /demo, /login, /dashboard/*) and API routes
src/components/    shadcn/ui primitives, simulator, dashboard widgets
supabase/          SQL migrations (+ a test that applies them)
scripts/           new-client, seed, set-telegram-webhook
e2e/               Playwright smoke tests
```

---

Built by **Mohamed "Moody" Dewidar**, CS student at Asia Pacific University, Kuala Lumpur · [github.com/moody-rohy](https://github.com/moody-rohy)
