/**
 * Points each business's Telegram bot at this deployment.
 *   npm run set-telegram-webhook                         # every business that has a bot token
 *   npm run set-telegram-webhook -- --tenant kedai-ali   # one business
 *   npm run set-telegram-webhook -- --tenant kedai-ali --token 123:ABC   # save token, then register
 *   npm run set-telegram-webhook -- --url https://my-app.vercel.app      # override APP_URL
 */
import { parseArgs } from "node:util";
import { setTelegramWebhook } from "@/server/channels/telegram";
import { getStore } from "@/server/store";
import { appUrl, describeStore, fail } from "./_shared";

async function main() {
  const { values } = parseArgs({
    options: { tenant: { type: "string" }, token: { type: "string" }, url: { type: "string" } },
  });

  const base = appUrl(values.url);
  if (!base) fail("Set APP_URL in .env.local (e.g. https://orderbot.vercel.app) or pass --url.");
  if (!base.startsWith("https://")) fail(`Telegram requires an https:// URL, got ${base}`);

  const store = getStore();
  let tenants = await store.listTenants();
  if (values.tenant) {
    tenants = tenants.filter((t) => t.slug === values.tenant || t.id === values.tenant);
    if (!tenants.length) fail(`No business "${values.tenant}" in ${describeStore()}.`);
  }
  if (values.token) {
    if (tenants.length !== 1) fail("--token needs exactly one --tenant.");
    if (!/^\d+:[\w-]{30,}$/.test(values.token)) fail("That doesn't look like a BotFather token (123456:ABC…).");
    tenants = [await store.updateTenant(tenants[0].id, { telegramBotToken: values.token })];
  }

  const withToken = tenants.filter((t) => t.telegramBotToken);
  if (!withToken.length) fail("No business has a Telegram bot token yet. Pass --tenant <slug> --token <BOT_TOKEN>.");

  let failed = 0;
  for (const tenant of withToken) {
    const url = `${base}/api/webhook/telegram/${tenant.id}`;
    const res = await setTelegramWebhook(tenant.telegramBotToken!, url, tenant.telegramWebhookSecret);
    if (res.ok) console.log(`✔ ${tenant.settings.businessName} → ${url}`);
    else {
      failed++;
      console.log(`✖ ${tenant.settings.businessName}: ${res.description ?? "unknown error"}`);
    }
  }
  if (failed) process.exit(1);
  console.log("\nDone. Open your bot in Telegram and send /start.");
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
