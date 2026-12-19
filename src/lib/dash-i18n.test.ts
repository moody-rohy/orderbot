import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { DASH, isDashLang } from "./dash-i18n";
import { MS_PHRASES } from "./dash-phrases-ms";

const DIRS = ["src/components/dashboard", "src/app/dashboard"];
const files = DIRS.flatMap((dir) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
    .map((f) => join(dir, f)),
);

/** English phrases that go through t.tr(): direct calls, plus Field/Group label and hint props. */
function phrasesIn(source: string): string[] {
  const found = [...source.matchAll(/\btr\("((?:[^"\\]|\\.)+)"\)/g)].map((m) => JSON.parse(`"${m[1]}"`) as string);
  for (const m of source.matchAll(/<(?:Field|Group)\s+label="([^"]+)"(?:\s+hint=(?:"([^"]+)"|\{([^}]+)\}))?/g)) {
    found.push(m[1]);
    if (m[2]) found.push(m[2]);
    if (m[3]) found.push(...[...m[3].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  }
  for (const m of source.matchAll(/^\s+\[\d, "([A-Z][a-z]+day)"\],$/gm)) found.push(m[1]);
  return found;
}

describe("dashboard i18n", () => {
  it("has a Bahasa Melayu phrase for every English phrase the dashboard translates", () => {
    const missing = files.flatMap((f) => phrasesIn(readFileSync(f, "utf8")).filter((p) => !(p in MS_PHRASES)).map((p) => `${f}: ${p}`));
    expect(missing).toEqual([]);
    expect(files.flatMap((f) => phrasesIn(readFileSync(f, "utf8"))).length).toBeGreaterThan(60); // the scan works
  });

  it("falls back to English and only accepts known languages", () => {
    expect(DASH.ms.tr("Business name")).toBe("Nama perniagaan");
    expect(DASH.ms.tr("Something new")).toBe("Something new");
    expect(DASH.en.tr("Business name")).toBe("Business name");
    expect(DASH.ms.status.ready).toBe("Siap");
    expect([isDashLang("ms"), isDashLang("zh"), isDashLang(undefined)]).toEqual([true, false, false]);
  });
});
