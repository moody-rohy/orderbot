import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Tenant } from "@/core/domain";

process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-export-")), "db.json");

let signedIn: Tenant | 401 | 403 = 401;
vi.mock("@/server/auth", () => ({ sessionFor: async () => (typeof signedIn === "number" ? signedIn : { tenant: signedIn, role: "owner" }) }));

const { getStore } = await import("@/server/store");
const { createClient } = await import("@/server/seed/seed");
const { GET } = await import("./export/route");

describe("shop data export", () => {
  it("bundles settings, menu and orders, without secrets, for the owner only", async () => {
    expect((await GET()).status).toBe(401);
    signedIn = 403;
    expect((await GET()).status).toBe(403);

    const store = getStore();
    const { tenant } = await createClient(store, { name: "Kedai Eksport", telegramBotToken: "123456:SECRET-abcdefghijklmnopqrstuvwxyz" });
    await store.createOrder({
      tenantId: tenant.id, channel: "web", chatId: "c1", lang: "en", customerName: "Ali", customerPhone: "0123456789",
      fulfilment: "pickup", address: null, lines: [], subtotalCents: 500, deliveryFeeCents: 0, totalCents: 500,
      estimatedReadyAt: new Date().toISOString(),
    });
    signedIn = (await store.getTenant(tenant.id))!;
    const res = await GET();
    expect(res.headers.get("content-disposition")).toContain(`orderbot-${tenant.slug}-`);
    const text = await res.text();
    const bundle = JSON.parse(text);
    expect(bundle).toMatchObject({ format: "orderbot-shop-export", version: 1, shop: { slug: tenant.slug } });
    expect(bundle.shop.settings.businessName).toBe("Kedai Eksport");
    expect(Array.isArray(bundle.menu.categories)).toBe(true);
    expect(bundle.orders).toHaveLength(1);
    expect(bundle.orders[0]).not.toHaveProperty("tenantId");
    expect(text).not.toContain("SECRET");
    expect(text).not.toContain(tenant.telegramWebhookSecret);
    expect(text).not.toContain(tenant.dashboardPasswordHash);
  });
});
