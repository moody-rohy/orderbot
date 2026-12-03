"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { slugify } from "@/core/domain";
import { checkAdminPassword, endAdminSession, isAdminConfigured, requireAdmin, startAdminSession } from "@/server/admin-auth";
import { requestBaseUrl } from "@/server/base-url";
import { authenticateAdmin, clientIp } from "@/server/login-guard";
import { hashPassword, randomToken } from "@/server/password";
import { createClient } from "@/server/seed/seed";
import { getStore } from "@/server/store";
import { connectTelegram } from "@/server/telegram-connect";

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
