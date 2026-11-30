"use client";

import { useState, useTransition } from "react";
import { Send } from "lucide-react";
import { connectTelegramAction, type ActionResult } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function ConnectTelegramButton() {
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="space-y-2">
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        disabled={pending}
        onClick={() => startTransition(async () => setResult(await connectTelegramAction()))}
      >
        <Send /> {pending ? "Connecting…" : "Reconnect Telegram bot"}
      </Button>
      {result?.message && (
        <p className={cn("text-xs", result.ok ? "text-emerald-700" : "text-destructive")}>{result.message}</p>
      )}
    </div>
  );
}
