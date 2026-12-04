import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NewOrder } from "@/core/domain";

process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-retention-")), "db.json");

const { getStore } = await import("@/server/store");
const { DEMO_TENANT_ID } = await import("@/server/seed/demo-data");
const { GET } = await import("./route");

const newOrder = (name: string): NewOrder => ({
  tenantId: DEMO_TENANT_ID,
  channel: "telegram",
  chatId: "555",
  lang: "en",
  customerName: name,
  customerPhone: "+60123456789",
  fulfilment: "delivery",
  address: "No 1, Jalan Bukit Jalil, KL",
  note: "less sugar",
  lines: [{ itemId: "x", nameEn: "Teh", nameMs: "Teh", unitPriceCents: 250, qty: 2 }],
  subtotalCents: 500,
  deliveryFeeCents: 400,
  totalCents: 900,
  estimatedReadyAt: new Date().toISOString(),
});

const call = (auth?: string) =>
  GET(new Request("http://localhost/api/cron/retention", { headers: auth ? { authorization: auth } : {} }));

afterEach(() => {
  vi.useRealTimers();
  delete process.env.CRON_SECRET;
});

describe("GET /api/cron/retention", () => {
  it("needs CRON_SECRET, and anonymises only orders older than retentionDays", async () => {
    const store = getStore();
    await store.listTenants(); // seed the demo data at the real time, before faking the clock
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() - 400 * 86_400_000);
    const old = await store.createOrder(newOrder("Old Ali"));
    vi.useRealTimers();
    const recent = await store.createOrder(newOrder("New Abu"));

    expect((await call("Bearer anything")).status).toBe(401); // closed while CRON_SECRET is unset
    process.env.CRON_SECRET = "s3cret-value";
    expect((await call()).status).toBe(401);
    expect((await call("Bearer wrong")).status).toBe(401);
    expect(await store.getOrder(DEMO_TENANT_ID, old.id)).toMatchObject({ customerName: "Old Ali" });

    const res = await call("Bearer s3cret-value");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ anonymised: 1 });
    expect(await store.getOrder(DEMO_TENANT_ID, old.id)).toMatchObject({
      customerName: "",
      customerPhone: "",
      address: null,
      note: null,
      chatId: "",
      totalCents: 900,
      status: "new",
    });
    expect(await store.getOrder(DEMO_TENANT_ID, recent.id)).toMatchObject({ customerName: "New Abu", chatId: "555" });

    // Running again changes nothing.
    expect(await (await call("Bearer s3cret-value")).json()).toMatchObject({ anonymised: 0 });
  });
});
