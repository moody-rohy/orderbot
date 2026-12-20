"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { EyeOff, ListPlus, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  deleteMenuItemAction,
  deleteOptionAction,
  deleteOptionGroupAction,
  saveCategoryAction,
  saveMenuItemAction,
  saveOptionAction,
  saveOptionGroupAction,
  toggleMenuItemAction,
  toggleOptionSoldOutAction,
  type ActionResult,
} from "@/app/dashboard/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { Category, MenuItem, MenuOption, OptionGroup } from "@/core/domain";
import { formatRM } from "@/core/money";
import { shrinkImage } from "@/lib/shrink-image";
import { cn } from "@/lib/utils";
import type { DashStrings } from "@/lib/dash-i18n";
import { useDash } from "./dash-lang";

type Run = (fn: () => Promise<ActionResult>) => void;

export function MenuEditor({
  categories,
  items,
  optionGroups,
  options,
  canUploadPhotos = false,
  canEdit = true,
}: {
  categories: Category[];
  items: MenuItem[];
  optionGroups: OptionGroup[];
  options: MenuOption[];
  /** Photo upload needs Supabase Storage; local mode pastes a link. */
  canUploadPhotos?: boolean;
  /** false for staff: only the sold-out toggles. The server enforces this too. */
  canEdit?: boolean;
}) {
  const t = useDash();
  const [message, setMessage] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const run: Run = (fn) =>
    startTransition(async () => {
      setMessage(await fn());
    });

  return (
    <OptionsContext value={{ optionGroups, options, canUploadPhotos, canEdit }}>
      <div className="space-y-6">
        {message?.message && (
          <p
            role="status"
            className={cn(
              "rounded-md border px-3 py-2 text-sm",
              message.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800",
            )}
          >
            {t.tr(message.message)}
          </p>
        )}
  
        {categories.map((category) => (
          <CategoryCard
            key={category.id}
            category={category}
            categories={categories}
            items={items.filter((i) => i.categoryId === category.id)}
            run={run}
            pending={pending}
          />
        ))}

        {canEdit && (
        <Card>
          <CardHeader className="font-semibold">{t.addCategory}</CardHeader>
          <CardContent>
            <form
              action={(fd) => run(() => saveCategoryAction(fd))}
              className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_6rem_auto]"
            >
              <Input name="nameEn" placeholder={t.categoryNamePh} required />
              <Input name="nameMs" placeholder="Nama (BM) e.g. Pencuci Mulut" required />
              <Input name="nameZh" placeholder="中文 (optional) e.g. 甜品" aria-label={t.tr("Name (Chinese)")} />
              <Input name="sortOrder" type="number" defaultValue={categories.length} aria-label={t.tr("Sort order")} />
              <Button type="submit" disabled={pending}>
                <Plus /> {t.add}
              </Button>
            </form>
          </CardContent>
        </Card>
        )}
      </div>
    </OptionsContext>
  );
}

