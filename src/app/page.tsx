import Link from "next/link";
import { BarChart3, Globe2, MessageCircle, Smartphone, Store, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const FEATURES = [
  { icon: MessageCircle, title: "Order in chat", body: "Customers browse the menu, build a cart and confirm with taps — no app to download." },
  { icon: Globe2, title: "English & Bahasa Melayu", body: "Every message, button and status update in the customer's language." },
  { icon: Zap, title: "Live order board", body: "Orders pop up instantly. Move them New → Preparing → Ready and the customer is notified." },
  { icon: BarChart3, title: "Simple stats", body: "Orders and revenue today, top sellers and a 7-day chart. Export to CSV or Google Sheets." },
  { icon: Smartphone, title: "Telegram & WhatsApp", body: "Same bot on both channels, plus a web simulator for demos." },
  { icon: Store, title: "Built for many shops", body: "One deployment serves many businesses, each with its own menu, bot and dashboard." },
];

export default function Home() {
  return (
    <main className="flex-1">
      <section className="mx-auto max-w-5xl px-6 pt-20 pb-14 text-center">
        <p className="mb-4 inline-block rounded-full bg-accent px-3 py-1 text-sm font-medium text-emerald-800">
          For mamaks, kedai makan, cafés and home businesses
        </p>
        <h1 className="text-5xl font-bold tracking-tight sm:text-6xl">
          Take orders on chat.
          <br />
          <span className="text-primary">See them live.</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground">
          OrderBot lets your customers order on Telegram or WhatsApp in English or BM, and puts every order on a live
          dashboard — no more missed messages or messy screenshots.
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg">
            <Link href="/demo">Try the live demo</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link href="/dashboard">Owner dashboard</Link>
          </Button>
        </div>
      </section>

      <section className="mx-auto grid max-w-5xl gap-4 px-6 pb-20 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, body }) => (
          <Card key={title}>
            <CardHeader>
              <Icon className="size-6 text-primary" />
              <CardTitle className="mt-2">{title}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">{body}</CardContent>
          </Card>
        ))}
      </section>

      <footer className="border-t py-6 text-center text-sm text-muted-foreground">
        Built by Mohamed &quot;Moody&quot; Dewidar · Kuala Lumpur
      </footer>
    </main>
  );
}
