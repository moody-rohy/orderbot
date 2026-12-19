import { z } from "zod";
import { clientIp } from "@/server/login-guard";
import { RateLimiter } from "@/server/rate-limit";
import { processIncoming } from "@/server/conversation";
import { PROOF_MAX_BYTES } from "@/server/files";
import { resolveDemoTenant } from "@/server/tenants";

const bodySchema = z.object({
  tenant: z.string().max(64).optional(),
  chatId: z.string().regex(/^web-[A-Za-z0-9-]{8,64}$/),
  input: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text"), text: z.string().min(1).max(500) }),
    z.object({ kind: z.literal("button"), payload: z.string().min(1).max(64) }),
    // A photo as base64 (no data: prefix). The type is checked from its bytes later.
    z.object({
      kind: z.literal("photo"),
      data: z
        .string()
        .max(Math.ceil(PROOF_MAX_BYTES / 3) * 4)
        .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    }),
  ]),
});

// Per IP: a fast tapper sends well under 40 messages a minute; photos are rarer and 2 MB each.
const messages = new RateLimiter(40, 60_000);
const photos = new RateLimiter(6, 10 * 60_000);
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const SLOW_DOWN = { replies: [{ text: "⏳ Too many messages. Please wait a minute and try again." }] };

/** Web Simulator: same engine as Telegram/WhatsApp, replies returned directly in the HTTP response. */
export async function POST(request: Request) {
  // Vercel always sets x-forwarded-for to the caller. Missing or loopback means local dev or e2e: not limited.
  const forwarded = clientIp(request.headers);
  const ip = forwarded && !LOOPBACK.has(forwarded) ? forwarded : null;
  if (ip && !messages.allow(ip)) return Response.json(SLOW_DOWN, { status: 429 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request" }, { status: 400 });
  if (parsed.data.input.kind === "photo" && ip && !photos.allow(ip)) return Response.json(SLOW_DOWN, { status: 429 });

  const tenant = await resolveDemoTenant(parsed.data.tenant);
  if (!tenant) return Response.json({ error: "No business configured" }, { status: 404 });

  const { input } = parsed.data;
  const replies = await processIncoming({
    tenant,
    channel: "web",
    chatId: parsed.data.chatId,
    input: input.kind === "photo" ? { kind: "photo", ref: `web:${input.data}` } : input,
  });
  return Response.json({ replies });
}
