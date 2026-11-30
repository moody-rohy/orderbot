import type { NextRequest } from "next/server";
import { getStore } from "@/server/store";
import { resolveDemoTenant } from "@/server/tenants";

/** Status-change notifications for the simulator (it has no push channel, so it polls). */
export async function GET(request: NextRequest) {
  const chatId = request.nextUrl.searchParams.get("chatId") ?? "";
  if (!/^web-[A-Za-z0-9-]{8,64}$/.test(chatId)) return Response.json({ error: "Invalid chatId" }, { status: 400 });

  const tenant = await resolveDemoTenant(request.nextUrl.searchParams.get("tenant"));
  if (!tenant) return Response.json({ messages: [] });

  const messages = await getStore().drainWebOutbox(tenant.id, chatId);
  return Response.json({ messages }, { headers: { "Cache-Control": "no-store" } });
}
