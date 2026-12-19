import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Order } from "@/core/domain";
import { ownerDailySummary } from "@/core/owner";

process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-summary-")), "db.json");
process.env.CRON_SECRET = "summary-secret";

const line = (itemId: string, nameEn: string, qty: number) => ({ itemId, nameEn, nameMs: nameEn, unitPriceCents: 250, qty });
const order = (n: number, status: Order["status"], fulfilment: Order["fulfilment"], lines: Order["lines"], createdAt = "2026-12-20T05:00:00Z") =>
  ({ id: `o${n}`, orderNumber: 1000 + n, status, fulfilment, lines, totalCents: 500, createdAt }) as Order;

describe("ownerDailySummary", () => {
  it("counts the day's orders and revenue without cancellations, and lists the top items", () => {
    const orders = [
      order(1, "completed", "pickup", [line("teh", "Teh Tarik", 3)]),
      order(2, "ready", "delivery", [line("teh", "Teh Tarik", 1), line("roti", "Roti Canai", 2)]),
      order(3, "cancelled", "pickup", [line("milo", "Iced Milo", 9)]),
      order(4, "completed", "pickup", [line("milo", "Iced Milo", 1)], "2026-12-19T05:00:00Z"), // yesterday
    ];
    const text = ownerDailySummary(orders, "2026-12-20", "Mamak Corner")!.text;
    expect(text).toContain("Today at Mamak Corner");
    expect(text).toContain("Orders: *2* · Revenue: *RM 10.00*");
    expect(text).toContain("Pickup 1 · 🛵 Delivery 1");
    expect(text).toContain("Cancelled: 1");
    expect(text).toContain("Still open: 1");
    expect(text).toContain("1. Teh Tarik ×4\n2. Roti Canai ×2");
    expect(text).not.toContain("Iced Milo");
    expect(ownerDailySummary(orders, "2026-12-18", "Mamak Corner")).toBeNull();
  });
});

describe("daily summary cron", () => {
  it("sends the summary to linked owner chats, and refuses without the secret", async () => {
    const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
      return Response.json({ ok: true, result: {} });
    });
    const { getStore } = await import("@/server/store");
    const { createClient } = await import("@/server/seed/seed");
    const cron = await import("./daily-summary/route");
    const store = getStore();
    const { tenant } = await createClient(store, { name: "Kedai Malam" });
    await store.updateTenant(tenant.id, { telegramBotToken: "123456:SUMMARY-abcdefghijklmnopqrstuvwxyz" });
    await store.addOwnerChat(tenant.id, "777", "Boss");
    await store.createOrder({
      tenantId: tenant.id, channel: "telegram", chatId: "c1", lang: "en", customerName: "Ali", customerPhone: "0123456789",
      fulfilment: "pickup", address: null, lines: [line("x", "Nasi Lemak", 2)], subtotalCents: 500, deliveryFeeCents: 0, totalCents: 500,
      estimatedReadyAt: new Date().toISOString(),
    });

    expect((await cron.GET(new Request("http://localhost/x"))).status).toBe(401);
    const res = await cron.GET(new Request("http://localhost/x", { headers: { authorization: "Bearer summary-secret" } }));
    expect(await res.json()).toMatchObject({ failed: 0 });
    const toBoss = sent.filter((s) => s.url.includes("SUMMARY") && s.body.chat_id === "777");
    expect(toBoss).toHaveLength(1);
    expect(String(toBoss[0].body.text)).toContain("Nasi Lemak ×2");
  });
});
