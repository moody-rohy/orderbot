import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { PhoneSimulator } from "@/components/demo/phone-simulator";
import { Button } from "@/components/ui/button";
import { resolveChatTenant } from "@/server/tenants";

export const dynamic = "force-dynamic";

export const metadata = { title: "Try it — OrderBot" };

const STEPS = [
  "Pick English or Bahasa Melayu, open the menu and add a few things.",
  "Check out: pickup or delivery, your name, a phone number, confirm.",
  "Open the owner board in another tab and move the order to Preparing. Watch the phone.",
];

export default async function DemoPage({ searchParams }: PageProps<"/demo">) {
  const { tenant: slug } = await searchParams;
  const { tenant, denied } = await resolveChatTenant(typeof slug === "string" ? slug : null);

  if (!tenant) {
    return <p className="p-10 text-center">No business is set up yet.</p>;
  }

  return (
    <div className="flex-1">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Link href="/" aria-label="OrderBot home">
          <Logo />
        </Link>
        <Button asChild variant="outline">
          <Link href="/login">Owner login</Link>
        </Button>
      </header>

      {denied && (
        <p className="mx-auto max-w-6xl px-5 text-sm text-muted-foreground" data-testid="demo-denied">
          To test another shop&apos;s bot here, sign in to that shop&apos;s dashboard first. Showing the demo shop instead.
        </p>
      )}
      <main className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-4 pb-16 lg:grid-cols-[1fr_400px]">
        <section>
          <h1 className="signboard text-[clamp(2.5rem,6vw,4.5rem)] text-pandan-deep">
            Order from {tenant.settings.businessName}
          </h1>
          <p className="mt-6 max-w-[34rem] text-lg text-ink/75">
            This phone runs the same bot your customers get on Telegram and WhatsApp. Nothing here is a mock-up.
          </p>
          <ol className="mt-8 max-w-[34rem] space-y-4">
            {STEPS.map((step, i) => (
              <li key={step} className="flex gap-4">
                <span className="display grid size-9 shrink-0 place-items-center rounded-full bg-kunyit text-lg">{i + 1}</span>
                <span className="pt-1.5 text-ink/80">{step}</span>
              </li>
            ))}
          </ol>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button asChild size="lg" variant="sign">
              <Link href="/dashboard" target="_blank">
                Open the owner board <ExternalLink className="size-4" />
              </Link>
            </Button>
            <span className="text-sm text-ink/60">
              Password <code className="rounded bg-white px-1.5 py-0.5 font-semibold text-ink">demo1234</code>
            </span>
          </div>
        </section>
        <PhoneSimulator tenantSlug={tenant.slug} businessName={tenant.settings.businessName} />
      </main>
    </div>
  );
}
