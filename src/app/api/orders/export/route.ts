import type { NextRequest } from "next/server";
import { ordersToCsv } from "@/core/csv";
import { ORDER_STATUSES, type OrderStatus } from "@/core/domain";
import { myDayKey } from "@/core/time";
import { currentTenant } from "@/server/auth";
import { getStore } from "@/server/store";

/** Downloads all orders (optionally one status) as CSV, ready for Excel / Google Sheets. */
export async function GET(request: NextRequest) {
  const tenant = await currentTenant();
  if (!tenant) return new Response("Unauthorized", { status: 401 });

  const status = request.nextUrl.searchParams.get("status");
  const orders = await getStore().listOrders(tenant.id, {
    status: ORDER_STATUSES.includes(status as OrderStatus) ? (status as OrderStatus) : undefined,
    limit: 10_000,
  });

  const filename = `orders-${tenant.slug}-${myDayKey(new Date())}.csv`;
  // BOM so Excel opens UTF-8 (BM names, emoji) correctly.
  return new Response("﻿" + ordersToCsv(orders), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
