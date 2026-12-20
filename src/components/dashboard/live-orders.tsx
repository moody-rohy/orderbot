"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bike, Download, Phone, ShoppingBag, StickyNote } from "lucide-react";
import { markOrderPaidAction, updateOrderStatusAction } from "@/app/dashboard/actions";
import { useDash, useDashLang } from "@/components/dashboard/dash-lang";
import { STATUS_STYLE } from "@/components/dashboard/status";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { lineLabel, NEXT_STATUSES, ORDER_STATUSES, type Order, type OrderStatus, type PaymentStatus } from "@/core/domain";
import { formatOrderNumber } from "@/core/engine/i18n";
import { formatRM } from "@/core/money";
import { matchesDay, matchesOrderSearch } from "@/core/order-search";
import { formatMYDateTime, formatMYTime, lastNDayKeys } from "@/core/time";
import { cn } from "@/lib/utils";

export interface HeadlineStats {
  ordersToday: number;
  /** null for staff, who don't see revenue. */
  revenueTodayCents: number | null;
  openOrders: number;
}

interface Props {
  initialOrders: Order[];
  initialStats: HeadlineStats;
  tenantId: string;
  canExport: boolean;
  realtime: { url: string; anonKey: string } | null;
}

type Filter = "open" | "all" | OrderStatus;
const FILTERS: Filter[] = ["open", "all", ...ORDER_STATUSES];
const RAIL: Array<{ status: OrderStatus; empty: "emptyNew" | "emptyPreparing" | "emptyReady" }> = [
  { status: "new", empty: "emptyNew" },
  { status: "preparing", empty: "emptyPreparing" },
  { status: "ready", empty: "emptyReady" },
];
const LANG_LABEL = { en: "EN", ms: "BM", zh: "中文" } as const;
const CHANNEL_LABEL = { telegram: "Telegram", whatsapp: "WhatsApp", web: "Web" } as const;

/**
 * One AudioContext for the page. Browsers start it "suspended" until the user taps something,
 * so the orders page shows a "Tap to enable sound" button until it is running.
 */
let audio: AudioContext | null = null;
function audioContext(): AudioContext | null {
  try {
    audio ??= new AudioContext();
    return audio;
  } catch {
    return null;
  }
}

/** Short two-tone chime for new orders (no audio file needed). */
function chime() {
  try {
    const ctx = audioContext();
    if (!ctx || ctx.state !== "running") return;
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.15, ctx.currentTime + i * 0.15);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.15 + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.15);
      osc.stop(ctx.currentTime + i * 0.15 + 0.3);
    });
  } catch {
    /* audio blocked until the user interacts — fine */
  }
}

