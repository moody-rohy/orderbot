import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Tenant } from "@/core/domain";

process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-tenants-")), "db.json");
process.env.PUBLIC_DEMO_LOGIN = "true";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
let signedIn: Tenant | null = null;
vi.mock("./auth", () => ({
  currentSession: async () => (signedIn ? { tenant: signedIn } : null),
  requireTenant: async () => signedIn,
}));

const { getStore } = await import("./store");
const { createClient } = await import("./seed/seed");
const { DEMO_TENANT_ID } = await import("./seed/demo-data");
const { resolveChatTenant } = await import("./tenants");

describe("web chat shop", () => {
  it("serves the demo shop to anyone, and another shop only to someone signed in to it", async () => {
    await getStore().getTenant(DEMO_TENANT_ID); // seeds the demo shop
    const { tenant: other } = await createClient(getStore(), { name: "Kedai Rahsia" });

    expect((await resolveChatTenant(null)).tenant?.id).toBe(DEMO_TENANT_ID);

    signedIn = null;
    expect(await resolveChatTenant(other.slug)).toMatchObject({ tenant: { id: DEMO_TENANT_ID }, denied: true });

    const demo = (await getStore().getTenant(DEMO_TENANT_ID))!;
    signedIn = demo; // signed in, but to a different shop
    expect(await resolveChatTenant(other.slug)).toMatchObject({ tenant: { id: DEMO_TENANT_ID }, denied: true });

    signedIn = other;
    expect(await resolveChatTenant(other.slug)).toMatchObject({ tenant: { id: other.id }, denied: false });
  });
});

describe("public demo lock", () => {
  it("refuses menu and settings changes on the demo shop when its login is public, but not on other shops", async () => {
    const { isLockedDemo, DEMO_LOCKED_MESSAGE } = await import("./demo-lock");
    const actions = await import("@/app/dashboard/actions");
    const demo = (await getStore().getTenant(DEMO_TENANT_ID))!;
    expect(isLockedDemo(demo)).toBe(true);

    signedIn = demo;
    const form = new FormData();
    form.set("nameEn", "Vandalised");
    form.set("nameMs", "Vandalised");
    expect(await actions.saveCategoryAction(form)).toEqual({ ok: false, message: DEMO_LOCKED_MESSAGE });
    const item = (await getStore().getMenu(DEMO_TENANT_ID)).items[0];
    expect(await actions.deleteMenuItemAction(item.id)).toEqual({ ok: false, message: DEMO_LOCKED_MESSAGE });
    expect(await actions.toggleMenuItemAction(item.id, "hidden")).toEqual({ ok: false, message: DEMO_LOCKED_MESSAGE });
    expect((await getStore().getMenu(DEMO_TENANT_ID)).items.some((i) => i.id === item.id && !i.hidden)).toBe(true);
    expect((await getStore().getMenu(DEMO_TENANT_ID)).categories.some((c) => c.nameEn === "Vandalised")).toBe(false);

    const other = (await getStore().getTenantBySlug("kedai-rahsia"))!;
    expect(isLockedDemo(other)).toBe(false);
  });
});
