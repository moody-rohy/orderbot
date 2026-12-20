import { ConnectTelegramButton } from "@/components/dashboard/connect-telegram";
import { OwnerAlertsCard } from "@/components/dashboard/owner-alerts";
import { StaffCard } from "@/components/dashboard/staff-card";
import { getStore } from "@/server/store";
import { SettingsForm } from "@/components/dashboard/settings-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireTenant } from "@/server/auth";
import { whatsappCredentials } from "@/server/channels";
import { requestBaseUrl } from "@/server/base-url";
import { isSheetsEnabled, isSupabaseMode } from "@/server/env";
import { PLAN_LIMITS } from "@/core/plans";
import { getDashStrings } from "@/server/dash-lang";
import { sheetIdFor } from "@/server/sheets";

export const metadata = { title: "Settings — OrderBot" };

function Status({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2 text-sm">
      <span className={ok ? "text-emerald-600" : "text-muted-foreground"}>{ok ? "●" : "○"}</span>
      {label}
    </li>
  );
}

export default async function SettingsPage() {
  const t = await getDashStrings();
  const tenant = await requireTenant("settings");
  const plan = PLAN_LIMITS[tenant.plan];
  const base = await requestBaseUrl();
  const [ownerChats, staff, menu] = await Promise.all([getStore().listOwnerChats(tenant.id), getStore().listStaff(tenant.id), getStore().getMenu(tenant.id)]);

  return (
    <div className="space-y-6">
      <h1 className="display text-4xl text-pandan-deep">{t.tr("Settings")}</h1>
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <SettingsForm
          settings={tenant.settings}
          hasTelegramToken={Boolean(tenant.telegramBotToken)}
          whatsappPhoneNumberId={tenant.whatsappPhoneNumberId}
          hasWhatsappToken={Boolean(tenant.whatsappAccessToken)}
          canUploadQr={isSupabaseMode()}
          menuItems={menu.items.map((i) => ({ id: i.id, name: i.nameEn }))}
        />
        <div className="space-y-6">
          <OwnerAlertsCard chats={ownerChats} hasTelegramToken={Boolean(tenant.telegramBotToken)} />
          <StaffCard staff={staff.map(({ id, username }) => ({ id, username }))} slug={tenant.slug} allowed={plan.staffLogins} />
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>{t.tr("Integration status")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <ul className="space-y-1.5">
                <Status ok={isSupabaseMode()} label={isSupabaseMode() ? t.tr("Database: Supabase") : t.tr("Database: local demo file")} />
                <Status ok={Boolean(tenant.telegramBotToken)} label={t.tr("Telegram bot token")} />
                <Status ok={Boolean(whatsappCredentials(tenant))} label={t.tr("WhatsApp Cloud API")} />
                <Status ok={isSheetsEnabled() && Boolean(sheetIdFor(tenant))} label={t.tr("Google Sheets sync")} />
              </ul>
              <div className="rounded-md border p-2 text-sm" data-testid="plan-info">
                <p>
                  Plan: <span className="font-medium">{plan.label}</span> · menu items: {plan.maxItems ?? "unlimited"}
                </p>
                {(!plan.channels.includes("whatsapp") || !plan.sheets) && (
                  <p className="text-xs text-muted-foreground">
                    {t.tr("WhatsApp and Google Sheets are not included. Ask OrderBot support to upgrade you to Restoran.")}
                  </p>
                )}
              </div>
              {tenant.telegramBotToken && <ConnectTelegramButton />}
              <a href="/api/shop/export" className="inline-block text-sm font-semibold text-pandan underline" data-testid="shop-export">
                {t.tr("Download all shop data (JSON)")}
              </a>
              <div className="space-y-1 text-xs">
                <p className="font-medium">{t.tr("Business ID")}</p>
                <code className="block rounded bg-muted p-2 break-all">{tenant.slug}</code>
                <p className="pt-2 font-medium">{t.tr("Telegram webhook")}</p>
                <code className="block rounded bg-muted p-2 break-all">{`${base}/api/webhook/telegram/${tenant.id}`}</code>
                <p className="pt-2 font-medium">{t.tr("WhatsApp webhook")}</p>
                <code className="block rounded bg-muted p-2 break-all">{`${base}/api/webhook/whatsapp/${tenant.id}`}</code>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
