import { describe, expect, it } from "vitest";
import { parseDsn, sentryEnvelope, stackFrames } from "./error-report";

describe("Sentry error reports", () => {
  const dsn = parseDsn("https://abc123@o42.ingest.sentry.io/4507")!;

  it("parses a DSN into the envelope endpoint", () => {
    expect(dsn).toMatchObject({ key: "abc123", envelopeUrl: "https://o42.ingest.sentry.io/api/4507/envelope/" });
    for (const bad of [undefined, "", "not a url", "http://k@x.io/1", "https://x.io/1", "https://k@x.io/abc"]) expect(parseDsn(bad)).toBeNull();
  });

  it("turns a V8 stack into frames, oldest first", () => {
    const frames = stackFrames("Error: boom\n    at inner (/app/a.js:10:5)\n    at /app/b.js:20:7\n    not a frame");
    expect(frames).toEqual([
      { function: "<anonymous>", filename: "/app/b.js", lineno: 20, colno: 7 },
      { function: "inner", filename: "/app/a.js", lineno: 10, colno: 5 },
    ]);
  });

  it("builds an envelope without query strings or headers", () => {
    const body = sentryEnvelope(new TypeError("bad thing"), { path: "/api/orders?phone=0123", method: "GET", route: "/api/orders", shop: "mamak" }, dsn, new Date("2026-12-20T00:00:00Z"), "e1", "production");
    const [header, item, event] = body.split("\n").map((l) => JSON.parse(l));
    expect(header).toMatchObject({ event_id: "e1", sent_at: "2026-12-20T00:00:00.000Z" });
    expect(item).toEqual({ type: "event" });
    expect(event).toMatchObject({
      level: "error",
      environment: "production",
      transaction: "/api/orders",
      exception: { values: [{ type: "TypeError", value: "bad thing" }] },
      request: { url: "/api/orders", method: "GET" },
      tags: { shop: "mamak" },
    });
    expect(body).not.toContain("0123");
  });
});
