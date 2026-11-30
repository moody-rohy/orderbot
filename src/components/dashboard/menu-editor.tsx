"use client";

import { useState, useTransition } from "react";
import { EyeOff, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  deleteMenuItemAction,
  saveCategoryAction,
  saveMenuItemAction,
  toggleMenuItemAction,
  type ActionResult,
} from "@/app/dashboard/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import type { Category, MenuItem } from "@/core/domain";
import { formatRM } from "@/core/money";
import { cn } from "@/lib/utils";

type Run = (fn: () => Promise<ActionResult>) => void;

export function MenuEditor({ categories, items }: { categories: Category[]; items: MenuItem[] }) {
  const [message, setMessage] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const run: Run = (fn) =>
    startTransition(async () => {
      setMessage(await fn());
    });

  return (
    <div className="space-y-6">
      {message?.message && (
        <p
          role="status"
          className={cn(
            "rounded-md border px-3 py-2 text-sm",
            message.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800",
          )}
        >
          {message.message}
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

      <Card>
        <CardHeader className="font-semibold">Add a category</CardHeader>
        <CardContent>
          <form
            action={(fd) => run(() => saveCategoryAction(fd))}
            className="grid gap-3 sm:grid-cols-[1fr_1fr_6rem_auto]"
          >
            <Input name="nameEn" placeholder="Name (English) e.g. Desserts" required />
            <Input name="nameMs" placeholder="Nama (BM) e.g. Pencuci Mulut" required />
            <Input name="sortOrder" type="number" defaultValue={categories.length} aria-label="Sort order" />
            <Button type="submit" disabled={pending}>
              <Plus /> Add
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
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
            <Input name="nameEn" defaultValue={category.nameEn} className="w-44" required aria-label="Name (English)" />
            <Input name="nameMs" defaultValue={category.nameMs} className="w-44" required aria-label="Name (BM)" />
            <Input name="sortOrder" type="number" defaultValue={category.sortOrder} className="w-20" aria-label="Sort order" />
            <Label className="text-muted-foreground">
              <Checkbox name="hidden" defaultChecked={category.hidden} /> Hidden
            </Label>
            <Button size="sm" type="submit" disabled={pending}>
              Save
            </Button>
            <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(false)}>
              <X />
            </Button>
          </form>
        ) : (
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold">
              {category.nameEn} <span className="font-normal text-muted-foreground">/ {category.nameMs}</span>
            </h2>
            {category.hidden && <Badge variant="secondary">Hidden</Badge>}
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={`Edit ${category.nameEn}`}>
              <Pencil />
            </Button>
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="divide-y rounded-md border">
          {items.map((item) => (
            <ItemRow key={item.id} item={item} categories={categories} run={run} pending={pending} />
          ))}
          {items.length === 0 && <p className="p-3 text-sm text-muted-foreground">No items yet.</p>}
        </div>
        <ItemForm categoryId={category.id} categories={categories} run={run} pending={pending} nextSort={items.length} />
      </CardContent>
    </Card>
  );
}

function ItemRow({ item, categories, run, pending }: { item: MenuItem; categories: Category[]; run: Run; pending: boolean }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <div className="bg-muted/50 p-3">
        <ItemForm item={item} categoryId={item.categoryId} categories={categories} run={run} pending={pending} onDone={() => setEditing(false)} />
      </div>
    );
  }
  return (
    <div className={cn("flex flex-wrap items-center gap-3 p-3", item.hidden && "opacity-60")} data-testid="menu-item">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {item.nameEn}
          {item.hidden && <EyeOff className="ml-2 inline size-3.5 text-muted-foreground" aria-label="Hidden" />}
        </p>
        <p className="truncate text-sm text-muted-foreground">{item.nameMs}</p>
      </div>
      <span className="w-20 text-right font-medium tabular-nums">{formatRM(item.priceCents)}</span>
      <Button
        size="sm"
        variant={item.soldOut ? "destructive" : "outline"}
        disabled={pending}
        onClick={() => run(() => toggleMenuItemAction(item.id, "soldOut"))}
        className="w-28"
        data-testid="toggle-sold-out"
      >
        {item.soldOut ? "Sold out" : "Available"}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setEditing(true)} aria-label={`Edit ${item.nameEn}`}>
        <Pencil />
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={pending}
        aria-label={`Delete ${item.nameEn}`}
        onClick={() => {
          if (window.confirm(`Delete ${item.nameEn}? (Tip: “Hidden” keeps it for later.)`)) {
            run(() => deleteMenuItemAction(item.id));
          }
        }}
      >
        <Trash2 className="text-destructive" />
      </Button>
    </div>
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
  return (
    <form
      action={(fd) => {
        run(() => saveMenuItemAction(fd));
        onDone?.();
      }}
      className="grid items-center gap-2 sm:grid-cols-[1fr_1fr_6rem_9rem_auto]"
    >
      {item && <input type="hidden" name="id" value={item.id} />}
      <input type="hidden" name="sortOrder" value={item?.sortOrder ?? nextSort} />
      <Input name="nameEn" defaultValue={item?.nameEn} placeholder="New item (English)" required aria-label="Name (English)" />
      <Input name="nameMs" defaultValue={item?.nameMs} placeholder="Nama (BM)" aria-label="Name (BM)" />
      <Input
        name="price"
        inputMode="decimal"
        defaultValue={item ? (item.priceCents / 100).toFixed(2) : ""}
        placeholder="RM 0.00"
        required
        aria-label="Price (RM)"
      />
      <NativeSelect name="categoryId" defaultValue={categoryId} aria-label="Category">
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
              <Checkbox name="soldOut" defaultChecked={item.soldOut} /> Sold out
            </Label>
            <Label className="text-xs text-muted-foreground">
              <Checkbox name="hidden" defaultChecked={item.hidden} /> Hidden
            </Label>
          </>
        )}
        <Button size="sm" type="submit" disabled={pending}>
          {item ? "Save" : (
            <>
              <Plus /> Add item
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
