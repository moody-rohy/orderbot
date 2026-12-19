import { describe, expect, it, vi } from "vitest";
import { RateLimiter } from "./rate-limit";

vi.mock("server-only", () => ({}));

describe("RateLimiter", () => {
  it("allows up to the limit per window, per key, then resets", () => {
    const rl = new RateLimiter(3, 60_000);
    const t = 1_000_000;
    expect([1, 2, 3, 4].map(() => rl.allow("a", t))).toEqual([true, true, true, false]);
    expect(rl.allow("b", t)).toBe(true);
    expect(rl.allow("a", t + 59_999)).toBe(false);
    expect(rl.allow("a", t + 60_000)).toBe(true);
  });

  it("never holds more than maxKeys entries", () => {
    const rl = new RateLimiter(1, 60_000, 5);
    for (let i = 0; i < 50; i++) rl.allow(`k${i}`, 0);
    expect((rl as unknown as { hits: Map<string, unknown> }).hits.size).toBeLessThanOrEqual(5);
  });
});

describe("web chat route", () => {
  it("answers 429 with a friendly reply once one IP sends too fast", async () => {
    const { mkdtempSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-rl-")), "db.json");
    const sim = await import("@/app/api/simulator/route");
    const post = (ip: string) =>
      sim.POST(
        new Request("http://localhost/api/simulator", {
          method: "POST",
          headers: { "x-forwarded-for": ip, "content-type": "application/json" },
          body: JSON.stringify({ chatId: "web-ratelimit01", input: { kind: "text", text: "hi" } }),
        }),
      );
    for (let i = 0; i < 40; i++) expect((await post("203.0.113.7")).status).toBe(200);
    const blocked = await post("203.0.113.7");
    expect(blocked.status).toBe(429);
    expect(JSON.stringify(await blocked.json())).toContain("Too many messages");
    expect((await post("203.0.113.8")).status).toBe(200);
  }, 30_000);
});
