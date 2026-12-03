import type {
  Category,
  CategoryInput,
  Channel,
  Menu,
  MenuItem,
  MenuItemInput,
  NewOrder,
  Order,
  OrderStatus,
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
}

export type TenantPatch = Partial<
  Pick<Tenant, "settings" | "telegramBotToken" | "whatsappPhoneNumberId" | "whatsappAccessToken" | "dashboardPasswordHash">
>;

export interface OrderQuery {
  status?: OrderStatus;
  since?: Date;
  limit?: number;
}

export interface StoredConversation {
  state: ConversationState;
  /** Last processed platform update id, for idempotent webhook retries. */
  lastUpdateId: string | null;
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
  deleteMenuItem(tenantId: string, itemId: string): Promise<void>;

  getConversation(tenantId: string, channel: Channel, chatId: string): Promise<StoredConversation | null>;
  saveConversation(tenantId: string, channel: Channel, chatId: string, convo: StoredConversation): Promise<void>;

  createOrder(order: NewOrder): Promise<Order>;
  /** Bulk insert used only by seed scripts; keeps given ids/timestamps/statuses. */
  importOrders(orders: Order[]): Promise<void>;
  getOrder(tenantId: string, orderId: string): Promise<Order | null>;
  listOrders(tenantId: string, query?: OrderQuery): Promise<Order[]>;
  latestOrderForChat(tenantId: string, channel: Channel, chatId: string): Promise<Order | null>;
  updateOrderStatus(tenantId: string, orderId: string, status: OrderStatus): Promise<Order>;

  /** Web simulator has no push channel, so notifications wait here until the page polls. */
  pushWebOutbox(tenantId: string, chatId: string, message: OutboundMessage): Promise<void>;
  drainWebOutbox(tenantId: string, chatId: string): Promise<OutboundMessage[]>;

  /** Brute-force protection. Keys look like `tenant:<slug>`, `ip:<ip>` or `admin`. */
  getLoginLock(key: string): Promise<LoginLock | null>;
  /** Atomically counts one failure and applies LOGIN_POLICY; returns the new state. */
  recordLoginFailure(key: string): Promise<LoginLock>;
  clearLoginFailures(key: string): Promise<void>;
}
