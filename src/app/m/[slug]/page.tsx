import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatRM } from "@/core/money";
import { shopAccess } from "@/core/plans";
import { formatMYTime, orderingStatus } from "@/core/time";
import { getStore } from "@/server/store";

type Props = { params: Promise<{ slug: string }> };

async function loadShop(slug: string) {
  const tenant = await getStore().getTenantBySlug(slug);
  if (!tenant || !shopAccess(tenant, new Date()).ok) return null;
  return tenant;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tenant = await loadShop((await params).slug);
  return tenant ? { title: `${tenant.settings.businessName} · Menu`, description: `Menu and prices. Order on chat.` } : { title: "Menu" };
}

/**
 * Public, read-only menu for sharing on Instagram or WhatsApp status: prices, photos, what's
 * sold out, opening status and buttons to order on the shop's bot. No customer data.
 */
export default async function PublicMenu({ params }: Props) {
  const tenant = await loadShop((await params).slug);
  if (!tenant) notFound();
  const s = tenant.settings;
  const { categories, items } = await getStore().getMenu(tenant.id);
  const status = orderingStatus(s, new Date());
  const orderLinks = [
    ...(tenant.telegramBotUsername ? [{ label: "Order on Telegram", url: `https://t.me/${tenant.telegramBotUsername}` }] : []),
    ...(s.whatsappNumber ? [{ label: "Order on WhatsApp", url: `https://wa.me/${s.whatsappNumber}` }] : []),
  ];
  const sections = categories
    .filter((c) => !c.hidden)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((c) => ({ category: c, items: items.filter((i) => i.categoryId === c.id && !i.hidden).sort((a, b) => a.sortOrder - b.sortOrder) }))
    .filter((sec) => sec.items.length > 0);

  return (
    <main className="mx-auto max-w-2xl space-y-6 bg-paper px-4 py-8" data-testid="public-menu">
      <header className="space-y-2 text-center">
        <h1 className="display text-4xl text-pandan-deep">{s.businessName}</h1>
        <p className={status.open ? "font-semibold text-pandan" : "font-semibold text-sambal"} data-testid="public-menu-status">
          {status.open
            ? "Open now"
            : status.reason === "paused"
              ? "Not taking orders right now"
              : status.nextOpen
                ? `Closed · opens ${formatMYTime(status.nextOpen.toISOString())}`
                : "Closed"}
        </p>
        {s.location && <p className="text-sm text-ink/70">{s.mapsUrl ? <a className="underline" href={s.mapsUrl}>{s.location}</a> : s.location}</p>}
        {orderLinks.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2 pt-2">
            {orderLinks.map((l) => (
              <a key={l.url} href={l.url} className="rounded-full bg-pandan px-5 py-2 font-bold text-white hover:bg-pandan-deep">
                {l.label}
              </a>
            ))}
          </div>
        )}
      </header>
      {sections.map(({ category, items: list }) => (
        <section key={category.id} className="space-y-2">
          <h2 className="display text-2xl text-pandan-deep">
            {category.nameEn} <span className="text-base text-ink/50">{category.nameMs !== category.nameEn ? category.nameMs : ""}</span>
          </h2>
          <ul className="divide-y rounded-xl border bg-white">
            {list.map((item) => (
              <li key={item.id} className="flex items-center gap-3 p-3" data-testid="public-menu-item">
                {item.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- any https host, small thumbnail
                  <img src={item.imageUrl} alt="" className="size-14 rounded-lg object-cover" />
                )}
                <div className="min-w-0 flex-1">
                  <p className={item.soldOut ? "font-semibold text-ink/40 line-through" : "font-semibold"}>{item.nameEn}</p>
                  {item.nameMs !== item.nameEn && <p className="text-sm text-ink/60">{item.nameMs}</p>}
                  {item.descriptionEn && <p className="text-sm text-ink/70">{item.descriptionEn}</p>}
                </div>
                {item.soldOut ? (
                  <span className="rounded-full bg-sambal/10 px-2 py-0.5 text-xs font-bold text-sambal">Sold out</span>
                ) : (
                  <span className="font-semibold tabular-nums">{formatRM(item.priceCents)}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {s.openingHours.trim() && <p className="whitespace-pre-line text-center text-sm text-ink/60">{s.openingHours.trim()}</p>}
      <p className="text-center text-xs text-ink/40">Prices in RM. Menu updates live.</p>
    </main>
  );
}
