import { slugify, type Tenant } from "@/core/domain";
import { newShopBilling } from "@/core/plans";
import { hashPassword, randomToken } from "../password";
import type { Store } from "../store/types";
import {
  DEMO_PASSWORD,
  DEMO_SLUG,
  DEMO_TENANT_ID,
  defaultSettings,
  demoMenu,
  demoOrders,
  demoSettings,
  starterMenu,
} from "./demo-data";

/** Creates "Mamak Corner @ Bukit Jalil" with its menu and ~60 past orders. Idempotent. */
export async function seedDemoTenant(store: Store, now: Date = new Date()): Promise<Tenant> {
  const existing = await store.getTenant(DEMO_TENANT_ID);
  if (existing) return existing;

  const tenant = await store.createTenant({
    id: DEMO_TENANT_ID,
    slug: DEMO_SLUG,
    settings: demoSettings,
    dashboardPasswordHash: hashPassword(DEMO_PASSWORD),
    telegramWebhookSecret: randomToken(),
  });

  const { categories, items, optionGroups, options } = demoMenu(tenant.id);
  for (const c of categories) await store.saveCategory(tenant.id, c);
  for (const i of items) await store.saveMenuItem(tenant.id, i);
  for (const g of optionGroups) await store.saveOptionGroup(tenant.id, g);
  for (const o of options) await store.saveOption(tenant.id, o);
  await store.importOrders(demoOrders(now, tenant.id).orders);
  return tenant;
}

export interface NewClientOptions {
  name: string;
  slug?: string;
  password?: string;
  telegramBotToken?: string;
  /** For tests; the trial is counted from here. */
  now?: Date;
}

/** Onboards a new business with default settings and a starter menu. */
export async function createClient(
  store: Store,
  opts: NewClientOptions,
): Promise<{ tenant: Tenant; password: string }> {
  const slug = opts.slug ?? slugify(opts.name);
  if (!slug) throw new Error("Could not derive a slug from the name; pass --slug.");
  if (await store.getTenantBySlug(slug)) throw new Error(`A client with slug "${slug}" already exists.`);

  const password = opts.password ?? randomToken(9);
  const tenant = await store.createTenant({
    slug,
    settings: defaultSettings(opts.name),
    dashboardPasswordHash: hashPassword(password),
    telegramBotToken: opts.telegramBotToken ?? null,
    telegramWebhookSecret: randomToken(),
    billing: newShopBilling(opts.now ?? new Date()),
  });

  const { categories, items } = starterMenu(tenant.id);
  for (const c of categories) await store.saveCategory(tenant.id, c);
  for (const i of items) await store.saveMenuItem(tenant.id, i);
  return { tenant, password };
}
