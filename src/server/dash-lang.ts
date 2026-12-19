import "server-only";
import { cookies } from "next/headers";
import { DASH_LANG_COOKIE, dashStrings, isDashLang, type DashLang, type DashStrings } from "@/lib/dash-i18n";

/** The dashboard language this browser picked (cookie), English by default. */
export async function getDashLang(): Promise<DashLang> {
  const value = (await cookies()).get(DASH_LANG_COOKIE)?.value;
  return isDashLang(value) ? value : "en";
}

export async function getDashStrings(): Promise<DashStrings> {
  return dashStrings(await getDashLang());
}
