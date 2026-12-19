import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Point the app at a throwaway local store before any server module reads the env.
process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-alerts-")), "db.json");

const { getStore } = await import("@/server/store");
const { DEMO_TENANT_ID } = await import("@/server/seed/demo-data");
const { alertAdmin, sendFailureEvent, ALERT_WINDOW_MS } = await import("./alerts");
const { TelegramApiError } = await import("./channels/telegram");
const { WhatsappApiError } = await import("./channels/whatsapp");
const telegram = await import("@/app/api/webhook/telegram/[tenantId]/route");

const calls: Array<{ url: string; body: { chat_id?: string; text?: string } }> = [];
/** Bot tokens Telegram answers with 401 (revoked). */
const revoked = new Set<string>();
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : {} });
  if ([...revoked].some((t) => url.includes(t))) return new Response('{"ok":false}', { status: 401 });
  return new Response('{"ok":true}', { status: 200 });
});
const adminCalls = () => calls.filter((c) => c.url.includes("/botADMIN-TOKEN/"));

const shopA = { id: "tenant-a", slug: "kedai-a" };
const shopB = { id: "tenant-b", slug: "kedai-b" };

beforeEach(() => {
  calls.length = 0;
  revoked.clear();
  vi.stubGlobal("fetch", fetchMock);
  process.env.ADMIN_ALERT_BOT_TOKEN = "ADMIN-TOKEN";
  process.env.ADMIN_ALERT_CHAT_ID = "999";
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.ADMIN_ALERT_BOT_TOKEN;
  delete process.env.ADMIN_ALERT_CHAT_ID;
});

describe("alertAdmin", () => {
  it("sends one plain-text Telegram message to the admin chat", async () => {
    await alertAdmin("sheets_failed", { tenant: shopA, error: new Error("Sheets append 500: <html>"), message: "Order #1001" });
    expect(adminCalls()).toHaveLength(1);
    const { body } = adminCalls()[0];
    expect(body.chat_id).toBe("999");
    expect(body.text).toContain("Google Sheets sync failed");
    expect(body.text).toContain("Shop: kedai-a");
    expect(body.text).toContain("Order #1001: Sheets append 500: <html>");
    expect(body).not.toHaveProperty("parse_mode");
  });

  it("rate-limits to one alert per shop per event per 30 minutes, but keeps counting", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T10:00:00+08:00"));
    await alertAdmin("send_failed", { tenant: shopA, message: "first" });
    await alertAdmin("send_failed", { tenant: shopA, message: "second" });
    await alertAdmin("webhook_error", { tenant: shopA, message: "other kind" });
    await alertAdmin("send_failed", { tenant: shopB, message: "other shop" });
    expect(adminCalls()).toHaveLength(3);

    vi.setSystemTime(Date.now() + ALERT_WINDOW_MS - 1000);
    await alertAdmin("send_failed", { tenant: shopA, message: "still quiet" });
    expect(adminCalls()).toHaveLength(3);
    vi.setSystemTime(Date.now() + 2000);
    await alertAdmin("send_failed", { tenant: shopA, message: "window over" });
    expect(adminCalls()).toHaveLength(4);

    const row = (await getStore().listAdminAlerts(20)).find((a) => a.scope === "tenant-a" && a.event === "send_failed")!;
    expect(row).toMatchObject({ count: 4, tenantSlug: "kedai-a", details: "window over" });
  });

  it("is a no-op for Telegram when unconfigured, but still lists the alert for /admin", async () => {
    delete process.env.ADMIN_ALERT_CHAT_ID;
    await alertAdmin("order_failed", { message: "unconfigured" });
    expect(calls).toHaveLength(0);
    expect((await getStore().listAdminAlerts(20))[0]).toMatchObject({ scope: "global", event: "order_failed", details: "unconfigured" });
  });

  it("never throws, even if Telegram is down", async () => {
    fetchMock.mockRejectedValueOnce(new Error("network down"));
    await expect(alertAdmin("webhook_error", { tenant: { id: "tenant-c", slug: "kedai-c" } })).resolves.toBeUndefined();
  });
});

describe("sendFailureEvent", () => {
  it("treats 401 as a revoked token, 403 (customer blocked the bot) as no alert", () => {
    expect(sendFailureEvent(new TelegramApiError("sendMessage", 401, ""))).toBe("token_revoked");
    expect(sendFailureEvent(new TelegramApiError("sendMessage", 403, ""))).toBeNull();
    expect(sendFailureEvent(new WhatsappApiError(500, ""))).toBe("send_failed");
    expect(sendFailureEvent(new Error("db down"))).toBe("webhook_error");
  });
});

describe("Telegram webhook", () => {
  it("alerts once when the shop's bot token was revoked, and still answers 200", async () => {
    const token = "333333:REVOKED-TOKEN-abcdefghijklmnopqrstuvwxyz";
    const shop = await getStore().updateTenant(DEMO_TENANT_ID, { telegramBotToken: token });
    revoked.add(token);
    const post = (id: number) =>
      telegram.POST(
        new Request("http://x", {
          method: "POST",
          headers: { "x-telegram-bot-api-secret-token": shop.telegramWebhookSecret },
          body: JSON.stringify({ update_id: id, message: { chat: { id: 42 }, text: "hi" } }),
        }),
        { params: Promise.resolve({ tenantId: shop.id }) },
      );
    expect((await post(1)).status).toBe(200);
    expect((await post(2)).status).toBe(200);
    expect(adminCalls()).toHaveLength(1);
    expect(adminCalls()[0].body.text).toContain("Bot token rejected");
    expect(adminCalls()[0].body.text).not.toContain(token);
  });
});

describe("retention cron", () => {
  it("alerts the operator and returns 500 when the job fails", async () => {
    process.env.CRON_SECRET = "cron-test-secret";
    const cron = await import("@/app/api/cron/retention/route");
    const spy = vi.spyOn(getStore(), "listTenants").mockRejectedValueOnce(new Error("db down"));
    const res = await cron.GET(new Request("http://localhost/api/cron/retention", { headers: { authorization: "Bearer cron-test-secret" } }));
    spy.mockRestore();
    expect(res.status).toBe(500);
    expect(adminCalls().at(-1)?.body.text).toContain("Nightly retention job failed");
    expect(adminCalls().at(-1)?.body.text).toContain("Retention: db down");
    // Wrong secret: refused, no alert.
    const before = adminCalls().length;
    expect((await cron.GET(new Request("http://localhost/x", { headers: { authorization: "Bearer nope" } }))).status).toBe(401);
    expect(adminCalls()).toHaveLength(before);
  });
});
