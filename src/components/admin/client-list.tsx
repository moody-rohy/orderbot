"use client";

import { Fragment, useState, useTransition } from "react";
import { openSupportSessionAction, resetClientPasswordAction, saveBillingAction } from "@/app/admin/actions";
import { ATTENTION_LABELS, type AttentionReason } from "@/core/admin-overview";
import { formatRM } from "@/core/money";
import { NativeSelect } from "@/components/ui/native-select";
import { Input } from "@/components/ui/input";
import { PLAN_LIMITS, PLANS, shopAccess, TENANT_STATUSES, type Plan, type TenantStatus } from "@/core/plans";
import { Button } from "@/components/ui/button";

export interface ClientRow {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  ordersThisWeek: number;
  revenueThisWeekCents: number;
  lastOrderAt: string | null;
  botConnected: boolean;
  attention: AttentionReason[];
  plan: Plan;
  status: TenantStatus;
  trialEndsAt: string | null;
  billingNote: string;
}

export function ClientList({ clients }: { clients: ClientRow[] }) {
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const reset = (client: ClientRow) => {
    if (!window.confirm(`Make a new password for ${client.name}? The old one stops working.`)) return;
    startTransition(async () => {
      const result = await resetClientPasswordAction(client.id);
      if (result.password) setRevealed((r) => ({ ...r, [client.id]: result.password! }));
    });
  };

  return (
    <div className="overflow-x-auto rounded-2xl bg-white">
      {notice && <p role="status" className="px-5 pt-3 text-sm" data-testid="billing-notice">{notice}</p>}
      <table className="w-full min-w-[56rem] text-left text-sm">
        <thead className="text-ink/55">
          <tr>
            <th className="px-5 py-3 font-semibold">Shop</th>
            <th className="px-5 py-3 font-semibold">Plan</th>
            <th className="px-5 py-3 font-semibold">Bot</th>
            <th className="px-5 py-3 text-right font-semibold">Orders, 7 days</th>
            <th className="px-5 py-3 text-right font-semibold">Revenue, 7 days</th>
            <th className="px-5 py-3 font-semibold">Last order</th>
            <th className="px-5 py-3" />
          </tr>
        </thead>
        <tbody>
          {clients.map((c) => (
            <Fragment key={c.id}>
            <tr className="border-t border-border" data-testid="client-row">
              <td className="px-5 py-3 font-semibold">
                <a href={`/demo?tenant=${c.slug}`} target="_blank" className="hover:text-pandan hover:underline">
                  {c.name}
                </a>
                <div className="text-xs font-normal text-ink/55">{c.slug}</div>
                {c.attention.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1" data-testid="attention">
                    {c.attention.map((r) => (
                      <span key={r} className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-700">{ATTENTION_LABELS[r]}</span>
                    ))}
                  </div>
                )}
              </td>
              <td className="px-5 py-3">
                <button type="button" className="text-left hover:underline" onClick={() => setEditing(editing === c.id ? null : c.id)} data-testid="edit-plan">
                  {planSummary(c)}
                </button>
              </td>
              <td className="px-5 py-3">{c.botConnected ? <span className="font-semibold text-pandan">Connected</span> : <span className="text-ink/45">Not connected</span>}</td>
              <td className="px-5 py-3 text-right tabular-nums">{c.ordersThisWeek}</td>
              <td className="px-5 py-3 text-right tabular-nums">{formatRM(c.revenueThisWeekCents)}</td>
              <td className="px-5 py-3 text-ink/70">{c.lastOrderAt ? mytDateTime(c.lastOrderAt) : "None yet"}</td>
              <td className="space-y-1 px-5 py-3 text-right">
                <form action={openSupportSessionAction}>
                  <input type="hidden" name="tenantId" value={c.id} />
                  <Button size="sm" variant="ghost" type="submit">Open as shop</Button>
                </form>
                {revealed[c.id] ? (
                  <span className="rounded bg-kunyit-soft px-2 py-1 font-semibold">New password: {revealed[c.id]}</span>
                ) : (
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => reset(c)}>
                    Reset password
                  </Button>
                )}
              </td>
            </tr>
            {editing === c.id && (
              <tr className="bg-muted/40">
                <td colSpan={7} className="px-5 py-3">
                  <form
                    className="flex flex-wrap items-end gap-2"
                    action={(fd) =>
                      startTransition(async () => {
                        const r = await saveBillingAction(fd);
                        setNotice(r.message);
                        if (r.ok) setEditing(null);
                      })
                    }
                  >
                    <input type="hidden" name="tenantId" value={c.id} />
                    <label className="text-xs">
                      Plan
                      <NativeSelect name="plan" defaultValue={c.plan} aria-label="Plan">
                        {PLANS.map((p) => (
                          <option key={p} value={p}>{PLAN_LIMITS[p].label}</option>
                        ))}
                      </NativeSelect>
                    </label>
                    <label className="text-xs">
                      Status
                      <NativeSelect name="status" defaultValue={c.status} aria-label="Status">
                        {TENANT_STATUSES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </NativeSelect>
                    </label>
                    <label className="text-xs">
                      Trial ends
                      <Input type="date" name="trialEndsOn" defaultValue={c.trialEndsAt ? mytDate(c.trialEndsAt) : ""} aria-label="Trial ends" />
                    </label>
                    <label className="min-w-48 flex-1 text-xs">
                      Billing note (only you see this)
                      <Input name="billingNote" defaultValue={c.billingNote} maxLength={500} aria-label="Billing note" />
                    </label>
                    <Button size="sm" type="submit" disabled={pending}>Save plan</Button>
                  </form>
                </td>
              </tr>
            )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const mytDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", dateStyle: "medium", timeStyle: "short" });
/** YYYY-MM-DD of an instant in Malaysia (UTC+8). */
const mytDate = (iso: string) => new Date(new Date(iso).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);

function planSummary(c: ClientRow): string {
  const label = PLAN_LIMITS[c.plan].label;
  const access = shopAccess(c, new Date());
  if (!access.ok) return `${label} · ${access.reason === "suspended" ? "Suspended" : "Trial ended"}`;
  if (access.trialDaysLeft !== null) return `${label} · trial, ${access.trialDaysLeft}d left`;
  return `${label} · active`;
}
