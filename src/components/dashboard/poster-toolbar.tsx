"use client";

import Link from "next/link";
import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Paper size switch and the print button. Hidden when printing. */
export function PosterToolbar({ size }: { size: "a4" | "a5" }) {
  return (
    <div className="flex flex-wrap items-center gap-3 print:hidden">
      <nav className="flex gap-1 rounded-full bg-white p-1 text-sm font-semibold" aria-label="Paper size">
        {(["a4", "a5"] as const).map((s) => (
          <Link
            key={s}
            href={`/dashboard/poster?size=${s}`}
            aria-current={size === s ? "page" : undefined}
            className={cn("rounded-full px-3 py-1", size === s ? "bg-pandan text-white" : "text-ink/60")}
          >
            {s.toUpperCase()}
          </Link>
        ))}
      </nav>
      <Button onClick={() => window.print()}>
        <Printer /> Print
      </Button>
      <p className="text-sm text-ink/60">Tip: in the print dialog, set margins to “None” and turn off headers and footers.</p>
    </div>
  );
}
