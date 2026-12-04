"use client";

import { useActionState } from "react";
import { login, type LoginState } from "@/app/login/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function LoginForm({ defaultBusiness, hint }: { defaultBusiness?: string; hint?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  return (
    <form action={action} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="business">Business ID</Label>
        <Input id="business" name="business" defaultValue={defaultBusiness} autoComplete="organization" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="username">Username</Label>
        <Input id="username" name="username" placeholder="owner" autoComplete="username" autoCapitalize="none" maxLength={30} />
        <p className="text-xs text-muted-foreground">Leave empty if you are the owner. Staff: the username your owner gave you.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      {state.error && (
        <p className="text-sm text-destructive" role="alert">
          {state.error}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Opening…" : "Sign in"}
      </Button>
      {hint && <p className="text-center text-xs text-muted-foreground">{hint}</p>}
    </form>
  );
}
