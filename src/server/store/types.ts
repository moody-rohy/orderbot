import type { Billing } from "@/core/plans";
import type {
  Category,
  CategoryInput,
  Channel,
  Menu,
  MenuItem,
  MenuItemInput,
  MenuOption,
  NewOrder,
  OptionGroup,
  OptionGroupInput,
  OptionInput,
  Order,
  OrderStatus,
  PaymentStatus,
  Tenant,
  TenantSettings,
} from "@/core/domain";
import type { ConversationState, OutboundMessage } from "@/core/engine/types";
import type { LoginLock } from "../login-policy";

export type { LoginLock } from "../login-policy";

export interface NewTenant {
  id?: string;
  slug: string;
  settings: TenantSettings;
  dashboardPasswordHash: string;
  telegramBotToken?: string | null;
  telegramWebhookSecret: string;
  whatsappPhoneNumberId?: string | null;
  whatsappAccessToken?: string | null;
  /** Defaults to LEGACY_BILLING (premium, active). */
  billing?: Billing;
}

export type TenantPatch = Partial<
  Pick<Tenant, "settings" | "telegramBotToken" | "telegramBotUsername" | "whatsappPhoneNumberId" | "whatsappAccessToken" | "dashboardPasswordHash" | keyof Billing>
>;

export interface OrderQuery {
  status?: OrderStatus;
  since?: Date;
  /** Created strictly before this. */
  until?: Date;
  limit?: number;
}

export interface ConversationWrite {
  state: ConversationState;
  /** Last processed platform update id, for idempotent webhook retries. */
  lastUpdateId: string | null;
}

export interface StoredConversation extends ConversationWrite {
  /** Bumped on every save; pass it back to saveConversation for compare-and-swap. */
  version: number;
}

/**
 * Persistence boundary. Two implementations:
 *  - LocalStore: JSON file, zero setup (used when Supabase env vars are missing)
 *  - SupabaseStore: Postgres via service-role key (production)
 */
export interface Store {
  readonly kind: "local" | "supabase";

  listTenants(): Promise<Tenant[]>;
  getTenant(id: string): Promise<Tenant | null>;
  getTenantBySlug(slug: string): Promise<Tenant | null>;
  createTenant(input: NewTenant): Promise<Tenant>;
  updateTenant(id: string, patch: TenantPatch): Promise<Tenant>;

  getMenu(tenantId: string): Promise<Menu>;
  saveCategory(tenantId: string, input: CategoryInput): Promise<Category>;
  saveMenuItem(tenantId: string, input: MenuItemInput): Promise<MenuItem>;
  /** Takes ordered portions off counted items; an item reaching 0 is sold out. */
  takeStock(tenantId: string, lines: Array<{ itemId: string; qty: number }>): Promise<void>;
  /** Deleting an item also deletes its option groups and options. */
  deleteMenuItem(tenantId: string, itemId: string): Promise<void>;
  /** Throws if the item isn't this tenant's. */
  saveOptionGroup(tenantId: string, input: OptionGroupInput): Promise<OptionGroup>;
  deleteOptionGroup(tenantId: string, groupId: string): Promise<void>;
  /** Throws if the group isn't this tenant's. */
  saveOption(tenantId: string, input: OptionInput): Promise<MenuOption>;
  deleteOption(tenantId: string, optionId: string): Promise<void>;

  getConversation(tenantId: string, channel: Channel, chatId: string): Promise<StoredConversation | null>;
  /**
   * Compare-and-swap: saves only if the stored version still equals `expectedVersion`
   * (0 = the conversation doesn't exist yet), then bumps it. Returns false on conflict.
   */
  saveConversation(
    tenantId: string,
    channel: Channel,
    chatId: string,
    convo: ConversationWrite,
    expectedVersion: number,
  ): Promise<boolean>;

