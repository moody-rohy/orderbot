import Link from "next/link";
import { LogOut, MessageSquareText } from "lucide-react";
import { logout } from "@/app/login/actions";
import { LogoMark } from "@/components/brand/logo";
import { DashboardNav } from "@/components/dashboard/nav";
import { PlanBanner } from "@/components/dashboard/plan-banner";
import { requireTenant } from "@/server/auth";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  const tenant = await requireTenant();
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="sticky top-0 z-20 bg-pandan-deep print:hidden text-white shadow-[0_2px_0_rgba(0,0,0,0.15)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <LogoMark />
            <span className="display max-w-[16rem] truncate text-lg">{tenant.settings.businessName}</span>
          </Link>
          <DashboardNav />
          <div className="ml-auto flex items-center gap-1">
            <Link
              href={`/demo?tenant=${tenant.slug}`}
              target="_blank"
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white"
            >
              <MessageSquareText className="size-4" /> Customer view
            </Link>
            <form action={logout}>
              <button
                type="submit"
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-white/80 hover:bg-white/10 hover:text-white"
              >
                <LogOut className="size-4" /> Log out
              </button>
            </form>
          </div>
        </div>
      </header>
      <div className="print:hidden">
        <PlanBanner tenant={tenant} />
      </div>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 print:max-w-none print:p-0">{children}</main>
    </div>
  );
}
