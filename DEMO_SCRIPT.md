# 30-second demo recording

**Goal:** show a customer ordering on a phone, the order popping up live on the dashboard, and the customer getting a notification when its status changes.

## Setup (before recording)

- Run `npm run dev`. Or use the live URL.
- **Left half of the screen:** `http://localhost:3000/demo`, zoomed so the phone fills the height. Tap ↻ on the phone header to start a fresh chat, then let it greet.
- **Right half:** `http://localhost:3000/dashboard`, already logged in (`demo1234`), on the **Open** filter.
- Turn system sound on so the new-order chime is heard.
- Recorder: OBS / macOS ⇧⌘5 / Windows Game Bar, 1080p, cursor highlight on.
- Optional real-device version: record a phone running the Telegram bot next to the laptop with the dashboard (same steps).

## Shot list

| Time | Screen | Action | On-screen caption |
| --- | --- | --- | --- |
| 0:00–0:03 | Both | Hold on the greeting: "👋 Mamak Corner @ Bukit Jalil…" | *Customers order on chat, in English or BM* |
| 0:03–0:06 | Phone | Tap **English** → **🍽 View menu** → **Drinks** | |
| 0:06–0:09 | Phone | Tap **Teh Tarik · RM 2.50** → **➕ Add more items** → **Iced Milo** | *Tap to add, no typing* |
| 0:09–0:13 | Phone | **✅ Checkout** → **🏃 Pickup** → type `Aisyah` ↵ → `012-345 6789` ↵ | |
| 0:13–0:15 | Phone | Order summary appears → tap **✅ Confirm order** → "🎉 Order #1061 received!" | |
| 0:15–0:19 | Dashboard | The new card pops in at the top with a chime and an amber highlight. Hover over it. | *It shows up on the owner's dashboard instantly* |
| 0:19–0:22 | Dashboard | Click **Start preparing**. The badge changes to Preparing. | |
| 0:22–0:26 | Phone | "🔔 Update on order #1061: Being prepared 👨‍🍳" arrives | *The customer is notified automatically* |
| 0:26–0:30 | Dashboard | Click the **Stats** tab: 7-day chart and top items. End card. | **OrderBot** · Telegram & WhatsApp ordering for SMEs · *your contact* |

## Tips

- Practice once. The whole flow takes about 25 taps.
- If the phone shows an old conversation, tap ↻ (top right of the phone).
- For a BM version, tap **Bahasa Melayu** at the start. All text, buttons and notifications switch.
- Export at 1.25× speed if you go over 30 s. Add subtitles, because most people watch muted on WhatsApp and LinkedIn.
