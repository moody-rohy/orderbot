import { describe, expect, it } from "vitest";
import type { Order } from "./domain";
import {
  internationalPhone,
  ownerOrderAlert,
  ownerStatusButtons,
  ownerStatusPayload,
  parseOwnerCommand,
  parseOwnerPayload,
} from "./owner";

const order: Order = {
  id: "0b5c8a5e-8d3e-4a52-9f0e-5a1f2c3d4e5f",
  tenantId: "t",
  orderNumber: 1061,
  channel: "whatsapp",
  chatId: "60123456789",
  lang: "ms",
  customerName: "Ali",
  customerPhone: "0123456789",
  fulfilment: "delivery",
  address: "Block C, Arena Green, Bukit Jalil",
  lines: [
    { itemId: "a", nameEn: "Teh Tarik", nameMs: "Teh Tarik", unitPriceCents: 250, qty: 2 },
    { itemId: "b", nameEn: "Roti Canai", nameMs: "Roti Canai", unitPriceCents: 150, qty: 1 },
  ],
  subtotalCents: 650,
  deliveryFeeCents: 400,
  totalCents: 1050,
  status: "new",
  estimatedReadyAt: "2026-12-05T04:35:00Z",
  createdAt: "2026-12-05T04:00:00Z",
  updatedAt: "2026-12-05T04:00:00Z",
};

describe("owner alerts", () => {
  it("shows the chosen time on a pre-order instead of the estimate", () => {
    const text = ownerOrderAlert({ ...order, scheduledFor: "2026-12-01T05:00:00Z" }).text;
    expect(text).toContain("⏰ *Pre-order for 1:00 pm*");
    expect(text).not.toContain("Ready by");
  });

  it("summarises a delivery order with a tappable +60 phone number", () => {
    const alert = ownerOrderAlert(order);
    expect(alert.text).toBe(
      [
        "🔔 *New order #1061*",
        "2× Teh Tarik · RM 5.00",
        "1× Roti Canai · RM 1.50",
        "Delivery fee · RM 4.00",
        "*Total: RM 10.50*",
        "",
        "🛵 Delivery to: Block C, Arena Green, Bukit Jalil",
        "⏱ Ready by 12:35 pm",
        "👤 Ali · +60123456789",
        "via WhatsApp",
      ].join("\n"),
    );
  });

  it("lists each line's options", () => {
    const withOptions: Order = {
      ...order,
      lines: [
        {
          ...order.lines[0],
          unitPriceCents: 300,
          options: [
            { nameEn: "Ice", nameMs: "Ais", priceDeltaCents: 50 },
            { nameEn: "Less sweet", nameMs: "Kurang manis", priceDeltaCents: 0 },
          ],
        },
      ],
    };
    expect(ownerOrderAlert(withOptions).text).toContain("2× Teh Tarik (Ice, Less sweet) · RM 6.00");
  });

  it("shows the customer's note after the total", () => {
    const text = ownerOrderAlert({ ...order, note: "Kurang pedas, sambal asing" }).text;
    expect(text).toContain("*Total: RM 10.50*\n\n📝 Note: Kurang pedas, sambal asing\n\n🛵");
    expect(ownerOrderAlert(order).text).not.toContain("Note");
  });

  it("says pickup without an address", () => {
    const text = ownerOrderAlert({ ...order, fulfilment: "pickup", address: null, deliveryFeeCents: 0, totalCents: 650 }).text;
    expect(text).toContain("🏃 Pickup");
    expect(text).not.toContain("Delivery");
  });

  it("offers only the valid next statuses, with payloads under Telegram's 64 bytes", () => {
    const labels = (o: Order) => ownerStatusButtons(o).flat().map((b) => b.label);
    expect(labels(order)).toEqual(["👨‍🍳 Preparing", "❌ Cancel"]);
    expect(labels({ ...order, status: "ready" })).toEqual(["🏁 Completed", "❌ Cancel"]);
    expect(ownerStatusButtons({ ...order, status: "completed" })).toEqual([]);
    for (const b of ownerStatusButtons(order).flat()) {
      expect(new TextEncoder().encode(b.payload).length).toBeLessThanOrEqual(64);
      expect(parseOwnerPayload(b.payload)?.orderId).toBe(order.id);
    }
  });

  it("parses owner payloads strictly", () => {
    expect(parseOwnerPayload(ownerStatusPayload("ready", order.id))).toEqual({ status: "ready", orderId: order.id });
    expect(parseOwnerPayload("own:z:abc")).toBeNull();
    expect(parseOwnerPayload("add:abc")).toBeNull();
    expect(parseOwnerPayload("own:p:a b")).toBeNull();
  });

  it("parses /owner commands", () => {
    expect(parseOwnerCommand("/owner abc234")).toEqual({ kind: "link", code: "ABC234" });
    expect(parseOwnerCommand("/owner@MamakBot ABC234")).toEqual({ kind: "link", code: "ABC234" });
    expect(parseOwnerCommand("/owner OFF")).toEqual({ kind: "off" });
    expect(parseOwnerCommand("/owner")).toEqual({ kind: "help" });
    expect(parseOwnerCommand("/owners")).toBeNull();
    expect(parseOwnerCommand("owner abc")).toBeNull();
    expect(parseOwnerCommand("/owner a b")).toBeNull();
  });

  it("formats Malaysian phone numbers internationally", () => {
    expect(internationalPhone("0123456789")).toBe("+60123456789");
    expect(internationalPhone("60123456789")).toBe("+60123456789");
    expect(internationalPhone("+60123456789")).toBe("+60123456789");
  });
});
