import { cn } from "@/lib/utils";

/** The mark: a little order slip with a torn top edge and a tick. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 36" className={cn("h-8 w-7", className)} aria-hidden>
      <path d="M2 4 5 1l3 3 3-3 3 3 3-3 3 3 3-3 3 3 3-3 2 3v29a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3Z" fill="var(--kunyit)" />
      <rect x="7" y="11" width="13" height="3" rx="1.5" fill="var(--ink)" />
      <rect x="7" y="17" width="18" height="3" rx="1.5" fill="var(--ink)" opacity=".35" />
      <path d="m9 26 4 4 9-9" fill="none" stroke="var(--pandan)" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Logo({ className, tone = "ink" }: { className?: string; tone?: "ink" | "light" }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <LogoMark />
      <span className={cn("display text-xl", tone === "light" ? "text-white" : "text-ink")}>OrderBot</span>
    </span>
  );
}