/** How often the board refetches, in ms: Realtime pushes changes, so polling is only a safety net there. */
/** "Mon 14 Dec" for a Malaysia day key. */
function dayLabel(key: string, locale: string): string {
  return new Date(`${key}T12:00:00+08:00`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kuala_Lumpur" });
}

function pollInterval(realtime: boolean, hidden: boolean): number {
  if (realtime) return hidden ? 60_000 : 15_000;
  return hidden ? 10_000 : 2_500;
}

export function LiveOrders({ initialOrders, initialStats, tenantId, canExport, realtime }: Props) {
  const t = useDash();
  const [orders, setOrders] = useState(initialOrders);
  const [stats, setStats] = useState(initialStats);
  const [filter, setFilter] = useState<Filter>("open");
  const [query, setQuery] = useState("");
  const [day, setDay] = useState("all");
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [pending, startTransition] = useTransition();
  // null until mounted (no AudioContext on the server); then whether the chime can play.
  const [soundOn, setSoundOn] = useState<boolean | null>(null);
  useEffect(() => {
    const ctx = audioContext();
    if (!ctx) return;
    const sync = () => setSoundOn(ctx.state === "running");
    sync();
    ctx.addEventListener("statechange", sync);
    return () => ctx.removeEventListener("statechange", sync);
  }, []);
  const enableSound = async () => {
    await audioContext()?.resume();
    chime(); // a sample, so the owner hears it worked
  };
  const known = useRef(new Set(initialOrders.map((o) => o.id)));
  const router = useRouter();

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/orders", { cache: "no-store" });
      if (res.status === 401) return router.push("/login");
      const data = (await res.json()) as { orders: Order[]; stats: HeadlineStats };
      const arrivals = data.orders.filter((o) => !known.current.has(o.id)).map((o) => o.id);
      data.orders.forEach((o) => known.current.add(o.id));
      if (arrivals.length) {
        chime();
        setFresh((prev) => new Set([...prev, ...arrivals]));
        setTimeout(() => setFresh((prev) => new Set([...prev].filter((id) => !arrivals.includes(id)))), 8000);
      }
      setOrders(data.orders);
      setStats(data.stats);
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, [router]);

  // Polling: fast in local mode, slow safety net when Supabase Realtime pushes updates.
  // A hidden tab polls less (a background board must still ding, so it never stops), and
  // catches up the moment it's shown again.
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = () => {
      clearInterval(timer);
      timer = setInterval(refresh, pollInterval(Boolean(realtime), document.visibilityState === "hidden"));
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
      start();
    };
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refresh, realtime]);

  // Supabase Realtime broadcast: the server pings "changed", we refetch through the authenticated API.
  useEffect(() => {
    if (!realtime) return;
    let cleanup = () => {};
    void import("@supabase/supabase-js").then(({ createClient }) => {
      const supabase = createClient(realtime.url, realtime.anonKey);
      const channel = supabase
        .channel(`orders:${tenantId}`)
        .on("broadcast", { event: "changed" }, () => void refresh())
        .subscribe();
      cleanup = () => void supabase.removeChannel(channel);
    });
    return () => cleanup();
  }, [realtime, tenantId, refresh]);

  const setStatus = (order: Order, status: OrderStatus) => {
    if (status === "cancelled" && !window.confirm(t.confirmCancel(formatOrderNumber(order.orderNumber)))) return;
    startTransition(async () => {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status } : o))); // optimistic
      const result = await updateOrderStatusAction(order.id, status);
      setNotice(result.message ?? null);
      await refresh();
    });
  };

  const markPaid = (order: Order) => {
    startTransition(async () => {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, paymentStatus: "paid" } : o))); // optimistic
      const result = await markOrderPaidAction(order.id);
      setNotice(result.message ?? null);
      await refresh();
    });
  };

  // Search and day narrow everything below: the rail, the tabs' counts and the history.
  const found = orders.filter((o) => matchesOrderSearch(o, query) && matchesDay(o, day));
  const days = lastNDayKeys(7).reverse();
  const count = (f: Filter) =>
    found.filter((o) => (f === "all" ? true : f === "open" ? RAIL.some((r) => r.status === o.status) : o.status === f)).length;
  const history = found.filter((o) => (filter === "all" ? true : o.status === filter));

  return (
    <div className="space-y-8">
      {/* Today, as a signboard strip. */}
      <dl className={cn("grid overflow-hidden rounded-2xl bg-ink text-white", stats.revenueTodayCents === null ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
        <Figure label={t.ordersToday} value={String(stats.ordersToday)} />
        {stats.revenueTodayCents !== null && <Figure label={t.revenueToday} value={formatRM(stats.revenueTodayCents)} accent />}
        <Figure label={t.onTheRail} value={String(stats.openOrders)} />
      </dl>

      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            data-testid={`filter-${f}`}
            className={cn(
              "flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold transition-colors",
              filter === f ? "bg-pandan text-white" : "bg-white text-ink/70 hover:text-ink",
            )}
          >
            {f === "open" ? t.kitchenRail : f === "all" ? t.allOrders : t.status[f]}
            <span className={cn("tabular-nums", filter === f ? "text-white/70" : "text-ink/40")}>{count(f)}</span>
          </button>
        ))}
        <div className="ml-auto flex items-center gap-3">
          <span className="flex items-center gap-2 text-sm text-ink/60" title={t.liveTitle}>
            <span className={cn("size-2 rounded-full", online ? "animate-pulse bg-pandan" : "bg-sambal")} />
            {online ? t.live : t.reconnecting}
          </span>
          {canExport && (
            <Button asChild size="sm" variant="outline" className="bg-white">
              <a href={`/api/orders/export${filter !== "open" && filter !== "all" ? `?status=${filter}` : ""}`}>
                <Download /> {t.exportCsv}
              </a>
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t.searchPlaceholder}
          aria-label={t.searchLabel}
          className="max-w-xs bg-white"
        />
        <NativeSelect value={day} onChange={(e) => setDay(e.target.value)} aria-label={t.dayLabel} className="w-auto bg-white">
          <option value="all">{t.last7Days}</option>
          {days.map((key, i) => (
            <option key={key} value={key}>
              {i === 0 ? t.today : i === 1 ? t.yesterday : dayLabel(key, t.locale)}
            </option>
          ))}
        </NativeSelect>
        {(query || day !== "all") && (
          <button type="button" onClick={() => { setQuery(""); setDay("all"); }} className="text-sm text-ink/60 underline hover:text-ink">
            {t.clear}
          </button>
        )}
      </div>

      {soundOn === false && (
        <button
          type="button"
          onClick={enableSound}
          className="w-full rounded-xl border-2 border-dashed border-kunyit bg-kunyit-soft px-4 py-3 text-left text-sm font-semibold"
          data-testid="enable-sound"
        >
          {t.enableSound}
        </button>
      )}

      {notice && (
        <p role="status" className="rounded-lg bg-kunyit-soft px-4 py-2.5 text-sm text-ink">
          {t.tr(notice)}
        </p>
      )}

      {filter === "open" ? (
        <div className="grid gap-6 lg:grid-cols-3" data-testid="orders-grid">
          {RAIL.map(({ status, empty }) => {
            const title = t.status[status];
            const column = found.filter((o) => o.status === status);
            return (
              <section key={status} aria-label={`${title} orders`}>
                <div className="mb-1 flex items-baseline justify-between px-1">
                  <h2 className={cn("display text-2xl", STATUS_STYLE[status])}>{title}</h2>
                  <span className="text-sm font-semibold text-ink/50 tabular-nums">{column.length}</span>
                </div>
                <div className="rail" aria-hidden />
                <div className="space-y-6 pt-5">
                  {column.map((order) => (
                    <OrderSlip
                      key={order.id}
                      order={order}
                      fresh={fresh.has(order.id)}
                      disabled={pending}
                      onStatus={(s) => setStatus(order, s)}
                      onMarkPaid={() => markPaid(order)}
                    />
                  ))}
                  {column.length === 0 && (
                    <p className="rounded-xl border-2 border-dashed border-ink/15 px-4 py-8 text-center text-sm text-ink/50">
                      {t[empty]}
                    </p>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3" data-testid="orders-grid">
          {history.map((order) => (
            <OrderSlip
              key={order.id}
              order={order}
              fresh={false}
              disabled={pending}
              onStatus={(s) => setStatus(order, s)}
              onMarkPaid={() => markPaid(order)}
            />
          ))}
          {history.length === 0 && <p className="text-ink/60">{t.emptyHistory}</p>}
        </div>
      )}
    </div>
  );
}

function Figure({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="border-white/10 px-6 py-5 sm:border-l sm:first:border-l-0">
      <dt className="text-sm text-white/60">{label}</dt>
      <dd className={cn("display mt-1 text-4xl tabular-nums", accent && "text-kunyit")}>{value}</dd>
    </div>
  );
}

const PAYMENT_STYLE: Record<PaymentStatus, string> = {
  unpaid: "bg-ink/10 text-ink/70",
  proof_sent: "bg-amber-100 text-amber-900",
  paid: "bg-emerald-100 text-emerald-800",
};

function OrderSlip({
  order,
  fresh,
  disabled,
  onStatus,
  onMarkPaid,
}: {
  order: Order;
  fresh: boolean;
  disabled: boolean;
  onStatus: (s: OrderStatus) => void;
  onMarkPaid: () => void;
}) {
  const t = useDash();
  const lang = useDashLang(); // item names in BM too
  const next = NEXT_STATUSES[order.status];
  const forward = next.filter((s) => s !== "cancelled");
  return (
    <article
      className={cn("slip px-5 pt-5 pb-4", fresh && "slip-in ring-4 ring-kunyit")}
      data-testid="order-card"
      data-order-number={order.orderNumber}
    >
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="display text-3xl leading-none">{formatOrderNumber(order.orderNumber)}</p>
          <p className="mt-1.5 text-xs text-ink/55">
            {formatMYDateTime(order.createdAt)}, {t.via} {CHANNEL_LABEL[order.channel]} ({LANG_LABEL[order.lang] ?? "EN"})
          </p>
        </div>
        <span className={cn("stamp text-sm", STATUS_STYLE[order.status])} data-testid="order-status">
          {t.status[order.status]}
        </span>
      </header>

      {order.scheduledFor && (
        <p className="mt-3 inline-block rounded-md bg-kunyit-soft px-2 py-1 text-sm font-bold" data-testid="preorder-badge">
          {t.preorderFor(formatMYTime(order.scheduledFor))}
        </p>
      )}

      <div className="mt-3 text-sm">
        <p className="text-base font-bold">{order.customerName}</p>
        <a href={`tel:${order.customerPhone}`} className="flex items-center gap-1.5 text-ink/65 hover:text-pandan">
          <Phone className="size-3.5" /> {order.customerPhone}
        </a>
        <p className="mt-1 flex items-start gap-1.5 text-ink/65">
          {order.fulfilment === "delivery" ? (
            <>
              <Bike className="mt-0.5 size-3.5 shrink-0" /> {t.deliverTo} {order.address}
            </>
          ) : (
            <>
              <ShoppingBag className="mt-0.5 size-3.5 shrink-0" /> {t.pickupReadyBy(formatMYTime(order.estimatedReadyAt))}
            </>
          )}
        </p>
      </div>

      <ul className="mt-3 space-y-1 border-t border-dashed border-ink/20 pt-3 text-sm">
        {order.lines.map((line, i) => (
          // The same item can appear twice with different options.
          <li key={`${i}:${line.itemId}`} className="flex justify-between gap-2">
            <span>
              <span className="font-bold">{line.qty}×</span> {lineLabel(line, lang)}
            </span>
            <span className="tabular-nums text-ink/60">{formatRM(line.qty * line.unitPriceCents)}</span>
          </li>
        ))}
        {order.rating != null && (
          <li className="flex justify-between text-ink/60" data-testid="order-rating">
            <span>{t.tr("Customer rating")}</span>
            <span aria-label={`${order.rating}/5`}>{"⭐".repeat(order.rating)}</span>
          </li>
        )}
        {(order.discountCents ?? 0) > 0 && (
          <li className="flex justify-between text-ink/60" data-testid="order-discount">
            <span>🏷 {order.promoCode}</span>
            <span className="tabular-nums">-{formatRM(order.discountCents!)}</span>
          </li>
        )}
        {order.deliveryFeeCents > 0 && (
          <li className="flex justify-between text-ink/60">
            <span>{t.delivery}</span>
            <span className="tabular-nums">{formatRM(order.deliveryFeeCents)}</span>
          </li>
        )}
      </ul>
      {order.note && (
        <p
          className="mt-3 flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-sm text-amber-950"
          data-testid="order-note"
        >
          <StickyNote className="mt-0.5 size-3.5 shrink-0" aria-label={t.note} />
          <span className="break-words">{order.note}</span>
        </p>
      )}
      <p className="mt-3 flex justify-between border-t border-dashed border-ink/20 pt-3">
        <span className="font-semibold">{t.total}</span>
        <span className="display text-xl tabular-nums">{formatRM(order.totalCents)}</span>
      </p>
      <a
        href={`/print/${order.id}`}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-block text-xs font-semibold text-ink/60 underline-offset-2 hover:underline print:hidden"
        data-testid="print-slip-link"
      >
        🖨 {t.tr("Print slip")}
      </a>
      {order.paymentStatus && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm" data-testid="order-payment">
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", PAYMENT_STYLE[order.paymentStatus])} data-testid="payment-status">
            {t.payment[order.paymentStatus]}
          </span>
          {order.paymentProofPath && (
            <a
              href={`/api/orders/${order.id}/receipt`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-pandan underline-offset-2 hover:underline"
            >
              {t.viewReceipt}
            </a>
          )}
          {order.paymentStatus !== "paid" && order.status !== "cancelled" && (
            <Button size="sm" variant="outline" disabled={disabled} className="ml-auto h-8" onClick={onMarkPaid}>
              {t.markPaid}
            </Button>
          )}
        </div>
      )}

      {next.length > 0 && (
        <div className="mt-4 flex gap-2">
          {forward.map((status) => (
            <Button key={status} size="sm" disabled={disabled} className="h-10 flex-1 text-sm" onClick={() => onStatus(status)}>
              {t.action[status]}
            </Button>
          ))}
          {next.includes("cancelled") && (
            <Button
              size="sm"
              variant="ghost"
              disabled={disabled}
              className="h-10 text-sambal hover:bg-sambal/10 hover:text-sambal"
              onClick={() => onStatus("cancelled")}
            >
              {t.action.cancelled}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}
