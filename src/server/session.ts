import { createHmac, timingSafeEqual } from "node:crypto";

/*
 * Stateless signed session token: base64url(JSON payload).base64url(HMAC-SHA256).
 * Kept free of Next.js imports so it can be unit-tested.
 */

export interface SessionPayload {
  tenantId: string;
  /** Unix ms expiry. */
  exp: number;
}

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function sign(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function createSessionToken(tenantId: string, secret: string, now = Date.now(), ttlMs = SESSION_TTL_MS): string {
  const payload: SessionPayload = { tenantId, exp: now + ttlMs };
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${sign(data, secret)}`;
}

export function readSessionToken(token: string | undefined, secret: string, now = Date.now()): SessionPayload | null {
  if (!token) return null;
  const [data, mac] = token.split(".");
  if (!data || !mac) return null;
  const expected = Buffer.from(sign(data, secret));
  const actual = Buffer.from(mac);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString()) as SessionPayload;
    return typeof payload.tenantId === "string" && payload.exp > now ? payload : null;
  } catch {
    return null;
  }
}
