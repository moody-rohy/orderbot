"use client";

import { useActionState, useState } from "react";
import { Copy } from "lucide-react";
import { createClientAction, type NewClientResult } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

function CopyLine({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-dashed border-ink/20 py-2">
      <div className="min-w-0">
        <p className="text-xs text-ink/55">{label}</p>
        <p className="truncate font-semibold">{value}</p>
      </div>
      <button
        type="button"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-pandan hover:bg-accent"
      >
        <Copy className="size-3.5" /> {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function NewClientForm() {
  const [state, action, pending] = useActionState<NewClientResult | null, FormData>(createClientAction, null);
  const client = state?.ok ? state.client : undefined;

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <form action={action} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">Shop name</span>
          <Input name="name" placeholder="Kedai Makan Ali" required maxLength={80} />
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">Business ID (optional)</span>
          <Input name="slug" placeholder="made from the name, e.g. kedai-makan-ali" pattern="[a-z0-9-]*" />
          <span className="block text-xs text-ink/55">What the owner types to sign in. Lowercase letters, numbers, dashes.</span>
        </label>
        <label className="block space-y-1.5">
          <span className="text-sm font-semibold">Telegram bot token (optional)</span>
          <Input name="telegramToken" type="password" autoComplete="off" placeholder="123456789:AA…" />
          <span className="block text-xs text-ink/55">If you have it now, the bot is connected straight away. The owner can add it later in Settings.</span>
        </label>
        {state && !state.ok && <p className="text-sm font-medium text-sambal">{state.error}</p>}
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Adding…" : "Add shop"}
        </Button>
      </form>

      {client ? (
        <div className="slip slip-in p-6" role="status">
          <p className="display text-2xl">{client.name} is ready</p>
          <p className="mt-1 mb-4 text-sm text-ink/60">
            Send these to the owner. The password is shown once; reset it below if it gets lost.
          </p>
          <CopyLine label="Sign-in page" value={client.loginUrl} />
          <CopyLine label="Business ID" value={client.slug} />
          <CopyLine label="Password" value={client.password} />
          <CopyLine label="Try-it link for customers" value={client.demoUrl} />
          {client.telegram && <p className="mt-3 text-sm font-medium text-pandan">{client.telegram}</p>}
        </div>
      ) : (
        <div className="rounded-2xl border-2 border-dashed border-ink/15 p-6 text-sm text-ink/60">
          The new shop gets a starter menu (drinks and food), default hours and a delivery fee. The owner edits
          everything from their dashboard.
        </div>
      )}
    </div>
  );
}
