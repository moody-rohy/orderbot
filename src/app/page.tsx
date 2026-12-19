import Link from "next/link";
import { Check } from "lucide-react";
import { BragVideo } from "@/components/brand/brag-video";
import { Logo } from "@/components/brand/logo";
import { PhoneSimulator } from "@/components/demo/phone-simulator";
import { Button } from "@/components/ui/button";
import { resolveDemoTenant } from "@/server/tenants";

export const dynamic = "force-dynamic";

const OWNER_GETS = [
  ["Every order in one place", "No more scrolling WhatsApp for “2 teh tarik kurang manis”. Each order lands as a slip on your board with a ding."],
  ["Customers are told automatically", "Tap Preparing or Ready and the customer gets a message in their language. Fewer “boss, siap ke?” calls."],
  ["English, Bahasa Melayu and 中文", "Customers pick their language once. Menu, buttons and updates follow it. Mandarin is optional: switch it on in Settings."],
  ["Change the menu in seconds", "Mark an item sold out mid-rush, change a price, hide the Raya specials. The bot updates straight away."],
  ["Know your best sellers", "Today’s orders and revenue, a 7-day chart and top 5 items, plus 30-day repeat customers and busy hours. And a CSV for your accountant."],
  ["Telegram now, WhatsApp ready", "Works on Telegram today. WhatsApp switches on with your business number."],
] as const;

export default async function Home() {
  const tenant = await resolveDemoTenant(null);

  return (
    <div className="flex-1 overflow-x-clip bg-formica">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo />
        <nav className="flex items-center gap-2">
          <Button asChild variant="ghost" className="hidden sm:inline-flex">
            <Link href="#how">How it works</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/login">Owner login</Link>
          </Button>
        </nav>
      </header>

      <main>
        {/* Hero: the product itself, live. */}
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pt-6 pb-20 lg:grid-cols-[1.15fr_1fr] lg:pt-10">
          <div>
            <h1 className="signboard text-[clamp(3rem,7.5vw,6rem)] text-pandan-deep">
              Orders come in by chat.
              <span className="mt-2 block w-fit -rotate-1 rounded-lg bg-kunyit px-3 pb-1 text-ink shadow-[0_4px_0_#c99a0c]">
                You just cook.
              </span>
            </h1>
            <p className="mt-8 max-w-[34rem] text-lg leading-relaxed text-ink/75">
              OrderBot takes orders for your kedai on Telegram and WhatsApp, in English or BM, and pins every one to a
              live order board on your phone or laptop.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild size="lg" variant="sign">
                <Link href="/login">See the owner board</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="bg-white/60">
                <Link href="#how">How it works</Link>
              </Button>
            </div>
            <p className="mt-6 text-sm text-ink/60">
              The phone is live. Order something from Mamak Corner, then open the owner board with password{" "}
              <code className="rounded bg-white px-1.5 py-0.5 font-semibold text-ink">demo1234</code> and watch it arrive.
            </p>
          </div>

          {tenant ? (
            <div className="relative">
              <div className="absolute -inset-x-6 top-10 bottom-10 -z-0 rotate-3 rounded-[3rem] bg-pandan" aria-hidden />
              <div className="relative">
                <PhoneSimulator tenantSlug={tenant.slug} businessName={tenant.settings.businessName} />
              </div>
            </div>
          ) : null}
        </section>

        <section id="see-it" className="mx-auto max-w-5xl px-5 pb-20">
          <h2 className="signboard max-w-2xl text-5xl text-pandan-deep">See it in 20 seconds</h2>
          <p className="mt-4 mb-10 max-w-xl text-lg text-ink/70">
            One order, from the customer&rsquo;s first tap to a slip on your board and a message back.
          </p>
          <BragVideo />
        </section>

        {/* The journey of one order: a real sequence, so it's numbered. */}
        <section id="how" className="bg-pandan-deep py-20 text-white">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="signboard max-w-2xl text-5xl">How one order travels</h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3">
              <li>
                <span className="display grid size-12 place-items-center rounded-full bg-kunyit text-2xl text-ink">1</span>
                <h3 className="display mt-5 text-2xl">Customer taps through the menu</h3>
                <p className="mt-2 max-w-sm text-white/75">
                  Language, menu, cart, pickup or delivery, confirm. Buttons all the way, almost no typing.
                </p>
              </li>
              <li>
                <span className="display grid size-12 place-items-center rounded-full bg-kunyit text-2xl text-ink">2</span>
                <h3 className="display mt-5 text-2xl">A slip lands on your board</h3>
                <p className="mt-2 max-w-sm text-white/75">
                  Name, phone, items, total and pickup time, the moment they confirm. With a ding.
                </p>
                <MiniSlip />
              </li>
              <li>
                <span className="display grid size-12 place-items-center rounded-full bg-kunyit text-2xl text-ink">3</span>
                <h3 className="display mt-5 text-2xl">You tap Ready, they get a message</h3>
                <p className="mt-2 max-w-sm text-white/75">
                  “Your order is ready for pickup! 🍽” goes out automatically. In BM if they ordered in BM.
                </p>
              </li>
            </ol>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="signboard max-w-2xl text-5xl text-pandan-deep">What the boss gets</h2>
          <ul className="mt-12 grid gap-x-12 gap-y-8 md:grid-cols-2">
            {OWNER_GETS.map(([title, body]) => (
              <li key={title} className="flex gap-4">
                <span className="mt-1 grid size-7 shrink-0 place-items-center rounded-full bg-pandan text-white">
                  <Check className="size-4" strokeWidth={3} />
                </span>
                <div>
                  <h3 className="text-lg font-bold">{title}</h3>
                  <p className="mt-1 max-w-md text-ink/70">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="px-5 pb-20">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 rounded-3xl bg-kunyit p-10 md:flex-row md:items-center">
            <div>
              <h2 className="signboard text-4xl text-ink md:text-5xl">From RM 49 a month.</h2>
              <p className="mt-3 max-w-lg text-ink/75">
                One-time setup, then a small monthly fee. Your menu, your bot name, live in a day.
              </p>
            </div>
            <Button asChild size="lg" className="bg-ink text-white shadow-[0_3px_0_#000] hover:bg-ink/90">
              <Link href="https://github.com/moody-rohy/orderbot">See the project on GitHub</Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-6 text-sm text-ink/60">
          <Logo className="scale-90" />
          <p>Built in Kuala Lumpur by Mohamed “Moody” Dewidar</p>
        </div>
      </footer>
    </div>
  );
}

/** A static order slip, the same look as the owner board. */
function MiniSlip() {
  return (
    <div className="slip mt-6 max-w-[16rem] rotate-2 p-4 text-ink" aria-hidden>
      <div className="flex items-start justify-between">
        <span className="display text-2xl">#1062</span>
        <span className="stamp text-sm text-sambal">New</span>
      </div>
      <p className="mt-1 text-sm font-semibold">Aisyah, pickup</p>
      <ul className="mt-2 space-y-0.5 border-t border-dashed border-ink/20 pt-2 text-sm">
        <li className="flex justify-between">
          <span>2× Teh Tarik</span>
          <span>RM 5.00</span>
        </li>
        <li className="flex justify-between">
          <span>1× Roti Canai</span>
          <span>RM 1.50</span>
        </li>
      </ul>
      <p className="mt-2 flex justify-between border-t border-dashed border-ink/20 pt-2 font-bold">
        <span>Total</span>
        <span>RM 6.50</span>
      </p>
    </div>
  );
}
