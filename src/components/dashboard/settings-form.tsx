"use client";

import { useActionState } from "react";
import { saveSettingsAction, type ActionResult } from "@/app/dashboard/actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { formatPromoCodes } from "@/core/promo";
import { formatZones } from "@/core/zones";
import type { TenantSettings } from "@/core/domain";
import { cn } from "@/lib/utils";
import { useDash } from "./dash-lang";
import { closedDatesText, HOUR_SLOTS_PER_DAY, hourField } from "@/lib/hours-form";

interface Props {
  settings: TenantSettings;
  hasTelegramToken: boolean;
  whatsappPhoneNumberId: string | null;
  hasWhatsappToken: boolean;
  /** Supabase Storage is available, so the QR can be uploaded instead of linked. */
  canUploadQr: boolean;
  /** Menu items for the loyalty stamp picker. */
  menuItems: Array<{ id: string; name: string }>;
}

/** Wraps the control in a <label> so it gets an accessible name. */
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  const t = useDash();
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium">{t.tr(label)}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

/** For groups of checkboxes (each already has its own label). */
function Group({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  const t = useDash();
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm font-medium">{t.tr(label)}</legend>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{t.tr(hint)}</p>}
    </fieldset>
  );
}

/** Monday first, as owners read a week. Values are Date#getDay indexes. */
const WEEK = [
  [1, "Monday"],
  [2, "Tuesday"],
  [3, "Wednesday"],
  [4, "Thursday"],
  [5, "Friday"],
  [6, "Saturday"],
  [0, "Sunday"],
] as const;

