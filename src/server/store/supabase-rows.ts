/* Row shapes as stored in Postgres (snake_case), and the mappers to and from domain types. */
import type { Billing, Plan, TenantStatus } from "@/core/plans";
import {
  tenantSettingsSchema,
  type Category,
  type Channel,
  type MenuItem,
  type MenuOption,
  type NewOrder,
  type OptionGroup,
  type Order,
  type OrderStatus,
  type PaymentStatus,
  type Tenant,
} from "@/core/domain";
import type { LoginLock, StaffUser } from "./types";
export type TenantRow = {
  id: string;
  slug: string;
  settings: unknown;
  dashboard_password_hash: string;
  telegram_bot_token: string | null;
  telegram_bot_username: string | null;
  telegram_webhook_secret: string;
  whatsapp_phone_number_id: string | null;
  whatsapp_access_token: string | null;
  plan: Plan;
  status: TenantStatus;
  trial_ends_at: string | null;
  billing_note: string;
  created_at: string;
};
export type CategoryRow = { id: string; tenant_id: string; name_en: string; name_ms: string; name_zh?: string | null; sort_order: number; hidden: boolean };
export type ItemRow = CategoryRow & { category_id: string; price_cents: number; sold_out: boolean; image_url?: string | null; stock?: number | null; description_en?: string | null; description_ms?: string | null };
export type OrderRow = {
  id: string;
  tenant_id: string;
  order_number: number;
  channel: Channel;
  chat_id: string;
  lang: Order["lang"];
  customer_name: string;
  customer_phone: string;
  fulfilment: Order["fulfilment"];
  address: string | null;
  lines: Order["lines"];
  note: string | null;
  scheduled_for: string | null;
  discount_cents: number | null;
  promo_code: string | null;
  rating?: number | null;
  payment_status: PaymentStatus | null;
  payment_proof_path: string | null;
  subtotal_cents: number;
  delivery_fee_cents: number;
  total_cents: number;
  status: OrderStatus;
  estimated_ready_at: string;
  created_at: string;
  updated_at: string;
};

export const toTenant = (r: TenantRow): Tenant => ({
  id: r.id,
  slug: r.slug,
  settings: tenantSettingsSchema.parse(r.settings),
  dashboardPasswordHash: r.dashboard_password_hash,
  telegramBotToken: r.telegram_bot_token,
  telegramBotUsername: r.telegram_bot_username,
  telegramWebhookSecret: r.telegram_webhook_secret,
  whatsappPhoneNumberId: r.whatsapp_phone_number_id,
  whatsappAccessToken: r.whatsapp_access_token,
  plan: r.plan,
  status: r.status,
  trialEndsAt: r.trial_ends_at,
  billingNote: r.billing_note,
  createdAt: r.created_at,
});

export const billingRow = (b: Billing) => ({
  plan: b.plan,
  status: b.status,
  trial_ends_at: b.trialEndsAt,
  billing_note: b.billingNote,
});

export const toCategory = (r: CategoryRow): Category => ({
  id: r.id,
  tenantId: r.tenant_id,
  nameEn: r.name_en,
  nameMs: r.name_ms,
  nameZh: r.name_zh ?? null,
  sortOrder: r.sort_order,
  hidden: r.hidden,
});

export const toItem = (r: ItemRow): MenuItem => ({
  ...toCategory(r),
  categoryId: r.category_id,
  priceCents: r.price_cents,
  soldOut: r.sold_out,
  imageUrl: r.image_url ?? null,
  stock: r.stock ?? null,
  descriptionEn: r.description_en ?? null,
  descriptionMs: r.description_ms ?? null,
});

export type StaffRow = { id: string; tenant_id: string; username: string; role: "staff"; password_hash: string; created_at: string };
export const toStaff = (r: StaffRow): StaffUser => ({
  id: r.id,
  tenantId: r.tenant_id,
  username: r.username,
  role: r.role,
  passwordHash: r.password_hash,
  createdAt: new Date(r.created_at).toISOString(),
});

export type OptionGroupRow = {
  id: string;
  tenant_id: string;
  item_id: string;
  name_en: string;
  name_ms: string;
  name_zh?: string | null;
  min_select: number;
  max_select: number;
  sort_order: number;
};
export type OptionRow = {
  id: string;
  tenant_id: string;
  group_id: string;
  name_en: string;
  name_ms: string;
  name_zh?: string | null;
  price_delta_cents: number;
  sold_out: boolean;
  sort_order: number;
};

export const toOptionGroup = (r: OptionGroupRow): OptionGroup => ({
  id: r.id,
  tenantId: r.tenant_id,
  itemId: r.item_id,
  nameEn: r.name_en,
  nameMs: r.name_ms,
  nameZh: r.name_zh ?? null,
  min: r.min_select,
  max: r.max_select,
  sortOrder: r.sort_order,
});

export const toOption = (r: OptionRow): MenuOption => ({
  id: r.id,
  tenantId: r.tenant_id,
  groupId: r.group_id,
  nameEn: r.name_en,
  nameMs: r.name_ms,
  nameZh: r.name_zh ?? null,
  priceDeltaCents: r.price_delta_cents,
  soldOut: r.sold_out,
  sortOrder: r.sort_order,
});

export const toOrder = (r: OrderRow): Order => ({
  id: r.id,
  tenantId: r.tenant_id,
  orderNumber: r.order_number,
  channel: r.channel,
  chatId: r.chat_id,
  lang: r.lang,
  customerName: r.customer_name,
  customerPhone: r.customer_phone,
  fulfilment: r.fulfilment,
  address: r.address,
  lines: r.lines,
  note: r.note,
  scheduledFor: r.scheduled_for ?? null,
  discountCents: r.discount_cents ?? 0,
  promoCode: r.promo_code ?? null,
  rating: r.rating ?? null,
  paymentStatus: r.payment_status,
  paymentProofPath: r.payment_proof_path,
  subtotalCents: r.subtotal_cents,
  deliveryFeeCents: r.delivery_fee_cents,
  totalCents: r.total_cents,
  status: r.status,
  estimatedReadyAt: r.estimated_ready_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const fromOrder = (o: NewOrder) => ({
  tenant_id: o.tenantId,
  channel: o.channel,
  chat_id: o.chatId,
  lang: o.lang,
  customer_name: o.customerName,
  customer_phone: o.customerPhone,
  fulfilment: o.fulfilment,
  address: o.address,
  lines: o.lines,
  note: o.note ?? null,
  scheduled_for: o.scheduledFor ?? null,
  discount_cents: o.discountCents ?? 0,
  promo_code: o.promoCode ?? null,
  payment_status: o.paymentStatus ?? "unpaid",
  subtotal_cents: o.subtotalCents,
  delivery_fee_cents: o.deliveryFeeCents,
  total_cents: o.totalCents,
  estimated_ready_at: o.estimatedReadyAt,
  ...(o.idempotencyKey ? { idempotency_key: o.idempotencyKey } : {}),
});

/** Throws on Supabase errors so callers can rely on data being present. */
export function must<R = unknown>(res: { data: unknown; error: { message: string } | null }, what: string): R {
  if (res.error) throw new Error(`Supabase ${what}: ${res.error.message}`);
  return res.data as R;
}

export type LoginAttemptRow = { key: string; failed_count: number; locked_until: string | null; updated_at: string };

export const toLoginLock = (r: LoginAttemptRow): LoginLock => ({
  failedCount: r.failed_count,
  lockedUntil: r.locked_until ? new Date(r.locked_until).toISOString() : null,
  updatedAt: new Date(r.updated_at).toISOString(),
});
