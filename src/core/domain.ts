import { z } from "zod";
import type { Billing } from "./plans";

export const LANGUAGES = ["en", "ms", "zh"] as const;
export type Lang = (typeof LANGUAGES)[number];

export const ORDER_STATUSES = ["new", "preparing", "ready", "completed", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Statuses an owner can move an order to from a given status. */
export const NEXT_STATUSES: Record<OrderStatus, OrderStatus[]> = {
  new: ["preparing", "cancelled"],
  preparing: ["ready", "cancelled"],
  ready: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export const CHANNELS = ["telegram", "whatsapp", "web"] as const;
export type Channel = (typeof CHANNELS)[number];

export type Fulfilment = "pickup" | "delivery";

/** "HH:MM", 24-hour clock, Malaysia time. */
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM, e.g. 08:00");

/**
 * One opening period. `close` earlier than `open` runs past midnight (mamak 18:00–02:00);
 * `close` equal to `open` means 24 hours from `open`.
 */
export const openingSlotSchema = z.object({ open: clockTime, close: clockTime });
export type OpeningSlot = z.infer<typeof openingSlotSchema>;

export const closedDateSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD"),
  reason: z.string().max(100).optional().default(""),
});
export type ClosedDate = z.infer<typeof closedDateSchema>;

/** A discount code the customer types at the order summary. value: percent (1–90) or sen. */
export const promoCodeSchema = z.object({
  code: z.string().regex(/^[A-Z0-9]{3,20}$/),
  kind: z.enum(["percent", "amount"]),
  value: z.number().int().min(1).max(1000_00),
  minSubtotalCents: z.number().int().min(0).max(100_000_00),
});
export type PromoCode = z.infer<typeof promoCodeSchema>;

/** A delivery area the customer picks, with its own fee (sen). */
export const deliveryZoneSchema = z.object({ name: z.string().min(2).max(40), feeCents: z.number().int().min(0).max(100_00) });
export type DeliveryZone = z.infer<typeof deliveryZoneSchema>;

