import { MenuEditor } from "@/components/dashboard/menu-editor";
import { can } from "@/core/permissions";
import { requireSession } from "@/server/auth";
import { isSupabaseMode } from "@/server/env";
import { getDashStrings } from "@/server/dash-lang";
import { getStore } from "@/server/store";

export const metadata = { title: "Menu — OrderBot" };

export default async function MenuPage() {
  const t = await getDashStrings();
  const { tenant, role } = await requireSession("soldOut");
  const { categories, items, optionGroups, options } = await getStore().getMenu(tenant.id);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="display text-4xl text-pandan-deep">{t.tr("Menu")}</h1>
        <p className="text-sm text-muted-foreground">
          {t.tr("Changes go live in the chat immediately. Mark items “Sold out” during service instead of deleting them.")}
        </p>
        <a href={`/m/${tenant.slug}`} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-pandan underline-offset-2 hover:underline" data-testid="public-menu-link">
          {t.tr("Public menu page to share")} ↗
        </a>
      </div>
      <MenuEditor categories={categories} items={items} optionGroups={optionGroups} options={options} canUploadPhotos={isSupabaseMode()}
        canEdit={can(role, "menu")}
      />
    </div>
  );
}