function HoursCard({ settings: s }: { settings: TenantSettings }) {
  const t = useDash();
  // With 24/7 on, prefill typical hours so unticking it starts from something sensible.
  const week = s.weeklyHours ?? Array.from({ length: 7 }, () => [{ open: "08:00", close: "22:00" }]);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.tr("Opening hours")}</CardTitle>
        <CardDescription>
          {t.tr(
            "The bot only takes orders while you're open; customers can still browse the menu. Times are Malaysia time. A closing time earlier than the opening time runs past midnight (e.g. 18:00 → 02:00). Leave a day empty to close all day.",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <Label>
          <Checkbox name="open247" defaultChecked={!s.weeklyHours} /> {t.tr("Open 24 hours, every day (ignore the times below)")}
        </Label>
        <div className="grid gap-2" data-testid="weekly-hours">
          {WEEK.map(([day, name]) => (
            <div key={day} className="grid grid-cols-[6.5rem_1fr] items-center gap-2 sm:grid-cols-[6.5rem_1fr_1fr]">
              <span className="text-sm font-medium">{t.tr(name)}</span>
              {Array.from({ length: HOUR_SLOTS_PER_DAY }, (_, slot) => {
                const value = week[day][slot];
                return (
                  <div key={slot} className={cn("flex items-center gap-1.5", slot > 0 && "col-start-2 sm:col-start-auto")}>
                    <Input
                      type="time"
                      name={hourField(day, slot, "open")}
                      defaultValue={value?.open ?? ""}
                      aria-label={`${name} ${slot ? "second " : ""}opening time`}
                    />
                    <span className="text-muted-foreground">–</span>
                    <Input
                      type="time"
                      name={hourField(day, slot, "close")}
                      defaultValue={value?.close ?? ""}
                      aria-label={`${name} ${slot ? "second " : ""}closing time`}
                    />
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Closed dates" hint="One per line: date, then an optional reason. e.g. 2026-03-20 Hari Raya Aidilfitri">
            <Textarea name="closedDates" defaultValue={closedDatesText(s.closedDates)} rows={3} placeholder="2026-03-20 Hari Raya Aidilfitri" />
          </Field>
          <Field label="Extra note about hours (optional)" hint="Shown under the hours, e.g. Including public holidays.">
            <Textarea name="openingHours" defaultValue={s.openingHours} rows={3} maxLength={300} />
          </Field>
          <Field label="Message when orders are paused (English)" hint="Leave blank for the default message.">
            <Textarea name="pausedMessageEn" defaultValue={s.pausedMessageEn} rows={2} maxLength={300} />
          </Field>
          <Field label="Message when orders are paused (Bahasa Melayu)">
            <Textarea name="pausedMessageMs" defaultValue={s.pausedMessageMs} rows={2} maxLength={300} />
          </Field>
          <Field label="Message when orders are paused (中文, optional)" hint="Empty: the English message.">
            <Textarea name="pausedMessageZh" defaultValue={s.pausedMessageZh} rows={2} maxLength={300} />
          </Field>
        </div>
      </CardContent>
    </Card>
  );
}

export function SettingsForm({ settings: s, hasTelegramToken, whatsappPhoneNumberId, hasWhatsappToken, canUploadQr, menuItems }: Props) {
  const t = useDash();
  const [state, action, pending] = useActionState<ActionResult | null, FormData>(saveSettingsAction, null);

  return (
    <form action={action} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t.tr("Business")}</CardTitle>
          <CardDescription>{t.tr("Shown to customers in the chat.")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field label="Business name">
            <Input name="businessName" defaultValue={s.businessName} required maxLength={80} />
          </Field>
          <Field label="Payment methods" hint="Text only — e.g. DuitNow QR · Touch 'n Go · Cash">
            <Input name="paymentMethods" defaultValue={s.paymentMethods} required />
          </Field>
          <div className="space-y-3 rounded-lg border border-dashed p-3 md:col-span-2" data-testid="payment-settings">
            <p className="text-sm font-medium">{t.tr("DuitNow QR payment")}</p>
            <div className="flex flex-wrap items-start gap-4">
              {s.duitnowQrImageUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- shop's own uploaded image
                <img src={s.duitnowQrImageUrl} alt="Current DuitNow QR" className="size-28 rounded border object-contain" />
              )}
              <div className="flex-1 space-y-3">
                {canUploadQr && (
                  <Field label="Upload QR image" hint="JPG, PNG or WebP, under 1 MB.">
                    <Input name="qrFile" type="file" accept="image/jpeg,image/png,image/webp" />
                  </Field>
                )}
                <Field label="QR image link" hint={canUploadQr ? "Or paste a public https:// link." : "A public https:// link to your QR image."}>
                  <Input name="duitnowQrImageUrl" defaultValue={s.duitnowQrImageUrl} placeholder="https://…" />
                </Field>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox name="requirePaymentProof" defaultChecked={s.requirePaymentProof} />
                  {t.tr("After confirming, show the QR and ask customers for a payment screenshot")}
                </label>
              </div>
            </div>
          </div>
          <Field label="Welcome message (English)">
            <Textarea name="welcomeEn" defaultValue={s.welcomeEn} rows={2} />
          </Field>
          <Field label="Welcome message (Bahasa Melayu)">
            <Textarea name="welcomeMs" defaultValue={s.welcomeMs} rows={2} />
          </Field>
          <Field label="Welcome message (中文, optional)" hint="Used when Chinese is on. Empty: the English one.">
            <Textarea name="welcomeZh" defaultValue={s.welcomeZh} rows={2} />
          </Field>
          <Field label="Location / address">
            <Textarea name="location" defaultValue={s.location} rows={2} />
          </Field>
          <Field label="Google Maps link (optional)">
            <Input name="mapsUrl" defaultValue={s.mapsUrl} type="url" placeholder="https://maps.app.goo.gl/…" />
          </Field>
          <Field label="Shop phone (optional)" hint="The bot offers it to customers who are stuck (after two messages it didn't understand).">
            <Input name="shopPhone" defaultValue={s.shopPhone} type="tel" placeholder="03-1234 5678" />
          </Field>
          <Field label="Privacy notice link (optional)" hint="Shown with the bot's one-time PDPA notice, before it asks for a name.">
            <Input name="privacyUrl" defaultValue={s.privacyUrl} type="url" placeholder="https://…" />
          </Field>
          <Field label="Keep customer details for (days)" hint="Older orders lose name, phone and address (totals stay for stats). 30–3650.">
            <Input name="retentionDays" type="number" min={30} max={3650} defaultValue={s.retentionDays} />
          </Field>
          <Group label="Languages" hint="With one language, the bot skips the language question.">
            <div className="flex gap-4 pt-1">
              <Label>
                <Checkbox name="lang_en" defaultChecked={s.languages.includes("en")} /> English
              </Label>
              <Label>
                <Checkbox name="lang_ms" defaultChecked={s.languages.includes("ms")} /> Bahasa Melayu
              </Label>
              <Label>
                <Checkbox name="lang_zh" defaultChecked={s.languages.includes("zh")} /> {t.tr("中文 (Chinese)")}
              </Label>
            </div>
          </Group>
        </CardContent>
      </Card>

      <HoursCard settings={s} />

      <Card>
        <CardHeader>
          <CardTitle>{t.tr("Pickup & delivery")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-4">
          <Field label="Pickup ready in (min)">
            <Input name="pickupMinutes" type="number" min={1} max={240} defaultValue={s.pickupMinutes} />
          </Field>
          <Field label="Delivery time (min)">
            <Input name="deliveryMinutes" type="number" min={1} max={240} defaultValue={s.deliveryMinutes} />
          </Field>
          <Field label="Extra min per order in the kitchen" hint="Added to the ready time for each order still New or Preparing. 0 = always the times above.">
            <Input name="queueMinutesPerOrder" type="number" min={0} max={30} defaultValue={s.queueMinutesPerOrder} />
          </Field>
          <Field label="Busy limit (open orders)" hint="New orders wait while this many are New or Preparing. Customers keep their cart and can try again. 0 = no limit.">
            <Input name="busyLimit" type="number" min={0} max={200} defaultValue={s.busyLimit} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <Checkbox name="preOrders" defaultChecked={s.preOrders} />
            {t.tr("Let customers pick a time later today (pre-orders)")}
          </label>
          <Field label="Customers can cancel within (min)" hint="While the order is still New. 0 = customers can't cancel.">
            <Input name="cancelWindowMinutes" type="number" min={0} max={60} defaultValue={s.cancelWindowMinutes} />
          </Field>
          <Field label="Delivery fee (RM)">
            <Input name="deliveryFee" inputMode="decimal" defaultValue={(s.deliveryFeeCents / 100).toFixed(2)} />
          </Field>
          <Field label="Free delivery from (RM)" hint="Subtotal that makes delivery free. 0 = never free.">
            <Input name="freeDeliveryAbove" inputMode="decimal" defaultValue={(s.freeDeliveryAboveCents / 100).toFixed(2)} />
          </Field>
          <Field label="Minimum order (RM)" hint="Smallest subtotal customers can check out. 0 = no minimum.">
            <Input name="minOrder" inputMode="decimal" defaultValue={(s.minOrderCents / 100).toFixed(2)} />
          </Field>
          <Field label="Delivery areas" hint="One per line with its fee, e.g. Bukit Jalil RM3. Customers pick one, and only these areas get delivery. Leave empty for one flat fee to any address.">
            <Textarea name="deliveryZones" defaultValue={formatZones(s.deliveryZones)} rows={3} placeholder="Bukit Jalil RM3" data-testid="delivery-zones" />
          </Field>
          <Field label="Loyalty stamp item" hint="Every Nth portion of this item is free, counted per phone number over the last year. Off = no stamps.">
            <NativeSelect name="loyaltyItem" defaultValue={s.loyalty?.itemId ?? ""} data-testid="loyalty-item">
              <option value="">{t.tr("Off")}</option>
              {menuItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Free every … portions">
            <Input name="loyaltyEvery" type="number" min={2} max={50} defaultValue={s.loyalty?.every ?? 10} />
          </Field>
          <Field label="Promo codes" hint="One per line, e.g. RAYA10 10% or JIMAT5 RM5 min RM30. Customers type the code at the order summary. Leave empty for none.">
            <Textarea name="promoCodes" defaultValue={formatPromoCodes(s.promoCodes)} rows={3} placeholder="RAYA10 10%" data-testid="promo-codes" />
          </Field>
          <Group label="Delivery">
            <Label className="pt-2">
              <Checkbox name="deliveryEnabled" defaultChecked={s.deliveryEnabled} /> {t.tr("Offer delivery")}
            </Label>
          </Group>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t.tr("Connections")}</CardTitle>
          <CardDescription>{t.tr("Leave secret fields blank to keep the current value.")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <Field label="Telegram bot token" hint={hasTelegramToken ? "✔ A token is saved. Paste a new one to replace it." : "From @BotFather. Saving connects the bot automatically."}>
            <Input name="telegramBotToken" type="password" autoComplete="off" placeholder="123456789:AA…" />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <Checkbox name="dailySummary" defaultChecked={s.dailySummary} />
            {t.tr("Send a summary of the day to owner Telegram chats at 10:30 pm")}
          </label>
          <Field label="Google Sheet ID (optional)" hint="Each new order is appended as a row when Sheets sync is enabled.">
            <Input name="googleSheetId" defaultValue={s.googleSheetId} placeholder="1AbC…xyz" />
          </Field>
          <Field label="WhatsApp number for customers" hint="With country code, e.g. 60123456789. Used for the wa.me link on your poster.">
            <Input name="whatsappNumber" defaultValue={s.whatsappNumber} inputMode="tel" placeholder="60123456789" />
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
          {pending ? t.tr("Saving…") : t.tr("Save settings")}
        </Button>
        {state?.message && (
          <p role="status" className={cn("text-sm", state.ok ? "text-emerald-700" : "text-destructive")}>
            {t.tr(state.message)}
          </p>
        )}
      </div>
    </form>
  );
}