function CategoryCard({
  category,
  categories,
  items,
  run,
  pending,
}: {
  category: Category;
  categories: Category[];
  items: MenuItem[];
  run: Run;
  pending: boolean;
}) {
  const t = useDash();
  const { canEdit } = useOptions();
  const [editing, setEditing] = useState(false);
  return (
    <Card className={cn(category.hidden && "opacity-70")} data-testid="menu-category">
      <CardHeader>
        {editing ? (
          <form
            action={(fd) => {
              run(() => saveCategoryAction(fd));
              setEditing(false);
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <input type="hidden" name="id" value={category.id} />
            <Input name="nameEn" defaultValue={category.nameEn} className="w-44" required aria-label={t.tr("Name (English)")} />
            <Input name="nameMs" defaultValue={category.nameMs} className="w-44" required aria-label={t.tr("Name (BM)")} />
            <Input name="nameZh" defaultValue={category.nameZh ?? ""} className="w-32" placeholder="中文" aria-label={t.tr("Name (Chinese)")} />
            <Input name="sortOrder" type="number" defaultValue={category.sortOrder} className="w-20" aria-label={t.tr("Sort order")} />
            <Label className="text-muted-foreground">
              <Checkbox name="hidden" defaultChecked={category.hidden} /> {t.hidden}
            </Label>
            <Button size="sm" type="submit" disabled={pending}>
              {t.save}
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(false)}>
              <X />
            </Button>
          </form>
        ) : (
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold">
              {category.nameEn} <span className="font-normal text-muted-foreground">/ {category.nameMs}
                {category.nameZh && ` / ${category.nameZh}`}
              </span>
            </h2>
            {category.hidden && <Badge variant="secondary">{t.hidden}</Badge>}
            {canEdit && (
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={t.editLabel(category.nameEn)}>
                <Pencil />
              </Button>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="divide-y rounded-md border">
          {items.map((item) => (
            <ItemRow key={item.id} item={item} categories={categories} run={run} pending={pending} />
          ))}
          {items.length === 0 && <p className="p-3 text-sm text-muted-foreground">{t.noItems}</p>}
        </div>
        {canEdit && <ItemForm categoryId={category.id} categories={categories} run={run} pending={pending} nextSort={items.length} />}
      </CardContent>
    </Card>
  );
}

function ItemRow({ item, categories, run, pending }: { item: MenuItem; categories: Category[]; run: Run; pending: boolean }) {
  const t = useDash();
  const [editing, setEditing] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const { optionGroups, canEdit } = useOptions();
  const groupCount = optionGroups.filter((g) => g.itemId === item.id).length;
  if (editing) {
    return (
      <div className="bg-muted/50 p-3">
        <ItemForm item={item} categoryId={item.categoryId} categories={categories} run={run} pending={pending} onDone={() => setEditing(false)} />
      </div>
    );
  }
  return (
    <div data-testid="menu-item">
      <div className={cn("flex flex-wrap items-center gap-3 p-3", item.hidden && "opacity-60")}>
        {item.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- any https host, small thumbnail
          <img src={item.imageUrl} alt={t.photoOf(item.nameEn)} className="size-10 rounded object-cover" data-testid="item-photo" />
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">
            {item.nameEn}
            {item.hidden && <EyeOff className="ml-2 inline size-3.5 text-muted-foreground" aria-label={t.tr("Hidden")} />}
          </p>
          <p className="truncate text-sm text-muted-foreground">
            {item.nameMs}
            {item.nameZh && ` · ${item.nameZh}`}
          </p>
        </div>
        {item.stock != null && (
          <span className="text-xs text-muted-foreground tabular-nums" data-testid="item-stock-left">
            {item.stock} {t.tr("left")}
          </span>
        )}
        <span className="w-20 text-right font-medium tabular-nums">{formatRM(item.priceCents)}</span>
        <Button
          size="sm"
          variant={item.soldOut ? "destructive" : "outline"}
          disabled={pending}
          onClick={() => run(() => toggleMenuItemAction(item.id, "soldOut"))}
          className="w-28"
          data-testid="toggle-sold-out"
        >
          {item.soldOut ? t.soldOut : t.available}
        </Button>
        <Button
          size="sm"
          variant={showOptions ? "secondary" : "ghost"}
          onClick={() => setShowOptions((v) => !v)}
          aria-expanded={showOptions}
          aria-label={t.optionsFor(item.nameEn)}
          data-testid="toggle-options"
        >
          <ListPlus /> {t.options}{groupCount > 0 && ` (${groupCount})`}
        </Button>
        {canEdit && (
        <>
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={t.editLabel(item.nameEn)}>
          <Pencil />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={pending}
          aria-label={t.deleteLabel(item.nameEn)}
          onClick={() => {
            if (window.confirm(t.confirmDeleteItem(item.nameEn))) {
              run(() => deleteMenuItemAction(item.id));
            }
          }}
        >
          <Trash2 className="text-destructive" />
        </Button>
        </>
        )}
      </div>
      {showOptions && <OptionsPanel item={item} run={run} pending={pending} />}
    </div>
  );
}

// ---------- Item options ----------

const OptionsContext = createContext<{ optionGroups: OptionGroup[]; options: MenuOption[]; canUploadPhotos?: boolean; canEdit?: boolean }>({
  optionGroups: [],
  options: [],
  canEdit: true,
});
const useOptions = () => useContext(OptionsContext);

const choiceRule = (g: { min: number; max: number }, t: DashStrings) =>
  g.max === 1
    ? g.min === 1
      ? t.ruleRequiredOne
      : t.ruleOptionalOne
    : g.min === 0
      ? t.ruleUpTo(g.max)
      : t.ruleRange(g.min, g.max);

function OptionsPanel({ item, run, pending }: { item: MenuItem; run: Run; pending: boolean }) {
  const { optionGroups, options, canEdit } = useOptions();
  const groups = optionGroups.filter((g) => g.itemId === item.id).sort((a, b) => a.sortOrder - b.sortOrder);
  return (
    <div className="space-y-3 border-t bg-muted/30 p-3" data-testid="options-panel">
      <p className="text-xs text-muted-foreground">
        Customers choose these in the chat after tapping {item.nameEn}. Extra prices are added to the item price.
      </p>
      {groups.map((group) => (
        <OptionGroupCard
          key={group.id}
          group={group}
          options={options.filter((o) => o.groupId === group.id).sort((a, b) => a.sortOrder - b.sortOrder)}
          run={run}
          pending={pending}
        />
      ))}
      {canEdit && <OptionGroupForm itemId={item.id} nextSort={groups.length} run={run} pending={pending} />}
    </div>
  );
}

function OptionGroupCard({ group, options, run, pending }: { group: OptionGroup; options: MenuOption[]; run: Run; pending: boolean }) {
  const t = useDash();
  const { canEdit } = useOptions();
  const [editing, setEditing] = useState(false);
  return (
    <div className="rounded-md border bg-background" data-testid="option-group">
      <div className="flex flex-wrap items-center gap-2 border-b p-2">
        {editing ? (
          <OptionGroupForm group={group} itemId={group.itemId} run={run} pending={pending} onDone={() => setEditing(false)} />
        ) : (
          <>
            <p className="flex-1 font-medium">
              {group.nameEn} <span className="font-normal text-muted-foreground">/ {group.nameMs}
                {group.nameZh && ` / ${group.nameZh}`}
              </span>
            </p>
            <Badge variant="secondary">{choiceRule(group, t)}</Badge>
            {canEdit && (
            <>
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={t.editLabel(group.nameEn)}>
              <Pencil />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              aria-label={t.deleteLabel(group.nameEn)}
              onClick={() => {
                if (window.confirm(t.confirmDeleteGroup(group.nameEn))) {
                  run(() => deleteOptionGroupAction(group.id));
                }
              }}
            >
              <Trash2 className="text-destructive" />
            </Button>
            </>
            )}
          </>
        )}
      </div>
      <div className="divide-y">
        {options.map((option) => (
          <OptionRow key={option.id} option={option} run={run} pending={pending} />
        ))}
        {options.length === 0 && <p className="p-2 text-sm text-muted-foreground">{t.noOptions}</p>}
      </div>
      {canEdit && (
        <div className="border-t p-2">
          <OptionForm groupId={group.id} nextSort={options.length} run={run} pending={pending} />
        </div>
      )}
    </div>
  );
}

function OptionRow({ option, run, pending }: { option: MenuOption; run: Run; pending: boolean }) {
  const t = useDash();
  const { canEdit } = useOptions();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <div className="p-2">
        <OptionForm option={option} groupId={option.groupId} run={run} pending={pending} onDone={() => setEditing(false)} />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 p-2 text-sm" data-testid="option-row">
      <p className="min-w-0 flex-1 truncate">
        {option.nameEn} <span className="text-muted-foreground">/ {option.nameMs}</span>
      </p>
      <span className="w-20 text-right tabular-nums text-muted-foreground">
        {option.priceDeltaCents > 0 ? `+${formatRM(option.priceDeltaCents)}` : "—"}
      </span>
      <Button
        size="sm"
        variant={option.soldOut ? "destructive" : "outline"}
        disabled={pending}
        onClick={() => run(() => toggleOptionSoldOutAction(option.id))}
        className="w-28"
      >
        {option.soldOut ? t.soldOut : t.available}
      </Button>
      {canEdit && (
        <>
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={t.editLabel(option.nameEn)}>
            <Pencil />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            aria-label={t.deleteLabel(option.nameEn)}
            onClick={() => {
              if (window.confirm(t.confirmDeleteOption(option.nameEn))) run(() => deleteOptionAction(option.id));
            }}
          >
            <Trash2 className="text-destructive" />
          </Button>
        </>
      )}
    </div>
  );
}

function OptionGroupForm({
  group,
  itemId,
  nextSort = 0,
  run,
  pending,
  onDone,
}: {
  group?: OptionGroup;
  itemId: string;
  nextSort?: number;
  run: Run;
  pending: boolean;
  onDone?: () => void;
}) {
  const t = useDash();
  return (
    <form
      action={(fd) => {
        run(() => saveOptionGroupAction(fd));
        onDone?.();
      }}
      className="grid w-full items-center gap-2 sm:grid-cols-[1fr_1fr_1fr_5rem_5rem_auto]"
    >
      {group && <input type="hidden" name="id" value={group.id} />}
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="sortOrder" value={group?.sortOrder ?? nextSort} />
      <Input name="nameEn" defaultValue={group?.nameEn} placeholder={t.newChoicePh} required aria-label={t.tr("Choice name (English)")} />
      <Input name="nameMs" defaultValue={group?.nameMs} placeholder="Nama (BM) e.g. Gula" aria-label={t.tr("Choice name (BM)")} />
      <Input name="nameZh" defaultValue={group?.nameZh ?? ""} placeholder="中文 e.g. 甜度" aria-label={t.tr("Choice name (Chinese)")} />
      <Input name="min" type="number" min={0} max={10} defaultValue={group?.min ?? 1} aria-label={t.tr("Must pick at least")} title={t.tr("Must pick at least (0 = optional)")} />
      <Input name="max" type="number" min={1} max={10} defaultValue={group?.max ?? 1} aria-label={t.tr("Can pick at most")} title={t.tr("Can pick at most")} />
      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" disabled={pending}>
          {group ? t.save : (
            <>
              <Plus /> {t.addChoice}
            </>
          )}
        </Button>
        {onDone && (
          <Button size="sm" variant="ghost" type="button" onClick={onDone}>
            <X />
          </Button>
        )}
      </div>
      {!group && (
        <p className="text-xs text-muted-foreground sm:col-span-5">
          “At least” 1 and “at most” 1 = must pick one (e.g. Hot / Ice). “At least” 0 = optional (e.g. add-ons).
        </p>
      )}
    </form>
  );
}

function OptionForm({
  option,
  groupId,
  nextSort = 0,
  run,
  pending,
  onDone,
}: {
  option?: MenuOption;
  groupId: string;
  nextSort?: number;
  run: Run;
  pending: boolean;
  onDone?: () => void;
}) {
  const t = useDash();
  return (
    <form
      action={(fd) => {
        run(() => saveOptionAction(fd));
        onDone?.();
      }}
      className="grid items-center gap-2 sm:grid-cols-[1fr_1fr_1fr_6rem_auto]"
    >
      {option && <input type="hidden" name="id" value={option.id} />}
      <input type="hidden" name="groupId" value={groupId} />
      <input type="hidden" name="sortOrder" value={option?.sortOrder ?? nextSort} />
      {option?.soldOut && <input type="hidden" name="soldOut" value="on" />}
      <Input name="nameEn" defaultValue={option?.nameEn} placeholder={t.newOptionPh} required aria-label={t.tr("Option name (English)")} />
      <Input name="nameMs" defaultValue={option?.nameMs} placeholder="Nama (BM) e.g. Ais" aria-label={t.tr("Option name (BM)")} />
      <Input name="nameZh" defaultValue={option?.nameZh ?? ""} placeholder="中文 e.g. 冰" aria-label={t.tr("Option name (Chinese)")} />
      <Input
        name="price"
        inputMode="decimal"
        defaultValue={option ? (option.priceDeltaCents / 100).toFixed(2) : ""}
        placeholder="+RM 0.00"
        aria-label={t.tr("Extra price (RM)")}
      />
      <div className="flex items-center gap-2">
        <Button size="sm" type="submit" variant="outline" disabled={pending}>
          {option ? "Save" : (
            <>
              <Plus /> {t.addOption}
            </>
          )}
        </Button>
        {onDone && (
          <Button size="sm" variant="ghost" type="button" onClick={onDone}>
            <X />
          </Button>
        )}
      </div>
    </form>
  );
}

function ItemForm({
  item,
  categoryId,
  categories,
  run,
  pending,
  nextSort = 0,
  onDone,
}: {
  item?: MenuItem;
  categoryId: string;
  categories: Category[];
  run: Run;
  pending: boolean;
  nextSort?: number;
  onDone?: () => void;
}) {
  const t = useDash();
  const { canUploadPhotos } = useContext(OptionsContext);
  return (
    <form
      action={(fd) => {
        run(async () => {
          const photo = fd.get("photo");
          if (photo instanceof File && photo.size > 0) fd.set("photo", await shrinkImage(photo));
          return saveMenuItemAction(fd);
        });
        onDone?.();
      }}
      className="grid items-center gap-2 sm:grid-cols-[1fr_1fr_1fr_6rem_9rem_auto]"
    >
      {item && <input type="hidden" name="id" value={item.id} />}
      <input type="hidden" name="sortOrder" value={item?.sortOrder ?? nextSort} />
      <Input name="nameEn" defaultValue={item?.nameEn} placeholder={t.newItemPh} required aria-label={t.tr("Name (English)")} />
      <Input name="nameMs" defaultValue={item?.nameMs} placeholder="Nama (BM)" aria-label={t.tr("Name (BM)")} />
      <Input name="nameZh" defaultValue={item?.nameZh ?? ""} placeholder={t.zhOptional} aria-label={t.tr("Name (Chinese)")} />
      <Input
        name="price"
        inputMode="decimal"
        defaultValue={item ? (item.priceCents / 100).toFixed(2) : ""}
        placeholder="RM 0.00"
        required
        aria-label={t.tr("Price (RM)")}
      />
      <Input
        name="stock"
        type="number"
        min={0}
        max={9999}
        defaultValue={item?.stock ?? ""}
        placeholder={t.tr("Stock (blank = not counted)")}
        aria-label={t.tr("Stock (blank = not counted)")}
        data-testid={item ? "item-stock-edit" : "item-stock"}
      />
      <Input name="descriptionEn" defaultValue={item?.descriptionEn ?? ""} maxLength={200} placeholder={t.tr("Description (optional)")} aria-label={t.tr("Description (English)")} className="sm:col-span-2" />
      <Input name="descriptionMs" defaultValue={item?.descriptionMs ?? ""} maxLength={200} placeholder={t.tr("Penerangan (BM, optional)")} aria-label={t.tr("Description (BM)")} className="sm:col-span-2" />
      <NativeSelect name="categoryId" defaultValue={categoryId} aria-label={t.tr("Category")}>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nameEn}
          </option>
        ))}
      </NativeSelect>
      <div className="flex items-center gap-2">
        {item && (
          <>
            <Label className="text-xs text-muted-foreground">
              <Checkbox name="soldOut" defaultChecked={item.soldOut} /> {t.soldOut}
            </Label>
            <Label className="text-xs text-muted-foreground">
              <Checkbox name="hidden" defaultChecked={item.hidden} /> {t.hidden}
            </Label>
          </>
        )}
        <Button size="sm" type="submit" disabled={pending}>
          {item ? "Save" : (
            <>
              <Plus /> {t.addItem}
            </>
          )}
        </Button>
        {onDone && (
          <Button size="sm" variant="ghost" type="button" onClick={onDone}>
            <X />
          </Button>
        )}
      </div>
      {item && (
        <div className="flex flex-wrap items-center gap-2 sm:col-span-6">
          {item.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- any https host, small thumbnail
            <img src={item.imageUrl} alt="" className="size-10 rounded object-cover" />
          )}
          <Input
            name="imageUrl"
            defaultValue={item.imageUrl ?? ""}
            placeholder={t.photoLinkPh}
            aria-label={t.tr("Photo link")}
            className="max-w-md"
          />
          {canUploadPhotos && (
            <Input name="photo" type="file" accept="image/jpeg,image/png,image/webp" aria-label={t.tr("Upload photo")} className="max-w-xs" />
          )}
        </div>
      )}
    </form>
  );
}
