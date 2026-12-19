"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, ClipboardList, QrCode, Settings, UtensilsCrossed } from "lucide-react";
import { can, type Permission, type Role } from "@/core/permissions";
import type { DashStrings } from "@/lib/dash-i18n";
import { cn } from "@/lib/utils";
import { useDash } from "./dash-lang";

const LINKS: Array<{ href: string; label: keyof DashStrings & `nav${string}`; icon: typeof Settings; permission: Permission }> = [
  { href: "/dashboard", label: "navOrders", icon: ClipboardList, permission: "orders" },
  { href: "/dashboard/menu", label: "navMenu", icon: UtensilsCrossed, permission: "soldOut" },
  { href: "/dashboard/stats", label: "navStats", icon: BarChart3, permission: "stats" },
  { href: "/dashboard/poster", label: "navPoster", icon: QrCode, permission: "poster" },
  { href: "/dashboard/settings", label: "navSettings", icon: Settings, permission: "settings" },
];

/** Links this role may open (the pages check again on the server). */
export function DashboardNav({ role }: { role: Role }) {
  const pathname = usePathname();
  const t = useDash();
  return (
    <nav className="flex gap-1 overflow-x-auto">
      {LINKS.filter((l) => can(role, l.permission)).map(({ href, label, icon: Icon }) => {
        const active = href === "/dashboard" ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold whitespace-nowrap transition-colors",
              active ? "bg-kunyit text-ink" : "text-white/75 hover:bg-white/10 hover:text-white",
            )}
          >
            <Icon className="size-4" />
            {t[label]}
          </Link>
        );
      })}
    </nav>
  );
}
