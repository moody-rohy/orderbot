import { alertForError } from "@/server/alerts";
import type { NextRequest } from "next/server";
import { whatsappCredentials } from "@/server/channels";
import { parseWhatsappWebhook, sendWhatsappMessages, verifyWhatsappSignature } from "@/server/channels/whatsapp";
import { processIncoming } from "@/server/conversation";
import { safeEqual } from "@/server/crypto-utils";
import { env } from "@/server/env";
import { getStore } from "@/server/store";

/** Meta's one-time verification handshake when you register the webhook URL. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  if (params.get("hub.mode") === "subscribe" && safeEqual(params.get("hub.verify_token"), env().WHATSAPP_VERIFY_TOKEN)) {
    return new Response(params.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

/** Incoming WhatsApp messages for one business: /api/webhook/whatsapp/<tenantId>. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/webhook/whatsapp/[tenantId]">) {
  const { tenantId } = await ctx.params;
  const raw = await request.text();

  const appSecret = env().WHATSAPP_APP_SECRET;
  if (appSecret && !verifyWhatsappSignature(raw, request.headers.get("x-hub-signature-256"), appSecret)) {
    return new Response("Invalid signature", { status: 401 });
  }

  const tenant = await getStore().getTenant(tenantId);
  if (!tenant) return new Response("Unknown business", { status: 404 });
  const creds = whatsappCredentials(tenant);
  if (!creds) {
    console.warn(`[whatsapp] message for ${tenant.slug} but WhatsApp is not configured`);
    return new Response("ok");
  }

  let body: unknown = null;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("ok");
  }

  for (const message of parseWhatsappWebhook(body)) {
    if (message.phoneNumberId && message.phoneNumberId !== creds.phoneNumberId) continue;
    try {
      const replies = await processIncoming({
        tenant,
        channel: "whatsapp",
        chatId: message.from,
        input: message.input,
        updateId: message.messageId,
      });
      await sendWhatsappMessages(creds, message.from, replies);
    } catch (err) {
      console.error(`[whatsapp] failed to handle ${message.messageId} for ${tenant.slug}`, err);
      await alertForError(tenant, err, `WhatsApp message ${message.messageId}`);
    }
  }
  // Meta retries anything that isn't a 200, so always acknowledge.
  return new Response("ok");
}
