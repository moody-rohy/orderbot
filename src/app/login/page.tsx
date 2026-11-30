import Link from "next/link";
import { LoginForm } from "@/components/dashboard/login-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { demoTenantSlug, showDemoLoginHint } from "@/server/env";
import { DEMO_PASSWORD } from "@/server/seed/demo-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in — OrderBot" };

export default function LoginPage() {
  const demo = showDemoLoginHint();
  return (
    <main className="grid flex-1 place-items-center bg-muted/40 px-4 py-16">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <div className="mx-auto mb-2 grid size-11 place-items-center rounded-xl bg-primary text-xl text-primary-foreground">
            🧾
          </div>
          <CardTitle className="text-xl">OrderBot dashboard</CardTitle>
          <CardDescription>Sign in to see your orders live.</CardDescription>
        </CardHeader>
        <CardContent>
          <LoginForm
            defaultBusiness={demo ? demoTenantSlug() : undefined}
            hint={demo ? `Demo login: password is “${DEMO_PASSWORD}”` : undefined}
          />
          <p className="mt-6 text-center text-sm text-muted-foreground">
            <Link href="/demo" className="underline underline-offset-4">
              Try the customer chat demo
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
