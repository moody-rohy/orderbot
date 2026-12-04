import { sessionFor } from "@/server/auth";
import { fileStorage, sniffImage } from "@/server/files";
import { RECEIPT_URL_SECONDS } from "@/server/payments";
import { getStore } from "@/server/store";

/**
 * Opens a customer's payment screenshot. Only the signed-in shop's own orders resolve (the lookup
 * is scoped by tenant), and the redirect target is a signed URL that expires in 60 seconds.
 */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await sessionFor("payments");
  if (typeof session === "number") return new Response(session === 401 ? "Unauthorized" : "Forbidden", { status: session });
  const { tenant } = session;
  const { id } = await ctx.params;
  const order = await getStore().getOrder(tenant.id, id);
  if (!order?.paymentProofPath) return new Response("Not found", { status: 404 });

  const files = fileStorage();
  const signed = await files.signedUrl("payment-proofs", order.paymentProofPath, RECEIPT_URL_SECONDS);
  if (signed) return Response.redirect(signed, 303);

  // Local mode: stream the file.
  const bytes = files.read("payment-proofs", order.paymentProofPath);
  const type = bytes && sniffImage(bytes);
  if (!bytes || !type) return new Response("Not found", { status: 404 });
  return new Response(bytes as BodyInit, {
    headers: { "Content-Type": type, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
