/**
 * Onboard a new business in one command:
 *   npm run new-client -- --name "Kedai Makan Ali" [--slug kedai-ali] [--password secret] [--telegram-token 123:ABC]
 */
import { parseArgs } from "node:util";
import { createClient } from "@/server/seed/seed";
import { getStore } from "@/server/store";
import { appUrl, describeStore, fail } from "./_shared";

async function main() {
  const { values } = parseArgs({
    options: {
      name: { type: "string" },
      slug: { type: "string" },
      password: { type: "string" },
      "telegram-token": { type: "string" },
    },
  });
  if (!values.name) fail('Missing --name. Example: npm run new-client -- --name "Kedai Makan Ali"');

  const { tenant, password } = await createClient(getStore(), {
    name: values.name,
    slug: values.slug,
    password: values.password,
    telegramBotToken: values["telegram-token"],
  });

  const base = appUrl() ?? "http://localhost:3000";
  console.log(`\n✔ Created "${tenant.settings.businessName}" in ${describeStore()}\n`);
  console.log(`  Tenant ID        ${tenant.id}`);
  console.log(`  Dashboard        ${base}/login`);
  console.log(`  Business ID      ${tenant.slug}`);
  console.log(`  Password         ${password}   ← give this to the owner`);
  console.log(`  Web demo         ${base}/demo?tenant=${tenant.slug}`);
  console.log(`  Telegram webhook ${base}/api/webhook/telegram/${tenant.id}`);
  console.log(`  WhatsApp webhook ${base}/api/webhook/whatsapp/${tenant.id}\n`);
  console.log("Next steps:");
  if (!values["telegram-token"]) {
    console.log(`  • Connect Telegram: npm run set-telegram-webhook -- --tenant ${tenant.slug} --token <BOT_TOKEN>`);
  } else {
    console.log(`  • Register webhook: npm run set-telegram-webhook -- --tenant ${tenant.slug}`);
  }
  console.log("  • Log in to the dashboard and edit the menu, hours, location and welcome message.\n");
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
