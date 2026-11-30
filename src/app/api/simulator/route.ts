import { z } from "zod";
import { processIncoming } from "@/server/conversation";
import { resolveDemoTenant } from "@/server/tenants";

const bodySchema = z.object({
  tenant: z.string().max(64).optional(),
  chatId: z.string().regex(/^web-[A-Za-z0-9-]{8,64}$/),
  input: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text"), text: z.string().min(1).max(500) }),
    z.object({ kind: z.literal("button"), payload: z.string().min(1).max(64) }),
  ]),
});

/** Web Simulator: same engine as Telegram/WhatsApp, replies returned directly in the HTTP response. */
export async function POST(request: Request) {
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });

  const tenant = await resolveDemoTenant(parsed.data.tenant);
  if (!tenant) return Response.json({ error: "No business configured" }, { status: 404 });

  const replies = await processIncoming({
    tenant,
    channel: "web",
    chatId: parsed.data.chatId,
    input: parsed.data.input,
  });
  return Response.json({ replies });
}
