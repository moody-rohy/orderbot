"use client";

import { useState, useTransition } from "react";
import { reconnectAllTelegramAction } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";

/** One button for after a domain change: every shop's bot is pointed at this site again. */
export function ReconnectWebhooks() {
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="slip flex flex-wrap items-center gap-4 p-5">
      <Button
        variant="outline"
        disabled={pending}
        data-testid="reconnect-webhooks"
        onClick={() => {
          if (!window.confirm("Re-register every shop's Telegram webhook at this site's address?")) return;
          startTransition(async () => setResult(await reconnectAllTelegramAction()));
        }}
      >
        {pending ? "Reconnecting…" : "Reconnect all Telegram bots"}
      </Button>
      <p className={result ? (result.ok ? "text-sm text-emerald-700" : "text-sm text-destructive") : "text-sm text-ink/60"} role="status">
        {result?.message ?? "Use after APP_URL or the domain changes. Bots keep working until then."}
      </p>
    </div>
  );
}
