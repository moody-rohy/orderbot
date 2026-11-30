"use client";

import { useActionState } from "react";
import { saveSettingsAction, type ActionResult } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { TenantSettings } from "@/core/domain";
import { cn } from "@/lib/utils";

interface Props {
  settings: TenantSettings;
  hasTelegramToken: boolean;
  whatsappPhoneNumberId: string | null;
  hasWhatsappToken: boolean;
}

/** Wraps the control in a <label> so it gets an accessible name. */
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

/** For groups of checkboxes (each already has its own label). */
function Group({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{label}</legend>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </fieldset>
  );
}

export function SettingsForm({ settings: s, hasTelegramToken, whatsappPhoneNumberId, hasWhatsappToken }: Props) {
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(saveSettingsAction, null);

  return (
    <form action={action} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Business</CardTitle>
          <CardDescription>Shown to customers in the chat.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field label="Business name">
            <Input name="businessName" defaultValue={s.businessName} required maxLength={80} />
          </Field>
          <Field label="Payment methods" hint="Text only — e.g. DuitNow QR · Touch 'n Go · Cash">
            <Input name="paymentMethods" defaultValue={s.paymentMethods} required />
          </Field>
          <Field label="Welcome message (English)">
            <Textarea name="welcomeEn" defaultValue={s.welcomeEn} rows={2} />
          </Field>
          <Field label="Welcome message (Bahasa Melayu)">
            <Textarea name="welcomeMs" defaultValue={s.welcomeMs} rows={2} />
          </Field>
          <Field label="Opening hours">
            <Textarea name="openingHours" defaultValue={s.openingHours} rows={2} />
          </Field>
          <Field label="Location / address">
            <Textarea name="location" defaultValue={s.location} rows={2} />
          </Field>
          <Field label="Google Maps link (optional)">
            <Input name="mapsUrl" defaultValue={s.mapsUrl} type="url" placeholder="https://maps.app.goo.gl/…" />
          </Field>
          <Group label="Languages" hint="With one language, the bot skips the language question.">
            <div className="flex gap-4 pt-1">
              <Label>
                <Checkbox name="lang_en" defaultChecked={s.languages.includes("en")} /> English
              </Label>
              <Label>
                <Checkbox name="lang_ms" defaultChecked={s.languages.includes("ms")} /> Bahasa Melayu
              </Label>
            </div>
          </Group>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Pickup & delivery</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-4">
          <Field label="Pickup ready in (min)">
            <Input name="pickupMinutes" type="number" min={1} max={240} defaultValue={s.pickupMinutes} />
          </Field>
          <Field label="Delivery time (min)">
            <Input name="deliveryMinutes" type="number" min={1} max={240} defaultValue={s.deliveryMinutes} />
          </Field>
          <Field label="Delivery fee (RM)">
            <Input name="deliveryFee" inputMode="decimal" defaultValue={(s.deliveryFeeCents / 100).toFixed(2)} />
          </Field>
          <Group label="Delivery">
            <Label className="pt-2">
              <Checkbox name="deliveryEnabled" defaultChecked={s.deliveryEnabled} /> Offer delivery
            </Label>
          </Group>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Connections</CardTitle>
          <CardDescription>Leave secret fields blank to keep the current value.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field label="Telegram bot token" hint={hasTelegramToken ? "✔ A token is saved. Paste a new one to replace it." : "From @BotFather. Saving connects the bot automatically."}>
            <Input name="telegramBotToken" type="password" autoComplete="off" placeholder="123456789:AA…" />
          </Field>
          <Field label="Google Sheet ID (optional)" hint="Each new order is appended as a row when Sheets sync is enabled.">
            <Input name="googleSheetId" defaultValue={s.googleSheetId} placeholder="1AbC…xyz" />
          </Field>
          <Field label="WhatsApp phone number ID" hint="From Meta → WhatsApp → API Setup.">
            <Input name="whatsappPhoneNumberId" defaultValue={whatsappPhoneNumberId ?? ""} autoComplete="off" />
          </Field>
          <Field label="WhatsApp access token" hint={hasWhatsappToken ? "✔ A token is saved." : "Not set — uses the deployment default if any."}>
            <Input name="whatsappAccessToken" type="password" autoComplete="off" />
          </Field>
          <Field label="New dashboard password" hint="At least 8 characters. Leave blank to keep it.">
            <Input name="newPassword" type="password" autoComplete="new-password" minLength={8} />
          </Field>
        </CardContent>
      </Card>

      <div className="flex items-center gap-4">
        <Button type="submit" disabled={pending} size="lg">
          {pending ? "Saving…" : "Save settings"}
        </Button>
        {state?.message && (
          <p role="status" className={cn("text-sm", state.ok ? "text-emerald-700" : "text-destructive")}>
            {state.message}
          </p>
        )}
      </div>
    </form>
  );
}
