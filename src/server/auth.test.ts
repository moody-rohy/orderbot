import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { can, PERMISSIONS } from "@/core/permissions";

process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-auth-")), "db.json");

// A tiny cookie jar standing in for next/headers; redirect throws like Next's does.
const jar = new Map<string, string>();
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

const { currentSession, requireSession, sessionFor, startSession } = await import("./auth");
const { getStore } = await import("./store");
const { DEMO_TENANT_ID } = await import("./seed/demo-data");
const { hashPassword } = await import("./password");

describe("permissions", () => {
  it("staff get orders, status, payments and sold-out; the owner gets everything", () => {
    expect(PERMISSIONS.filter((p) => can("staff", p))).toEqual(["orders", "orderStatus", "payments", "soldOut"]);
    expect(PERMISSIONS.every((p) => can("owner", p))).toBe(true);
  });
});

describe("staff sessions", () => {
  const store = getStore();
  beforeAll(async () => {
    await store.updateTenant(DEMO_TENANT_ID, { plan: "premium" });
  });

  it("an owner session (old cookies too) is the owner", async () => {
    jar.clear();
    await startSession(DEMO_TENANT_ID);
    expect(await currentSession()).toMatchObject({ role: "owner", username: "owner", support: false });
    expect((await requireSession("settings")).tenant.id).toBe(DEMO_TENANT_ID);
  });

  it("a staff session is refused owner-only things on the server", async () => {
    jar.clear();
    const staff = (await store.createStaff(DEMO_TENANT_ID, "kasim", hashPassword("pw-1")))!;
    await startSession(DEMO_TENANT_ID, staff);
    expect(await currentSession()).toMatchObject({ role: "staff", username: "kasim" });
    for (const p of ["orders", "orderStatus", "payments", "soldOut"] as const) await expect(requireSession(p)).resolves.toBeTruthy();
    for (const p of ["menu", "pause", "settings", "stats", "export", "poster"] as const) {
      await expect(requireSession(p)).rejects.toThrow("REDIRECT /dashboard");
    }
    expect(await sessionFor("export")).toBe(403);
    expect(await sessionFor("payments")).toMatchObject({ role: "staff" });
  });

  it("ends at once on password reset, removal, or leaving Premium", async () => {
    const login = async () => {
      jar.clear();
      const staff = (await store.getStaff(DEMO_TENANT_ID, { username: "kasim" }))!;
      await startSession(DEMO_TENANT_ID, staff);
      return staff;
    };

    let staff = await login();
    await store.setStaffPassword(DEMO_TENANT_ID, staff.id, hashPassword("pw-2"));
    expect(await currentSession()).toBeNull();
    await expect(requireSession("orders")).rejects.toThrow("REDIRECT /login");

    staff = await login();
    await store.updateTenant(DEMO_TENANT_ID, { plan: "restoran" });
    expect(await currentSession()).toBeNull();
    await store.updateTenant(DEMO_TENANT_ID, { plan: "premium" });
    expect(await currentSession()).toMatchObject({ role: "staff" });

    await store.deleteStaff(DEMO_TENANT_ID, staff.id);
    expect(await currentSession()).toBeNull();
    expect(await sessionFor("orders")).toBe(401);
  });
});
