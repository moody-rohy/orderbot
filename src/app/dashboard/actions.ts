"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  categoryInputSchema,
  menuItemInputSchema,
  optionGroupInputSchema,
  optionInputSchema,
  LANGUAGES,
  ORDER_STATUSES,
  tenantSettingsSchema,
  type OrderStatus,
} from "@/core/domain";
import { parseRM } from "@/core/money";
import { parsePromoCodes } from "@/core/promo";
import { parseZones } from "@/core/zones";
import { canAddItem, PLAN_LIMITS, upgradeMessage } from "@/core/plans";
import { MAX_STAFF, OWNER_USERNAME, STAFF_USERNAME } from "@/core/permissions";
import { requireTenant } from "@/server/auth";
import { demoLocked } from "@/server/demo-lock";
import { requestBaseUrl } from "@/server/base-url";
import { parseHoursForm } from "@/lib/hours-form";
import { changeOrderStatus, InvalidTransitionError } from "@/server/orders";
import { InvalidPaymentError, markOrderPaid } from "@/server/payments";
import { fileStorage, IMAGE_EXT, PUBLIC_IMAGE_MAX_BYTES, sniffImage, type PublicBucket } from "@/server/files";
import { createOwnerLinkCode } from "@/server/owner-alerts";
import { hashPassword, randomToken } from "@/server/password";
import { getStore } from "@/server/store";
import { connectTelegram } from "@/server/telegram-connect";

export interface ActionResult {
  ok: boolean;
  message?: string;
}

const checkbox = (formData: FormData, name: string) => formData.get(name) === "on";
const text = (formData: FormData, name: string) => String(formData.get(name) ?? "").trim();
const firstIssue = (error: z.ZodError) => {
  const issue = error.issues[0];
  return `${issue.path.join(".") || "Input"}: ${issue.message}`;
};

// ---------- Orders ----------

export async function updateOrderStatusAction(orderId: string, status: OrderStatus): Promise<ActionResult> {
  const tenant = await requireTenant("orderStatus");
  if (!ORDER_STATUSES.includes(status)) return { ok: false, message: "Unknown status" };
  try {
    const { notified } = await changeOrderStatus(tenant, orderId, status);
    revalidatePath("/dashboard");
    return notified ? { ok: true } : { ok: true, message: "Status saved, but the customer could not be messaged." };
  } catch (err) {
    if (err instanceof InvalidTransitionError) return { ok: false, message: err.message };
    throw err;
  }
}

// ---------- Menu ----------

export async function saveCategoryAction(formData: FormData): Promise<ActionResult> {
  const tenant = await requireTenant("menu");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  const parsed = categoryInputSchema.safeParse({
    id: text(formData, "id") || undefined,
    nameEn: text(formData, "nameEn"),
    nameMs: text(formData, "nameMs"),
    nameZh: text(formData, "nameZh"),
    sortOrder: text(formData, "sortOrder") || 0,
    hidden: checkbox(formData, "hidden"),
  });
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  await getStore().saveCategory(tenant.id, parsed.data);
  revalidatePath("/dashboard/menu");
  return { ok: true, message: "Category saved" };
}

