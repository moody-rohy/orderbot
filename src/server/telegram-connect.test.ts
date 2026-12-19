import { afterEach, describe, expect, it, vi } from "vitest";
import type { Tenant } from "@/core/domain";
import { reconnectAllTelegram } from "./telegram-connect";

const shop = (slug: string, token: string | null) =>
  ({ id: `id-${slug}`, slug, telegramBotToken: token, telegramWebhookSecret: `secret-${slug}` }) as Tenant;

afterEach(() => vi.unstubAllGlobals());

describe("reconnectAllTelegram", () => {
  it("re-registers every bot at the new address, skips shops without one, and lists failures", async () => {
    const calls: Array<{ url: string; body: Record<string, string> }> = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      calls.push({ url, body });
      return url.includes("BAD") ? Response.json({ ok: false, description: "Unauthorized" }) : Response.json({ ok: true, result: true });
    });
    const summary = await reconnectAllTelegram(
      [shop("kedai-a", "111:GOOD"), shop("kedai-b", null), shop("kedai-c", "222:BAD")],
      "https://new.example.com",
    );
    expect(summary.connected).toBe(1);
    expect(summary.failed).toEqual([{ slug: "kedai-c", message: expect.stringContaining("Unauthorized") }]);
    expect(calls).toHaveLength(2);
    expect(calls[0].body).toMatchObject({ url: "https://new.example.com/api/webhook/telegram/id-kedai-a", secret_token: "secret-kedai-a" });
  });
});
