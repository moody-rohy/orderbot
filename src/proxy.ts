import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic gate: no session cookie → straight to /login.
 * The cookie's signature and the tenant are verified on the server (requireTenant / currentTenant).
 */
export function proxy(request: NextRequest) {
  if (!request.cookies.has("orderbot_session") && !request.cookies.has("orderbot_support")) {
    const login = new URL("/login", request.url);
    return NextResponse.redirect(login);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/dashboard/:path*"] };