export const tenantSettingsSchema = z.object({
  businessName: z.string().min(1).max(80),
  welcomeEn: z.string().max(500),
  welcomeMs: z.string().max(500),
  /** Chinese welcome; empty = the English one. */
  welcomeZh: z.string().max(500).optional().default(""),
  /** Free-text extra note shown under the generated hours (e.g. "Including public holidays"). */
  openingHours: z.string().max(300),
  /**
   * Index 0 = Sunday … 6 = Saturday (like Date#getDay), up to 4 periods per day; an empty
   * day is closed. null = open 24/7, the default so tenants created before hours existed keep working.
   */
  weeklyHours: z.array(z.array(openingSlotSchema).max(4)).length(7).nullable().optional().default(null),
  /** Whole days closed (Hari Raya, renovation), in Malaysia time. */
  closedDates: z.array(closedDateSchema).max(60).optional().default([]),
  /** Busy-hour switch: the bot keeps showing the menu but takes no orders. */
  ordersPaused: z.boolean().optional().default(false),
  pausedMessageEn: z.string().max(300).optional().default(""),
  pausedMessageMs: z.string().max(300).optional().default(""),
  pausedMessageZh: z.string().max(300).optional().default(""),
  location: z.string().max(300),
  mapsUrl: z.string().max(500).optional().default(""),
  paymentMethods: z.string().max(300),
  /** Shop's DuitNow QR image (public URL). Shown after confirm when requirePaymentProof is on. */
  duitnowQrImageUrl: z.string().max(500).optional().default(""),
  /** After confirming, ask the customer to pay by QR and send a screenshot. Needs a QR image. */
  requirePaymentProof: z.boolean().optional().default(false),
  languages: z.array(z.enum(LANGUAGES)).min(1),
  pickupMinutes: z.number().int().min(1).max(240),
  deliveryMinutes: z.number().int().min(1).max(240),
  deliveryEnabled: z.boolean(),
  deliveryFeeCents: z.number().int().min(0).max(100_00),
  /** Smallest subtotal (before delivery) that can be checked out. 0 = no minimum. */
  minOrderCents: z.number().int().min(0).max(100_000_00).optional().default(0),
  /** Delivery is free when the subtotal reaches this. 0 = never free. */
  freeDeliveryAboveCents: z.number().int().min(0).max(100_000_00).optional().default(0),
  /** Customers may cancel a still-"new" order for this many minutes after placing it. 0 = never. */
  cancelWindowMinutes: z.number().int().min(0).max(60).optional().default(5),
  /** Added to the ready time for each order already New or Preparing. 0 = fixed estimate. */
  queueMinutesPerOrder: z.number().int().min(0).max(30).optional().default(2),
  /** New orders wait while this many are New or Preparing (busy hour). 0 = no limit. */
  busyLimit: z.number().int().min(0).max(200).optional().default(0),
  /** Nightly summary of the day's orders to the linked owner Telegram chats. */
  dailySummary: z.boolean().optional().default(true),
  /** Customers may pick a pickup/delivery time later today instead of "as soon as possible". */
  preOrders: z.boolean().optional().default(false),
  /** Discount codes customers can type at the order summary. */
  promoCodes: z.array(promoCodeSchema).max(20).optional().default([]),
  /** Delivery areas with their own fee. Empty = one flat fee, any address. Set = only these areas. */
  deliveryZones: z.array(deliveryZoneSchema).max(20).optional().default([]),
  /** Loyalty stamps: every `every`-th portion of one item is free, counted per phone number. null = off. */
  loyalty: z.object({ itemId: z.string().min(1), every: z.number().int().min(2).max(50) }).nullable().optional().default(null),
  /** Shop's phone, offered after two messages the bot didn't understand. As typed, e.g. 03-1234 5678. */
  shopPhone: z.string().trim().max(30).regex(/^[0-9+() -]*$/, "Shop phone: digits, spaces, +, - and brackets only").optional().default(""),
  /** Customer-facing WhatsApp number, digits with country code (60123456789), for the poster's wa.me link. */
  whatsappNumber: z.string().regex(/^([0-9]{10,15})?$/, "WhatsApp number: digits only, with country code (e.g. 60123456789)").optional().default(""),
  /** Shop's own privacy notice page, linked from the bot's PDPA notice. Optional. */
  privacyUrl: z.string().max(500).regex(/^(https?:\/\/\S+)?$/, "Privacy link must start with https://").optional().default(""),
  /** Orders older than this lose the customer's name, phone, address and note (totals kept). */
  retentionDays: z.number().int().min(30).max(3650).optional().default(365),
  /** Optional per-tenant Google Sheet for order sync (falls back to GOOGLE_SHEETS_SPREADSHEET_ID). */
  googleSheetId: z.string().max(200).optional().default(""),
});
export type TenantSettings = z.infer<typeof tenantSettingsSchema>;

export interface Tenant extends Billing {
  id: string;
  slug: string;
  settings: TenantSettings;
  /** scrypt hash of the dashboard password. */
  dashboardPasswordHash: string;
  telegramBotToken: string | null;
  /** The bot's @username from getMe (for the poster's t.me link). Missing until first fetched. */
  telegramBotUsername?: string | null;
  telegramWebhookSecret: string;
  whatsappPhoneNumberId: string | null;
  whatsappAccessToken: string | null;
  createdAt: string;
}

export interface Category {
  id: string;
  tenantId: string;
  nameEn: string;
  nameMs: string;
  nameZh?: string | null;
  sortOrder: number;
  hidden: boolean;
}

