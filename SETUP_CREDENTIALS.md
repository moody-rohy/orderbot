# Setup: the accounts and keys only you can create

> **Fastest path (no terminal):** import the repo in Vercel, link Supabase via **Supabase → Project Settings → Integrations → Vercel** (env vars sync automatically), paste `supabase/migrations/*.sql` then `supabase/seed.sql` into the Supabase SQL Editor, redeploy, and paste your BotFather token in the dashboard **Settings** — saving it connects the Telegram webhook automatically. `SESSION_SECRET` and `APP_URL` are optional on Vercel (derived automatically).
>
> The detailed steps below are the manual / CLI route.

Everything else is already built. Total time is about **20 minutes** for Telegram + Supabase + Vercel. WhatsApp and Google Sheets are optional.

When a step says "paste into `.env.local`", that's a file in the project root. Start it with:

```bash
cp .env.example .env.local
```

---

## 1. Telegram bot token (2 min)

1. In Telegram, open **@BotFather** (blue tick) → tap **Start**.
2. Send `/newbot`.
3. Name: `Mamak Corner Bukit Jalil` (anything works).
4. Username: must end in `bot`, e.g. `mamakcorner_bj_bot`.
5. Copy the token it replies with (`1234567890:AA…`). **Keep it secret.**
6. Optional: send `/setuserpic` to give the bot the shop's logo.

You'll use the token in step 4. It's stored per business in the database, not in env vars.

## 2. Supabase: database (5 min)

1. Go to **supabase.com** → **Start your project** → sign in with GitHub.
2. **New project**: name `orderbot`, set a database password (save it), region **Southeast Asia (Singapore)**, then **Create**.
3. When it's ready, open **SQL Editor** → **New query**. Paste the whole content of `supabase/migrations/20261201000000_init.sql` → **Run**. You should see "Success. No rows returned". Then do the same for every other file in `supabase/migrations/`, oldest first (e.g. `20261203000000_login_attempts.sql`). On an existing project, run only the files you haven't run yet.
4. Go to **Project Settings → API** (or **Project Settings → API Keys**). Copy these into `.env.local`:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` `public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key (click "Reveal") → `SUPABASE_SERVICE_ROLE_KEY` ⚠️ server-only, never share it
5. Generate a session secret and paste it as `SESSION_SECRET`:
   ```bash
   openssl rand -base64 32
   ```
6. Seed the demo business into Supabase:
   ```bash
   npm run seed
   ```
7. Realtime check: go to **Project Settings → Realtime** and make sure public channels are allowed (the "private channels only" option is **off**). This lets the dashboard get instant "new order" pings, which carry no data. If you skip this step, the dashboard still refreshes every 15 seconds.

## 3. Vercel: deploy (5 min)

1. Push the code to GitHub. If `gh` wasn't logged in during the build, run:
   ```bash
   gh auth login
   gh repo create moody-rohy/orderbot --public --source=. --push
   ```
2. Go to **vercel.com** → sign in with GitHub → **Add New… → Project** → import `moody-rohy/orderbot`.
3. Before clicking Deploy, open **Environment Variables** and add every non-empty line from your `.env.local`. At minimum:
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`.
   Optionally add `PUBLIC_DEMO_LOGIN=true` so portfolio visitors see the demo password.
4. Click **Deploy**. Copy the production URL (e.g. `https://orderbot-moody.vercel.app`).
5. Put it in `.env.local` as `APP_URL=https://orderbot-moody.vercel.app`. Also add `APP_URL` in Vercel → Settings → Environment Variables, then **Redeploy**.

## 4. Connect Telegram

Easiest: log in to `https://<your-app>/dashboard` → **Settings** → paste the token in "Telegram bot token" → **Save settings**. The app registers the webhook itself.

Or from a terminal:

```bash
npm run set-telegram-webhook -- --tenant mamak-corner-bukit-jalil --token <TOKEN_FROM_STEP_1>
```

Open your bot in Telegram and send `/start`. Orders appear live on `https://<your-app>/dashboard`.

---

## Optional: WhatsApp Cloud API (15 min)

1. Go to **developers.facebook.com** → **My Apps → Create App** → use case **Other** → type **Business** → create.
2. On the app dashboard, **Add product → WhatsApp → Set up**. Meta gives you a free **test number**.
3. **WhatsApp → API Setup**:
   - Copy **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`
   - Copy the **temporary access token** → `WHATSAPP_ACCESS_TOKEN` (it lasts 24h; for a permanent one, create a System User in Business Settings → System users → Generate token with `whatsapp_business_messaging`)
   - Under "To", add your own phone number as a test recipient and verify it.
4. **App Settings → Basic** → copy **App secret** → `WHATSAPP_APP_SECRET`.
5. Make up any string for `WHATSAPP_VERIFY_TOKEN` (e.g. `orderbot-verify-123`).
6. Add those 4 vars in Vercel → Redeploy.
7. **WhatsApp → Configuration → Webhook → Edit**:
   - Callback URL: `https://<your-app>/api/webhook/whatsapp/00000000-0000-4000-8000-000000000001` (the demo tenant's ID; other clients' URLs are shown on their dashboard Settings page)
   - Verify token: the same string as `WHATSAPP_VERIFY_TOKEN` → **Verify and save**
   - Under Webhook fields, **Subscribe** to `messages`.
8. Send "hi" to the test number from your phone.

## Optional: Google Sheets sync (5 min)

1. Go to **console.cloud.google.com** → create a project → **APIs & Services → Library** → enable **Google Sheets API**.
2. **APIs & Services → Credentials → Create credentials → Service account** → name `orderbot` → Done.
3. Open the service account → **Keys → Add key → JSON**. A file downloads.
4. From that JSON:
   - `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - `private_key` → `GOOGLE_PRIVATE_KEY` (keep it in double quotes, with the `\n`s as they are)
5. Create a Google Sheet. Copy the ID from its URL (`docs.google.com/spreadsheets/d/<THIS_PART>/edit`) → `GOOGLE_SHEETS_SPREADSHEET_ID`.
6. In the Sheet, **Share** it with the service-account email as **Editor**.
7. Set `GOOGLE_SHEETS_ENABLED=true`, add the vars in Vercel, Redeploy. Each new order is added as a row. Each client can also use its own Sheet ID in dashboard **Settings**.

---

### Where each value goes

| Value | `.env.local` | Vercel env | Dashboard Settings |
| --- | :-: | :-: | :-: |
| Supabase URL / anon / service role | ✅ | ✅ | |
| `SESSION_SECRET`, `APP_URL` | ✅ | ✅ | |
| Telegram bot token | | | ✅ (or `--token` in the webhook script) |
| WhatsApp vars | ✅ | ✅ | per-client number optional |
| Google service account | ✅ | ✅ | per-client Sheet ID optional |
