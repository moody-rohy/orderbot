"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { endSession, startSession } from "@/server/auth";
import { authenticateTenant, clientIp } from "@/server/login-guard";
import { getStore } from "@/server/store";

export interface LoginState {
  error?: string;
}

const loginSchema = z.object({
  business: z.string().trim().toLowerCase().min(1).max(64),
  username: z.string().max(30).optional().default(""),
  password: z.string().min(1).max(200),
});

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Enter your business ID and password." };

  // Locks after repeated failures; unknown slugs behave exactly like wrong passwords.
  const result = await authenticateTenant(
    getStore(),
    parsed.data.business,
    parsed.data.username,
    parsed.data.password,
    clientIp(await headers()),
  );
  if (!result.ok) return { error: result.error };
  await startSession(result.value.tenant.id, result.value.staff);
  redirect("/dashboard");
}

export async function logout(): Promise<void> {
  await endSession();
  redirect("/login");
}
