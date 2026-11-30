# Sales kit

## Pitch message: English (WhatsApp / DM)

> Hi Boss 👋 I'm Moody, a software developer in KL.
>
> I built **OrderBot**: your customers order through a Telegram or WhatsApp chat (English or BM) by tapping buttons, and every order shows up live on your phone or laptop with the name, items, total and pickup/delivery.
>
> ✅ No more missed messages or wrong orders
> ✅ Customers get automatic "your order is ready" updates
> ✅ See today's sales and best-sellers at a glance
>
> Here's a 30-second demo: <link>. You can also try it yourself: <your-app>/demo
>
> Setup takes 1 day and I handle everything. Free 2-week trial for the first 5 shops. Can I show you on your phone? 10 minutes only 🙏

## Mesej promosi: Bahasa Melayu

> Salam Boss 👋 Saya Moody, developer software di KL.
>
> Saya buat **OrderBot**: pelanggan boleh pesan melalui chat Telegram atau WhatsApp (BM atau English) dengan tekan butang sahaja. Setiap pesanan terus keluar di telefon atau laptop Boss, lengkap dengan nama, item, jumlah dan ambil sendiri/penghantaran.
>
> ✅ Tiada lagi mesej tertinggal atau pesanan salah
> ✅ Pelanggan dapat notifikasi automatik "pesanan dah siap"
> ✅ Nampak jualan hari ini dan menu paling laku dengan mudah
>
> Demo 30 saat: <pautan>. Boleh cuba sendiri di: <your-app>/demo
>
> Setup 1 hari sahaja, saya uruskan semua. Percubaan percuma 2 minggu untuk 5 kedai pertama. Boleh saya tunjuk sekejap? 10 minit sahaja 🙏

## Pricing (suggested, RM)

| | **Kedai** (Starter) | **Restoran** (Growth) | **Premium** |
| --- | --- | --- | --- |
| One-time setup | **RM 299** | **RM 599** | **RM 1,199** |
| Monthly | **RM 49** | **RM 99** | **RM 199** |
| Channels | Telegram + web link | Telegram + WhatsApp | Telegram + WhatsApp |
| Menu items | up to 40 | unlimited | unlimited |
| Dashboard, live orders, stats, CSV | ✅ | ✅ | ✅ |
| Google Sheets sync | – | ✅ | ✅ |
| Menu updates done by me | 1 / month | 4 / month | unlimited |
| Custom welcome flow, branding, QR poster | – | QR poster | ✅ full |
| Multiple outlets / extra staff logins | – | – | ✅ |
| Support | WhatsApp, 48h | WhatsApp, same day | Priority + monthly sales report |

Notes:
- WhatsApp Business messaging fees from Meta are passed through at cost. Telegram is free.
- Offer 2 months free on annual prepay (10× monthly).
- Running cost per client is close to RM 0 on the free tiers of Vercel and Supabase, so the monthly fee is nearly all margin until you need paid plans (roughly 20–30 active shops).

## What to customise per client

Done in about 30 minutes with `npm run new-client` plus the dashboard. No code changes needed.

- [ ] Business name, welcome message (EN + BM), languages offered
- [ ] Opening hours, address + Google Maps link
- [ ] Payment methods text (DuitNow QR / TNG / bank transfer / cash)
- [ ] Menu: categories, items, BM names, prices, sold-out items
- [ ] Pickup vs delivery, delivery fee, estimated times
- [ ] Telegram bot: name, username, profile picture (logo), description (`/setdescription` in BotFather)
- [ ] WhatsApp number (Growth and Premium)
- [ ] Google Sheet ID, shared with the service account (Growth and Premium)
- [ ] Dashboard password, handed to the owner
- [ ] Printable QR poster linking to `t.me/<bot>` or `wa.me/<number>` for the counter and tables

**Optional code-level customisation (Premium):** brand colour in `src/app/globals.css` (`--primary`), extra FAQ answers in `src/core/engine/i18n.ts`, a custom domain on Vercel.
