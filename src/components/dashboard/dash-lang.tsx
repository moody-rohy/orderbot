"use client";

import { createContext, useContext, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setDashLangAction } from "@/app/dashboard/lang-action";
import { DASH_LANGS, dashStrings, type DashLang, type DashStrings } from "@/lib/dash-i18n";
import { cn } from "@/lib/utils";

const DashLangContext = createContext<DashLang>("en");

/** Set once in the dashboard layout from the cookie, so client components render in the same language as the server. */
export function DashLangProvider({ lang, children }: { lang: DashLang; children: React.ReactNode }) {
  return <DashLangContext.Provider value={lang}>{children}</DashLangContext.Provider>;
}

export function useDashLang(): DashLang {
  return useContext(DashLangContext);
}

export function useDash(): DashStrings {
  return dashStrings(useContext(DashLangContext));
}

/** EN | BM toggle in the header. Remembered in a cookie for a year on this browser (setDashLangAction). */
export function DashLangSwitch() {
  const lang = useDashLang();
  const t = useDash();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const pick = (next: DashLang) => {
    if (next === lang) return;
    startTransition(async () => {
      await setDashLangAction(next);
      router.refresh();
    });
  };
  return (
    <div role="group" aria-label={t.langSwitchLabel} className={cn("flex rounded-lg bg-white/10 p-0.5 text-xs font-bold", pending && "opacity-60")}>
      {DASH_LANGS.map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => pick(l)}
          aria-pressed={l === lang}
          data-testid={`dash-lang-${l}`}
          className={cn("rounded-md px-2 py-1", l === lang ? "bg-kunyit text-ink" : "text-white/75 hover:text-white")}
        >
          {l === "en" ? "EN" : "BM"}
        </button>
      ))}
    </div>
  );
}
