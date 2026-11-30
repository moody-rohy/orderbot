import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { LoginForm } from "@/components/dashboard/login-form";
import { demoTenantSlug, showDemoLoginHint } from "@/server/env";
import { DEMO_PASSWORD } from "@/server/seed/demo-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in — OrderBot" };

export default function LoginPage() {
  const demo = showDemoLoginHint();
  return (
    <main className="grid flex-1 place-items-center bg-pandan-deep px-4 py-16">
      <div className="w-full max-w-sm">
        <Link href="/" className="mb-8 flex justify-center" aria-label="OrderBot home">
          <Logo tone="light" />
        </Link>
        <div className="slip px-7 pt-8 pb-7">
          <h1 className="display text-3xl">Open your order board</h1>
          <p className="mt-1 mb-6 text-sm text-ink/60">Sign in with your business ID and password.</p>
          <LoginForm
            defaultBusiness={demo ? demoTenantSlug() : undefined}
            hint={demo ? `Trying the demo? The password is ${DEMO_PASSWORD}.` : undefined}
          />
        </div>
        <p className="mt-6 text-center text-sm text-white/70">
          <Link href="/demo" className="underline underline-offset-4 hover:text-white">
            Try ordering as a customer
          </Link>
        </p>
      </div>
    </main>
  );
}
