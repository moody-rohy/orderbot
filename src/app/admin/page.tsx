import Link from "next/link";
import { adminLogout } from "@/app/admin/actions";
import { ClientList, type ClientRow } from "@/components/admin/client-list";
import { AdminLogin } from "@/components/admin/admin-login";
import { NewClientForm } from "@/components/admin/new-client-form";
import { Logo } from "@/components/brand/logo";
import { myStartOfDay } from "@/core/time";
import { isAdmin, isAdminConfigured } from "@/server/admin-auth";
import { getStore } from "@/server/store";

export const dynamic = "force-dynamic";
export const metadata = { title: "Admin — OrderBot", robots: { index: false } };

async function loadClients(): Promise<ClientRow[]> {
  const store = getStore();
  const since = myStartOfDay(new Date(), 6);
  const tenants = await store.listTenants();
  return Promise.all(
    tenants.map(async (t) => ({
      id: t.id,
      name: t.settings.businessName,
      slug: t.slug,
      createdAt: t.createdAt,
      telegram: Boolean(t.telegramBotToken),
      plan: t.plan,
      status: t.status,
      trialEndsAt: t.trialEndsAt,
      billingNote: t.billingNote,
      ordersThisWeek: (await store.listOrders(t.id, { since })).length,
    })),
  );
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

  const clients = await loadClients();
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
    </Shell>
  );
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
