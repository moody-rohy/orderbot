import { supabaseConfig } from "./env";

export const ordersTopic = (tenantId: string) => `orders:${tenantId}`;

/**
 * Tells open dashboards "orders changed" via Supabase Realtime Broadcast.
 * The ping carries no order data — dashboards refetch through the authenticated API —
 * so no table needs to be exposed to the anon key. In local mode dashboards poll instead.
 */
export async function broadcastOrdersChanged(tenantId: string): Promise<void> {
  const supabase = supabaseConfig();
  if (!supabase) return;
  const key = supabase.serviceKey;
  // New-style sb_secret_ keys aren't JWTs, so they go in the apikey header only.
  const auth: Record<string, string> = key.startsWith("sb_") ? {} : { Authorization: `Bearer ${key}` };
  try {
    await fetch(`${supabase.url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: { apikey: key, ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ topic: ordersTopic(tenantId), event: "changed", payload: {} }] }),
    });
  } catch (err) {
    console.warn("[realtime] broadcast failed", err);
  }
}