  /** With `idempotencyKey`, a repeat call returns the first order instead of creating another. */
  createOrder(order: NewOrder): Promise<Order>;
  /** Bulk insert used only by seed scripts; keeps given ids/timestamps/statuses. */
  importOrders(orders: Order[]): Promise<void>;
  getOrder(tenantId: string, orderId: string): Promise<Order | null>;
  listOrders(tenantId: string, query?: OrderQuery): Promise<Order[]>;
  latestOrderForChat(tenantId: string, channel: Channel, chatId: string): Promise<Order | null>;
  updateOrderStatus(tenantId: string, orderId: string, status: OrderStatus): Promise<Order>;
  /**
   * Customer cancel: atomically sets status "cancelled" only if the order belongs to this chat,
   * is still "new" and was created after `createdAfter`. Returns null otherwise.
   */
  cancelNewOrder(
    tenantId: string,
    orderId: string,
    chat: { channel: Channel; chatId: string },
    createdAfter: Date,
  ): Promise<Order | null>;
  /** Saves the customer's rating once, only on their own completed order. Returns the order, or null. */
  rateOrder(tenantId: string, orderId: string, chat: { channel: Channel; chatId: string }, rating: number): Promise<Order | null>;
  /**
   * PDPA retention: blanks customer name, phone, address, note, chat id and payment-proof path on
   * this tenant's orders created before `before` (totals, lines and status stay for stats).
   * Returns how many changed.
   */
  anonymiseOrdersBefore(tenantId: string, before: Date): Promise<number>;
  /** Payment-proof file paths on this tenant's orders created before `before` (retention deletes the files first). */
  proofPathsBefore(tenantId: string, before: Date): Promise<string[]>;
  /**
   * Atomically sets the payment status (and proof path, if given) only when the current status
   * is one of `from`. Returns null when the order is missing or in another state.
   */
  updatePayment(
    tenantId: string,
    orderId: string,
    from: PaymentStatus[],
    patch: { paymentStatus: PaymentStatus; paymentProofPath?: string },
  ): Promise<Order | null>;

  /** Web simulator has no push channel, so notifications wait here until the page polls. */
  pushWebOutbox(tenantId: string, chatId: string, message: OutboundMessage): Promise<void>;
  drainWebOutbox(tenantId: string, chatId: string): Promise<OutboundMessage[]>;

  /** Brute-force protection. Keys look like `tenant:<slug>`, `ip:<ip>` or `admin`. */
  getLoginLock(key: string): Promise<LoginLock | null>;
  /** Atomically counts one failure and applies LOGIN_POLICY; returns the new state. */
  recordLoginFailure(key: string): Promise<LoginLock>;
  clearLoginFailures(key: string): Promise<void>;
  /** Counts one hit on `key` (fixed window); false once it is over `limit` in the current window. */
  rateLimitHit(key: string, limit: number, windowMs: number): Promise<boolean>;
  /** Deletes rate-limit windows that started before `before` (nightly retention). */
  pruneRateLimits(before: Date): Promise<void>;

  /** Owner alert chats (Telegram). Replaces any previous code for the tenant. */
  createOwnerLinkCode(tenantId: string, code: string, expiresAt: Date): Promise<void>;
  /** Atomically deletes the code if it matches and hasn't expired; true when it was used. */
  consumeOwnerLinkCode(tenantId: string, code: string, now: Date): Promise<boolean>;
  addOwnerChat(tenantId: string, chatId: string, name: string): Promise<void>;
  removeOwnerChat(tenantId: string, chatId: string): Promise<void>;
  listOwnerChats(tenantId: string): Promise<OwnerChat[]>;

  /**
   * Operator error alerts. Atomically records one occurrence of (scope, event) and returns true
   * when it should be sent: none for the same scope + event was sent within windowMs.
   */
  recordAdminAlert(alert: NewAdminAlert, windowMs: number): Promise<boolean>;
  /** Most recent first. */
  listAdminAlerts(limit: number): Promise<AdminAlert[]>;
  /** Staff logins (Premium). Oldest first. */
  listStaff(tenantId: string): Promise<StaffUser[]>;
  getStaff(tenantId: string, by: { id: string } | { username: string }): Promise<StaffUser | null>;
  /** null when the username is already taken in this shop. */
  createStaff(tenantId: string, username: string, passwordHash: string): Promise<StaffUser | null>;
  /** false when the user isn't in this shop. */
  setStaffPassword(tenantId: string, id: string, passwordHash: string): Promise<boolean>;
  deleteStaff(tenantId: string, id: string): Promise<void>;
  /** Append-only audit trail of platform-admin actions (support logins). */
  writeAudit(entry: NewAuditEntry): Promise<void>;
  /** Most recent first. */
  listAudit(limit: number): Promise<AuditEntry[]>;
}

export interface StaffUser {
  id: string;
  tenantId: string;
  /** Lowercase, 3–30 of a-z 0-9 _ . -; "owner" is reserved for the shop owner. */
  username: string;
  role: "staff";
  passwordHash: string;
  createdAt: string;
}

export interface NewAuditEntry {
  actor: string;
  action: string;
  tenantId: string | null;
  details: string;
}

export interface AuditEntry extends NewAuditEntry {
  id: string;
  at: string;
}

export interface NewAdminAlert {
  /** Tenant id, or "global". */
  scope: string;
  event: string;
  tenantSlug: string;
  details: string;
}

export interface AdminAlert extends NewAdminAlert {
  count: number;
  lastAt: string;
  lastSentAt: string | null;
}

export interface OwnerChat {
  chatId: string;
  /** Telegram first name at link time, for the Settings list. */
  name: string;
  createdAt: string;
}
