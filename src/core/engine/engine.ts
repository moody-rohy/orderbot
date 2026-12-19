import {
  itemName,
  lineLabel,
  paymentProofEnabled,
  malaysianPhoneSchema,
  type Lang,
  type MenuItem,
  type MenuOption,
  type OptionGroup,
  type Order,
  type OrderLine,
} from "../domain";
import { formatRM } from "../money";
import { formatClock, formatMYTime, myDayKey, myStartOfDay, myWeekday, orderingStatus, preorderSlots } from "../time";
import { CHOOSE_LANGUAGE, formatOrderNumber, LANGUAGE_NAMES, t, type Strings } from "./i18n";
import type {
  Button,
  CartLine,
  ConversationState,
  EngineContext,
  EngineDeps,
  EngineResult,
  Inbound,
  OutboundMessage,
} from "./types";

/**
 * The conversation engine: a pure state machine.
 * Given the stored state and one customer input it returns the next state and the replies.
 * It knows nothing about Telegram, WhatsApp or the database — adapters handle that.
 */
export async function handleInput(
  state: ConversationState,
  input: Inbound,
  ctx: EngineContext,
  deps: EngineDeps,
): Promise<EngineResult> {
  const session = new Session(structuredClone(state), ctx, deps);
  await session.dispatch(input);
  session.endTurn();
  return session.result();
}

const GREETINGS = /^(\/start|hi+|hello|helo|hey|hai|salam|assalamualaikum|start|mula)\b/i;
/**
 * Typed words that act like a button. First match wins, so the order matters: "order saya"
 * (track) is checked before "order" (menu). BM and Manglish variants included; free-text
 * ordering stays out of scope, buttons are the product.
 */
