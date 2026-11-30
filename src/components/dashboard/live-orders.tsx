"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bike, Download, Phone, ShoppingBag, Wifi, WifiOff } from "lucide-react";
import { updateOrderStatusAction } from "@/app/dashboard/actions";
import { ACTION_LABEL, STATUS_LABEL, STATUS_STYLE } from "@/components/dashboard/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NEXT_STATUSES, ORDER_STATUSES, type Order, type OrderStatus } from "@/core/domain";
import { formatOrderNumber } from "@/core/engine/i18n";
import { formatRM } from "@/core/money";
import { formatMYDateTime, formatMYTime } from "@/core/time";
import { cn } from "@/lib/utils";

export interface HeadlineStats {
  ordersToday: number;
  revenueTodayCents: number;
  openOrders: number;
}

interface Props {
  initialOrders: Order[];
  initialStats: HeadlineStats;
  tenantId: string;
  realtime: { url: string; anonKey: string } | null;
}

type Filter = "open" | "all" | OrderStatus;
const FILTERS: Filter[] = ["open", "all", ...ORDER_STATUSES];
const OPEN: OrderStatus[] = ["new", "preparing", "ready"];
const CHANNEL_LABEL = { telegram: "Telegram", whatsapp: "WhatsApp", web: "Web" } as const;

/** Short two-tone chime for new orders (no audio file needed). */
function chime() {
  try {
    const ctx = new AudioContext();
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

export function LiveOrders({ initialOrders, initialStats, tenantId, realtime }: Props) {
  const [orders, setOrders] = useState(initialOrders);
  const [stats, setStats] = useState(initialStats);
  const [filter, setFilter] = useState<Filter>("open");
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [online, setOnline] = useState(true);
  const [pending, startTransition] = useTransition();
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
  useEffect(() => {
    const timer = setInterval(refresh, realtime ? 15_000 : 2_500);
    return () => clearInterval(timer);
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
    if (status === "cancelled" && !window.confirm(`Cancel order ${formatOrderNumber(order.orderNumber)}?`)) return;
    startTransition(async () => {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? { ...o, status } : o))); // optimistic
      const result = await updateOrderStatusAction(order.id, status);
      setNotice(result.message ?? null);
      await refresh();
    });
  };

  const visible = orders.filter((o) =>
    filter === "all" ? true : filter === "open" ? OPEN.includes(o.status) : o.status === filter,
  );
  const count = (f: Filter) =>
    orders.filter((o) => (f === "all" ? true : f === "open" ? OPEN.includes(o.status) : o.status === f)).length;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Orders today" value={String(stats.ordersToday)} />
        <StatCard label="Revenue today" value={formatRM(stats.revenueTodayCents)} />
        <StatCard label="Open orders" value={String(stats.openOrders)} highlight={stats.openOrders > 0} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <Button
            key={f}
            size="sm"
            variant={filter === f ? "default" : "outline"}
            onClick={() => setFilter(f)}
            data-testid={`filter-${f}`}
          >
            {f === "open" ? "Open" : f === "all" ? "All" : STATUS_LABEL[f]}
            <span className="rounded bg-black/10 px-1.5 text-xs">{count(f)}</span>
          </Button>
        ))}
        <div className="ml-auto flex items-center gap-3">
          <span className="flex items-center gap-1 text-xs text-muted-foreground" title="Live updates">
            {online ? <Wifi className="size-3.5 text-emerald-600" /> : <WifiOff className="size-3.5 text-red-600" />}
            {online ? "Live" : "Reconnecting…"}
          </span>
          <Button asChild size="sm" variant="outline">
            <a href={`/api/orders/export${filter !== "open" && filter !== "all" ? `?status=${filter}` : ""}`}>
              <Download /> Export CSV
            </a>
          </Button>
        </div>
      </div>

      {notice && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{notice}</p>
      )}

      {visible.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            No orders here yet. New chat orders appear instantly.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="orders-grid">
          {visible.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              fresh={fresh.has(order.id)}
              disabled={pending}
              onStatus={(s) => setStatus(order, s)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <Card className={cn("py-4", highlight && "border-amber-300")}>
      <CardContent>
        <p className="text-sm text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-bold tabular-nums">{value}</p>
      </CardContent>
    </Card>
  );
}

function OrderCard({
  order,
  fresh,
  disabled,
  onStatus,
}: {
  order: Order;
  fresh: boolean;
  disabled: boolean;
  onStatus: (s: OrderStatus) => void;
}) {
  const next = NEXT_STATUSES[order.status];
  return (
    <Card
      className={cn("gap-3 transition-shadow", fresh && "animate-pulse ring-2 ring-amber-400")}
      data-testid="order-card"
      data-order-number={order.orderNumber}
    >
      <CardContent className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-lg font-bold">{formatOrderNumber(order.orderNumber)}</p>
            <p className="text-xs text-muted-foreground">
              {formatMYDateTime(order.createdAt)} · {CHANNEL_LABEL[order.channel]} · {order.lang.toUpperCase()}
            </p>
          </div>
          <Badge variant="outline" className={STATUS_STYLE[order.status]} data-testid="order-status">
            {STATUS_LABEL[order.status]}
          </Badge>
        </div>

        <div className="text-sm">
          <p className="font-medium">{order.customerName}</p>
          <a href={`tel:${order.customerPhone}`} className="flex items-center gap-1 text-muted-foreground hover:underline">
            <Phone className="size-3.5" /> {order.customerPhone}
          </a>
          <p className="mt-1 flex items-start gap-1 text-muted-foreground">
            {order.fulfilment === "delivery" ? (
              <>
                <Bike className="mt-0.5 size-3.5 shrink-0" /> Delivery · {order.address}
              </>
            ) : (
              <>
                <ShoppingBag className="mt-0.5 size-3.5 shrink-0" /> Pickup
              </>
            )}
          </p>
        </div>

        <ul className="space-y-0.5 border-y py-2 text-sm">
          {order.lines.map((line) => (
            <li key={line.itemId} className="flex justify-between gap-2">
              <span>
                {line.qty}× {line.nameEn}
              </span>
              <span className="tabular-nums text-muted-foreground">{formatRM(line.qty * line.unitPriceCents)}</span>
            </li>
          ))}
          {order.deliveryFeeCents > 0 && (
            <li className="flex justify-between text-muted-foreground">
              <span>Delivery fee</span>
              <span className="tabular-nums">{formatRM(order.deliveryFeeCents)}</span>
            </li>
          )}
        </ul>

        <div className="flex items-center justify-between">
          <span className="text-sm text-muted-foreground">Ready by {formatMYTime(order.estimatedReadyAt)}</span>
          <span className="font-bold tabular-nums">{formatRM(order.totalCents)}</span>
        </div>

        {next.length > 0 && (
          <div className="flex gap-2">
            {next.map((status) => (
              <Button
                key={status}
                size="sm"
                disabled={disabled}
                variant={status === "cancelled" ? "outline" : "default"}
                className={cn(status === "cancelled" ? "text-destructive" : "flex-1")}
                onClick={() => onStatus(status)}
              >
                {ACTION_LABEL[status]}
              </Button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
