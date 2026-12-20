import type { Channel, Order, Tenant } from "@/core/domain";
import { paymentReceivedMessage } from "@/core/engine/engine";
import type { PaymentProofResult } from "@/core/engine/types";
import { alertForError } from "./alerts";
import { sendToCustomer, whatsappCredentials } from "./channels";
import { TELEGRAM_API } from "./channels/telegram";
import { fileStorage, IMAGE_EXT, PROOF_MAX_BYTES, sniffImage } from "./files";
import { broadcastOrdersChanged } from "./realtime";
import { getStore } from "./store";

export class PhotoError extends Error {}

/** Reads a body, giving up as soon as it passes `max` bytes (a Content-Length can lie). */
async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > max) throw new PhotoError("Photo too large");
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new PhotoError("Photo too large");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Downloads a customer photo from where its channel keeps it. Error messages never include tokens. */
export async function fetchPhoto(tenant: Tenant, ref: string): Promise<Uint8Array> {
  const [kind, id] = [ref.slice(0, ref.indexOf(":")), ref.slice(ref.indexOf(":") + 1)];
  if (kind === "tg") {
    const token = tenant.telegramBotToken;
    if (!token) throw new PhotoError("No Telegram bot token");
    const meta = await fetch(`${TELEGRAM_API}/bot${token}/getFile`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ file_id: id }),
    });
    if (!meta.ok) throw new PhotoError(`Telegram getFile ${meta.status}`);
    const { result } = (await meta.json()) as { result?: { file_path?: string; file_size?: number } };
    if (!result?.file_path) throw new PhotoError("Telegram file has no path");
    if ((result.file_size ?? 0) > PROOF_MAX_BYTES) throw new PhotoError("Photo too large");
    const file = await fetch(`${TELEGRAM_API}/file/bot${token}/${result.file_path}`);
    if (!file.ok) throw new PhotoError(`Telegram file download ${file.status}`);
    return readCapped(file, PROOF_MAX_BYTES);
  }
  if (kind === "wa") {
    const creds = whatsappCredentials(tenant);
    if (!creds) throw new PhotoError("WhatsApp not configured");
    const auth = { Authorization: `Bearer ${creds.accessToken}` };
    const meta = await fetch(`https://graph.facebook.com/${creds.graphVersion}/${encodeURIComponent(id)}`, { headers: auth });
    if (!meta.ok) throw new PhotoError(`WhatsApp media ${meta.status}`);
    const { url, file_size } = (await meta.json()) as { url?: string; file_size?: number };
    if (!url?.startsWith("https://")) throw new PhotoError("WhatsApp media has no URL");
    if ((file_size ?? 0) > PROOF_MAX_BYTES) throw new PhotoError("Photo too large");
    const file = await fetch(url, { headers: auth });
    if (!file.ok) throw new PhotoError(`WhatsApp media download ${file.status}`);
    return readCapped(file, PROOF_MAX_BYTES);
  }
  if (kind === "web") {
    // The simulator sends the image inline as base64 (already size-checked by its route).
    const bytes = new Uint8Array(Buffer.from(id, "base64"));
    if (bytes.length > PROOF_MAX_BYTES) throw new PhotoError("Photo too large");
    return bytes;
  }
  throw new PhotoError("Unknown photo source");
}

/**
 * Stores a payment screenshot for an order of this chat and marks it proof_sent.
 * Sending another screenshot replaces the first; nothing changes once the order is paid.
 */
export async function attachPaymentProof(
  tenant: Tenant,
  channel: Channel,
  chatId: string,
  orderId: string,
  ref: string,
): Promise<PaymentProofResult> {
  const store = getStore();
  const order = await store.getOrder(tenant.id, orderId);
  if (!order || order.channel !== channel || order.chatId !== chatId) return "failed";
  if (order.paymentStatus === "paid") return "alreadyPaid";

  let path: string;
  try {
    const bytes = await fetchPhoto(tenant, ref);
    const type = sniffImage(bytes);
    if (!type) return "failed";
    path = `${tenant.id}/${order.id}.${IMAGE_EXT[type]}`;
    await fileStorage().put("payment-proofs", path, bytes, type);
  } catch (err) {
    console.warn(`[payments] could not store proof for order ${order.orderNumber} of ${tenant.slug}`, err);
    if (!(err instanceof PhotoError)) await alertForError(tenant, err, `Payment proof for order #${order.orderNumber}`);
    return "failed";
  }
  const updated = await store.updatePayment(tenant.id, order.id, ["unpaid", "proof_sent"], {
    paymentStatus: "proof_sent",
    paymentProofPath: path,
  });
  if (!updated) return "alreadyPaid";
  await broadcastOrdersChanged(tenant.id);
  return "ok";
}

export class InvalidPaymentError extends Error {}

/** Owner confirms the money arrived. The customer is told; the change stands even if that message fails. */
export async function markOrderPaid(tenant: Tenant, orderId: string): Promise<{ order: Order; notified: boolean }> {
  const order = await getStore().updatePayment(tenant.id, orderId, ["unpaid", "proof_sent"], { paymentStatus: "paid" });
  if (!order) throw new InvalidPaymentError("This order can't be marked paid");
  let notified = true;
  try {
    await sendToCustomer(tenant, order.channel, order.chatId, [paymentReceivedMessage(order)]);
  } catch (err) {
    notified = false;
    console.warn(`[payments] could not tell the customer order ${order.orderNumber} is paid`, err);
    await alertForError(tenant, err, `Payment confirmation for order #${order.orderNumber}`);
  }
  await broadcastOrdersChanged(tenant.id);
  return { order, notified };
}

/** URL the owner's browser can open for the receipt: a 60 s signed URL, or null in local mode. */
export const RECEIPT_URL_SECONDS = 60;