const KEYWORDS: Array<[RegExp, string]> = [
  [/^(track|jejak|status)\b/i, "track"],
  [/\b(dah siap|siap ke|siap tak|siap belum|ready ke|ready tak|mana order|order (saya|aku|i) (mana|dah))\b|\bwhere('?s| is)? my order\b/i, "track"],
  [/^(menu|order|oder|pesan|makan)\b/i, "menu"],
  [/^(nak|mau|nk|want to|i want to) (order|oder|pesan|makan|beli|buy)\b/i, "menu"],
  [/\b(menu (apa|ape)|ada (apa|ape)|apa ada|(brp|berapa|bape) harga|harga (brp|berapa|bape)|price list|how much)\b/i, "menu"],
  [/^(cart|troli|bakul|basket)\b/i, "cart"],
  [/^(forgetme|forget me|padam saya)$/i, "forgetme"],
  [/\b(hours?|open|opening|waktu|buka|bukak|tutup|pukul (brp|berapa))\b/i, "faq:hours"],
  [/\b(location|lokasi|where|mana|address|alamat kedai)\b/i, "faq:location"],
  [/\b(pay|payment|bayar|bayaran|duitnow|tng|touch ?n ?go|cash|tunai)\b/i, "faq:payment"],
];

/** Longest kitchen note; the orders.note column checks the same limit. */
export const NOTE_MAX = 200;

/** Strips characters that would break the *bold* markup used by the adapters. */
const clean = (s: string) => s.replace(/[*_`[\]]/g, "").replace(/\s+/g, " ").trim();

class Session {
  private replies: OutboundMessage[] = [];
  private placedOrder?: Order;

  constructor(
    private state: ConversationState,
    private ctx: EngineContext,
    private deps: EngineDeps,
  ) {
    // Single-language tenants never need the language question.
    if (!this.state.lang && ctx.settings.languages.length === 1) {
      this.state.lang = ctx.settings.languages[0];
    }
    // States saved before item options existed.
    this.state.cart = this.state.cart.map((l) => ({ ...l, optionIds: l.optionIds ?? [] }));
    this.state.pendingLine ??= null;
    this.state.note ??= null;
    this.state.paymentOrderId ??= null;
  }

  result(): EngineResult {
    return { state: this.state, replies: this.replies, placedOrder: this.placedOrder };
  }

  private get s(): Strings {
    return t(this.state.lang);
  }

  private get lang(): Lang {
    return this.state.lang ?? "en";
  }

  private missedThisTurn = false;

  /**
   * "Didn't get that". From the second miss in a row, also the shop's phone number (if set),
   * so a stuck customer can just call.
   */
  private fallback() {
    this.missedThisTurn = true;
    this.state.misses = (this.state.misses ?? 0) + 1;
    const phone = this.ctx.settings.shopPhone;
    const text = this.state.misses >= 2 && phone ? `${this.s.fallback}\n\n${this.s.callShop(phone)}` : this.s.fallback;
    this.say(text, this.mainMenuButtons());
  }

  /** Anything understood resets the miss count. */
  endTurn() {
    if (!this.missedThisTurn) this.state.misses = 0;
  }

  private say(text: string, buttons?: Button[][]) {
    this.replies.push(buttons?.length ? { text, buttons } : { text });
  }

  async dispatch(input: Inbound): Promise<void> {
    if (input.kind === "button") return this.onButton(input.payload);
    if (input.kind === "photo") return this.receivePhoto(input.ref);

    const text = input.text.trim();
    // A note is free text ("hi, no ice please"), so only a slash command escapes it.
    if (this.state.step === "awaitingNote" && !text.startsWith("/")) return this.receiveNote(text);
    if (GREETINGS.test(text)) return this.greet();

    // While collecting details, free text is the answer (unless it's a slash command).
    if (!text.startsWith("/")) {
      switch (this.state.step) {
        case "awaitingAddress":
          return this.receiveAddress(text);
        case "awaitingName":
          return this.receiveName(text);
        case "awaitingPhone":
          return this.receivePhone(text);
      }
    }

    if (!this.state.lang) return this.greet();

    const keyword = KEYWORDS.find(([re]) => re.test(text.replace(/^\//, "")));
    if (keyword) return this.onButton(keyword[1]);

    this.fallback();
  }

  private async onButton(payload: string): Promise<void> {
    const [action, arg] = splitPayload(payload);

    const langs = this.ctx.settings.languages;
    if (action === "lang" && (langs as string[]).includes(arg)) {
      this.state.lang = arg as Lang;
      return this.mainMenu();
    }
    if (!this.state.lang) return this.greet();

    // Any other button abandons an item whose options were being chosen.
    if (!["opt", "optdone", "optback"].includes(action) && this.state.pendingLine) {
      this.state.pendingLine = null;
      if (this.state.step === "choosingOptions") this.state.step = "browsing";
    }

    switch (action) {
      case "opt":
        return this.chooseOption(arg);
      case "optdone":
        return this.finishGroup(arg);
      case "optback":
        return this.abandonOptions();
      case "home":
        this.state.step = "browsing";
        return this.mainMenu();
      case "switchlang": {
        // Two languages: flip. Three: ask.
        const others = langs.filter((l) => l !== this.lang);
        if (others.length === 1) {
          this.state.lang = others[0];
          return this.mainMenu();
        }
        this.say(langs.map((l) => CHOOSE_LANGUAGE[l]).join(" / ") + ":", [this.languageButtons()]);
        return;
      }
      case "menu":
        this.state.step = "browsing";
        return this.showCategories();
      case "cat":
        return this.showCategory(arg);
      case "add":
        return this.addItem(arg);
      case "inc":
        return this.changeQty(arg, +1);
      case "dec":
        return this.changeQty(arg, -1);
      case "rm":
        return this.changeQty(arg, -Infinity);
      case "cart":
        this.state.step = "browsing";
        return this.showCart();
      case "clear":
        this.state.cart = [];
        this.say(this.s.cartCleared, this.mainMenuButtons());
        return;
      case "checkout":
        return this.checkout();
      case "ful":
        return this.chooseFulfilment(arg);
      case "nonote":
        return this.skipNote();
      case "when":
        return this.chooseTime(arg);
      case "confirm":
        return this.confirm();
      case "paylater":
        return this.payLater();
      case "cancel":
        this.state.step = "browsing";
        this.say(this.s.orderCancelledByUser, this.mainMenuButtons());
        return;
      case "forgetme":
        return this.forgetMe();
      case "track":
        return this.track();
      case "reorder":
        return this.reorder();
      case "ocancel":
        return this.askCancel(arg);
      case "ocancelok":
        return this.cancelOrder(arg);
      case "faq":
        return this.faq(arg);
      default:
        this.fallback();
    }
  }

  // ---------- Greeting & menus ----------

  private greet() {
    const { settings } = this.ctx;
    this.state.step = "start";
    if (settings.languages.length > 1) {
      // One welcome per language (a Chinese one left empty would repeat the English).
      const welcomes = settings.languages.map((l) => this.welcomeText(l)).filter((w, i, all) => w && all.indexOf(w) === i);
      const choose = settings.languages.map((l) => CHOOSE_LANGUAGE[l]).join(" / ");
      this.say(`👋 *${settings.businessName}*\n${welcomes.join("\n")}\n\n${choose}:`, [this.languageButtons()]);
      return;
    }
    this.state.step = "browsing";
    this.say(`👋 *${settings.businessName}*\n${this.welcomeText(this.lang)}`, this.mainMenuButtons());
  }

  /** The shop's welcome in `lang`; Chinese falls back to English. */
  private welcomeText(lang: Lang): string {
    const { welcomeEn, welcomeMs, welcomeZh } = this.ctx.settings;
    return lang === "ms" ? welcomeMs : lang === "zh" ? welcomeZh || welcomeEn : welcomeEn;
  }

  private languageButtons(): Button[] {
    return this.ctx.settings.languages.map((l) => ({ label: LANGUAGE_NAMES[l], payload: `lang:${l}` }));
  }

  private mainMenu() {
    this.state.step = "browsing";
    this.say(this.s.mainMenuPrompt, this.mainMenuButtons());
  }

  private mainMenuButtons(): Button[][] {
    const s = this.s;
    const rows: Button[][] = [
      [{ label: s.btnViewMenu, payload: "menu" }],
      // Returning customers (they've given their name before) can repeat their last order.
      ...(this.state.customerName ? [[{ label: s.btnReorder, payload: "reorder" }]] : []),
      [
        { label: this.cartLabel(), payload: "cart" },
        { label: s.btnTrack, payload: "track" },
      ],
      [
        { label: s.btnHours, payload: "faq:hours" },
        { label: s.btnLocation, payload: "faq:location" },
        { label: s.btnPayment, payload: "faq:payment" },
      ],
    ];
    if (this.ctx.settings.languages.length > 1) {
      // Two languages: name the other one, as before ("🌐 Bahasa Melayu"). Three: "🌐 Language".
      const others = this.ctx.settings.languages.filter((l) => l !== this.lang);
      rows.push([{ label: others.length === 1 ? `🌐 ${LANGUAGE_NAMES[others[0]]}` : s.btnLanguage, payload: "switchlang" }]);
    }
    return rows;
  }

  private cartLabel(): string {
    const count = this.state.cart.reduce((n, l) => n + l.qty, 0);
    return count > 0 ? `${this.s.btnCart} (${count})` : this.s.btnCart;
  }

  private visibleCategories() {
    const { categories, items } = this.ctx.menu;
    return categories
      .filter((c) => !c.hidden && items.some((i) => i.categoryId === c.id && !i.hidden))
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }

  private showCategories() {
    const rows = chunk(
      this.visibleCategories().map((c) => ({ label: itemName(c, this.lang), payload: `cat:${c.id}` })),
      2,
    );
    rows.push([{ label: this.cartLabel(), payload: "cart" }, { label: this.s.btnMainMenu, payload: "home" }]);
    this.say(this.s.pickCategory, rows);
  }

  private showCategory(categoryId: string) {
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
    this.say(this.s.pickItem(itemName(category, this.lang)), rows);
  }

  // ---------- Cart ----------

  private findItem(itemId: string): MenuItem | undefined {
    return this.ctx.menu.items.find((i) => i.id === itemId && !i.hidden);
  }

  // ---------- Item options ----------

  /** The item's option groups, in display order. */
  private groupsFor(itemId: string): OptionGroup[] {
    return this.ctx.menu.optionGroups
      .filter((g) => g.itemId === itemId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  }

  /** All of a group's options, sold-out ones included, so button indices stay stable. */
  private optionsFor(groupId: string): MenuOption[] {
    return this.ctx.menu.options
      .filter((o) => o.groupId === groupId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  }

  /** How many a customer may pick: the group's max, capped by what's still available. */
  private effectiveMax(group: OptionGroup): number {
    return Math.min(group.max, this.optionsFor(group.id).filter((o) => !o.soldOut).length);
  }

  /** An item can't be ordered if a required group has too few options left. */
  private optionsUnavailable(itemId: string): boolean {
    return this.groupsFor(itemId).some((g) => this.effectiveMax(g) < g.min);
  }

  /** The line's options, in group then option order. */
  private lineOptions(line: { itemId: string; optionIds: string[] }): MenuOption[] {
    const chosen = new Set(line.optionIds);
    return this.groupsFor(line.itemId).flatMap((g) => this.optionsFor(g.id).filter((o) => chosen.has(o.id)));
  }

  private lineUnitPrice(item: MenuItem, line: CartLine): number {
    return item.priceCents + this.lineOptions(line).reduce((sum, o) => sum + o.priceDeltaCents, 0);
  }

  private lineName(item: MenuItem, line: CartLine): string {
    return lineLabel({ nameEn: item.nameEn, nameMs: item.nameMs, nameZh: item.nameZh, options: this.lineOptions(line) }, this.lang);
  }

  /** The item is orderable and the chosen options still exist, are available and fit every group. */
  private validLine(line: CartLine): boolean {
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

  private addItem(itemId: string) {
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
  private pending(): { item: MenuItem; group: OptionGroup; groupIdx: number } | null {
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

  private showOptionGroup() {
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

  private chooseOption(arg: string) {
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

  private finishGroup(arg: string) {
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

  private advanceGroup() {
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

  private abandonOptions() {
    const p = this.state.pendingLine;
    this.state.pendingLine = null;
    if (this.state.step === "choosingOptions") this.state.step = "browsing";
    const item = p ? this.findItem(p.itemId) : undefined;
    if (item) return this.showCategory(item.categoryId);
    this.showCategories();
  }

  // ---------- Cart lines ----------

  /** Same item with the same options merges into one line. */
  private addLine(item: MenuItem, optionIds: string[]) {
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
  private changeQty(arg: string, delta: number) {
    const line =
      this.state.cart.find((l) => lineKey(l) === arg) ??
      this.state.cart.find((l) => l.itemId === arg && l.optionIds.length === 0);
    if (line) {
      line.qty = Math.min(line.qty + delta, 99);
      this.state.cart = this.state.cart.filter((l) => l.qty > 0);
    }
    this.showCart();
  }

  /** Drops lines whose item or options were deleted, hidden, sold out or changed since they were added. */
  private pruneCart(): string[] {
    const removed: string[] = [];
    this.state.cart = this.state.cart.filter((line) => {
      if (this.validLine(line)) return true;
      const item = this.findItem(line.itemId);
      if (item) removed.push(itemName(item, this.lang));
      return false;
    });
    return [...new Set(removed)];
  }

  private cartTotals(): { count: number; subtotal: number } {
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

  private cartLines(cart: CartLine[]): string[] {
    return cart.flatMap((line) => {
      const item = this.findItem(line.itemId);
      return item
        ? [`${line.qty}× ${this.lineName(item, line)} — ${formatRM(this.lineUnitPrice(item, line) * line.qty)}`]
        : [];
    });
  }

  private showCart() {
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
  private canOrder(): boolean {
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
  private when(date: Date): string {
    const days = Math.round((myStartOfDay(date).getTime() - myStartOfDay(this.ctx.now).getTime()) / 86_400_000);
    const day = days === 0 ? this.s.today : days === 1 ? this.s.tomorrow : this.s.dayNames[myWeekday(date)];
    return this.s.whenAt(day, formatMYTime(date));
  }

  private checkout() {
    const removed = this.pruneCart();
    if (removed.length) this.say(this.s.itemSoldOut(removed.join(", ")));
    if (this.state.cart.length === 0) return this.showCart();
    if (!this.canOrder()) return;
    if (this.belowMinimum()) return;

    if (!this.ctx.settings.deliveryEnabled) return this.chooseFulfilment("pickup");

    this.say(this.s.chooseFulfilment, [
      [
        { label: this.s.btnPickup, payload: "ful:pickup" },
        { label: this.s.btnDelivery, payload: "ful:delivery" },
      ],
      [{ label: this.s.btnEditCart, payload: "cart" }],
    ]);
  }

  private chooseFulfilment(choice: string) {
    if (this.state.cart.length === 0) return this.showCart();

    if (choice === "delivery" && this.ctx.settings.deliveryEnabled) {
      this.state.fulfilment = "delivery";
      this.state.step = "awaitingAddress";
      this.say(this.s.askAddress);
      return;
    }
    if (choice === "delivery") this.say(this.s.deliveryUnavailable);
    this.state.fulfilment = "pickup";
    this.state.address = null;
    this.askNameOrContinue();
  }

  private receiveAddress(text: string) {
    const address = clean(text);
    if (address.length < 10 || address.length > 300) {
      this.say(this.s.addressTooShort);
      return;
    }
    this.state.address = address;
    this.askNameOrContinue();
  }

  /** Returning customers skip name/phone — we remember them from the last order. */
  private askNameOrContinue() {
    if (this.state.customerName && this.state.customerPhone) return this.askNote();
    this.state.step = "awaitingName";
    if (!this.state.privacyNoticeShown) {
      this.state.privacyNoticeShown = true;
      this.say(this.s.privacyNotice(this.ctx.settings.businessName, this.ctx.settings.privacyUrl));
    }
    this.say(this.s.askName);
  }

  private receiveName(text: string) {
    const name = clean(text);
    if (name.length < 2 || name.length > 40) {
      this.say(this.s.nameInvalid);
      return;
    }
    this.state.customerName = name;
    this.state.step = "awaitingPhone";
    this.say(this.s.askPhone);
  }

  private receivePhone(text: string) {
    const parsed = malaysianPhoneSchema.safeParse(text);
    if (!parsed.success) {
      this.say(this.s.phoneInvalid);
      return;
    }
    this.state.customerPhone = parsed.data;
    this.askNote();
  }

  /** Optional, asked on every order: the kitchen note is per order, not remembered. */
  private askNote() {
    this.state.step = "awaitingNote";
    this.state.note = null;
    this.say(this.s.askNote, [[{ label: this.s.btnSkip, payload: "nonote" }]]);
  }

  private receiveNote(text: string) {
    const note = clean(text);
    if (note.length > NOTE_MAX) {
      this.say(this.s.noteTooLong(NOTE_MAX), [[{ label: this.s.btnSkip, payload: "nonote" }]]);
      return;
    }
    this.state.note = note || null;
    this.askTimeOrSummary();
  }

  private skipNote() {
    // Only meaningful while the question is open; a late tap just re-shows where we are.
    if (this.state.step === "confirming") return this.showSummary();
    if (this.state.step !== "awaitingNote") return this.mainMenu();
    this.state.note = null;
    this.askTimeOrSummary();
  }

  private baseMinutes(): number {
    return this.state.fulfilment === "delivery" ? this.ctx.settings.deliveryMinutes : this.ctx.settings.pickupMinutes;
  }

  private slots(): Date[] {
    return this.ctx.settings.preOrders ? preorderSlots(this.ctx.settings, this.ctx.now, this.baseMinutes()) : [];
  }

  /** Pre-orders: "as soon as possible" or a time later today, as buttons. Skipped when off or no slot is left. */
  private askTimeOrSummary(retry = false) {
    this.state.scheduledFor = null;
    const slots = this.slots();
    if (slots.length === 0) return this.showSummary();
    this.state.step = "choosingTime";
    const times = slots.map((d) => ({ label: formatMYTime(d), payload: `when:${hhmm(d)}` }));
    const rows: Button[][] = [[{ label: this.s.btnAsap(this.baseMinutes()), payload: "when:asap" }]];
    for (let i = 0; i < times.length; i += 2) rows.push(times.slice(i, i + 2));
    this.say(retry ? `${this.s.timeGone}\n${this.s.askWhen}` : this.s.askWhen, rows);
  }

  private chooseTime(arg: string) {
    if (this.state.step === "confirming") return this.showSummary();
    if (this.state.step !== "choosingTime") return this.mainMenu();
    if (arg === "asap") {
      this.state.scheduledFor = null;
      return this.showSummary();
    }
    const slot = this.slots().find((d) => hhmm(d) === arg);
    if (!slot) return this.askTimeOrSummary(true);
    this.state.scheduledFor = slot.toISOString();
    this.showSummary();
  }

  /** True when the subtotal reaches the shop's free-delivery threshold (if it has one). */
  private freeDelivery(subtotal: number): boolean {
    const above = this.ctx.settings.freeDeliveryAboveCents;
    return above > 0 && subtotal >= above;
  }

  private pricing() {
    const { subtotal } = this.cartTotals();
    const delivery = this.state.fulfilment === "delivery";
    const freeDelivery = delivery && this.ctx.settings.deliveryFeeCents > 0 && this.freeDelivery(subtotal);
    const deliveryFee = delivery && !freeDelivery ? this.ctx.settings.deliveryFeeCents : 0;
    return { subtotal, deliveryFee, freeDelivery, total: subtotal + deliveryFee };
  }

  /** Says how much is missing and keeps the customer at the cart. Checked at checkout and again at confirm. */
  private belowMinimum(): boolean {
    const min = this.ctx.settings.minOrderCents;
    const { subtotal } = this.cartTotals();
    if (min <= 0 || subtotal >= min) return false;
    if (this.state.step === "confirming") this.state.step = "browsing";
    this.say(this.s.minOrderShort(formatRM(min), formatRM(min - subtotal)), [
      [
        { label: this.s.btnAddMore, payload: "menu" },
        { label: this.cartLabel(), payload: "cart" },
      ],
    ]);
    return true;
  }

  /** Cart hints: how far from the minimum order, and from free delivery. */
  private cartThresholdLines(subtotal: number): string[] {
    const { minOrderCents, freeDeliveryAboveCents, deliveryEnabled, deliveryFeeCents } = this.ctx.settings;
    const lines: string[] = [];
    if (minOrderCents > 0 && subtotal < minOrderCents) {
      lines.push(this.s.cartMinOrder(formatRM(minOrderCents), formatRM(minOrderCents - subtotal)));
    }
    if (deliveryEnabled && deliveryFeeCents > 0 && freeDeliveryAboveCents > 0) {
      lines.push(
        subtotal >= freeDeliveryAboveCents
          ? this.s.cartFreeDeliveryReached
          : this.s.cartFreeDeliveryHint(formatRM(freeDeliveryAboveCents - subtotal)),
      );
    }
    return lines;
  }

  private showSummary() {
    this.state.step = "confirming";
    const { deliveryFee, freeDelivery, total } = this.pricing();
    const s = this.s;
    const lines = [
      s.summaryTitle,
      ...this.cartLines(this.state.cart),
      "",
      this.state.fulfilment === "delivery" ? s.summaryDelivery(this.state.address ?? "") : s.summaryPickup,
      ...(deliveryFee > 0 ? [s.summaryDeliveryFee(formatRM(deliveryFee))] : []),
      ...(freeDelivery ? [s.summaryFreeDelivery(formatRM(this.ctx.settings.freeDeliveryAboveCents))] : []),
      s.summaryTotal(formatRM(total)),
      s.summaryCustomer(this.state.customerName ?? "", this.state.customerPhone ?? ""),
      ...(this.state.note ? [s.summaryNote(this.state.note)] : []),
      ...(this.state.scheduledFor ? [s.summaryWhen(formatMYTime(this.state.scheduledFor))] : []),
      s.summaryPayment(this.ctx.settings.paymentMethods),
      "",
      s.summaryConfirm,
    ];
    this.say(lines.join("\n"), [
      [{ label: s.btnConfirm, payload: "confirm" }],
      [
        { label: s.btnEditCart, payload: "cart" },
        { label: s.btnCancel, payload: "cancel" },
      ],
    ]);
  }

  private async confirm() {
    if (this.state.step !== "confirming") return this.mainMenu();

    const removed = this.pruneCart();
    if (removed.length) {
      this.say(this.s.itemSoldOut(removed.join(", ")));
      return this.showCart();
    }
    if (this.state.cart.length === 0 || !this.state.customerName || !this.state.customerPhone || !this.state.fulfilment) {
      return this.showCart();
    }
    // Re-checked here: the shop may have closed or paused since checkout. The cart is kept.
    if (!this.canOrder()) {
      this.state.step = "browsing";
      return;
    }
    // …or raised its minimum order.
    if (this.belowMinimum()) return;

    const { subtotal, deliveryFee, total } = this.pricing();
    const queue = this.deps.openOrderCount ? await this.deps.openOrderCount() : 0;
    const minutes = readyMinutes(this.baseMinutes(), queue, this.ctx.settings.queueMinutesPerOrder);
    const asap = this.ctx.now.getTime() + minutes * 60_000;
    // A pre-order time that the queue has overtaken becomes "as soon as possible".
    const scheduled = this.state.scheduledFor && new Date(this.state.scheduledFor).getTime() > asap ? this.state.scheduledFor : null;
    const order = await this.deps.placeOrder({
      channel: this.ctx.channel,
      chatId: this.ctx.chatId,
      lang: this.lang,
      customerName: this.state.customerName,
      customerPhone: this.state.customerPhone,
      fulfilment: this.state.fulfilment,
      address: this.state.fulfilment === "delivery" ? this.state.address : null,
      lines: this.state.cart.map((line) => {
        const item = this.findItem(line.itemId)!;
        const opts = this.lineOptions(line);
        return {
          itemId: item.id,
          nameEn: item.nameEn,
          nameMs: item.nameMs,
          ...(item.nameZh ? { nameZh: item.nameZh } : {}),
          unitPriceCents: this.lineUnitPrice(item, line),
          qty: line.qty,
          ...(opts.length
            ? {
                options: opts.map((o) => ({
                  nameEn: o.nameEn,
                  nameMs: o.nameMs,
                  ...(o.nameZh ? { nameZh: o.nameZh } : {}),
                  priceDeltaCents: o.priceDeltaCents,
                })),
              }
            : {}),
        };
      }),
      note: this.state.note,
      subtotalCents: subtotal,
      deliveryFeeCents: deliveryFee,
      totalCents: total,
      estimatedReadyAt: scheduled ?? new Date(asap).toISOString(),
      scheduledFor: scheduled,
    });

    this.placedOrder = order;
    this.state.cart = [];
    this.state.note = null;
    this.state.scheduledFor = null;
    this.state.step = "browsing";
    const orderNo = formatOrderNumber(order.orderNumber);
    const placedText = scheduled
      ? this.s.orderScheduled(orderNo, formatMYTime(scheduled))
      : this.s.orderPlaced(orderNo, formatMYTime(order.estimatedReadyAt), minutes);
    const afterButtons = [[{ label: this.s.btnTrack, payload: "track" }], [{ label: this.s.btnMainMenu, payload: "home" }]];
    if (!paymentProofEnabled(this.ctx.settings)) {
      this.say(placedText, afterButtons);
      return;
    }
    this.say(placedText);
    this.state.step = "awaitingPaymentProof";
    this.state.paymentOrderId = order.id;
    this.replies.push({
      text: this.s.payByQr(orderNo, formatRM(order.totalCents)),
      imageUrl: this.ctx.settings.duitnowQrImageUrl,
      buttons: [[{ label: this.s.btnPayLater, payload: "paylater" }], ...afterButtons],
    });
  }

  // ---------- Payment proof ----------

  private async receivePhoto(ref: string) {
    if (!this.state.lang) return this.greet();
    const orderId = this.state.paymentOrderId;
    if (this.state.step !== "awaitingPaymentProof" || !orderId) {
      this.say(this.s.photoNotExpected, this.mainMenuButtons());
      return;
    }
    const result = await this.deps.attachPaymentProof(orderId, ref);
    if (result === "failed") {
      this.say(this.s.proofFailed, [[{ label: this.s.btnPayLater, payload: "paylater" }]]);
      return;
    }
    const order = await this.deps.findLatestOrder();
    const orderNo = order && order.id === orderId ? formatOrderNumber(order.orderNumber) : "";
    this.state.step = "browsing";
    this.state.paymentOrderId = null;
    this.say(result === "ok" ? this.s.proofReceived(orderNo) : this.s.proofAlreadyPaid(orderNo), [
      [{ label: this.s.btnTrack, payload: "track" }],
      [{ label: this.s.btnMainMenu, payload: "home" }],
    ]);
  }

  private payLater() {
    if (this.state.step === "awaitingPaymentProof") this.state.step = "browsing";
    this.state.paymentOrderId = null;
    this.say(this.s.payLater, this.mainMenuButtons());
  }

  // ---------- Tracking & FAQ ----------

  private async track() {
    const order = await this.deps.findLatestOrder();
    if (!order) {
      this.say(this.s.noOrders, [[{ label: this.s.btnViewMenu, payload: "menu" }]]);
      return;
    }
    this.say(
      this.s.trackStatus(
        formatOrderNumber(order.orderNumber),
        this.s.status[order.status],
        formatMYTime(order.estimatedReadyAt),
      ),
      [
        ...(this.customerCanCancel(order) ? [[{ label: this.s.btnCancelOrder, payload: `ocancel:${order.id}` }]] : []),
        [{ label: "🔄 " + this.s.btnTrack.replace(/^\S+\s/, ""), payload: "track" }],
        [{ label: this.s.btnMainMenu, payload: "home" }],
      ],
    );
  }

  // ---------- Customer cancel & reorder ----------

  /** Still "new" and placed less than cancelWindowMinutes ago. The store re-checks atomically. */
  private customerCanCancel(order: Order): boolean {
    const windowMs = this.ctx.settings.cancelWindowMinutes * 60_000;
    return order.status === "new" && this.ctx.now.getTime() - Date.parse(order.createdAt) < windowMs;
  }

  private async askCancel(orderId: string) {
    const order = await this.deps.findLatestOrder();
    if (!order || order.id !== orderId) return this.track();
    const orderNo = formatOrderNumber(order.orderNumber);
    if (!this.customerCanCancel(order)) {
      this.say(this.s.cancelTooLate(orderNo), this.mainMenuButtons());
      return;
    }
    this.say(this.s.confirmCancel(orderNo), [
      [
        { label: this.s.btnYesCancel, payload: `ocancelok:${order.id}` },
        { label: this.s.btnKeepOrder, payload: "track" },
      ],
    ]);
  }

  private async cancelOrder(orderId: string) {
    const order = await this.deps.findLatestOrder();
    if (!order || order.id !== orderId) return this.track();
    const orderNo = formatOrderNumber(order.orderNumber);
    const result = this.customerCanCancel(order) ? await this.deps.cancelOrder(order.id) : "tooLate";
    if (result === "ok" && this.state.paymentOrderId === order.id) {
      this.state.paymentOrderId = null;
      if (this.state.step === "awaitingPaymentProof") this.state.step = "browsing";
    }
    this.say(result === "ok" ? this.s.orderCancelledByYou(orderNo) : this.s.cancelTooLate(orderNo), this.mainMenuButtons());
  }

  /** Rebuilds the cart from the last order with today's menu and prices; unavailable lines are left out. */
  private async reorder() {
    const order = await this.deps.findLatestOrder();
    if (!order) {
      this.say(this.s.noOrders, [[{ label: this.s.btnViewMenu, payload: "menu" }]]);
      return;
    }
    const kept: CartLine[] = [];
    const dropped: string[] = [];
    for (const line of order.lines) {
      const candidate = this.cartLineFromOrder(line);
      if (candidate && this.validLine(candidate)) {
        const same = kept.find((l) => lineKey(l) === lineKey(candidate));
        if (same) same.qty = Math.min(same.qty + candidate.qty, 99);
        else kept.push(candidate);
      } else dropped.push(lineLabel(line, this.lang));
    }
    if (kept.length === 0) {
      this.say(this.s.reorderNothing);
      return this.showCategories();
    }
    this.state.cart = kept;
    this.say(
      [this.s.reorderAdded(formatOrderNumber(order.orderNumber)), dropped.length ? this.s.reorderDropped(dropped.join(", ")) : null]
        .filter(Boolean)
        .join("\n"),
    );
    return this.showCart();
  }

  /** Order lines keep option names, not ids (ids can change); match them by English name within the item. */
  private cartLineFromOrder(line: OrderLine): CartLine | null {
    const item = this.findItem(line.itemId);
    if (!item) return null;
    const optionIds: string[] = [];
    for (const wanted of line.options ?? []) {
      const match = this.groupsFor(item.id)
        .flatMap((g) => this.optionsFor(g.id))
        .find((o) => o.nameEn === wanted.nameEn && !optionIds.includes(o.id));
      if (!match) return null;
      optionIds.push(match.id);
    }
    return { itemId: item.id, qty: Math.min(Math.max(line.qty, 1), 99), optionIds: optionIds.sort() };
  }

  private faq(topic: string) {
    const { settings } = this.ctx;
    const s = this.s;
    const text =
      topic === "hours"
        ? s.hours(this.hoursText())
        : topic === "location"
          ? s.location([settings.location, settings.mapsUrl].filter(Boolean).join("\n"))
          : s.payment(settings.paymentMethods);
    const remembered = this.state.customerName || this.state.customerPhone || this.state.address;
    this.say(text, [...this.mainMenuButtons(), ...(remembered ? [[{ label: s.btnForgetMe, payload: "forgetme" }]] : [])]);
  }

  /** PDPA: erase the remembered contact details from this chat (orders already placed are kept). */
  private forgetMe() {
    const st = this.state;
    if (!st.customerName && !st.customerPhone && !st.address) {
      this.say(this.s.nothingToForget, this.mainMenuButtons());
      return;
    }
    st.customerName = null;
    st.customerPhone = null;
    st.address = null;
    st.fulfilment = null;
    if (["awaitingAddress", "awaitingName", "awaitingPhone", "awaitingNote", "confirming"].includes(st.step)) {
      st.step = "browsing";
    }
    this.say(this.s.forgotten, this.mainMenuButtons());
  }

  /** Hours FAQ, generated from weeklyHours + closed dates, then the owner's free-text note. */
  private hoursText(): string {
    const { settings, now } = this.ctx;
    const s = this.s;
    const status = orderingStatus(settings, now);
    const lines = [
      status.open
        ? s.openNowLine
        : status.reason === "paused"
          ? s.pausedLine
          : s.closedNowLine(status.nextOpen ? this.when(status.nextOpen) : null),
    ];

    if (!settings.weeklyHours) {
      lines.push(s.open24h);
    } else {
      const week = settings.weeklyHours;
      const describe = (d: number) =>
        week[d].length
          ? [...week[d]]
              .sort((a, b) => a.open.localeCompare(b.open))
              .map((slot) => `${formatClock(slot.open)} – ${formatClock(slot.close)}`)
              .join(", ")
          : s.closedDay;
      // Monday first; consecutive days with the same hours share a line ("Mon–Fri: …").
      const order = [1, 2, 3, 4, 5, 6, 0];
      for (let i = 0; i < order.length; ) {
        let j = i;
        while (j + 1 < order.length && describe(order[j + 1]) === describe(order[i])) j++;
        const days = i === j ? s.dayShort[order[i]] : `${s.dayShort[order[i]]}–${s.dayShort[order[j]]}`;
        lines.push(`${days}: ${describe(order[i])}`);
        i = j + 1;
      }
    }

    // Upcoming closures in the next 60 days.
    const today = myDayKey(now);
    const horizon = myDayKey(new Date(now.getTime() + 60 * 86_400_000));
    const upcoming = settings.closedDates
      .filter((d) => d.date >= today && d.date <= horizon)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (upcoming.length) {
      lines.push("", s.closedOnTitle);
      for (const d of upcoming) {
        const label = new Date(`${d.date}T00:00:00Z`).toLocaleDateString(s.locale, {
          timeZone: "UTC",
          weekday: "short",
          day: "numeric",
          month: "short",
        });
        lines.push(`• ${label}${d.reason ? ` (${d.reason})` : ""}`);
      }
    }

    if (settings.openingHours.trim()) lines.push("", settings.openingHours.trim());
    return lines.join("\n");
  }
}

/** Message sent to a customer when the owner changes their order's status. */
export function statusUpdateMessage(order: Order): OutboundMessage {
  const s = t(order.lang);
  const statusText =
    order.status === "ready"
      ? order.fulfilment === "delivery"
        ? s.statusReadyDelivery
        : s.statusReadyPickup
      : s.status[order.status];
  return {
    text: s.statusUpdate(formatOrderNumber(order.orderNumber), statusText),
    buttons: [[{ label: s.btnTrack, payload: "track" }], [{ label: s.btnMainMenu, payload: "home" }]],
  };
}

/** Sent to the customer when the owner marks an order paid. */
export function paymentReceivedMessage(order: Order): OutboundMessage {
  const s = t(order.lang);
  return { text: s.paymentReceived(formatOrderNumber(order.orderNumber)), buttons: [[{ label: s.btnTrack, payload: "track" }]] };
}

/**
 * Short, stable id for a cart line (item + chosen options), used in cart buttons.
 * FNV-1a, base36: keeps `inc:<key>` far under Telegram's 64-byte callback limit.
 */
/** The shop's usual time plus a few minutes per order ahead in the kitchen, at most 4 hours. */
export function readyMinutes(baseMinutes: number, openOrders: number, minutesPerOrder: number): number {
  return Math.min(baseMinutes + Math.max(0, openOrders) * minutesPerOrder, 240);
}

/** Minutes since Malaysia midnight ("750" = 12:30 pm): short and unambiguous for a button payload. */
function hhmm(date: Date): string {
  return String(Math.round((date.getTime() - myStartOfDay(date).getTime()) / 60_000));
}

export function lineKey(line: { itemId: string; optionIds: string[] }): string {
  const text = `${line.itemId}|${[...line.optionIds].sort().join(",")}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

function splitPayload(payload: string): [string, string] {
  const i = payload.indexOf(":");
  return i === -1 ? [payload, ""] : [payload.slice(0, i), payload.slice(i + 1)];
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}
