import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { RateLimiter } from "../rate-limit";
import { LEGACY_BILLING } from "@/core/plans";
import { dirname, resolve } from "node:path";
import {
  tenantSettingsSchema,
  type Category,
  type Channel,
  type Menu,
  type MenuItem,
  type MenuOption,
  type OptionGroup,
  type Order,
  type PaymentStatus,
  type Tenant,
} from "@/core/domain";
import type { OutboundMessage } from "@/core/engine/types";
import { nextLoginLock } from "../login-policy";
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

interface Snapshot {
  version: 1;
  tenants: Tenant[];
  categories: Category[];
  items: MenuItem[];
  optionGroups: OptionGroup[];
  options: MenuOption[];
  orders: Order[];
  orderSeq: Record<string, number>;
  conversations: Record<string, StoredConversation>;
  outbox: Record<string, OutboundMessage[]>;
  loginAttempts: Record<string, LoginLock>;
  /** `<tenantId>|<idempotencyKey>` → order id. Kept apart so keys never leak into Order objects. */
  orderKeys: Record<string, string>;
  ownerChats: Record<string, OwnerChat[]>;
  ownerLinkCodes: Record<string, { code: string; expiresAt: string }>;
  adminAlerts: AdminAlert[];
  auditLog: AuditEntry[];
  staff: StaffUser[];
}

const empty = (): Snapshot => ({
  version: 1,
  tenants: [],
  categories: [],
  items: [],
  optionGroups: [],
  options: [],
  orders: [],
  orderSeq: {},
  conversations: {},
  outbox: {},
  loginAttempts: {},
  orderKeys: {},
  ownerChats: {},
  ownerLinkCodes: {},
  adminAlerts: [],
  auditLog: [],
  staff: [],
});

const key = (...parts: string[]) => parts.join("|");
const nowIso = () => new Date().toISOString();
/** Fields blanked by the PDPA retention job. */
const ANONYMISED = { customerName: "", customerPhone: "", address: null, note: null, chatId: "", paymentProofPath: null } as const;

/**
 * Zero-setup store backed by a JSON file (default `.data/local-db.json`).
 * Reloads when the file changes on disk, so CLI scripts (`npm run new-client`)
 * and the dev server can share it. If the filesystem is read-only (e.g. a
 * Vercel deploy without Supabase) it silently keeps working in memory.
 */
export class LocalStore implements Store {
  readonly kind = "local" as const;
  private data: Snapshot = empty();
  private loadedMtime = -1;
  private persistent = true;

  constructor(
    private readonly path: string,
    private readonly seed?: (store: LocalStore) => Promise<void>,
  ) {
    this.path = resolve(path);
  }

  private seeded: Promise<void> | null = null;
  private seeding = false;

  /** Seeds once if the file doesn't exist yet. */
  async ready(): Promise<void> {
    if (this.seeding) return; // the seed function itself reads through the store
    this.seeded ??= (async () => {
      if (!existsSync(this.path) && this.seed) {
        this.seeding = true;
        try {
          await this.seed(this);
        } finally {
          this.seeding = false;
        }
      }
    })();
    return this.seeded;
  }

  private read(): Snapshot {
    if (!this.persistent) return this.data;
    try {
      const mtime = statSync(this.path).mtimeMs;
      if (mtime !== this.loadedMtime) {
        const parsed: Snapshot = { ...empty(), ...JSON.parse(readFileSync(this.path, "utf8")) };
        // Fill defaults for settings added after the file was written (e.g. opening hours).
        for (const t of parsed.tenants) {
          const settings = tenantSettingsSchema.safeParse(t.settings);
          if (settings.success) t.settings = settings.data;
          // Tenants saved before plans existed.
          Object.assign(t, { ...LEGACY_BILLING, ...t });
        }
        this.data = parsed;
        this.loadedMtime = mtime;
      }
    } catch {
      // No file yet — keep the in-memory snapshot.
    }
    return this.data;
  }

