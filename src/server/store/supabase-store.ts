import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { LEGACY_BILLING, type Billing, type Plan, type TenantStatus } from "@/core/plans";
import {
  tenantSettingsSchema,
  type Category,
  type Channel,
  type Menu,
  type MenuItem,
  type MenuOption,
  type NewOrder,
  type OptionGroup,
  type OptionGroupInput,
  type OptionInput,
  type Order,
  type OrderStatus,
  type PaymentStatus,
  type Tenant,
} from "@/core/domain";
import type { ConversationState, OutboundMessage } from "@/core/engine/types";
import { LOGIN_POLICY } from "../login-policy";
import type {
  AdminAlert,
  AuditEntry,
  ConversationWrite,
  LoginLock,
  NewAdminAlert,
  NewAuditEntry,
  StaffUser,
  NewTenant,
  OrderQuery,
  OwnerChat,
  Store,
  StoredConversation,
  TenantPatch,
} from "./types";

/* Row shapes as stored in Postgres (snake_case). */
type TenantRow = {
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
type CategoryRow = { id: string; tenant_id: string; name_en: string; name_ms: string; name_zh?: string | null; sort_order: number; hidden: boolean };
type ItemRow = CategoryRow & { category_id: string; price_cents: number; sold_out: boolean; image_url?: string | null };
type OrderRow = {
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

const toTenant = (r: TenantRow): Tenant => ({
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

const billingRow = (b: Billing) => ({
  plan: b.plan,
  status: b.status,
  trial_ends_at: b.trialEndsAt,
  billing_note: b.billingNote,
});

const toCategory = (r: CategoryRow): Category => ({
  id: r.id,
  tenantId: r.tenant_id,
  nameEn: r.name_en,
  nameMs: r.name_ms,
  nameZh: r.name_zh ?? null,
  sortOrder: r.sort_order,
  hidden: r.hidden,
});

const toItem = (r: ItemRow): MenuItem => ({
  ...toCategory(r),
  categoryId: r.category_id,
  priceCents: r.price_cents,
  soldOut: r.sold_out,
  imageUrl: r.image_url ?? null,
});

type StaffRow = { id: string; tenant_id: string; username: string; role: "staff"; password_hash: string; created_at: string };
const toStaff = (r: StaffRow): StaffUser => ({
  id: r.id,
  tenantId: r.tenant_id,
  username: r.username,
  role: r.role,
  passwordHash: r.password_hash,
  createdAt: new Date(r.created_at).toISOString(),
});

type OptionGroupRow = {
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
type OptionRow = {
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

const toOptionGroup = (r: OptionGroupRow): OptionGroup => ({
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

const toOption = (r: OptionRow): MenuOption => ({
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

const toOrder = (r: OrderRow): Order => ({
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

const fromOrder = (o: NewOrder) => ({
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
  payment_status: o.paymentStatus ?? "unpaid",
  subtotal_cents: o.subtotalCents,
  delivery_fee_cents: o.deliveryFeeCents,
  total_cents: o.totalCents,
  estimated_ready_at: o.estimatedReadyAt,
  ...(o.idempotencyKey ? { idempotency_key: o.idempotencyKey } : {}),
});

/** Throws on Supabase errors so callers can rely on data being present. */
function must<R = unknown>(res: { data: unknown; error: { message: string } | null }, what: string): R {
  if (res.error) throw new Error(`Supabase ${what}: ${res.error.message}`);
  return res.data as R;
}

export class SupabaseStore implements Store {
  readonly kind = "supabase" as const;
  private db: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.db = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  async listTenants() {
    return must<TenantRow[]>(await this.db.from("tenants").select("*").order("created_at"), "listTenants").map(toTenant);
  }

  async getTenant(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const row = must(await this.db.from("tenants").select("*").eq("id", id).maybeSingle(), "getTenant");
    return row ? toTenant(row as TenantRow) : null;
  }

  async getTenantBySlug(slug: string) {
    const row = must(await this.db.from("tenants").select("*").eq("slug", slug).maybeSingle(), "getTenantBySlug");
    return row ? toTenant(row as TenantRow) : null;
  }

  async createTenant(input: NewTenant) {
    const row = must(
      await this.db
        .from("tenants")
        .insert({
          ...(input.id ? { id: input.id } : {}),
          slug: input.slug,
          settings: input.settings,
          dashboard_password_hash: input.dashboardPasswordHash,
          telegram_bot_token: input.telegramBotToken ?? null,
          telegram_webhook_secret: input.telegramWebhookSecret,
          whatsapp_phone_number_id: input.whatsappPhoneNumberId ?? null,
          whatsapp_access_token: input.whatsappAccessToken ?? null,
          ...billingRow(input.billing ?? LEGACY_BILLING),
        })
        .select("*")
        .single(),
      "createTenant",
    );
    return toTenant(row as TenantRow);
  }

  async updateTenant(id: string, patch: TenantPatch) {
    const update: Record<string, unknown> = {};
    if (patch.settings) update.settings = patch.settings;
    if (patch.telegramBotToken !== undefined) {
      update.telegram_bot_token = patch.telegramBotToken;
      // A new token may be a different bot: forget the old @username.
      update.telegram_bot_username = null;
    }
    if (patch.telegramBotUsername !== undefined) update.telegram_bot_username = patch.telegramBotUsername;
    if (patch.whatsappPhoneNumberId !== undefined) update.whatsapp_phone_number_id = patch.whatsappPhoneNumberId;
    if (patch.whatsappAccessToken !== undefined) update.whatsapp_access_token = patch.whatsappAccessToken;
    if (patch.dashboardPasswordHash) update.dashboard_password_hash = patch.dashboardPasswordHash;
    if (patch.plan) update.plan = patch.plan;
    if (patch.status) update.status = patch.status;
    if (patch.trialEndsAt !== undefined) update.trial_ends_at = patch.trialEndsAt;
    if (patch.billingNote !== undefined) update.billing_note = patch.billingNote;
    const row = must(await this.db.from("tenants").update(update).eq("id", id).select("*").single(), "updateTenant");
    return toTenant(row as TenantRow);
  }

  async getMenu(tenantId: string): Promise<Menu> {
    const [cats, items, groups, options] = await Promise.all([
      this.db.from("categories").select("*").eq("tenant_id", tenantId).order("sort_order"),
      this.db.from("menu_items").select("*").eq("tenant_id", tenantId).order("sort_order"),
      this.db.from("option_groups").select("*").eq("tenant_id", tenantId).order("sort_order"),
      this.db.from("options").select("*").eq("tenant_id", tenantId).order("sort_order"),
    ]);
    return {
      categories: must<CategoryRow[]>(cats, "categories").map(toCategory),
      items: must<ItemRow[]>(items, "menu_items").map(toItem),
      optionGroups: must<OptionGroupRow[]>(groups, "option_groups").map(toOptionGroup),
      options: must<OptionRow[]>(options, "options").map(toOption),
    };
  }

  async saveOptionGroup(tenantId: string, input: OptionGroupInput) {
    // Guard against attaching a group to another tenant's item.
    const item = must(
      await this.db.from("menu_items").select("id").eq("id", input.itemId).eq("tenant_id", tenantId).maybeSingle(),
      "item check",
    );
    if (!item) throw new Error("Item not found");
    await this.assertNotOtherTenants("option_groups", input.id, tenantId);
    const row = must(
      await this.db
        .from("option_groups")
        .upsert({
          ...(input.id ? { id: input.id } : {}),
          tenant_id: tenantId,
          item_id: input.itemId,
          name_en: input.nameEn,
          name_ms: input.nameMs,
          ...(input.nameZh !== undefined ? { name_zh: input.nameZh } : {}),
          min_select: input.min,
          max_select: input.max,
          sort_order: input.sortOrder,
        })
        .select("*")
        .single(),
      "saveOptionGroup",
    );
    return toOptionGroup(row as OptionGroupRow);
  }

  async deleteOptionGroup(tenantId: string, groupId: string) {
    must(await this.db.from("option_groups").delete().eq("id", groupId).eq("tenant_id", tenantId), "deleteOptionGroup");
  }

  async saveOption(tenantId: string, input: OptionInput) {
    const group = must(
      await this.db.from("option_groups").select("id").eq("id", input.groupId).eq("tenant_id", tenantId).maybeSingle(),
      "option group check",
    );
    if (!group) throw new Error("Option group not found");
    await this.assertNotOtherTenants("options", input.id, tenantId);
    const row = must(
      await this.db
        .from("options")
        .upsert({
          ...(input.id ? { id: input.id } : {}),
          tenant_id: tenantId,
          group_id: input.groupId,
          name_en: input.nameEn,
          name_ms: input.nameMs,
          ...(input.nameZh !== undefined ? { name_zh: input.nameZh } : {}),
          price_delta_cents: input.priceDeltaCents,
          sold_out: input.soldOut,
          sort_order: input.sortOrder,
        })
        .select("*")
        .single(),
      "saveOption",
    );
    return toOption(row as OptionRow);
  }

  /** An upsert by id must not take over a row that belongs to another tenant. */
  private async assertNotOtherTenants(table: "option_groups" | "options" | "categories" | "menu_items", id: string | undefined, tenantId: string) {
    if (!id) return;
    const existing = must(await this.db.from(table).select("tenant_id").eq("id", id).maybeSingle(), `${table} owner check`) as
      | { tenant_id: string }
      | null;
    if (existing && existing.tenant_id !== tenantId) throw new Error("Not found");
  }

  async deleteOption(tenantId: string, optionId: string) {
    must(await this.db.from("options").delete().eq("id", optionId).eq("tenant_id", tenantId), "deleteOption");
  }

  async saveCategory(tenantId: string, input: Parameters<Store["saveCategory"]>[1]) {
    await this.assertNotOtherTenants("categories", input.id, tenantId);
    const row = must(
      await this.db
        .from("categories")
        .upsert({
          ...(input.id ? { id: input.id } : {}),
          tenant_id: tenantId,
          name_en: input.nameEn,
          name_ms: input.nameMs,
          ...(input.nameZh !== undefined ? { name_zh: input.nameZh } : {}),
          sort_order: input.sortOrder,
          hidden: input.hidden,
        })
        .select("*")
        .single(),
      "saveCategory",
    );
    return toCategory(row as CategoryRow);
  }

  async saveMenuItem(tenantId: string, input: Parameters<Store["saveMenuItem"]>[1]) {
    // Guard against moving an item into another tenant's category.
    const cat = must(
      await this.db.from("categories").select("id").eq("id", input.categoryId).eq("tenant_id", tenantId).maybeSingle(),
      "category check",
    );
    if (!cat) throw new Error("Category not found");
    await this.assertNotOtherTenants("menu_items", input.id, tenantId);
    const row = must(
      await this.db
        .from("menu_items")
        .upsert({
          ...(input.id ? { id: input.id } : {}),
          tenant_id: tenantId,
          category_id: input.categoryId,
          name_en: input.nameEn,
          name_ms: input.nameMs,
          ...(input.nameZh !== undefined ? { name_zh: input.nameZh } : {}),
          price_cents: input.priceCents,
          sold_out: input.soldOut,
          hidden: input.hidden,
          sort_order: input.sortOrder,
          ...(input.imageUrl !== undefined ? { image_url: input.imageUrl } : {}),
        })
        .select("*")
        .single(),
      "saveMenuItem",
    );
    return toItem(row as ItemRow);
  }

  async deleteMenuItem(tenantId: string, itemId: string) {
    must(await this.db.from("menu_items").delete().eq("id", itemId).eq("tenant_id", tenantId), "deleteMenuItem");
  }

  async getConversation(tenantId: string, channel: Channel, chatId: string): Promise<StoredConversation | null> {
    const row = must<{ state: ConversationState; last_update_id: string | null; version: number } | null>(
      await this.db
        .from("conversations")
        .select("state, last_update_id, version")
        .eq("tenant_id", tenantId)
        .eq("channel", channel)
        .eq("chat_id", chatId)
        .maybeSingle(),
      "getConversation",
    );
    return row ? { state: row.state, lastUpdateId: row.last_update_id, version: row.version } : null;
  }

  async saveConversation(
    tenantId: string,
    channel: Channel,
    chatId: string,
    convo: ConversationWrite,
    expectedVersion: number,
  ): Promise<boolean> {
    const fields = {
      state: convo.state,
      last_update_id: convo.lastUpdateId,
      version: expectedVersion + 1,
      updated_at: new Date().toISOString(),
    };
    // Compare-and-swap: only the row still at expectedVersion is updated.
    const updated = must<unknown[]>(
      await this.db
        .from("conversations")
        .update(fields)
        .eq("tenant_id", tenantId)
        .eq("channel", channel)
        .eq("chat_id", chatId)
        .eq("version", expectedVersion)
        .select("version"),
      "saveConversation",
    );
    if (updated.length) return true;
    if (expectedVersion !== 0) return false;

    // First save for this chat. If another request inserted it first, that's a conflict.
    const inserted = await this.db
      .from("conversations")
      .insert({ tenant_id: tenantId, channel, chat_id: chatId, ...fields });
    if (inserted.error?.code === "23505") return false;
    must(inserted, "saveConversation insert");
    return true;
  }

  async createOrder(order: NewOrder) {
    const row = must(
      await this.db.rpc("create_order", { p_tenant_id: order.tenantId, p_order: fromOrder(order) }),
      "create_order",
    );
    return toOrder(row as OrderRow);
  }

  async importOrders(orders: Order[]) {
    if (!orders.length) return;
    must(
      await this.db.from("orders").insert(
        orders.map((o) => ({
          ...fromOrder(o),
          id: o.id,
          order_number: o.orderNumber,
          status: o.status,
          created_at: o.createdAt,
          updated_at: o.updatedAt,
        })),
      ),
      "importOrders",
    );
    const maxByTenant = new Map<string, number>();
    for (const o of orders) maxByTenant.set(o.tenantId, Math.max(maxByTenant.get(o.tenantId) ?? 0, o.orderNumber));
    for (const [tenantId, max] of maxByTenant) {
      must(await this.db.from("tenants").update({ order_seq: max }).eq("id", tenantId).lt("order_seq", max), "order_seq");
    }
  }

  async getOrder(tenantId: string, orderId: string) {
    const row = must(
      await this.db.from("orders").select("*").eq("tenant_id", tenantId).eq("id", orderId).maybeSingle(),
      "getOrder",
    );
    return row ? toOrder(row as OrderRow) : null;
  }

  async listOrders(tenantId: string, query: OrderQuery = {}) {
    let q = this.db.from("orders").select("*").eq("tenant_id", tenantId).order("created_at", { ascending: false });
    if (query.status) q = q.eq("status", query.status);
    if (query.since) q = q.gte("created_at", query.since.toISOString());
    if (query.until) q = q.lt("created_at", query.until.toISOString());
    q = q.limit(query.limit ?? 1000);
    return must<OrderRow[]>(await q, "listOrders").map(toOrder);
  }

  async latestOrderForChat(tenantId: string, channel: Channel, chatId: string) {
    const row = must(
      await this.db
        .from("orders")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("channel", channel)
        .eq("chat_id", chatId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      "latestOrderForChat",
    );
    return row ? toOrder(row as OrderRow) : null;
  }

  async updateOrderStatus(tenantId: string, orderId: string, status: OrderStatus) {
    const row = must(
      await this.db
        .from("orders")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("tenant_id", tenantId)
        .eq("id", orderId)
        .select("*")
        .single(),
      "updateOrderStatus",
    );
    return toOrder(row as OrderRow);
  }

  async cancelNewOrder(
    tenantId: string,
    orderId: string,
    chat: { channel: Channel; chatId: string },
    createdAfter: Date,
  ) {
    // One conditional UPDATE: if the owner moved it to "preparing" first, nothing matches.
    const rows = must<OrderRow[]>(
      await this.db
        .from("orders")
        .update({ status: "cancelled", updated_at: new Date().toISOString() })
        .eq("tenant_id", tenantId)
        .eq("id", orderId)
        .eq("channel", chat.channel)
        .eq("chat_id", chat.chatId)
        .eq("status", "new")
        .gte("created_at", createdAfter.toISOString())
        .select("*"),
      "cancelNewOrder",
    );
    return rows[0] ? toOrder(rows[0]) : null;
  }

  async anonymiseOrdersBefore(tenantId: string, before: Date) {
    const rows = must<Array<{ id: string }>>(
      await this.db
        .from("orders")
        .update({ customer_name: "", customer_phone: "", address: null, note: null, chat_id: "", payment_proof_path: null, updated_at: new Date().toISOString() })
        .eq("tenant_id", tenantId)
        .lt("created_at", before.toISOString())
        .or("customer_phone.neq.,chat_id.neq.,payment_proof_path.not.is.null")
        .select("id"),
      "anonymiseOrdersBefore",
    );
    return rows.length;
  }

  async proofPathsBefore(tenantId: string, before: Date) {
    const rows = must<Array<{ payment_proof_path: string }>>(
      await this.db
        .from("orders")
        .select("payment_proof_path")
        .eq("tenant_id", tenantId)
        .lt("created_at", before.toISOString())
        .not("payment_proof_path", "is", null),
      "proofPathsBefore",
    );
    return rows.map((r) => r.payment_proof_path);
  }

  async updatePayment(
    tenantId: string,
    orderId: string,
    from: PaymentStatus[],
    patch: { paymentStatus: PaymentStatus; paymentProofPath?: string },
  ) {
    const rows = must<OrderRow[]>(
      await this.db
        .from("orders")
        .update({
          payment_status: patch.paymentStatus,
          ...(patch.paymentProofPath !== undefined ? { payment_proof_path: patch.paymentProofPath } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("tenant_id", tenantId)
        .eq("id", orderId)
        .in("payment_status", from)
        .select("*"),
      "updatePayment",
    );
    return rows[0] ? toOrder(rows[0]) : null;
  }

  async pushWebOutbox(tenantId: string, chatId: string, message: OutboundMessage) {
    must(await this.db.from("web_outbox").insert({ tenant_id: tenantId, chat_id: chatId, message }), "pushWebOutbox");
  }

  async drainWebOutbox(tenantId: string, chatId: string) {
    const rows = must<Array<{ id: number; message: OutboundMessage }>>(
      await this.db.from("web_outbox").delete().eq("tenant_id", tenantId).eq("chat_id", chatId).select("id, message"),
      "drainWebOutbox",
    );
    return rows.sort((a, b) => a.id - b.id).map((r) => r.message);
  }

  async getLoginLock(key: string) {
    const row = must<LoginAttemptRow | null>(
      await this.db.from("login_attempts").select("*").eq("key", key).maybeSingle(),
      "getLoginLock",
    );
    return row ? toLoginLock(row) : null;
  }

  async recordLoginFailure(key: string) {
    const row = must<LoginAttemptRow>(
      await this.db.rpc("record_login_failure", {
        p_key: key,
        p_threshold: LOGIN_POLICY.threshold,
        p_base_seconds: LOGIN_POLICY.baseLockMs / 1000,
        p_max_seconds: LOGIN_POLICY.maxLockMs / 1000,
        p_reset_seconds: LOGIN_POLICY.resetAfterMs / 1000,
      }),
      "record_login_failure",
    );
    return toLoginLock(row);
  }

  async clearLoginFailures(key: string) {
    must(await this.db.from("login_attempts").delete().eq("key", key), "clearLoginFailures");
  }

  async createOwnerLinkCode(tenantId: string, code: string, expiresAt: Date) {
    must(
      await this.db
        .from("owner_link_codes")
        .upsert({ tenant_id: tenantId, code, expires_at: expiresAt.toISOString() }),
      "createOwnerLinkCode",
    );
  }

  async consumeOwnerLinkCode(tenantId: string, code: string, now: Date) {
    // One delete: only a matching, unexpired code is removed, so two racing uses can't both win.
    const rows = must<unknown[]>(
      await this.db
        .from("owner_link_codes")
        .delete()
        .eq("tenant_id", tenantId)
        .eq("code", code)
        .gt("expires_at", now.toISOString())
        .select("tenant_id"),
      "consumeOwnerLinkCode",
    );
    return rows.length > 0;
  }

  async addOwnerChat(tenantId: string, chatId: string, name: string) {
    must(await this.db.from("owner_chats").upsert({ tenant_id: tenantId, chat_id: chatId, name }), "addOwnerChat");
  }

  async removeOwnerChat(tenantId: string, chatId: string) {
    must(await this.db.from("owner_chats").delete().eq("tenant_id", tenantId).eq("chat_id", chatId), "removeOwnerChat");
  }

  async listOwnerChats(tenantId: string): Promise<OwnerChat[]> {
    const rows = must<Array<{ chat_id: string; name: string; created_at: string }>>(
      await this.db.from("owner_chats").select("chat_id, name, created_at").eq("tenant_id", tenantId).order("created_at"),
      "listOwnerChats",
    );
    return rows.map((r) => ({ chatId: r.chat_id, name: r.name, createdAt: new Date(r.created_at).toISOString() }));
  }

  async recordAdminAlert(alert: NewAdminAlert, windowMs: number) {
    return must<boolean>(
      await this.db.rpc("record_admin_alert", {
        p_scope: alert.scope,
        p_event: alert.event,
        p_tenant_slug: alert.tenantSlug,
        p_details: alert.details,
        p_window_seconds: Math.round(windowMs / 1000),
      }),
      "record_admin_alert",
    );
  }

  async listAdminAlerts(limit: number): Promise<AdminAlert[]> {
    const rows = must<
      Array<{ scope: string; event: string; tenant_slug: string; details: string; count: number; last_at: string; last_sent_at: string | null }>
    >(await this.db.from("admin_alerts").select("*").order("last_at", { ascending: false }).limit(limit), "listAdminAlerts");
    return rows.map((r) => ({
      scope: r.scope,
      event: r.event,
      tenantSlug: r.tenant_slug,
      details: r.details,
      count: r.count,
      lastAt: new Date(r.last_at).toISOString(),
      lastSentAt: r.last_sent_at ? new Date(r.last_sent_at).toISOString() : null,
    }));
  }

  async listStaff(tenantId: string) {
    return must<StaffRow[]>(
      await this.db.from("tenant_users").select("*").eq("tenant_id", tenantId).order("created_at"),
      "listStaff",
    ).map(toStaff);
  }

  async getStaff(tenantId: string, by: { id: string } | { username: string }) {
    const q = this.db.from("tenant_users").select("*").eq("tenant_id", tenantId);
    const row = must<StaffRow | null>(
      await ("id" in by ? q.eq("id", by.id) : q.eq("username", by.username)).maybeSingle(),
      "getStaff",
    );
    return row ? toStaff(row) : null;
  }

  async createStaff(tenantId: string, username: string, passwordHash: string) {
    const { data, error } = await this.db
      .from("tenant_users")
      .insert({ tenant_id: tenantId, username, password_hash: passwordHash })
      .select("*")
      .single();
    if (error?.code === "23505") return null; // unique (tenant_id, username)
    return toStaff(must<StaffRow>({ data, error }, "createStaff"));
  }

  async setStaffPassword(tenantId: string, id: string, passwordHash: string) {
    const rows = must<Array<{ id: string }>>(
      await this.db.from("tenant_users").update({ password_hash: passwordHash }).eq("tenant_id", tenantId).eq("id", id).select("id"),
      "setStaffPassword",
    );
    return rows.length > 0;
  }

  async deleteStaff(tenantId: string, id: string) {
    must(await this.db.from("tenant_users").delete().eq("tenant_id", tenantId).eq("id", id), "deleteStaff");
  }

  async writeAudit(entry: NewAuditEntry) {
    must(
      await this.db
        .from("audit_log")
        .insert({ actor: entry.actor, action: entry.action, tenant_id: entry.tenantId, details: entry.details.slice(0, 1000) }),
      "writeAudit",
    );
  }

  async listAudit(limit: number): Promise<AuditEntry[]> {
    const rows = must<Array<{ id: number; at: string; actor: string; action: string; tenant_id: string | null; details: string }>>(
      await this.db.from("audit_log").select("*").order("at", { ascending: false }).limit(limit),
      "listAudit",
    );
    return rows.map((r) => ({
      id: String(r.id),
      at: new Date(r.at).toISOString(),
      actor: r.actor,
      action: r.action,
      tenantId: r.tenant_id,
      details: r.details,
    }));
  }
}

type LoginAttemptRow = { key: string; failed_count: number; locked_until: string | null; updated_at: string };

const toLoginLock = (r: LoginAttemptRow): LoginLock => ({
  failedCount: r.failed_count,
  lockedUntil: r.locked_until ? new Date(r.locked_until).toISOString() : null,
  updatedAt: new Date(r.updated_at).toISOString(),
});