export interface MenuItem {
  id: string;
  tenantId: string;
  categoryId: string;
  nameEn: string;
  nameMs: string;
  nameZh?: string | null;
  priceCents: number;
  soldOut: boolean;
  hidden: boolean;
  sortOrder: number;
  /** Portions left; goes down with each order and the item sells out at 0. null/missing = not counted. */
  stock?: number | null;
  /** One short line about the item ("rice, sambal, egg, anchovies"). BM falls back to English, 中文 uses English. */
  descriptionEn?: string | null;
  descriptionMs?: string | null;
  /** Public photo link (https, or a /path in local mode). Missing/null = no photo. */
  imageUrl?: string | null;
}

/** https links, or site-relative "/path" (not "//host"), which only work in the simulator. */
export function isSafeImageLink(url: string): boolean {
  return url.toLowerCase().startsWith("https://") || (url.startsWith("/") && !url.startsWith("//"));
}

/**
 * A question asked after adding an item ("Hot or Ice?"). min 1 = required; max 1 = pick one.
 * Belongs to one menu item.
 */
export interface OptionGroup {
  id: string;
  tenantId: string;
  itemId: string;
  nameEn: string;
  nameMs: string;
  nameZh?: string | null;
  min: number;
  max: number;
  sortOrder: number;
}

export interface MenuOption {
  id: string;
  tenantId: string;
  groupId: string;
  nameEn: string;
  nameMs: string;
  nameZh?: string | null;
  /** Added to the item's price; may be 0. */
  priceDeltaCents: number;
  soldOut: boolean;
  sortOrder: number;
}

export interface Menu {
  categories: Category[];
  items: MenuItem[];
  optionGroups: OptionGroup[];
  options: MenuOption[];
}

/** Option snapshot on an order line, so later menu edits don't rewrite history. */
export interface OrderLineOption {
  nameEn: string;
  nameMs: string;
  nameZh?: string | null;
  priceDeltaCents: number;
}

export interface OrderLine {
  itemId: string;
  nameEn: string;
  nameMs: string;
  nameZh?: string | null;
  /** Base price plus the chosen options' deltas. */
  unitPriceCents: number;
  qty: number;
  /** Missing on orders placed before options existed. */
  options?: OrderLineOption[];
}

/** "Teh Tarik (Ice, Kurang manis)" — used by the chat, dashboard, alerts, CSV and Sheets. */
export function lineLabel(
  line: Named & { options?: Named[] },
  lang: Lang,
): string {
  const name = itemName(line, lang);
  return line.options?.length ? `${name} (${line.options.map((o) => itemName(o, lang)).join(", ")})` : name;
}

