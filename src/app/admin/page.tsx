import Link from "next/link";
import { adminLogout } from "@/app/admin/actions";
import { ClientList, type ClientRow } from "@/components/admin/client-list";
import { AdminLogin } from "@/components/admin/admin-login";
import { NewClientForm } from "@/components/admin/new-client-form";
import { ReconnectWebhooks } from "@/components/admin/reconnect-webhooks";
import { Logo } from "@/components/brand/logo";
import { sortByAttention } from "@/core/admin-overview";
import { myStartOfDay } from "@/core/time";
import { isAdmin, isAdminConfigured } from "@/server/admin-auth";
import { ALERT_LABELS, type AlertEvent } from "@/server/alerts";
import { botConnected } from "@/server/bot-health";
import { getStore } from "@/server/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin — OrderBot", robots: { index: false } };

async function loadClients(): Promise<ClientRow[]> {
  const store = getStore();
  const since = myStartOfDay(new Date(), 6);
  const tenants = await store.listTenants();
  const rows = await Promise.all(
    tenants.map(async (t) => {
      const [week, [last], connected] = await Promise.all([
        store.listOrders(t.id, { since }),
        store.listOrders(t.id, { limit: 1 }),
        botConnected(t),
      ]);
      const counted = week.filter((o) => o.status !== "cancelled");
      return {
        id: t.id,
        name: t.settings.businessName,
        slug: t.slug,
        createdAt: t.createdAt,
        botConnected: connected,
        plan: t.plan,
        status: t.status,
        trialEndsAt: t.trialEndsAt,
        billingNote: t.billingNote,
        ordersThisWeek: counted.length,
        revenueThisWeekCents: counted.reduce((sum, o) => sum + o.totalCents, 0),
        lastOrderAt: last?.createdAt ?? null,
      };
    }),
  );
  return sortByAttention(rows, new Date());
}

export default async function AdminPage() {
  if (!isAdminConfigured()) {
    return (
      <Shell>
        <div className="slip mx-auto max-w-lg p-8">
          <h1 className="display text-3xl">Admin is switched off</h1>
          <p className="mt-3 text-ink/70">
            Add an environment variable called <code className="font-semibold">ADMIN_PASSWORD</code> in Vercel (Project
            Settings, Environment Variables), then redeploy. Pick a long password only you know.
          </p>
        </div>
      </Shell>
    );
  }

  if (!(await isAdmin())) {
    return (
      <Shell>
        <div className="slip mx-auto max-w-sm p-8">
          <h1 className="display mb-1 text-3xl">Admin</h1>
          <p className="mb-6 text-sm text-ink/60">Add and manage the shops that use OrderBot.</p>
          <AdminLogin />
        </div>
      </Shell>
    );
  }

  const [clients, alerts, audit] = await Promise.all([loadClients(), getStore().listAdminAlerts(20), getStore().listAudit(20)]);
  return (
    <Shell signedIn>
      <section>
        <h1 className="signboard text-5xl text-pandan-deep">Add a shop</h1>
        <p className="mt-2 mb-8 text-ink/70">Creates the shop, its starter menu and the owner’s login in one go.</p>
        <NewClientForm />
      </section>
      <section className="mt-16">
        <h2 className="display mb-4 text-3xl text-pandan-deep">Shops ({clients.length})</h2>
        <ClientList clients={clients} />
      </section>
      <section className="mt-16">
        <h2 className="display mb-4 text-3xl text-pandan-deep">Telegram webhooks</h2>
        <ReconnectWebhooks />
      </section>
      <section className="mt-16" data-testid="audit-log">
        <h2 className="display mb-1 text-3xl text-pandan-deep">Support logins</h2>
        <p className="mb-4 text-sm text-ink/60">Every “Open as shop” is recorded here and can&apos;t be edited.</p>
        {audit.length === 0 ? (
          <p className="slip p-5 text-ink/60">None yet.</p>
        ) : (
          <ul className="slip divide-y divide-ink/10">
            {audit.map((a) => (
              <li key={a.id} className="flex flex-wrap gap-x-3 p-4 text-sm" data-testid="audit-entry">
                <span className="font-semibold">{a.action === "support_login" ? "Opened dashboard" : a.action === "support_logout" ? "Ended support login" : a.action}</span>
                <span className="text-ink/60">{a.details}</span>
                <span className="ml-auto text-ink/50">{mytDateTime(a.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="mt-16" data-testid="admin-alerts">
        <h2 className="display mb-1 text-3xl text-pandan-deep">Recent problems</h2>
        <p className="mb-4 text-sm text-ink/60">
          {process.env.ADMIN_ALERT_BOT_TOKEN && process.env.ADMIN_ALERT_CHAT_ID
            ? "Each one is also sent to your Telegram, at most once per shop and kind every 30 minutes."
            : "Set ADMIN_ALERT_BOT_TOKEN and ADMIN_ALERT_CHAT_ID in Vercel to get these on Telegram too."}
        </p>
        {alerts.length === 0 ? (
          <p className="slip p-5 text-ink/60">No problems recorded. 🎉</p>
        ) : (
          <ul className="slip divide-y divide-ink/10">
            {alerts.map((a) => (
              <li key={`${a.scope}:${a.event}`} className="p-4 text-sm" data-testid="admin-alert">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <span className="font-semibold">{ALERT_LABELS[a.event as AlertEvent] ?? a.event}</span>
                  <span className="text-ink/60">{a.tenantSlug || "all shops"}</span>
                  {a.count > 1 && <span className="text-ink/60">×{a.count}</span>}
                  <span className="ml-auto text-ink/50">{mytDateTime(a.lastAt)}</span>
                </div>
                {a.details && <p className="mt-1 break-all font-mono text-xs text-ink/70">{a.details}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </Shell>
  );
}

function mytDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-MY", { timeZone: "Asia/Kuala_Lumpur", dateStyle: "medium", timeStyle: "short" });
}

function Shell({ children, signedIn }: { children: React.ReactNode; signedIn?: boolean }) {
  return (
    <div className="flex-1">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Link href="/" aria-label="OrderBot home">
          <Logo />
        </Link>
        {signedIn && (
          <form action={adminLogout}>
            <button className="rounded-lg px-3 py-2 text-sm font-semibold text-ink/70 hover:bg-white">Log out of admin</button>
          </form>
        )}
      </header>
      <main className="mx-auto max-w-6xl px-5 pt-6 pb-20">{children}</main>
    </div>
  );
}
