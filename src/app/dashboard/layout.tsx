import Link from "next/link";
import { LogOut, MessageSquareText } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { DashboardNav } from "@/components/dashboard/nav";
import { PlanBanner } from "@/components/dashboard/plan-banner";
import { DashLangProvider, DashLangSwitch } from "@/components/dashboard/dash-lang";
import { dashStrings } from "@/lib/dash-i18n";
import { getDashLang } from "@/server/dash-lang";
import { logout } from "@/app/login/actions";
import { currentSession } from "@/server/auth";
import { DEMO_LOCKED_MESSAGE, isLockedDemo } from "@/server/demo-lock";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  const session = await currentSession();
  if (!session) redirect("/login");
  const { tenant } = session;
  const lang = await getDashLang();
  const t = dashStrings(lang);
  return (
    <DashLangProvider lang={lang}>
    <div className="flex min-h-full flex-1 flex-col" lang={lang}>
      {session.support && (
        <div role="alert" className="bg-red-600 px-4 py-2 text-sm font-semibold text-white print:hidden" data-testid="support-banner">
          <form method="post" action="/admin/end-support" className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              Support login: you are viewing {tenant.settings.businessName} as the platform admin. Ends at{" "}
              {new Date(session.expiresAt).toLocaleTimeString("en-MY", { timeZone: "Asia/Kuala_Lumpur", timeStyle: "short" })}.
            </span>
            <button className="ml-auto rounded bg-white px-3 py-1 text-red-700 hover:bg-red-50">End support login</button>
          </form>
        </div>
      )}
      {isLockedDemo(tenant) && (
        <div className="bg-kunyit px-4 py-2 text-sm text-ink print:hidden" data-testid="demo-lock-banner">
          <p className="mx-auto max-w-7xl">{t.tr(DEMO_LOCKED_MESSAGE)}</p>
        </div>
      )}
      <header className="sticky top-0 z-20 bg-pandan-deep print:hidden text-white shadow-[0_2px_0_rgba(0,0,0,0.15)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <LogoMark />
            <span className="display max-w-[16rem] truncate text-lg">{tenant.settings.businessName}</span>
            {session.role === "staff" && (
              <span className="rounded bg-white/15 px-2 py-0.5 text-xs font-semibold" data-testid="staff-badge">
                {t.staffBadge(session.username)}
              </span>
            )}
          </Link>
          <DashboardNav role={session.role} />
          <div className="ml-auto flex items-center gap-1">
            <DashLangSwitch />
            <Link
              href={`/demo?tenant=${tenant.slug}`}
              target="_blank"
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white"
            >
              <MessageSquareText className="size-4" /> {t.customerView}
            </Link>
            <form {...(session.support ? { method: "post", action: "/admin/end-support" } : { action: logout })}>
              <button
                type="submit"
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white"
              >
                <LogOut className="size-4" /> {t.logOut}
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="print:hidden">
        <PlanBanner tenant={tenant} t={t} />
      </div>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 print:max-w-none print:p-0">{children}</main>
    </div>
    </DashLangProvider>
  );
}
