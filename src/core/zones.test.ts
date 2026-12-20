import { describe, expect, it } from "vitest";
import { formatZones, parseZones } from "./zones";

describe("delivery zones", () => {
  it("parses areas with fees and round-trips", () => {
    const r = parseZones("Bukit Jalil RM3\n  Sri  Petaling rm 5.50\nKinrara RM0\n");
    expect(r).toEqual({
      ok: true,
      zones: [
        { name: "Bukit Jalil", feeCents: 300 },
        { name: "Sri Petaling", feeCents: 550 },
        { name: "Kinrara", feeCents: 0 },
      ],
    });
    if (r.ok) expect(formatZones(r.zones)).toBe("Bukit Jalil RM3\nSri Petaling RM5.50\nKinrara RM0");
  });

  it("refuses bad lines", () => {
    for (const bad of ["Bukit Jalil", "A RM3", "X Y RM300", "Kinrara RM1\nkinrara RM2"]) expect(parseZones(bad).ok, bad).toBe(false);
  });
});
