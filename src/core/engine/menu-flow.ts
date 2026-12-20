import { itemDescription, itemName, lineLabel, type MenuItem, type MenuOption, type OptionGroup } from "../domain";
import { formatRM } from "../money";
import { formatMYTime, myStartOfDay, myWeekday, orderingStatus } from "../time";
import type { Button, CartLine } from "./types";
import { lineKey, chunk } from "./helpers";
import { SessionBase } from "./session-base";

/** Categories, items, item options and the cart. */
export abstract class MenuFlow extends SessionBase {
  protected visibleCategories() {
    const { categories, items } = this.ctx.menu;
    return categories
      .filter((c) => !c.hidden && items.some((i) => i.categoryId === c.id && !i.hidden))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  protected showCategories() {
    const rows = chunk(
      this.visibleCategories().map((c) => ({ label: itemName(c, this.lang), payload: `cat:${c.id}` })),
      2,
    );
    rows.push([{ label: this.cartLabel(), payload: "cart" }, { label: this.s.btnMainMenu, payload: "home" }]);
    this.say(this.s.pickCategory, rows);
  }

  protected showCategory(categoryId: string) {
    const category = this.ctx.menu.categories.find((c) => c.id === categoryId && !c.hidden);
    if (!category) return this.showCategories();

    const items = this.ctx.menu.items
      .filter((i) => i.categoryId === category.id && !i.hidden)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const rows: Button[][] = items.map((item) => [
      {
        label: `${itemName(item, this.lang)} · ${formatRM(item.priceCents)}${item.soldOut || this.optionsUnavailable(item.id) ? this.s.soldOutSuffix : ""}`,
        payload: `add:${item.id}`,
      },
    ]);
    rows.push([{ label: this.s.btnBackToMenu, payload: "menu" }, { label: this.cartLabel(), payload: "cart" }]);
    const described = items
      .map((i) => ({ i, d: itemDescription(i, this.lang) }))
      .filter((x) => x.d && !x.i.soldOut)
      .map((x) => `• *${itemName(x.i, this.lang)}*: ${x.d}`);
    this.say([this.s.pickItem(itemName(category, this.lang)), ...(described.length ? ["", ...described] : [])].join("\n"), rows);
  }

  // ---------- Cart ----------

  protected findItem(itemId: string): MenuItem | undefined {
    return this.ctx.menu.items.find((i) => i.id === itemId && !i.hidden);
  }

  // ---------- Item options ----------

  /** The item's option groups, in display order. */
  protected groupsFor(itemId: string): OptionGroup[] {
    return this.ctx.menu.optionGroups
      .filter((g) => g.itemId === itemId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  }

  /** All of a group's options, sold-out ones included, so button indices stay stable. */
  protected optionsFor(groupId: string): MenuOption[] {
    return this.ctx.menu.options
      .filter((o) => o.groupId === groupId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  }

  /** How many a customer may pick: the group's max, capped by what's still available. */
  protected effectiveMax(group: OptionGroup): number {
    return Math.min(group.max, this.optionsFor(group.id).filter((o) => !o.soldOut).length);
  }

  /** An item can't be ordered if a required group has too few options left. */
  protected optionsUnavailable(itemId: string): boolean {
    return this.groupsFor(itemId).some((g) => this.effectiveMax(g) < g.min);
  }

  /** The line's options, in group then option order. */
  protected lineOptions(line: { itemId: string; optionIds: string[] }): MenuOption[] {
    const chosen = new Set(line.optionIds);
    return this.groupsFor(line.itemId).flatMap((g) => this.optionsFor(g.id).filter((o) => chosen.has(o.id)));
  }

  protected lineUnitPrice(item: MenuItem, line: CartLine): number {
    return item.priceCents + this.lineOptions(line).reduce((sum, o) => sum + o.priceDeltaCents, 0);
  }

  protected lineName(item: MenuItem, line: CartLine): string {
    return lineLabel({ nameEn: item.nameEn, nameMs: item.nameMs, nameZh: item.nameZh, options: this.lineOptions(line) }, this.lang);
  }

  /** The item is orderable and the chosen options still exist, are available and fit every group. */
  protected validLine(line: CartLine): boolean {
    const item = this.findItem(line.itemId);
    if (!item || item.soldOut) return false;
    const groups = this.groupsFor(item.id);
    const chosen = new Set(line.optionIds);
    if (chosen.size !== line.optionIds.length) return false;
    let matched = 0;
    for (const g of groups) {
      const picked = this.optionsFor(g.id).filter((o) => chosen.has(o.id));
      if (picked.some((o) => o.soldOut)) return false;
      if (picked.length < g.min || picked.length > g.max) return false;
      matched += picked.length;
    }
    return matched === chosen.size;
  }

  protected addItem(itemId: string) {
    const item = this.findItem(itemId);
    if (!item) return this.showCategories();
    if (item.soldOut || this.optionsUnavailable(item.id)) {
      this.say(this.s.itemSoldOut(itemName(item, this.lang)), [
        [{ label: this.s.btnBackToMenu, payload: `cat:${item.categoryId}` }],
      ]);
      return;
    }

    const first = this.replies.length;
    if (this.groupsFor(item.id).length === 0) {
      this.addLine(item, []);
    } else {
      this.state.pendingLine = { itemId: item.id, optionIds: [], groupIdx: 0 };
      this.state.step = "choosingOptions";
      this.showOptionGroup();
    }
    // The item's photo goes on its first reply (the first option question, or "added to cart").
    const reply = this.replies[first];
    if (item.imageUrl && reply && !reply.imageUrl) reply.imageUrl = item.imageUrl;
  }

  /** The pending item and its current group, or null (and back to the menu) if either vanished. */
  protected pending(): { item: MenuItem; group: OptionGroup; groupIdx: number } | null {
    const p = this.state.pendingLine;
    const item = p ? this.findItem(p.itemId) : undefined;
    const group = p && item ? this.groupsFor(item.id)[p.groupIdx] : undefined;
    if (!p || !item || !group || item.soldOut || this.optionsUnavailable(item.id)) {
      this.state.pendingLine = null;
      if (this.state.step === "choosingOptions") this.state.step = "browsing";
      if (item) {
        this.say(this.s.itemSoldOut(itemName(item, this.lang)), [
          [{ label: this.s.btnBackToMenu, payload: `cat:${item.categoryId}` }],
        ]);
      } else {
        this.showCategories();
      }
      return null;
    }
    return { item, group, groupIdx: p.groupIdx };
  }

  protected showOptionGroup() {
    const current = this.pending();
    if (!current) return;
    const { item, group, groupIdx } = current;
    const s = this.s;
    const max = this.effectiveMax(group);
    const selected = new Set(this.state.pendingLine!.optionIds);
    const options = this.optionsFor(group.id);
    const pickedHere = options.filter((o) => selected.has(o.id)).length;

    const hint =
      max === 1
        ? group.min === 0
          ? s.chooseOneOptional
          : s.chooseOne
        : group.min === 0
          ? s.chooseUpTo(max)
          : s.chooseRange(group.min, max);

    const rows: Button[][] = options.map((o, i) => [
      {
        label:
          (selected.has(o.id) ? "✅ " : "") +
          itemName(o, this.lang) +
          (o.priceDeltaCents > 0 ? ` (+${formatRM(o.priceDeltaCents)})` : "") +
          (o.soldOut ? s.soldOutSuffix : ""),
        payload: `opt:${groupIdx}:${i}`,
      },
    ]);
    const last: Button[] = [];
    if (max > 1) last.push({ label: pickedHere === 0 && group.min === 0 ? s.btnSkip : s.btnDone, payload: `optdone:${groupIdx}` });
    else if (group.min === 0) last.push({ label: s.btnSkip, payload: `optdone:${groupIdx}` });
    last.push({ label: s.btnBack, payload: "optback" });
    rows.push(last);

    this.say(s.optionPrompt(itemName(item, this.lang), itemName(group, this.lang), hint), rows);
  }

  protected chooseOption(arg: string) {
    const current = this.pending();
    if (!current) return;
    const { group, groupIdx } = current;
    const [g, o] = arg.split(":").map((n) => Number.parseInt(n, 10));
    const option = this.optionsFor(group.id)[o];
    // A tap on an older message: just show the current question again.
    if (g !== groupIdx || !option) return this.showOptionGroup();
    if (option.soldOut) {
      this.say(this.s.itemSoldOut(itemName(option, this.lang)));
      return this.showOptionGroup();
    }

    const p = this.state.pendingLine!;
    const groupIds = new Set(this.optionsFor(group.id).map((x) => x.id));
    const others = p.optionIds.filter((id) => !groupIds.has(id));
    const here = p.optionIds.filter((id) => groupIds.has(id));
    const max = this.effectiveMax(group);

    if (max <= 1) {
      p.optionIds = [...others, option.id];
      return this.advanceGroup();
    }
    if (here.includes(option.id)) {
      p.optionIds = [...others, ...here.filter((id) => id !== option.id)];
    } else if (here.length >= max) {
      this.say(this.s.optionMax(max));
    } else {
      p.optionIds = [...others, ...here, option.id];
    }
    this.showOptionGroup();
  }

  protected finishGroup(arg: string) {
    const current = this.pending();
    if (!current) return;
    const { group, groupIdx } = current;
    if (Number.parseInt(arg, 10) !== groupIdx) return this.showOptionGroup();
    const groupIds = new Set(this.optionsFor(group.id).map((x) => x.id));
    const count = this.state.pendingLine!.optionIds.filter((id) => groupIds.has(id)).length;
    if (count < group.min) {
      this.say(this.s.optionNeedMore(group.min));
      return this.showOptionGroup();
    }
    this.advanceGroup();
  }

  protected advanceGroup() {
    const p = this.state.pendingLine!;
    const item = this.findItem(p.itemId)!;
    if (p.groupIdx + 1 < this.groupsFor(item.id).length) {
      p.groupIdx += 1;
      return this.showOptionGroup();
    }
    this.state.pendingLine = null;
    this.state.step = "browsing";
    this.addLine(item, p.optionIds);
  }

  protected abandonOptions() {
    const p = this.state.pendingLine;
    this.state.pendingLine = null;
    if (this.state.step === "choosingOptions") this.state.step = "browsing";
    const item = p ? this.findItem(p.itemId) : undefined;
    if (item) return this.showCategory(item.categoryId);
    this.showCategories();
  }

  // ---------- Cart lines ----------

  /** Same item with the same options merges into one line. */
  /** Portions of this item already in the cart, across option choices. */
  protected inCart(itemId: string): number {
    return this.state.cart.filter((l) => l.itemId === itemId).reduce((n, l) => n + l.qty, 0);
  }

  /** True (and says so) when one more would go past the item's stock count. */
  protected overStock(item: MenuItem): boolean {
    if (item.stock == null || this.inCart(item.id) < item.stock) return false;
    this.say(this.s.onlyLeft(itemName(item, this.lang), item.stock), [[{ label: this.cartLabel(), payload: "cart" }]]);
    return true;
  }

  /** Trims cart lines down to each item's stock (latest lines first). Returns the names trimmed. */
  protected capToStock(): string[] {
    const trimmed: string[] = [];
    for (const item of this.ctx.menu.items) {
      if (item.stock == null) continue;
      let over = this.inCart(item.id) - item.stock;
      if (over <= 0) continue;
      trimmed.push(this.s.onlyLeft(itemName(item, this.lang), item.stock));
      for (const line of [...this.state.cart].reverse()) {
        if (line.itemId !== item.id || over <= 0) continue;
        const cut = Math.min(line.qty, over);
        line.qty -= cut;
        over -= cut;
      }
    }
    this.state.cart = this.state.cart.filter((l) => l.qty > 0);
    return trimmed;
  }

  protected addLine(item: MenuItem, optionIds: string[]) {
    if (this.overStock(item)) return;
    const candidate: CartLine = { itemId: item.id, qty: 1, optionIds: [...optionIds].sort() };
    const key = lineKey(candidate);
    let line = this.state.cart.find((l) => lineKey(l) === key);
    if (line) line.qty = Math.min(line.qty + 1, 99);
    else {
      line = candidate;
      this.state.cart.push(line);
    }

    const { count, subtotal } = this.cartTotals();
    this.say(this.s.itemAdded(this.lineName(item, line), line.qty, count, formatRM(subtotal)), [
      [{ label: `➕ ${itemName(item, this.lang)}`, payload: `add:${item.id}` }],
      [
        { label: this.s.btnAddMore, payload: `cat:${item.categoryId}` },
        { label: this.cartLabel(), payload: "cart" },
      ],
      [{ label: this.s.btnCheckout, payload: "checkout" }],
    ]);
  }

  /** `arg` is a line key; a bare item id still works for lines without options (older buttons). */
  protected changeQty(arg: string, delta: number) {
    const line =
      this.state.cart.find((l) => lineKey(l) === arg) ??
      this.state.cart.find((l) => l.itemId === arg && l.optionIds.length === 0);
    const item = line && this.findItem(line.itemId);
    if (line && delta > 0 && item && this.overStock(item)) return;
    if (line) {
      line.qty = Math.min(line.qty + delta, 99);
      this.state.cart = this.state.cart.filter((l) => l.qty > 0);
    }
    this.showCart();
  }

  /** Drops lines whose item or options were deleted, hidden, sold out or changed since they were added. */
  protected pruneCart(): string[] {
    const removed: string[] = [];
    this.state.cart = this.state.cart.filter((line) => {
      if (this.validLine(line)) return true;
      const item = this.findItem(line.itemId);
      if (item) removed.push(itemName(item, this.lang));
      return false;
    });
    return [...new Set(removed)];
  }

  protected cartTotals(): { count: number; subtotal: number } {
    let count = 0;
    let subtotal = 0;
    for (const line of this.state.cart) {
      const item = this.findItem(line.itemId);
      if (!item) continue;
      count += line.qty;
      subtotal += this.lineUnitPrice(item, line) * line.qty;
    }
    return { count, subtotal };
  }

  protected cartLines(cart: CartLine[]): string[] {
    return cart.flatMap((line) => {
      const item = this.findItem(line.itemId);
      return item
        ? [`${line.qty}× ${this.lineName(item, line)} — ${formatRM(this.lineUnitPrice(item, line) * line.qty)}`]
        : [];
    });
  }

  protected showCart() {
    const removed = this.pruneCart();
    if (removed.length) this.say(this.s.itemSoldOut(removed.join(", ")));

    if (this.state.cart.length === 0) {
      this.say(this.s.cartEmpty, [[{ label: this.s.btnViewMenu, payload: "menu" }, { label: this.s.btnMainMenu, payload: "home" }]]);
      return;
    }

    const { subtotal } = this.cartTotals();
    const text = [
      this.s.cartTitle,
      ...this.cartLines(this.state.cart),
      "",
      this.s.cartTotal(formatRM(subtotal)),
      ...this.cartThresholdLines(subtotal),
      this.s.cartHelp,
    ].join("\n");

    const rows: Button[][] = this.state.cart.map((line) => {
      const name = this.lineName(this.findItem(line.itemId)!, line);
      const key = lineKey(line);
      return [
        { label: `➖ ${name}`, payload: `dec:${key}` },
        { label: `➕ ${name}`, payload: `inc:${key}` },
        { label: `🗑 ${name}`, payload: `rm:${key}` },
      ];
    });
    rows.push([{ label: this.s.btnAddMore, payload: "menu" }, { label: this.s.btnClearCart, payload: "clear" }]);
    rows.push([{ label: this.s.btnCheckout, payload: "checkout" }]);
    this.say(text, rows);
  }

  // ---------- Checkout ----------

  /** Closed or paused shops keep the menu browsable but refuse checkout and confirm. */
  protected canOrder(): boolean {
    const status = orderingStatus(this.ctx.settings, this.ctx.now);
    if (status.open) return true;
    const { settings } = this.ctx;
    if (status.reason === "paused") {
      const custom =
        this.lang === "ms" ? settings.pausedMessageMs : this.lang === "zh" ? settings.pausedMessageZh || settings.pausedMessageEn : settings.pausedMessageEn;
      this.say(custom.trim() || this.s.pausedDefault, this.mainMenuButtons());
    } else {
      this.say(this.s.closedCantOrder(status.nextOpen ? this.when(status.nextOpen) : null), this.mainMenuButtons());
    }
    return false;
  }

  /** "today at 6:00 pm" / "esok pukul 8:00 am" / "Friday at 8:00 am". */
  protected when(date: Date): string {
    const days = Math.round((myStartOfDay(date).getTime() - myStartOfDay(this.ctx.now).getTime()) / 86_400_000);
    const day = days === 0 ? this.s.today : days === 1 ? this.s.tomorrow : this.s.dayNames[myWeekday(date)];
    return this.s.whenAt(day, formatMYTime(date));
  }
}