export async function saveMenuItemAction(formData: FormData): Promise<ActionResult> {
  const tenant = await requireTenant("menu");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  const priceCents = parseRM(text(formData, "price"));
  if (priceCents === null) return { ok: false, message: "Price must be a number like 4.50" };
  // Blank = not counted. 0 also ticks "sold out"; restocking means unticking it.
  const stockText = text(formData, "stock");
  const stock = formData.has("stock") ? (stockText === "" ? null : Number(stockText)) : undefined;
  if (stock !== undefined && stock !== null && !Number.isInteger(stock)) return { ok: false, message: "Stock must be a whole number" };
  const soldOutTicked = checkbox(formData, "soldOut");
  const parsed = menuItemInputSchema.safeParse({
    id: text(formData, "id") || undefined,
    categoryId: text(formData, "categoryId"),
    nameEn: text(formData, "nameEn"),
    nameMs: text(formData, "nameMs") || text(formData, "nameEn"),
    nameZh: text(formData, "nameZh"),
    priceCents,
    soldOut: stock === 0 || soldOutTicked,
    hidden: checkbox(formData, "hidden"),
    sortOrder: text(formData, "sortOrder") || 0,
    stock,
    ...(formData.has("descriptionEn") ? { descriptionEn: text(formData, "descriptionEn"), descriptionMs: text(formData, "descriptionMs") } : {}),
    // Only the edit form has the photo field; leaving it out keeps the current photo.
    imageUrl: formData.has("imageUrl") ? text(formData, "imageUrl") : undefined,
  });
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const store = getStore();
  const { items } = await store.getMenu(tenant.id);
  const isNew = !items.some((i) => i.id === parsed.data.id);
  if (isNew && !canAddItem(tenant.plan, items.length)) {
    return { ok: false, message: upgradeMessage(`More than ${PLAN_LIMITS[tenant.plan].maxItems} menu items`) };
  }
  if (!isNew) {
    // A new name each time, so Telegram and phones don't keep showing a cached old photo.
    const photo = await uploadPublicImage("menu-images", `${tenant.id}/${parsed.data.id}-${Date.now()}`, formData.get("photo"), "photo");
    if (!photo.ok) return photo;
    if (photo.url) parsed.data.imageUrl = photo.url;
  }
  await store.saveMenuItem(tenant.id, parsed.data);
  revalidatePath("/dashboard/menu");
  return { ok: true, message: "Item saved" };
}

/** One-tap toggles for the things owners change mid-service. */
export async function toggleMenuItemAction(itemId: string, field: "soldOut" | "hidden"): Promise<ActionResult> {
  const tenant = await requireTenant(field === "soldOut" ? "soldOut" : "menu");
  const locked = field === "hidden" ? demoLocked(tenant) : null;
  if (locked) return locked;
  const store = getStore();
  const item = (await store.getMenu(tenant.id)).items.find((i) => i.id === itemId);
  if (!item) return { ok: false, message: "Item not found" };
  await store.saveMenuItem(tenant.id, { ...item, [field]: !item[field] });
  revalidatePath("/dashboard/menu");
  return { ok: true };
}

export async function deleteMenuItemAction(itemId: string): Promise<ActionResult> {
  const tenant = await requireTenant("menu");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  await getStore().deleteMenuItem(tenant.id, itemId);
  revalidatePath("/dashboard/menu");
  return { ok: true, message: "Item deleted" };
}

// ---------- Item options ----------

/** Store throws "Item not found" / "Option group not found" for ids that aren't this tenant's. */
async function guarded(fn: () => Promise<unknown>, okMessage?: string): Promise<ActionResult> {
  try {
    await fn();
  } catch (err) {
    if (err instanceof Error && /not found/i.test(err.message)) return { ok: false, message: err.message };
    throw err;
  }
  revalidatePath("/dashboard/menu");
  return { ok: true, message: okMessage };
}

export async function saveOptionGroupAction(formData: FormData): Promise<ActionResult> {
  const tenant = await requireTenant("menu");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  const parsed = optionGroupInputSchema.safeParse({
    id: text(formData, "id") || undefined,
    itemId: text(formData, "itemId"),
    nameEn: text(formData, "nameEn"),
    nameMs: text(formData, "nameMs") || text(formData, "nameEn"),
    nameZh: text(formData, "nameZh"),
    min: text(formData, "min") || 0,
    max: text(formData, "max") || 1,
    sortOrder: text(formData, "sortOrder") || 0,
  });
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  return guarded(() => getStore().saveOptionGroup(tenant.id, parsed.data), "Option group saved");
}

export async function deleteOptionGroupAction(groupId: string): Promise<ActionResult> {
  const tenant = await requireTenant("menu");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  return guarded(() => getStore().deleteOptionGroup(tenant.id, String(groupId)), "Option group deleted");
}

export async function saveOptionAction(formData: FormData): Promise<ActionResult> {
  const tenant = await requireTenant("menu");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  const priceDeltaCents = parseRM(text(formData, "price") || "0");
  if (priceDeltaCents === null) return { ok: false, message: "Extra price must be a number like 0.50" };
  const parsed = optionInputSchema.safeParse({
    id: text(formData, "id") || undefined,
    groupId: text(formData, "groupId"),
    nameEn: text(formData, "nameEn"),
    nameMs: text(formData, "nameMs") || text(formData, "nameEn"),
    nameZh: text(formData, "nameZh"),
    priceDeltaCents,
    soldOut: checkbox(formData, "soldOut"),
    sortOrder: text(formData, "sortOrder") || 0,
  });
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  return guarded(() => getStore().saveOption(tenant.id, parsed.data), "Option saved");
}