  private write(mutate: (d: Snapshot) => void): void {
    const d = this.read();
    mutate(d);
    if (!this.persistent) return;
    try {
      mkdirSync(dirname(this.path), { recursive: true });
      writeFileSync(this.path, JSON.stringify(d, null, 2));
      this.loadedMtime = statSync(this.path).mtimeMs;
    } catch {
      this.persistent = false;
    }
  }

  // ---------- Tenants ----------

  async listTenants() {
    await this.ready();
    return [...this.read().tenants];
  }

  async getTenant(id: string) {
    await this.ready();
    return this.read().tenants.find((t) => t.id === id) ?? null;
  }

  async getTenantBySlug(slug: string) {
    await this.ready();
    return this.read().tenants.find((t) => t.slug === slug) ?? null;
  }

  async createTenant(input: NewTenant): Promise<Tenant> {
    await this.ready();
    const tenant: Tenant = {
      id: input.id ?? crypto.randomUUID(),
      slug: input.slug,
      settings: input.settings,
      dashboardPasswordHash: input.dashboardPasswordHash,
      telegramBotToken: input.telegramBotToken ?? null,
      telegramWebhookSecret: input.telegramWebhookSecret,
      whatsappPhoneNumberId: input.whatsappPhoneNumberId ?? null,
      whatsappAccessToken: input.whatsappAccessToken ?? null,
      ...(input.billing ?? LEGACY_BILLING),
      createdAt: nowIso(),
    };
    this.write((d) => {
      if (d.tenants.some((t) => t.slug === tenant.slug || t.id === tenant.id)) {
        throw new Error(`Tenant "${tenant.slug}" already exists`);
      }
      d.tenants.push(tenant);
    });
    return tenant;
  }

  async updateTenant(id: string, patch: TenantPatch): Promise<Tenant> {
    await this.ready();
    let updated: Tenant | undefined;
    this.write((d) => {
      const t = d.tenants.find((x) => x.id === id);
      if (!t) throw new Error("Tenant not found");
      Object.assign(t, patch);
      // A new token may be a different bot: forget the old @username.
      if (patch.telegramBotToken !== undefined && patch.telegramBotUsername === undefined) t.telegramBotUsername = null;
      updated = t;
    });
    return updated!;
  }

  // ---------- Menu ----------

  async getMenu(tenantId: string): Promise<Menu> {
    await this.ready();
    const d = this.read();
    const bySort = <T extends { sortOrder: number }>(a: T, b: T) => a.sortOrder - b.sortOrder;
    return {
      categories: d.categories.filter((c) => c.tenantId === tenantId).sort(bySort),
      items: d.items.filter((i) => i.tenantId === tenantId).sort(bySort),
      optionGroups: d.optionGroups.filter((g) => g.tenantId === tenantId).sort(bySort),
      options: d.options.filter((o) => o.tenantId === tenantId).sort(bySort),
    };
  }

  async saveOptionGroup(tenantId: string, input: Parameters<Store["saveOptionGroup"]>[1]): Promise<OptionGroup> {
    await this.ready();
    const group: OptionGroup = { ...input, id: input.id || crypto.randomUUID(), tenantId };
    this.write((d) => {
      if (!d.items.some((i) => i.id === group.itemId && i.tenantId === tenantId)) throw new Error("Item not found");
      const i = d.optionGroups.findIndex((g) => g.id === group.id && g.tenantId === tenantId);
      if (i >= 0) d.optionGroups[i] = group;
      else d.optionGroups.push(group);
    });
    return group;
  }

  async deleteOptionGroup(tenantId: string, groupId: string): Promise<void> {
    await this.ready();
    this.write((d) => {
      if (!d.optionGroups.some((g) => g.id === groupId && g.tenantId === tenantId)) return;
      d.optionGroups = d.optionGroups.filter((g) => g.id !== groupId);
      d.options = d.options.filter((o) => o.groupId !== groupId);
    });
  }

