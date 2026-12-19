/**
 * Response headers for every route (wired up in next.config.ts).
 *
 * The CSP is static, not nonce-based: a nonce would force every page to render
 * per request and run the proxy everywhere. Next's inline bootstrap scripts need
 * 'unsafe-inline' without one; React escapes rendered text, so the CSP's job here
 * is mostly the rest: no framing, no plugins, no foreign form targets or base
 * URLs, and the browser can only talk to this site and the shop's Supabase.
 */
export type SecurityHeaderOptions = {
  /** `next dev` needs 'unsafe-eval' for React's debugging stacks. */
  dev: boolean;
  /** Supabase project URL, for the dashboard's realtime socket. */
  supabaseUrl?: string;
};

function supabaseOrigins(url: string | undefined): string[] {
  if (!url) return [];
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return [];
    const ws = u.protocol === "https:" ? "wss:" : "ws:";
    return [u.origin, `${ws}//${u.host}`];
  } catch {
    return [];
  }
}

export function contentSecurityPolicy({ dev, supabaseUrl }: SecurityHeaderOptions): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    // Owners paste any https:// link for menu photos and the DuitNow QR.
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", ...supabaseOrigins(supabaseUrl)],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

export function securityHeaders(opts: SecurityHeaderOptions): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(opts) },
    // Browsers ignore HSTS over plain http, so local dev is unaffected.
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
}
