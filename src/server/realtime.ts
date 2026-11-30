import { env, isSupabaseMode } from "./env";

export const ordersTopic = (tenantId: string) => `orders:${tenantId}`;

/**
 * Tells open dashboards "orders changed" via Supabase Realtime Broadcast.
 * The ping carries no order data — dashboards refetch through the authenticated API —
 * so no table needs to be exposed to the anon key. In local mode dashboards poll instead.
 */
export async function broadcastOrdersChanged(tenantId: string): Promise<void> {
  if (!isSupabaseMode()) return;
  const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = env();
  try {
    await fetch(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { apikey: key!, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ topic: ordersTopic(tenantId), event: "changed", payload: {} }] }),
    });
  } catch (err) {
    console.warn("[realtime] broadcast failed", err);
  }
}
