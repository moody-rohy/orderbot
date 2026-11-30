/**
 * Seeds the demo business "Mamak Corner @ Bukit Jalil" (menu + ~60 orders).
 *   npm run seed
 * Uses Supabase when configured in .env.local, otherwise the local JSON store.
 */
import { DEMO_PASSWORD } from "@/server/seed/demo-data";
import { seedDemoTenant } from "@/server/seed/seed";
import { getStore } from "@/server/store";
import { describeStore } from "./_shared";

async function main() {
  const store = getStore();
  const tenant = await seedDemoTenant(store); // no-op if it already exists
  console.log(`\n✔ Demo business ready in ${describeStore()}`);
  console.log(`  Name:      ${tenant.settings.businessName}`);
  console.log(`  Tenant ID: ${tenant.id}`);
  console.log(`  Dashboard: /login → business "${tenant.slug}", password "${DEMO_PASSWORD}"\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
