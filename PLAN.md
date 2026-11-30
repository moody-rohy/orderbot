# OrderBot — Build Plan

Chat ordering bot for Malaysian SMEs. Customers order over Telegram / WhatsApp / a web simulator; owners watch orders live on a dashboard.

## Folder structure

```
src/
  core/                     # Pure TypeScript. No Next.js, no I/O. Unit-tested.
    domain.ts               # Tenant, MenuItem, Order, statuses, Zod schemas
    money.ts, time.ts       # RM formatting, Malaysia-time helpers
    stats.ts, csv.ts        # Dashboard stats + CSV export
    engine/                 # Channel-agnostic conversation state machine
      types.ts              # ConversationState, Inbound, Outbound messages
      i18n.ts               # English + Bahasa Melayu strings
      engine.ts             # handleInput(state, input, ctx, deps) -> replies
  server/                   # Server-only adapters around the core
    env.ts                  # Zod-validated environment + mode detection
    store/                  # Store interface + Local (JSON file) + Supabase impls
    seed/                   # Demo tenant (Mamak Corner @ Bukit Jalil) + 60 orders
    channels/               # Telegram, WhatsApp Cloud API, Web simulator senders
    conversation.ts         # Load state -> run engine -> persist -> reply
    orders.ts               # Status updates -> notify customer -> realtime ping
    sheets.ts               # Optional Google Sheets append (env-flagged)
    realtime.ts             # Supabase broadcast "orders changed" ping
    auth.ts                 # Dashboard password + signed session cookie
  app/
    page.tsx                # Landing page
    demo/                   # Phone-style Web Simulator (zero accounts needed)
    login/                  # Dashboard login
    dashboard/              # Orders (live), Menu, Settings, Stats
    api/webhook/telegram/[tenantId]   # Telegram webhook
    api/webhook/whatsapp/[tenantId]   # WhatsApp verify + webhook
    api/simulator/          # Web simulator endpoints
    api/orders/             # Polling feed + CSV export
  components/ui/            # shadcn/ui components
scripts/                    # new-client, seed, set-telegram-webhook
supabase/migrations/        # SQL schema + RLS
e2e/                        # Playwright smoke tests
```

## Milestones

1. **Scaffold** — Next.js 16 + Tailwind v4 + shadcn/ui primitives, lint/test tooling, PLAN/DECISIONS.
2. **Demo first** — domain model, conversation engine (+ Vitest), local store with seeded Mamak Corner data, `/demo` simulator. Project is demoable with zero accounts.
3. **Channels** — Telegram webhook + sender, WhatsApp Cloud API verify + webhook + sender, status-change notifications, `scripts/set-telegram-webhook.ts`.
4. **Dashboard** — login, live order list with status workflow, menu editor, settings, stats + 7-day chart, CSV export, optional Google Sheets sync.
5. **Production path** — Supabase migrations + Supabase store, `npm run new-client`, `npm run seed`.
6. **Ship** — Playwright smoke tests, README, SETUP_CREDENTIALS, DEMO_SCRIPT, SALES_KIT, `.env.example`, final lint/test/build.

Each milestone ends with `npm run lint && npm test && npm run build` passing and a commit.
