"use client";

import { useActionState } from "react";
import { adminLogin, type AdminLoginState } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AdminLogin() {
  const [state, action, pending] = useActionState<AdminLoginState, FormData>(adminLogin, {});
  return (
    <form action={action} className="space-y-4">
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Admin password</span>
        <Input name="password" type="password" autoComplete="current-password" required />
      </label>
      {state.error && <p className="text-sm font-medium text-sambal">{state.error}</p>}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Checking…" : "Open admin"}
      </Button>
    </form>
  );
}
