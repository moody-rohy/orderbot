import { myDayKey } from "@/core/time";
import { sessionFor } from "@/server/auth";
import { getStore } from "@/server/store";

export const dynamic = "force-dynamic";

/**
 * Everything the shop owns in one JSON file: settings, menu and every order, for backups or
 * moving off the platform (BACKLOG F9). Owner only. Bot tokens, webhook secrets and password
 * hashes live on the tenant, not in settings, and are left out.
 */
export async function GET() {
  const session = await sessionFor("settings");
  if (typeof session === "number") return new Response(session === 401 ? "Unauthorized" : "Forbidden", { status: session });
  const { tenant } = session;
  const store = getStore();
  const [menu, orders] = await Promise.all([store.getMenu(tenant.id), store.listOrders(tenant.id)]);
  const bundle = {
    format: "orderbot-shop-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    shop: { slug: tenant.slug, plan: tenant.plan, createdAt: tenant.createdAt, settings: tenant.settings },
    menu,
    // tenantId is internal; the rest of each order is the shop's own data.
    orders: orders.map((order) => {
      const copy: Partial<typeof order> = { ...order };
      delete copy.tenantId;
      return copy;
    }),
  };
  return new Response(JSON.stringify(bundle, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="orderbot-${tenant.slug}-${myDayKey(new Date())}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
