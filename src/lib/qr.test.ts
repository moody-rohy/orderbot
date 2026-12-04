import { describe, expect, it, vi } from "vitest";
import { tenantSettingsSchema } from "@/core/domain";
import { planAllowsPoster } from "@/core/plans";
import { getBotUsername } from "@/server/channels/telegram";
import { demoSettings } from "@/server/seed/demo-data";
import { qrSvg } from "./qr";

/** Reads the drawn modules back from the path. */
function modules(path: string): Set<string> {
  return new Set([...path.matchAll(/M(\d+) (\d+)/g)].map((m) => `${m[1]},${m[2]}`));
}

describe("qrSvg", () => {
  it("draws a square code with the three finder patterns", () => {
    const { size, path } = qrSvg("https://t.me/MamakCornerBot");
    expect(size).toBe(29); // version 3 at error correction M
    const dark = modules(path);
    // Each finder pattern's outer ring is dark at its corners, with a light ring inside.
    for (const [x, y] of [
      [0, 0],
      [size - 7, 0],
      [0, size - 7],
    ]) {
      expect(dark.has(`${x},${y}`)).toBe(true);
      expect(dark.has(`${x + 6},${y + 6}`)).toBe(true);
      expect(dark.has(`${x + 1},${y + 1}`)).toBe(false);
      expect(dark.has(`${x + 3},${y + 3}`)).toBe(true);
    }
  });

  it("grows with longer text and is deterministic", () => {
    expect(qrSvg("https://wa.me/60123456789").size).toBeLessThan(qrSvg("https://example.com/" + "x".repeat(200)).size);
    expect(qrSvg("abc")).toEqual(qrSvg("abc"));
  });
});

describe("poster settings", () => {
  it("accepts a WhatsApp number as digits with country code, or empty", () => {
    const parse = (whatsappNumber: string) => tenantSettingsSchema.safeParse({ ...demoSettings, whatsappNumber }).success;
    expect(parse("60123456789")).toBe(true);
    expect(parse("")).toBe(true);
    expect(parse("012-345 6789")).toBe(false);
    expect(parse("https://evil.example")).toBe(false);
    // Shops saved before the field existed.
    const old: Partial<typeof demoSettings> = { ...demoSettings };
    delete old.whatsappNumber;
    expect(tenantSettingsSchema.parse(old).whatsappNumber).toBe("");
  });

  it("is a Restoran and Premium feature", () => {
    expect(planAllowsPoster("kedai")).toBe(false);
    expect(planAllowsPoster("restoran")).toBe(true);
    expect(planAllowsPoster("premium")).toBe(true);
  });
});

describe("getBotUsername", () => {
  it("returns the bot's username, or null when Telegram refuses or sends junk", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      fetchMock.mockResolvedValueOnce(Response.json({ ok: true, result: { username: "MamakCornerBot" } }));
      expect(await getBotUsername("1:abc")).toBe("MamakCornerBot");
      fetchMock.mockResolvedValueOnce(new Response("{}", { status: 401 }));
      expect(await getBotUsername("1:abc")).toBeNull();
      fetchMock.mockResolvedValueOnce(Response.json({ ok: true, result: { username: "bad/name" } }));
      expect(await getBotUsername("1:abc")).toBeNull();
      fetchMock.mockRejectedValueOnce(new Error("offline"));
      expect(await getBotUsername("1:abc")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
