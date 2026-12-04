import { describe, expect, it } from "vitest";
import { attentionReasons, sortByAttention, type ShopHealth } from "./admin-overview";

const now = new Date("2026-12-04T04:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
const shop = (over: Partial<ShopHealth> = {}): ShopHealth => ({
  name: "Kedai",
  createdAt: daysAgo(30),
  status: "active",
  trialEndsAt: null,
  botConnected: true,
  lastOrderAt: daysAgo(1),
  ...over,
});

describe("admin overview attention", () => {
  it("flags trial ending, quiet shops and disconnected bots", () => {
    expect(attentionReasons(shop(), now)).toEqual([]);
    expect(attentionReasons(shop({ status: "trial", trialEndsAt: daysAgo(-2) }), now)).toEqual(["trialEnding"]);
    expect(attentionReasons(shop({ status: "trial", trialEndsAt: daysAgo(-10) }), now)).toEqual([]);
    expect(attentionReasons(shop({ status: "trial", trialEndsAt: daysAgo(1) }), now)).toEqual(["trialEnded"]);
    expect(attentionReasons(shop({ lastOrderAt: daysAgo(4) }), now)).toEqual(["noOrders"]);
    expect(attentionReasons(shop({ botConnected: false }), now)).toEqual(["botDisconnected"]);
  });

  it("gives new shops 3 days before 'no orders', and never flags suspended shops", () => {
    expect(attentionReasons(shop({ createdAt: daysAgo(2), lastOrderAt: null }), now)).toEqual([]);
    expect(attentionReasons(shop({ createdAt: daysAgo(5), lastOrderAt: null }), now)).toEqual(["noOrders"]);
    expect(attentionReasons(shop({ status: "suspended", botConnected: false, lastOrderAt: null }), now)).toEqual([]);
  });

  it("sorts shops needing attention first, most reasons first, then by name", () => {
    const sorted = sortByAttention(
      [
        shop({ name: "B ok" }),
        shop({ name: "C one", botConnected: false }),
        shop({ name: "A ok" }),
        shop({ name: "D two", botConnected: false, lastOrderAt: daysAgo(9) }),
      ],
      now,
    );
    expect(sorted.map((s) => s.name)).toEqual(["D two", "C one", "A ok", "B ok"]);
    expect(sorted[0].attention).toEqual(["noOrders", "botDisconnected"]);
  });
});