  async saveOption(tenantId: string, input: Parameters<Store["saveOption"]>[1]): Promise<MenuOption> {
    await this.ready();
    const option: MenuOption = { ...input, id: input.id || crypto.randomUUID(), tenantId };
    this.write((d) => {
      if (!d.optionGroups.some((g) => g.id === option.groupId && g.tenantId === tenantId)) throw new Error("Option group not found");
      const i = d.options.findIndex((o) => o.id === option.id && o.tenantId === tenantId);
      if (i >= 0) d.options[i] = option;
      else d.options.push(option);
    });
    return option;
  }

  async deleteOption(tenantId: string, optionId: string): Promise<void> {
    await this.ready();
    this.write((d) => {
      d.options = d.options.filter((o) => !(o.id === optionId && o.tenantId === tenantId));
    });
  }

  async saveCategory(tenantId: string, input: Parameters<Store["saveCategory"]>[1]): Promise<Category> {
    await this.ready();
    const category: Category = { ...input, id: input.id || crypto.randomUUID(), tenantId };
    this.write((d) => {
      const i = d.categories.findIndex((c) => c.id === category.id && c.tenantId === tenantId);
      if (i >= 0) d.categories[i] = category;
      else d.categories.push(category);
    });
    return category;
  }

  async saveMenuItem(tenantId: string, input: Parameters<Store["saveMenuItem"]>[1]): Promise<MenuItem> {
    await this.ready();
    let item: MenuItem = { ...input, id: input.id || crypto.randomUUID(), tenantId };
    this.write((d) => {
      if (!d.categories.some((c) => c.id === item.categoryId && c.tenantId === tenantId)) {
        throw new Error("Category not found");
      }
      const i = d.items.findIndex((x) => x.id === item.id && x.tenantId === tenantId);
      // imageUrl undefined = keep the current photo.
      item = {
        ...item,
        imageUrl: input.imageUrl === undefined ? (d.items[i]?.imageUrl ?? null) : input.imageUrl,
        stock: input.stock === undefined ? (d.items[i]?.stock ?? null) : input.stock,
        descriptionEn: input.descriptionEn === undefined ? (d.items[i]?.descriptionEn ?? null) : input.descriptionEn,
        descriptionMs: input.descriptionMs === undefined ? (d.items[i]?.descriptionMs ?? null) : input.descriptionMs,
      };
      if (i >= 0) d.items[i] = item;
      else d.items.push(item);
    });
    return item;
  }

  async takeStock(tenantId: string, lines: Array<{ itemId: string; qty: number }>): Promise<void> {
    await this.ready();
    this.write((d) => {
      for (const item of d.items) {
        if (item.tenantId !== tenantId || item.stock == null) continue;
        const qty = lines.filter((l) => l.itemId === item.id).reduce((n, l) => n + l.qty, 0);
        if (!qty) continue;
        item.stock = Math.max(item.stock - qty, 0);
        if (item.stock === 0) item.soldOut = true;
      }
    });
  }

  async deleteMenuItem(tenantId: string, itemId: string): Promise<void> {
    await this.ready();
    this.write((d) => {
      if (!d.items.some((i) => i.id === itemId && i.tenantId === tenantId)) return;
      d.items = d.items.filter((i) => i.id !== itemId);
      // Cascade like the SQL foreign keys.
      const groupIds = new Set(d.optionGroups.filter((g) => g.itemId === itemId).map((g) => g.id));
      d.optionGroups = d.optionGroups.filter((g) => !groupIds.has(g.id));
      d.options = d.options.filter((o) => !groupIds.has(o.groupId));
    });
  }

  // ---------- Conversations ----------

  async getConversation(tenantId: string, channel: Channel, chatId: string): Promise<StoredConversation | null> {
    await this.ready();
    const convo = this.read().conversations[key(tenantId, channel, chatId)];
    // Files written before versioning have no version; treat them as 0.
    return convo ? structuredClone({ ...convo, version: convo.version ?? 0 }) : null;
  }

