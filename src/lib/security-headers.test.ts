import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, securityHeaders } from "./security-headers";

const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

describe("security headers", () => {
  it("blocks framing, plugins and foreign form targets", () => {
    const csp = contentSecurityPolicy({ dev: false });
    expect(directive(csp, "frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(directive(csp, "object-src")).toBe("object-src 'none'");
    expect(directive(csp, "form-action")).toBe("form-action 'self'");
    expect(directive(csp, "base-uri")).toBe("base-uri 'self'");
  });

  it("allows eval only in dev", () => {
    expect(directive(contentSecurityPolicy({ dev: false }), "script-src")).not.toContain("unsafe-eval");
    expect(directive(contentSecurityPolicy({ dev: true }), "script-src")).toContain("'unsafe-eval'");
  });

  it("lets the dashboard reach Supabase over https and wss", () => {
    const csp = contentSecurityPolicy({ dev: false, supabaseUrl: "https://abc.supabase.co/" });
    expect(directive(csp, "connect-src")).toBe("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co");
  });

  it("ignores a missing or malformed Supabase URL", () => {
    for (const supabaseUrl of [undefined, "", "not a url", "javascript:alert(1)"]) {
      expect(directive(contentSecurityPolicy({ dev: false, supabaseUrl }), "connect-src")).toBe("connect-src 'self'");
    }
  });

  it("sends the standard hardening headers", () => {
    const keys = securityHeaders({ dev: false }).map((h) => h.key);
    expect(keys).toEqual(
      expect.arrayContaining(["Content-Security-Policy", "Strict-Transport-Security", "X-Frame-Options", "X-Content-Type-Options", "Referrer-Policy", "Permissions-Policy"]),
    );
  });
});
