import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Button, Inbound, OutboundMessage } from "@/core/engine/types";

/*
 * WhatsApp Cloud API adapter.
 * Platform limits: max 3 reply buttons (title ≤ 20 chars) or a list of ≤ 10 rows (title ≤ 24 chars),
 * interactive body ≤ 1024 chars. The engine's generic button grid is fitted into those shapes here.
 */

export const whatsappWebhookSchema = z.object({
  entry: z.array(
    z.object({
      changes: z.array(
        z.object({
          value: z.object({
            metadata: z.object({ phone_number_id: z.string() }).optional(),
            messages: z
              .array(
                z.object({
                  from: z.string(),
                  id: z.string(),
                  type: z.string(),
                  text: z.object({ body: z.string() }).optional(),
                  image: z.object({ id: z.string() }).optional(),
                  interactive: z
                    .object({
                      type: z.string(),
                      button_reply: z.object({ id: z.string() }).optional(),
                      list_reply: z.object({ id: z.string() }).optional(),
                    })
                    .optional(),
                }),
              )
              .optional(),
          }),
        }),
      ),
    }),
  ),
});

export interface ParsedWhatsappMessage {
  messageId: string;
  from: string;
  phoneNumberId: string | undefined;
  input: Inbound;
}

export function parseWhatsappWebhook(body: unknown): ParsedWhatsappMessage[] {
  const parsed = whatsappWebhookSchema.safeParse(body);
  if (!parsed.success) return [];
  const out: ParsedWhatsappMessage[] = [];
  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      for (const m of change.value.messages ?? []) {
        const payload = m.interactive?.button_reply?.id ?? m.interactive?.list_reply?.id;
        out.push({
          messageId: m.id,
          from: m.from,
          phoneNumberId: change.value.metadata?.phone_number_id,
          input: payload
            ? { kind: "button", payload }
            : m.type === "image" && m.image
              ? { kind: "photo", ref: `wa:${m.image.id}` }
              : { kind: "text", text: m.text?.body ?? "?" },
        });
      }
    }
  }
  return out;
}

export function verifyWhatsappSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(createHmac("sha256", appSecret).update(rawBody).digest("hex"));
  const actual = Buffer.from(header.slice("sha256=".length));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const truncate = (s: string, max: number) => (s.length <= max ? s : s.slice(0, max - 1) + "…");
const isCartEdit = (b: Button) => /^(dec|inc|rm):/.test(b.payload);

const LIST_MAX = 10;

/**
 * Converts one engine message into WhatsApp Cloud API message bodies.
 * Usually one; a grid with more than 10 choices (a long category, many options) becomes
 * several lists of 10, the later ones labelled "More (2/3)", so nothing is cut off.
 * Cart edit buttons are squeezed first (only ➕, then none) to keep the cart in one message.
 */
export function toWhatsappPayloads(to: string, message: OutboundMessage) {
  let buttons = (message.buttons ?? []).flat();
  if (buttons.length > LIST_MAX) buttons = buttons.filter((b) => !isCartEdit(b) || b.payload.startsWith("inc:"));
  if (buttons.length > LIST_MAX) buttons = buttons.filter((b) => !isCartEdit(b));

  // Meta downloads the image itself, so only public https links work; it goes first, then the text.
  const image = message.imageUrl && message.imageUrl.toLowerCase().startsWith("https://")
    ? [{ messaging_product: "whatsapp", recipient_type: "individual", to, type: "image", image: { link: message.imageUrl } }]
    : [];
  // Reply buttons (≤ 3) can carry the photo as the message header; lists can't.
  if (image.length && buttons.length > 0 && buttons.length <= 3) {
    const payload = toPayload(to, message.text, buttons);
    if ("interactive" in payload) {
      return [{ ...payload, interactive: { ...payload.interactive, header: { type: "image", image: { link: message.imageUrl } } } }];
    }
  }
  if (buttons.length <= LIST_MAX) return [...image, toPayload(to, message.text, buttons)];
  const pages: Button[][] = [];
  for (let i = 0; i < buttons.length; i += LIST_MAX) pages.push(buttons.slice(i, i + LIST_MAX));
  return [...image, ...pages.map((page, i) =>
    toPayload(to, i === 0 ? message.text : `More / Lagi (${i + 1}/${pages.length})`, page, true),
  )];
}

function toPayload(to: string, text: string, buttons: Button[], forceList = false) {
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
  if (buttons.length === 0) {
    return { ...base, type: "text", text: { body: truncate(text, 4096), preview_url: false } };
  }
  const body = { text: truncate(text, 1024) };
  if (buttons.length <= 3 && !forceList) {
    return {
      ...base,
      type: "interactive",
      interactive: {
        type: "button",
        body,
        action: { buttons: buttons.map((b) => ({ type: "reply", reply: { id: b.payload, title: truncate(b.label, 20) } })) },
      },
    };
  }
  return {
    ...base,
    type: "interactive",
    interactive: {
      type: "list",
      body,
      action: {
        button: "Options / Pilihan",
        sections: [{ title: "Menu", rows: buttons.map((b) => ({ id: b.payload, title: truncate(b.label, 24) })) }],
      },
    },
  };
}

export class WhatsappApiError extends Error {
  constructor(
    readonly status: number,
    body: string,
  ) {
    super(`WhatsApp send failed: ${status} ${body}`);
    this.name = "WhatsappApiError";
  }
}

export interface WhatsappCredentials {
  phoneNumberId: string;
  accessToken: string;
  graphVersion: string;
}

export async function sendWhatsappMessages(creds: WhatsappCredentials, to: string, messages: OutboundMessage[]) {
  for (const message of messages) {
    for (const payload of toWhatsappPayloads(to, message)) {
      const res = await fetch(`https://graph.facebook.com/${creds.graphVersion}/${creds.phoneNumberId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${creds.accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new WhatsappApiError(res.status, await res.text());
    }
  }
}