  async saveConversation(
    tenantId: string,
    channel: Channel,
    chatId: string,
    convo: ConversationWrite,
    expectedVersion: number,
  ): Promise<boolean> {
    await this.ready();
    const k = key(tenantId, channel, chatId);
    let saved = false;
    // read-check-write happens synchronously inside write(), so it's atomic in this process.
    this.write((d) => {
      const current = d.conversations[k]?.version ?? 0;
      if (current !== expectedVersion) return;
      d.conversations[k] = { state: convo.state, lastUpdateId: convo.lastUpdateId, version: current + 1 };
      saved = true;
    });
    return saved;
  }

  // ---------- Orders ----------

  async createOrder(input: Parameters<Store["createOrder"]>[0]): Promise<Order> {
    await this.ready();
    const { idempotencyKey, ...fields } = input;
    const idemKey = idempotencyKey ? key(input.tenantId, idempotencyKey) : null;
    let order!: Order;
    this.write((d) => {
      const existingId = idemKey ? d.orderKeys[idemKey] : undefined;
      const existing = existingId && d.orders.find((o) => o.id === existingId);
      if (existing) {
        order = { ...existing };
        return;
      }
      const seq = (d.orderSeq[input.tenantId] ?? 1000) + 1;
      d.orderSeq[input.tenantId] = seq;
      const ts = nowIso();
      order = {
        ...fields,
        paymentStatus: fields.paymentStatus ?? "unpaid",
        id: crypto.randomUUID(),
        orderNumber: seq,
        status: "new",
        createdAt: ts,
        updatedAt: ts,
      };
      d.orders.push(order);
      if (idemKey) d.orderKeys[idemKey] = order.id;
    });
    return order;
  }

  async importOrders(orders: Order[]): Promise<void> {
    await this.ready();
    this.write((d) => {
      d.orders.push(...orders);
      for (const o of orders) d.orderSeq[o.tenantId] = Math.max(d.orderSeq[o.tenantId] ?? 1000, o.orderNumber);
    });
  }

  async getOrder(tenantId: string, orderId: string) {
    await this.ready();
    return this.read().orders.find((o) => o.id === orderId && o.tenantId === tenantId) ?? null;
  }

