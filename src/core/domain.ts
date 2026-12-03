import { z } from "zod";

export const LANGUAGES = ["en", "ms"] as const;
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

export const tenantSettingsSchema = z.object({
  businessName: z.string().min(1).max(80),
  welcomeEn: z.string().max(500),
  welcomeMs: z.string().max(500),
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
  location: z.string().max(300),
  mapsUrl: z.string().max(500).optional().default(""),
  paymentMethods: z.string().max(300),
  languages: z.array(z.enum(LANGUAGES)).min(1),
  pickupMinutes: z.number().int().min(1).max(240),
  deliveryMinutes: z.number().int().min(1).max(240),
  deliveryEnabled: z.boolean(),
  deliveryFeeCents: z.number().int().min(0).max(100_00),
  /** Optional per-tenant Google Sheet for order sync (falls back to GOOGLE_SHEETS_SPREADSHEET_ID). */
  googleSheetId: z.string().max(200).optional().default(""),
});
export type TenantSettings = z.infer<typeof tenantSettingsSchema>;

export interface Tenant {
  id: string;
  slug: string;
  settings: TenantSettings;
  /** scrypt hash of the dashboard password. */
  dashboardPasswordHash: string;
  telegramBotToken: string | null;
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
  sortOrder: number;
  hidden: boolean;
}

export interface MenuItem {
  id: string;
  tenantId: string;
  categoryId: string;
  nameEn: string;
  nameMs: string;
  priceCents: number;
  soldOut: boolean;
  hidden: boolean;
  sortOrder: number;
}

export interface Menu {
  categories: Category[];
  items: MenuItem[];
}

export interface OrderLine {
  itemId: string;
  nameEn: string;
  nameMs: string;
  unitPriceCents: number;
  qty: number;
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
  subtotalCents: number;
  deliveryFeeCents: number;
  totalCents: number;
  status: OrderStatus;
  estimatedReadyAt: string;
  createdAt: string;
  updatedAt: string;
}

export type NewOrder = Omit<Order, "id" | "orderNumber" | "status" | "createdAt" | "updatedAt"> & {
  /** Placing again with the same key returns the existing order instead of a new one. */
  idempotencyKey?: string;
};

export const categoryInputSchema = z.object({
  id: z.string().optional(),
  nameEn: z.string().trim().min(1).max(60),
  nameMs: z.string().trim().min(1).max(60),
  sortOrder: z.coerce.number().int().min(0).max(999),
  hidden: z.boolean(),
});
export type CategoryInput = z.infer<typeof categoryInputSchema>;

export const menuItemInputSchema = z.object({
  id: z.string().optional(),
  categoryId: z.string().min(1),
  nameEn: z.string().trim().min(1).max(60),
  nameMs: z.string().trim().min(1).max(60),
  priceCents: z.coerce.number().int().min(0).max(100_000_00),
  soldOut: z.boolean(),
  hidden: z.boolean(),
  sortOrder: z.coerce.number().int().min(0).max(999),
});
export type MenuItemInput = z.infer<typeof menuItemInputSchema>;

/** Malaysian mobile / landline after stripping spaces and dashes, e.g. 012-345 6789, +6012..., 03-1234 5678. */
export const malaysianPhoneSchema = z
  .string()
  .transform((s) => s.replace(/[\s\-()]/g, ""))
  .pipe(z.string().regex(/^(\+?60|0)[1-9]\d{7,9}$/));

export function itemName(item: { nameEn: string; nameMs: string }, lang: Lang): string {
  return lang === "ms" ? item.nameMs : item.nameEn;
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/@/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
