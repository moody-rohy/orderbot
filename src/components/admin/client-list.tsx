"use client";

import { useState, useTransition } from "react";
import { resetClientPasswordAction } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";

export interface ClientRow {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  ordersThisWeek: number;
  telegram: boolean;
}

export function ClientList({ clients }: { clients: ClientRow[] }) {
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();

  const reset = (client: ClientRow) => {
    if (!window.confirm(`Make a new password for ${client.name}? The old one stops working.`)) return;
    startTransition(async () => {
      const result = await resetClientPasswordAction(client.id);
      if (result.password) setRevealed((r) => ({ ...r, [client.id]: result.password! }));
    });
  };

  return (
    <div className="overflow-x-auto rounded-2xl bg-white">
      <table className="w-full min-w-[40rem] text-left text-sm">
        <thead className="text-ink/55">
          <tr>
            <th className="px-5 py-3 font-semibold">Shop</th>
            <th className="px-5 py-3 font-semibold">Business ID</th>
            <th className="px-5 py-3 font-semibold">Telegram</th>
            <th className="px-5 py-3 text-right font-semibold">Orders, 7 days</th>
            <th className="px-5 py-3" />
          </tr>
        </thead>
        <tbody>
          {clients.map((c) => (
            <tr key={c.id} className="border-t border-border">
              <td className="px-5 py-3 font-semibold">
                <a href={`/demo?tenant=${c.slug}`} target="_blank" className="hover:text-pandan hover:underline">
                  {c.name}
                </a>
              </td>
              <td className="px-5 py-3 text-ink/70">{c.slug}</td>
              <td className="px-5 py-3">{c.telegram ? <span className="font-semibold text-pandan">Connected</span> : <span className="text-ink/45">Not yet</span>}</td>
              <td className="px-5 py-3 text-right tabular-nums">{c.ordersThisWeek}</td>
              <td className="px-5 py-3 text-right">
                {revealed[c.id] ? (
                  <span className="rounded bg-kunyit-soft px-2 py-1 font-semibold">New password: {revealed[c.id]}</span>
                ) : (
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => reset(c)}>
                    Reset password
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