  async listOrders(tenantId: string, query: OrderQuery = {}) {
    await this.ready();
    const since = query.since?.toISOString();
    const until = query.until?.toISOString();
    const orders = this.read()
      .orders.filter(
        (o) =>
          o.tenantId === tenantId &&
          (!query.status || o.status === query.status) &&
          (!since || o.createdAt >= since) &&
          (!until || o.createdAt < until),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return orders.slice(0, Math.min(query.limit ?? 50_000, 50_000));
  }

  async latestOrderForChat(tenantId: string, channel: Channel, chatId: string) {
    await this.ready();
    const mine = this.read().orders.filter((o) => o.tenantId === tenantId && o.channel === channel && o.chatId === chatId);
    return mine.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  }

  async updateOrderStatus(tenantId: string, orderId: string, status: Order["status"]): Promise<Order> {
    await this.ready();
    let updated!: Order;
    this.write((d) => {
      const o = d.orders.find((x) => x.id === orderId && x.tenantId === tenantId);
      if (!o) throw new Error("Order not found");
      o.status = status;
      o.updatedAt = nowIso();
      updated = { ...o };
    });
    return updated;
  }

  async cancelNewOrder(
    tenantId: string,
    orderId: string,
    chat: { channel: Channel; chatId: string },
    createdAfter: Date,
  ): Promise<Order | null> {
    await this.ready();
    let updated: Order | null = null;
    this.write((d) => {
      const o = d.orders.find((x) => x.id === orderId && x.tenantId === tenantId);
      if (!o || o.status !== "new" || o.channel !== chat.channel || o.chatId !== chat.chatId) return;
      if (Date.parse(o.createdAt) < createdAfter.getTime()) return;
      o.status = "cancelled";
      o.updatedAt = nowIso();
      updated = { ...o };
    });
    return updated;
  }

  async rateOrder(tenantId: string, orderId: string, chat: { channel: Channel; chatId: string }, rating: number): Promise<Order | null> {
    await this.ready();
    let updated: Order | null = null;
    this.write((d) => {
      const o = d.orders.find((x) => x.id === orderId && x.tenantId === tenantId);
      if (!o || o.status !== "completed" || o.rating != null || o.channel !== chat.channel || o.chatId !== chat.chatId) return;
      o.rating = rating;
      updated = { ...o };
    });
    return updated;
  }

  async anonymiseOrdersBefore(tenantId: string, before: Date): Promise<number> {
    await this.ready();
    let count = 0;
    this.write((d) => {
      for (const o of d.orders) {
        if (o.tenantId !== tenantId || Date.parse(o.createdAt) >= before.getTime()) continue;
        if (o.customerPhone === "" && o.chatId === "" && !o.paymentProofPath) continue; // already done
        Object.assign(o, ANONYMISED);
        o.updatedAt = nowIso();
        count++;
      }
    });
    return count;
  }

  async proofPathsBefore(tenantId: string, before: Date): Promise<string[]> {
    await this.ready();
    return this.read()
      .orders.filter((o) => o.tenantId === tenantId && Date.parse(o.createdAt) < before.getTime() && o.paymentProofPath)
      .map((o) => o.paymentProofPath!);
  }

  // One process in local mode, so an in-memory counter is exact here.
  private limiters = new Map<string, RateLimiter>();
  async rateLimitHit(key: string, limit: number, windowMs: number): Promise<boolean> {
    const id = `${limit}/${windowMs}`;
    let limiter = this.limiters.get(id);
    if (!limiter) this.limiters.set(id, (limiter = new RateLimiter(limit, windowMs)));
    return limiter.allow(key);
  }

  async pruneRateLimits(): Promise<void> {}

  async updatePayment(
    tenantId: string,
    orderId: string,
    from: PaymentStatus[],
    patch: { paymentStatus: PaymentStatus; paymentProofPath?: string },
  ): Promise<Order | null> {
    await this.ready();
    let updated: Order | null = null;
    this.write((d) => {
      const o = d.orders.find((x) => x.id === orderId && x.tenantId === tenantId);
      if (!o || !o.paymentStatus || !from.includes(o.paymentStatus)) return;
      o.paymentStatus = patch.paymentStatus;
      if (patch.paymentProofPath !== undefined) o.paymentProofPath = patch.paymentProofPath;
      o.updatedAt = nowIso();
      updated = { ...o };
    });
    return updated;
  }

  // ---------- Web simulator outbox ----------

  async pushWebOutbox(tenantId: string, chatId: string, message: OutboundMessage) {
    await this.ready();
    this.write((d) => {
      (d.outbox[key(tenantId, chatId)] ??= []).push(message);
    });
  }

  async drainWebOutbox(tenantId: string, chatId: string) {
    await this.ready();
    const k = key(tenantId, chatId);
    const pending = this.read().outbox[k] ?? [];
    if (pending.length) {
      this.write((d) => {
        delete d.outbox[k];
      });
    }
    return pending;
  }

  // ---------- Login attempts ----------

  async getLoginLock(lockKey: string) {
    await this.ready();
    return this.read().loginAttempts[lockKey] ?? null;
  }

  async recordLoginFailure(lockKey: string): Promise<LoginLock> {
    await this.ready();
    let next!: LoginLock;
    this.write((d) => {
      next = nextLoginLock(d.loginAttempts[lockKey] ?? null, new Date());
      d.loginAttempts[lockKey] = next;
    });
    return { ...next };
  }

  async clearLoginFailures(lockKey: string) {
    await this.ready();
    if (!this.read().loginAttempts[lockKey]) return;
    this.write((d) => {
      delete d.loginAttempts[lockKey];
    });
  }

  // ---------- Owner alert chats ----------

  async createOwnerLinkCode(tenantId: string, code: string, expiresAt: Date) {
    await this.ready();
    this.write((d) => {
      d.ownerLinkCodes[tenantId] = { code, expiresAt: expiresAt.toISOString() };
    });
  }

  async consumeOwnerLinkCode(tenantId: string, code: string, now: Date) {
    await this.ready();
    let used = false;
    this.write((d) => {
      const current = d.ownerLinkCodes[tenantId];
      if (!current || current.code !== code || Date.parse(current.expiresAt) <= now.getTime()) return;
      delete d.ownerLinkCodes[tenantId];
      used = true;
    });
    return used;
  }

  async addOwnerChat(tenantId: string, chatId: string, name: string) {
    await this.ready();
    this.write((d) => {
      const chats = (d.ownerChats[tenantId] ??= []);
      const existing = chats.find((c) => c.chatId === chatId);
      if (existing) existing.name = name;
      else chats.push({ chatId, name, createdAt: nowIso() });
    });
  }

  async removeOwnerChat(tenantId: string, chatId: string) {
    await this.ready();
    this.write((d) => {
      d.ownerChats[tenantId] = (d.ownerChats[tenantId] ?? []).filter((c) => c.chatId !== chatId);
    });
  }

  async listOwnerChats(tenantId: string) {
    await this.ready();
    return (this.read().ownerChats[tenantId] ?? []).map((c) => ({ ...c }));
  }

  // ---------- Operator alerts ----------

  async recordAdminAlert(alert: NewAdminAlert, windowMs: number) {
    await this.ready();
    const now = new Date();
    let send = false;
    this.write((d) => {
      const row = d.adminAlerts.find((a) => a.scope === alert.scope && a.event === alert.event);
      send = !row?.lastSentAt || now.getTime() - Date.parse(row.lastSentAt) >= windowMs;
      const next: AdminAlert = {
        ...alert,
        count: (row?.count ?? 0) + 1,
        lastAt: now.toISOString(),
        lastSentAt: send ? now.toISOString() : row!.lastSentAt,
      };
      d.adminAlerts = [next, ...d.adminAlerts.filter((a) => a !== row)].slice(0, 200);
    });
    return send;
  }

  async listAdminAlerts(limit: number) {
    await this.ready();
    return this.read().adminAlerts.slice(0, limit).map((a) => ({ ...a }));
  }

  async listStaff(tenantId: string) {
    await this.ready();
    return this.read().staff.filter((u) => u.tenantId === tenantId).map((u) => ({ ...u }));
  }

  async getStaff(tenantId: string, by: { id: string } | { username: string }) {
    await this.ready();
    const u = this.read().staff.find(
      (x) => x.tenantId === tenantId && ("id" in by ? x.id === by.id : x.username === by.username),
    );
    return u ? { ...u } : null;
  }

  async createStaff(tenantId: string, username: string, passwordHash: string): Promise<StaffUser | null> {
    await this.ready();
    let created: StaffUser | null = null;
    this.write((d) => {
      if (d.staff.some((u) => u.tenantId === tenantId && u.username === username)) return;
      created = { id: crypto.randomUUID(), tenantId, username, role: "staff", passwordHash, createdAt: nowIso() };
      d.staff.push(created);
    });
    return created as StaffUser | null;
  }

  async setStaffPassword(tenantId: string, id: string, passwordHash: string) {
    await this.ready();
    let found = false;
    this.write((d) => {
      const u = d.staff.find((x) => x.tenantId === tenantId && x.id === id);
      if (u) {
        u.passwordHash = passwordHash;
        found = true;
      }
    });
    return found;
  }

  async deleteStaff(tenantId: string, id: string) {
    await this.ready();
    this.write((d) => {
      d.staff = d.staff.filter((u) => !(u.tenantId === tenantId && u.id === id));
    });
  }

  async writeAudit(entry: NewAuditEntry) {
    await this.ready();
    this.write((d) => {
      const id = String((Number(d.auditLog[0]?.id) || 0) + 1);
      d.auditLog = [{ ...entry, id, at: nowIso() }, ...d.auditLog].slice(0, 1000);
    });
  }

  async listAudit(limit: number) {
    await this.ready();
    return this.read().auditLog.slice(0, limit).map((a) => ({ ...a }));
  }
}
