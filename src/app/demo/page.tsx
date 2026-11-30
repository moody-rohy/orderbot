import Link from "next/link";
import { ExternalLink, LayoutDashboard } from "lucide-react";
import { PhoneSimulator } from "@/components/demo/phone-simulator";
import { Button } from "@/components/ui/button";
import { env, isSupabaseMode } from "@/server/env";
import { resolveDemoTenant } from "@/server/tenants";

export const dynamic = "force-dynamic";

export const metadata = { title: "OrderBot — Live demo" };

export default async function DemoPage({ searchParams }: PageProps<"/demo">) {
  const { tenant: slug } = await searchParams;
  const tenant = await resolveDemoTenant(typeof slug === "string" ? slug : null);

  if (!tenant) {
    return <p className="p-10 text-center">No business set up yet. Run <code>npm run seed</code>.</p>;
  }

  return (
    <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-6 py-10 lg:grid-cols-[1fr_400px]">
      <section className="space-y-5">
        <p className="text-sm font-medium tracking-wide text-emerald-700 uppercase">Web Simulator</p>
        <h1 className="text-4xl font-bold tracking-tight">Order from {tenant.settings.businessName}</h1>
        <p className="max-w-prose text-lg text-muted-foreground">
          This phone talks to the exact same conversation engine as the Telegram and WhatsApp bots — tap the
          buttons to browse the menu, build a cart and place an order. Then watch it appear on the owner
          dashboard, and change its status to see the customer notified here.
        </p>
        <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
          <li>Pick a language, open the menu, add a few items.</li>
          <li>Checkout → pickup or delivery → name → phone → confirm.</li>
          <li>
            Open the dashboard (password <code className="rounded bg-muted px-1">demo1234</code>) and move the order to
            “Preparing”.
          </li>
        </ol>
        <div className="flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link href="/dashboard" target="_blank">
              <LayoutDashboard /> Open owner dashboard <ExternalLink className="size-3.5" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/">About OrderBot</Link>
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Data store: {isSupabaseMode() ? "Supabase" : `local demo file (${env().LOCAL_DB_PATH ?? ".data/local-db.json"})`} · No accounts needed.
        </p>
      </section>
      <PhoneSimulator tenantSlug={tenant.slug} businessName={tenant.settings.businessName} />
    </main>
  );
}