export async function toggleOptionSoldOutAction(optionId: string): Promise<ActionResult> {
  const tenant = await requireTenant("soldOut");
  const store = getStore();
  const option = (await store.getMenu(tenant.id)).options.find((o) => o.id === optionId);
  if (!option) return { ok: false, message: "Option not found" };
  return guarded(() => store.saveOption(tenant.id, { ...option, soldOut: !option.soldOut }));
}

export async function deleteOptionAction(optionId: string): Promise<ActionResult> {
  const tenant = await requireTenant("menu");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  return guarded(() => getStore().deleteOption(tenant.id, String(optionId)), "Option deleted");
}

// ---------- Settings ----------

export async function saveSettingsAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const tenant = await requireTenant("settings");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  const deliveryFeeCents = parseRM(text(formData, "deliveryFee") || "0");
  if (deliveryFeeCents === null) return { ok: false, message: "Delivery fee must be a number like 4.00" };
  const minOrderCents = parseRM(text(formData, "minOrder") || "0");
  if (minOrderCents === null) return { ok: false, message: "Minimum order must be a number like 15.00" };
  const promos = parsePromoCodes(text(formData, "promoCodes"));
  if (!promos.ok) return { ok: false, message: promos.message };
  const zones = parseZones(text(formData, "deliveryZones"));
  if (!zones.ok) return { ok: false, message: zones.message };
  const loyaltyItem = text(formData, "loyaltyItem");
  const loyaltyEvery = Number(text(formData, "loyaltyEvery") || "10");
  if (loyaltyItem && !(await getStore().getMenu(tenant.id)).items.some((i) => i.id === loyaltyItem)) {
    return { ok: false, message: "Pick a loyalty item from your menu." };
  }
  const freeDeliveryAboveCents = parseRM(text(formData, "freeDeliveryAbove") || "0");
  if (freeDeliveryAboveCents === null) return { ok: false, message: "Free delivery amount must be a number like 30.00" };
  const hours = parseHoursForm((name) => text(formData, name));
  if (!hours.ok) return { ok: false, message: hours.message };
  const qr = await uploadPublicImage("shop-assets", `${tenant.id}/duitnow-qr-${Date.now()}`, formData.get("qrFile"), "QR image");
  if (!qr.ok) return qr;
  const duitnowQrImageUrl = qr.url ?? text(formData, "duitnowQrImageUrl");
  const safeLink = duitnowQrImageUrl.toLowerCase().startsWith("https://") || (duitnowQrImageUrl.startsWith("/") && !duitnowQrImageUrl.startsWith("//"));
  if (duitnowQrImageUrl && !safeLink) {
    return { ok: false, message: "The QR image link must start with https://" };
  }
  const requirePaymentProof = checkbox(formData, "requirePaymentProof");
  if (requirePaymentProof && !duitnowQrImageUrl) {
    return { ok: false, message: "Add your DuitNow QR image before asking customers for payment proof." };
  }

  const parsed = tenantSettingsSchema.safeParse({
    businessName: text(formData, "businessName"),
    welcomeEn: text(formData, "welcomeEn"),
    welcomeMs: text(formData, "welcomeMs"),
    welcomeZh: text(formData, "welcomeZh"),
    openingHours: text(formData, "openingHours"),
    weeklyHours: hours.weeklyHours,
    closedDates: hours.closedDates,
    // Toggled from the orders page, not this form.
    ordersPaused: tenant.settings.ordersPaused,
    pausedMessageEn: text(formData, "pausedMessageEn"),
    pausedMessageMs: text(formData, "pausedMessageMs"),
    pausedMessageZh: text(formData, "pausedMessageZh"),
    location: text(formData, "location"),
    mapsUrl: text(formData, "mapsUrl"),
    privacyUrl: text(formData, "privacyUrl"),
    shopPhone: text(formData, "shopPhone"),
    retentionDays: Number(text(formData, "retentionDays") || "365"),
    paymentMethods: text(formData, "paymentMethods"),
    duitnowQrImageUrl,
    requirePaymentProof,
    languages: LANGUAGES.filter((l) => checkbox(formData, `lang_${l}`)),
    pickupMinutes: Number(text(formData, "pickupMinutes")),
    deliveryMinutes: Number(text(formData, "deliveryMinutes")),
    cancelWindowMinutes: Number(text(formData, "cancelWindowMinutes") || "5"),
    queueMinutesPerOrder: Number(text(formData, "queueMinutesPerOrder") || "0"),
    busyLimit: Number(text(formData, "busyLimit") || "0"),
    dailySummary: checkbox(formData, "dailySummary"),
    preOrders: checkbox(formData, "preOrders"),
    promoCodes: promos.codes,
    deliveryZones: zones.zones,
    loyalty: loyaltyItem ? { itemId: loyaltyItem, every: loyaltyEvery } : null,
    deliveryEnabled: checkbox(formData, "deliveryEnabled"),
    deliveryFeeCents,
    minOrderCents,
    freeDeliveryAboveCents,
    googleSheetId: text(formData, "googleSheetId"),
    // "+60 12-345 6789" → "60123456789"
    whatsappNumber: text(formData, "whatsappNumber").replace(/[ +()-]/g, ""),
  });
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  // Secrets: blank means "keep the current value".
  const telegramBotToken = text(formData, "telegramBotToken");
  if (telegramBotToken && !/^\d+:[\w-]{30,}$/.test(telegramBotToken)) {
    return { ok: false, message: "That doesn't look like a Telegram bot token (123456:ABC…)." };
  }
  const newPassword = text(formData, "newPassword");
  if (newPassword && newPassword.length < 8) return { ok: false, message: "New password must be at least 8 characters." };

  const updated = await getStore().updateTenant(tenant.id, {
    settings: parsed.data,
    ...(telegramBotToken ? { telegramBotToken } : {}),
    ...(text(formData, "whatsappPhoneNumberId") ? { whatsappPhoneNumberId: text(formData, "whatsappPhoneNumberId") } : {}),
    ...(text(formData, "whatsappAccessToken") ? { whatsappAccessToken: text(formData, "whatsappAccessToken") } : {}),
    ...(newPassword ? { dashboardPasswordHash: hashPassword(newPassword) } : {}),
  });
  revalidatePath("/dashboard", "layout");

  // A new bot token is connected straight away, so there's no command to run.
  if (telegramBotToken) {
    const telegram = await connectTelegram(updated, await requestBaseUrl());
    return { ok: telegram.ok, message: `Settings saved. ${telegram.message}` };
  }
  return { ok: true, message: "Settings saved." };
}

