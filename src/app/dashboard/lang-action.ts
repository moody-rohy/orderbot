"use server";

import { cookies } from "next/headers";
import { DASH_LANG_COOKIE, isDashLang } from "@/lib/dash-i18n";

/** Remembers the dashboard language on this browser for a year. Not a secret, so no session check. */
export async function setDashLangAction(lang: string): Promise<void> {
  if (!isDashLang(lang)) return;
  (await cookies()).set(DASH_LANG_COOKIE, lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
}
