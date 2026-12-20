import { notFound } from "next/navigation";
import { AutoPrint } from "@/components/dashboard/auto-print";
import { lineLabel } from "@/core/domain";
import { formatOrderNumber } from "@/core/engine/i18n";
import { formatRM } from "@/core/money";
import { formatMYTime } from "@/core/time";
import { requireTenant } from "@/server/auth";
import { getDashLang, getDashStrings } from "@/server/dash-lang";
import { getStore } from "@/server/store";

export const metadata = { title: "Kitchen slip", robots: { index: false } };

/**
 * Kitchen slip for a thermal printer: /print/<order id>?w=58 (default 80 mm).
 * Plain black text, no dashboard chrome; the print dialog opens by itself.
 */
export default async function PrintSlip({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ w?: string }> }) {
  const tenant = await requireTenant("orders");
  const order = await getStore().getOrder(tenant.id, (await params).id);
  if (!order) notFound();
  const [t, lang] = await Promise.all([getDashStrings(), getDashLang()]);
  const width = (await searchParams).w === "58" ? 58 : 80;

  return (
    <main className="slip" data-testid="print-slip">
      <style>{`
        @page { size: ${width}mm auto; margin: 0; }
        body { background: #fff; }
        .slip { width: ${width}mm; padding: 3mm; color: #000; font: ${width === 58 ? 11 : 13}px/1.35 ui-monospace, Menlo, Consolas, monospace; }
        .slip h1 { font-size: 1.9em; font-weight: 800; margin: 0; }
        .slip .row { display: flex; justify-content: space-between; gap: 2mm; }
        .slip hr { border: 0; border-top: 1px dashed #000; margin: 2mm 0; }
        .slip .big { font-size: 1.15em; font-weight: 700; }
        @media screen { body { background: #eee; } .slip { margin: 8mm auto; background: #fff; box-shadow: 0 1px 4px #0003; } }
      `}</style>
      <AutoPrint />
      <div className="row">
        <h1>{formatOrderNumber(order.orderNumber)}</h1>
        <span>{formatMYTime(order.createdAt)}</span>
      </div>
      <div>{tenant.settings.businessName}</div>
      <div className="big">
        {order.scheduledFor
          ? t.preorderFor(formatMYTime(order.scheduledFor))
          : order.fulfilment === "delivery"
            ? t.delivery
            : t.pickupReadyBy(formatMYTime(order.estimatedReadyAt))}
      </div>
      <hr />
      {order.lines.map((line, i) => (
        <div key={`${i}:${line.itemId}`} className="row big">
          <span>
            {line.qty}× {lineLabel(line, lang)}
          </span>
        </div>
      ))}
      {order.note && (
        <>
          <hr />
          <div className="big">
            {t.note}: {order.note}
          </div>
        </>
      )}
      <hr />
      <div>
        {order.customerName} · {order.customerPhone}
      </div>
      {order.fulfilment === "delivery" && order.address && (
        <div>
          {t.deliverTo}: {order.address}
        </div>
      )}
      <div className="row">
        <span>{order.promoCode ? `🏷 ${order.promoCode}` : ""}</span>
        <span className="big">{formatRM(order.totalCents)}</span>
      </div>
    </main>
  );
}