/** Uploads a new DuitNow QR (Supabase only) and returns its public URL; no file = keep the field. */
/**
 * Uploads an optional image (JPG/PNG/WebP, checked by its bytes, at most 1 MB) to a public bucket.
 * `pathNoExt` gets the real extension. No file → ok with no url.
 */
async function uploadPublicImage(
  bucket: PublicBucket,
  pathNoExt: string,
  file: FormDataEntryValue | null,
  label: string,
): Promise<{ ok: true; url?: string } | { ok: false; message: string }> {
  if (!(file instanceof File) || file.size === 0) return { ok: true };
  const What = label[0].toUpperCase() + label.slice(1);
  if (file.size > PUBLIC_IMAGE_MAX_BYTES) return { ok: false, message: `The ${label} must be under 1 MB.` };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type) return { ok: false, message: `${What} must be a JPG, PNG or WebP.` };
  const files = fileStorage();
  const path = `${pathNoExt}.${IMAGE_EXT[type]}`;
  const url = files.publicUrl(bucket, path);
  if (!url) return { ok: false, message: "Uploading needs Supabase Storage. Paste a link to the image instead." };
  await files.put(bucket, path, bytes, type);
  return { ok: true, url };
}

/** The busy-hour switch on the orders page. Sets an explicit value so double-clicks are harmless. */
export async function setOrdersPausedAction(formData: FormData): Promise<void> {
  const tenant = await requireTenant("pause");
  const paused = text(formData, "paused") === "true";
  if (tenant.settings.ordersPaused !== paused) {
    await getStore().updateTenant(tenant.id, { settings: { ...tenant.settings, ordersPaused: paused } });
  }
  revalidatePath("/dashboard", "layout");
}

