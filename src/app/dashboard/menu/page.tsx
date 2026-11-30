import { MenuEditor } from "@/components/dashboard/menu-editor";
import { requireTenant } from "@/server/auth";
import { getStore } from "@/server/store";

export const metadata = { title: "Menu — OrderBot" };

export default async function MenuPage() {
  const tenant = await requireTenant();
  const { categories, items } = await getStore().getMenu(tenant.id);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Menu</h1>
        <p className="text-sm text-muted-foreground">
          Changes go live in the chat immediately. Mark items “Sold out” during service instead of deleting them.
        </p>
      </div>
      <MenuEditor categories={categories} items={items} />
    </div>
  );
}
