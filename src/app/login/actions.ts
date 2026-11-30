"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { endSession, startSession } from "@/server/auth";
import { verifyPassword } from "@/server/password";
import { getStore } from "@/server/store";

export interface LoginState {
  error?: string;
}

const loginSchema = z.object({
  business: z.string().trim().toLowerCase().min(1).max(64),
  password: z.string().min(1).max(200),
});

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Enter your business ID and password." };

  const tenant = await getStore().getTenantBySlug(parsed.data.business);
  // Same message either way so business IDs can't be probed.
  if (!tenant || !verifyPassword(parsed.data.password, tenant.dashboardPasswordHash)) {
    return { error: "Wrong business ID or password." };
  }
  await startSession(tenant.id);
  redirect("/dashboard");
}

export async function logout(): Promise<void> {
  await endSession();
  redirect("/login");
}