// ---------- Owner order alerts (Telegram) ----------

export interface OwnerCodeResult extends ActionResult {
  code?: string;
  expiresAt?: string;
}

export async function createOwnerLinkCodeAction(): Promise<OwnerCodeResult> {
  const tenant = await requireTenant("settings");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  if (!tenant.telegramBotToken) return { ok: false, message: "Connect your Telegram bot first (paste its token above)." };
  const { code, expiresAt } = await createOwnerLinkCode(tenant);
  return { ok: true, code, expiresAt: expiresAt.toISOString() };
}

export async function unlinkOwnerChatAction(chatId: string): Promise<ActionResult> {
  const tenant = await requireTenant("settings");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  await getStore().removeOwnerChat(tenant.id, String(chatId).slice(0, 64));
  revalidatePath("/dashboard/settings");
  return { ok: true, message: "Unlinked." };
}

export async function connectTelegramAction(): Promise<ActionResult> {
  const tenant = await requireTenant("settings");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  return connectTelegram(tenant, await requestBaseUrl());
}

// ---------- Payments ----------

export async function markOrderPaidAction(orderId: string): Promise<ActionResult> {
  const tenant = await requireTenant("payments");
  try {
    const { notified } = await markOrderPaid(tenant, orderId);
    revalidatePath("/dashboard");
    return notified ? { ok: true } : { ok: true, message: "Marked paid, but the customer could not be messaged." };
  } catch (err) {
    if (err instanceof InvalidPaymentError) return { ok: false, message: err.message };
    throw err;
  }
}

// ---------- Staff logins (Premium) ----------

export type StaffResult = { ok: boolean; message: string; username?: string; password?: string };

export async function addStaffAction(formData: FormData): Promise<StaffResult> {
  const tenant = await requireTenant("settings");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  if (!PLAN_LIMITS[tenant.plan].staffLogins) return { ok: false, message: "Staff logins are part of Premium. Ask OrderBot support to upgrade you." };
  const username = text(formData, "username").toLowerCase();
  if (username === OWNER_USERNAME) return { ok: false, message: "“owner” is your own login. Pick another username." };
  if (!STAFF_USERNAME.test(username)) {
    return { ok: false, message: "Username: 3–30 letters, numbers, dots, dashes or underscores, e.g. aminah or kitchen-1." };
  }
  const store = getStore();
  if ((await store.listStaff(tenant.id)).length >= MAX_STAFF) return { ok: false, message: `Up to ${MAX_STAFF} staff logins.` };
  const password = randomToken(9);
  const staff = await store.createStaff(tenant.id, username, hashPassword(password));
  if (!staff) return { ok: false, message: `“${username}” is already a staff login.` };
  revalidatePath("/dashboard/settings");
  return { ok: true, message: "Staff login added. Give them these details; the password is shown only once.", username, password };
}

/** New password for a staff login; their open sessions end at once (the session carries a password tag). */
export async function resetStaffPasswordAction(staffId: string): Promise<StaffResult> {
  const tenant = await requireTenant("settings");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  const password = randomToken(9);
  const store = getStore();
  const staff = z.guid().safeParse(staffId).success ? await store.getStaff(tenant.id, { id: staffId }) : null;
  if (!staff || !(await store.setStaffPassword(tenant.id, staff.id, hashPassword(password)))) {
    return { ok: false, message: "Staff login not found." };
  }
  return { ok: true, message: "New password made. The old one, and any open session, stopped working.", username: staff.username, password };
}

export async function removeStaffAction(staffId: string): Promise<StaffResult> {
  const tenant = await requireTenant("settings");
  const locked = demoLocked(tenant);
  if (locked) return locked;
  if (!z.guid().safeParse(staffId).success) return { ok: false, message: "Staff login not found." };
  await getStore().deleteStaff(tenant.id, staffId);
  revalidatePath("/dashboard/settings");
  return { ok: true, message: "Staff login removed." };
}