export const PAYMENT_STATUSES = ["unpaid", "proof_sent", "paid"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** True when the shop asks for QR payment proof (and has a QR to show). */
export function paymentProofEnabled(settings: TenantSettings): boolean {
  return settings.requirePaymentProof && settings.duitnowQrImageUrl.trim() !== "";
}

export interface Order {
  id: string;
  tenantId: string;
  orderNumber: number;
  channel: Channel;
  chatId: string;
  lang: Lang;
  customerName: string;
  customerPhone: string;
  fulfilment: Fulfilment;
  address: string | null;
  lines: OrderLine[];
  /** Customer's note for the kitchen (≤ 200 chars). Missing on orders placed before notes existed. */
  note?: string | null;
  /** null/missing = placed before payment tracking existed. */
  paymentStatus?: PaymentStatus | null;
  /** Key of the transfer screenshot in the private bucket. Harmless alone: reading it needs a signed URL. */
  paymentProofPath?: string | null;
  subtotalCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  status: OrderStatus;
  estimatedReadyAt: string;
  /** Pre-order: the time the customer asked for. null/missing = as soon as possible. */
  scheduledFor?: string | null;
  /** Promo discount taken off the subtotal, and the code used. Missing on older orders = none. */
  discountCents?: number;
  promoCode?: string | null;
  /** The customer's 1–5 star tap after completion; null/missing = not rated. */
  rating?: number | null;
  createdAt: string;
  updatedAt: string;
}

export type NewOrder = Omit<Order, "id" | "orderNumber" | "status" | "createdAt" | "updatedAt"> & {
  /** Placing again with the same key returns the existing order instead of a new one. */
  idempotencyKey?: string;
};

/** Optional Chinese name in the menu forms: trimmed, "" = none. */
const nameZhInput = z
  .string()
  .trim()
  .max(60)
  .transform((s) => s || null)
  .nullable()
  .optional();

export const categoryInputSchema = z.object({
  id: z.string().optional(),
  nameEn: z.string().trim().min(1).max(60),
  nameMs: z.string().trim().min(1).max(60),
  nameZh: nameZhInput,
  sortOrder: z.coerce.number().int().min(0).max(999),
  hidden: z.boolean(),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

export const menuItemInputSchema = z.object({
  id: z.string().optional(),
  categoryId: z.string().min(1),
  nameEn: z.string().trim().min(1).max(60),
  nameMs: z.string().trim().min(1).max(60),
  nameZh: nameZhInput,
  priceCents: z.coerce.number().int().min(0).max(100_000_00),
  soldOut: z.boolean(),
  hidden: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(999),
  descriptionEn: z.string().trim().max(200).transform((d) => d || null).nullable().optional(),
  descriptionMs: z.string().trim().max(200).transform((d) => d || null).nullable().optional(),
  /** undefined = keep the current count; null = not counted. */
  stock: z.number().int().min(0).max(9999).nullable().optional(),
  /** undefined = keep the current photo; "" or null = remove it. */
  imageUrl: z
    .string()
    .trim()
    .max(500)
    .refine((u) => u === "" || isSafeImageLink(u), "The photo link must start with https://")
    .transform((u) => u || null)
    .nullable()
    .optional(),
});
export type MenuItemInput = z.infer<typeof menuItemInputSchema>;

export const optionGroupInputSchema = z
  .object({
    id: z.string().optional(),
    itemId: z.string().min(1),
    nameEn: z.string().trim().min(1).max(40),
    nameMs: z.string().trim().min(1).max(40),
  nameZh: nameZhInput,
    min: z.coerce.number().int().min(0).max(10),
    max: z.coerce.number().int().min(1).max(10),
    sortOrder: z.coerce.number().int().min(0).max(999),
  })
  .refine((g) => g.min <= g.max, { message: "Required count can't be more than the maximum", path: ["min"] });
export type OptionGroupInput = z.infer<typeof optionGroupInputSchema>;

export const optionInputSchema = z.object({
  id: z.string().optional(),
  groupId: z.string().min(1),
  nameEn: z.string().trim().min(1).max(40),
  nameMs: z.string().trim().min(1).max(40),
  nameZh: nameZhInput,
  priceDeltaCents: z.coerce.number().int().min(0).max(100_00),
  soldOut: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(999),
});
export type OptionInput = z.infer<typeof optionInputSchema>;

/** Malaysian mobile / landline after stripping spaces and dashes, e.g. 012-345 6789, +6012..., 03-1234 5678. */
export const malaysianPhoneSchema = z
  .string()
  .transform((s) => s.replace(/[\s\-()]/g, ""))
  .pipe(z.string().regex(/^(\+?60|0)[1-9]\d{7,9}$/));

/** Name in the customer's language. Chinese is optional per item and falls back to English. */
/** The item's description in the customer's language, or null. */
export function itemDescription(item: Pick<MenuItem, "descriptionEn" | "descriptionMs">, lang: Lang): string | null {
  return (lang === "ms" ? item.descriptionMs || item.descriptionEn : item.descriptionEn) || null;
}

export function itemName(item: Named, lang: Lang): string {
  if (lang === "ms") return item.nameMs;
  if (lang === "zh") return item.nameZh || item.nameEn;
  return item.nameEn;
}

/** Anything with names: categories, items, options and their order snapshots. */
export interface Named {
  nameEn: string;
  nameMs: string;
  /** Optional Chinese name; missing or empty = English. */
  nameZh?: string | null;
}


export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/@/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
