import { NextResponse } from "next/server";
import { currentSession, endSupportSession } from "@/server/auth";
import { getStore } from "@/server/store";

/**
 * Ends a support login. A plain form POST answered with a 303, so the browser loads /admin as a
 * real navigation (the admin cookie is scoped to /admin and isn't sent with dashboard requests).
 * The support cookie is SameSite=Strict, so a cross-site POST has nothing to end.
 */
export async function POST(request: Request) {
  const session = await currentSession();
  if (session?.support) {
    await getStore().writeAudit({
      actor: "platform-admin",
      action: "support_logout",
      tenantId: session.tenant.id,
      details: session.tenant.slug,
    });
  }
  await endSupportSession();
  return NextResponse.redirect(new URL("/admin", request.url), 303);
}
