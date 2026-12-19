import Link from "next/link";
import { PosterToolbar } from "@/components/dashboard/poster-toolbar";
import { planAllowsPoster, upgradeMessage } from "@/core/plans";
import { qrSvg } from "@/lib/qr";
import { requireTenant } from "@/server/auth";
import { requestBaseUrl } from "@/server/base-url";
import { getBotUsername } from "@/server/channels/telegram";
import { getDashStrings } from "@/server/dash-lang";
import { getStore } from "@/server/store";

export const metadata = { title: "QR poster — OrderBot" };

const PAPER = {
  a4: { width: "210mm", height: "297mm", qr: "78mm", pair: "62mm", title: "text-[34pt]", headline: "text-[40pt]" },
  a5: { width: "148mm", height: "210mm", qr: "56mm", pair: "44mm", title: "text-[24pt]", headline: "text-[28pt]" },
} as const;

interface PosterCode {
  label: string;
  url: string;
  shown: string;
}

export default async function PosterPage({ searchParams }: { searchParams: Promise<{ size?: string }> }) {
  const t = await getDashStrings();
  let tenant = await requireTenant("poster");
  const size = (await searchParams).size === "a5" ? "a5" : "a4";

  if (!planAllowsPoster(tenant.plan)) {
    return (
      <div className="slip max-w-xl p-8">
        <h1 className="display text-3xl">{t.tr("QR poster")}</h1>
        <p className="mt-3 text-ink/70">{upgradeMessage("The printable QR poster")}</p>
      </div>
    );
  }

  // Fetched once after a token is saved (saving a token clears the stored username).
  if (tenant.telegramBotToken && !tenant.telegramBotUsername) {
    const username = await getBotUsername(tenant.telegramBotToken);
    if (username) tenant = await getStore().updateTenant(tenant.id, { telegramBotUsername: username });
  }

  const s = tenant.settings;
  const codes: PosterCode[] = [];
  if (tenant.telegramBotUsername) {
    codes.push({ label: "Telegram", url: `https://t.me/${tenant.telegramBotUsername}`, shown: `t.me/${tenant.telegramBotUsername}` });
  }
  if (s.whatsappNumber && tenant.plan !== "kedai") {
    codes.push({ label: "WhatsApp", url: `https://wa.me/${s.whatsappNumber}`, shown: `wa.me/${s.whatsappNumber}` });
  }

  // Nothing connected yet (e.g. the local demo): the web chat stands in so the poster can be tried.
  const preview = codes.length === 0;
  if (preview) {
    const url = `${await requestBaseUrl()}/demo?tenant=${tenant.slug}`;
    codes.push({ label: "Web chat", url, shown: url.replace(/^https?:[/][/]/, "") });
  }

  const paper = PAPER[size];
  const welcome = s.languages.includes("en") ? s.welcomeEn : s.welcomeMs;
  return (
    <div className="space-y-6">
      {/* Only this page sets the paper; the margin is part of the sheet design. */}
      <style>{`@page { size: ${size.toUpperCase()}; margin: 0; }`}</style>
      <div className="print:hidden">
        <h1 className="display text-4xl text-pandan-deep">{t.tr("QR poster")}</h1>
        <p className="mt-1 text-ink/70">{t.tr("Print it and put it on the counter, the tables or the shop window.")}</p>
      </div>
      {preview && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 print:hidden" data-testid="poster-preview">
          Preview with your web chat link. Connect your Telegram bot, or add your WhatsApp number for customers, in{" "}
          <Link href="/dashboard/settings" className="font-semibold underline">
            your settings
          </Link>{" "}
          to put those QR codes on the poster instead.
        </p>
      )}
      <PosterToolbar size={size} />

      <article
        data-testid="poster"
        className="mx-auto flex flex-col items-center justify-between bg-white px-[12mm] py-[14mm] text-center text-ink shadow-lg print:shadow-none"
        style={{ width: paper.width, height: paper.height, printColorAdjust: "exact", WebkitPrintColorAdjust: "exact" }}
      >
        <header>
          <p className={`display leading-tight text-pandan-deep ${paper.title}`}>{s.businessName}</p>
          {welcome && <p className="mx-auto mt-3 max-w-[85%] text-[11pt] text-ink/70">{welcome}</p>}
        </header>

        <div>
          <p className={`signboard leading-none text-sambal ${paper.headline}`}>Order here</p>
          <p className={`signboard mt-1 leading-none text-pandan-deep ${paper.headline}`}>Pesan di sini</p>
        </div>

        <div className="flex items-start justify-center gap-[10mm]">
          {codes.map((code) => {
            const qr = qrSvg(code.url);
            const side = codes.length > 1 ? paper.pair : paper.qr;
            return (
              <figure key={code.label} className="flex flex-col items-center" data-testid="poster-code">
                <svg
                  viewBox={`-2 -2 ${qr.size + 4} ${qr.size + 4}`}
                  style={{ width: side, height: side }}
                  shapeRendering="crispEdges"
                  role="img"
                  aria-label={`QR code for ${code.shown}`}
                >
                  <rect x={-2} y={-2} width={qr.size + 4} height={qr.size + 4} fill="#fff" />
                  <path d={qr.path} fill="#111" />
                </svg>
                <figcaption className="mt-2">
                  <span className="block text-[14pt] font-bold">{code.label}</span>
                  <span className="block text-[10pt] text-ink/60">{code.shown}</span>
                </figcaption>
              </figure>
            );
          })}
        </div>

        <footer className="text-[10pt] text-ink/60">
          <p>Scan with your phone camera · Imbas dengan kamera telefon</p>
          <p className="mt-1">Order in English or Bahasa Melayu</p>
        </footer>
      </article>
    </div>
  );
}
