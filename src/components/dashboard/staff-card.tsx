"use client";

import { useState, useTransition } from "react";
import { UserPlus } from "lucide-react";
import { addStaffAction, removeStaffAction, resetStaffPasswordAction, type StaffResult } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useDash } from "./dash-lang";
import { cn } from "@/lib/utils";

interface Props {
  staff: Array<{ id: string; username: string }>;
  slug: string;
  /** false below Premium: the card explains instead of offering the form. */
  allowed: boolean;
}

/** Settings card: staff logins. They see orders and sold-out toggles only (src/core/permissions.ts). */
export function StaffCard({ staff, slug, allowed }: Props) {
  const t = useDash();
  const [result, setResult] = useState<StaffResult | null>(null);
  const [pending, startTransition] = useTransition();
  const run = (fn: () => Promise<StaffResult>) => startTransition(async () => setResult(await fn()));

  return (
    <Card className="h-fit" data-testid="staff-card">
      <CardHeader>
        <CardTitle>{t.tr("Staff logins")}</CardTitle>
        <CardDescription>
          Staff sign in with business ID <code>{slug}</code>, their username and password. They see orders, change their
          status, mark paid and toggle sold-out. They can&apos;t open settings, stats or exports.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!allowed ? (
          <p className="text-sm text-muted-foreground">{t.tr("Staff logins are part of Premium. Ask OrderBot support to upgrade you.")}</p>
        ) : (
          <>
            <form action={(fd) => run(() => addStaffAction(fd))} className="flex gap-2">
              <Input name="username" placeholder={t.tr("e.g. aminah")} aria-label={t.tr("Staff username")} required maxLength={30} autoCapitalize="none" />
              <Button type="submit" disabled={pending}>
                <UserPlus /> Add
              </Button>
            </form>
            {result && (
              <div
                role="status"
                className={cn("rounded-md border p-2 text-sm", result.ok ? "border-emerald-200 bg-emerald-50" : "border-red-200 bg-red-50 text-red-800")}
              >
                <p>{result.message}</p>
                {result.password && (
                  <p className="mt-1 font-mono" data-testid="staff-password">
                    {result.username} / {result.password}
                  </p>
                )}
              </div>
            )}
            <ul className="divide-y rounded-md border text-sm">
              {staff.map((u) => (
                <li key={u.id} className="flex items-center gap-2 p-2" data-testid="staff-row">
                  <span className="flex-1 font-medium">{u.username}</span>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => resetStaffPasswordAction(u.id))}>
                    {t.tr("New password")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    className="text-destructive"
                    onClick={() => {
                      if (window.confirm(`${u.username}: ${t.tr("remove this login? They are signed out at once.")}`)) run(() => removeStaffAction(u.id));
                    }}
                  >
                    Remove
                  </Button>
                </li>
              ))}
              {staff.length === 0 && <li className="p-2 text-muted-foreground">{t.tr("No staff logins yet.")}</li>}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
