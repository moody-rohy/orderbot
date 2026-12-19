"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { slugify } from "@/core/domain";
import { PLANS, TENANT_STATUSES } from "@/core/plans";
import { checkAdminPassword, endAdminSession, isAdminConfigured, requireAdmin, startAdminSession } from "@/server/admin-auth";
import { startSupportSession } from "@/server/auth";
import { requestBaseUrl } from "@/server/base-url";
import { authenticateAdmin, clientIp } from "@/server/login-guard";
import { hashPassword, randomToken } from "@/server/password";
import { createClient } from "@/server/seed/seed";
import { getStore } from "@/server/store";
import { connectTelegram, reconnectAllTelegram } from "@/server/telegram-connect";

export interface AdminLoginState {
  error?: string;
}

export async function adminLogin(_prev: AdminLoginState, formData: FormData): Promise<AdminLoginState> {
  if (!isAdminConfigured()) return { error: "Admin is switched off. Set ADMIN_PASSWORD in Vercel first." };
  // Constant-ish delay makes password guessing slower; the lockout stops it.
  await new Promise((r) => setTimeout(r, 400));
  const result = await authenticateAdmin(
    getStore(),
    String(formData.get("password") ?? "").slice(0, 200),
    clientIp(await headers()),
    checkAdminPassword,
  );
  if (!result.ok) return { error: result.error };
  await startAdminSession();
  revalidatePath("/admin");
  return {};
}

export async function adminLogout(): Promise<void> {
  await endAdminSession();
  revalidatePath("/admin");
}

export interface NewClientResult {
  ok: boolean;
  error?: string;
  client?: {
    name: string;
    slug: string;
    password: string;
    loginUrl: string;
    demoUrl: string;
    telegram?: string;
  };
}

const newClientSchema = z.object({
  name: z.string().trim().min(2, "Enter the shop's name").max(80),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(48)
    .regex(/^[a-z0-9-]*$/, "Business ID can only use a–z, 0–9 and dashes")
    .optional(),
  telegramToken: z.string().trim().optional(),
});

export async function createClientAction(_prev: NewClientResult | null, formData: FormData): Promise<NewClientResult> {
  await requireAdmin();
  const parsed = newClientSchema.safeParse({
    name: formData.get("name"),
    slug: formData.get("slug") || undefined,
    telegramToken: formData.get("telegramToken") || undefined,
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { name, slug, telegramToken } = parsed.data;
  if (telegramToken && !/^\d+:[\w-]{30,}$/.test(telegramToken)) {
    return { ok: false, error: "That doesn't look like a Telegram bot token (123456:ABC…)." };
  }

  try {
    const { tenant, password } = await createClient(getStore(), {
      name,
      slug: slug || slugify(name),
      telegramBotToken: telegramToken,
    });
    const base = await requestBaseUrl();
    const telegram = telegramToken ? (await connectTelegram(tenant, base)).message : undefined;
    revalidatePath("/admin");
    return {
      ok: true,
      client: {
        name,
        slug: tenant.slug,
        password,
        loginUrl: `${base}/login`,
        demoUrl: `${base}/demo?tenant=${tenant.slug}`,
        telegram,
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not create the client." };
  }
}

export async function resetClientPasswordAction(tenantId: string): Promise<{ password?: string; error?: string }> {
  await requireAdmin();
  const store = getStore();
  const tenant = await store.getTenant(tenantId);
  if (!tenant) return { error: "Client not found." };
  const password = randomToken(9);
  await store.updateTenant(tenant.id, { dashboardPasswordHash: hashPassword(password) });
  return { password };
}

// ---------- Plans & billing ----------

const billingFormSchema = z.object({
  tenantId: z.string().min(1),
  plan: z.enum(PLANS),
  status: z.enum(TENANT_STATUSES),
  // A date in Malaysia; the trial runs to the end of that day.
  trialEndsOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  billingNote: z.string().trim().max(500),
});

export async function saveBillingAction(formData: FormData): Promise<{ ok: boolean; message: string }> {
  await requireAdmin();
  const parsed = billingFormSchema.safeParse(Object.fromEntries(["tenantId", "plan", "status", "trialEndsOn", "billingNote"].map((k) => [k, String(formData.get(k) ?? "")])));
  if (!parsed.success) return { ok: false, message: "Check the plan, status and trial date." };
  const { tenantId, plan, status, trialEndsOn, billingNote } = parsed.data;
  if (status === "trial" && !trialEndsOn) return { ok: false, message: "A trial needs an end date." };
  const store = getStore();
  if (!(await store.getTenant(tenantId))) return { ok: false, message: "Shop not found." };
  await store.updateTenant(tenantId, {
    plan,
    status,
    trialEndsAt: trialEndsOn ? new Date(`${trialEndsOn}T23:59:59+08:00`).toISOString() : null,
    billingNote,
  });
  revalidatePath("/admin");
  return { ok: true, message: "Saved." };
}

/** "Open dashboard as this shop": a 30-minute support session, written to the audit log first. */
export async function openSupportSessionAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const tenantId = String(formData.get("tenantId") ?? "");
  const store = getStore();
  const tenant = z.guid().safeParse(tenantId).success ? await store.getTenant(tenantId) : null;
  if (!tenant) redirect("/admin");
  await store.writeAudit({
    actor: "platform-admin",
    action: "support_login",
    tenantId: tenant.id,
    details: `${tenant.slug} from ${clientIp(await headers()) ?? "unknown IP"}`,
  });
  await startSupportSession(tenant.id);
  redirect("/dashboard");
}

// ---------- Telegram webhooks ----------

/** After a domain change: re-register every shop's Telegram webhook at the current URL. */
export async function reconnectAllTelegramAction(): Promise<{ ok: boolean; message: string }> {
  await requireAdmin();
  const base = await requestBaseUrl();
  const { connected, failed } = await reconnectAllTelegram(await getStore().listTenants(), base);
  const failures = failed.map((f) => `${f.slug}: ${f.message}`).join(" · ");
  return {
    ok: failed.length === 0,
    message: `${connected} bot${connected === 1 ? "" : "s"} now point at ${base}.${failed.length ? ` Failed: ${failures}` : ""}`,
  };
}
