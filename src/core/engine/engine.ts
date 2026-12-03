import { itemName, malaysianPhoneSchema, type Lang, type MenuItem, type Order } from "../domain";
import { formatRM } from "../money";
import { formatClock, formatMYTime, myDayKey, myStartOfDay, myWeekday, orderingStatus } from "../time";
import { formatOrderNumber, t, type Strings } from "./i18n";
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
  return session.result();
}

const GREETINGS = /^(\/start|hi+|hello|helo|hey|hai|salam|assalamualaikum|start|mula)\b/i;
const KEYWORDS: Array<[RegExp, string]> = [
  [/^(menu|order|pesan|makan)\b/i, "menu"],
  [/^(cart|troli|basket)\b/i, "cart"],
  [/^(track|jejak|status)\b/i, "track"],
  [/\b(hours?|open|opening|waktu|buka|tutup)\b/i, "faq:hours"],
  [/\b(location|lokasi|where|mana|address|alamat kedai)\b/i, "faq:location"],
  [/\b(pay|payment|bayar|bayaran|duitnow|tng|touch ?n ?go|cash|tunai)\b/i, "faq:payment"],
];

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

  private say(text: string, buttons?: Button[][]) {
    this.replies.push(buttons?.length ? { text, buttons } : { text });
  }

  async dispatch(input: Inbound): Promise<void> {
    if (input.kind === "button") return this.onButton(input.payload);

    const text = input.text.trim();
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

    this.say(this.s.fallback, this.mainMenuButtons());
  }

  private async onButton(payload: string): Promise<void> {
    const [action, arg] = splitPayload(payload);

    if (action === "lang" && (arg === "en" || arg === "ms")) {
      this.state.lang = arg;
      return this.mainMenu();
    }
    if (!this.state.lang) return this.greet();

    switch (action) {
      case "home":
        this.state.step = "browsing";
        return this.mainMenu();
      case "switchlang":
        this.state.lang = this.lang === "en" ? "ms" : "en";
        return this.mainMenu();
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
      case "confirm":
        return this.confirm();
      case "cancel":
        this.state.step = "browsing";
        this.say(this.s.orderCancelledByUser, this.mainMenuButtons());
        return;
      case "track":
        return this.track();
      case "faq":
        return this.faq(arg);
      default:
        this.say(this.s.fallback, this.mainMenuButtons());
    }
  }

  // ---------- Greeting & menus ----------

  private greet() {
    const { settings } = this.ctx;
    this.state.step = "start";
    if (settings.languages.length > 1) {
      const welcome = `👋 *${settings.businessName}*\n${settings.welcomeEn}\n${settings.welcomeMs}`;
      this.say(`${welcome}\n\n${this.s.chooseLanguage}`, [
        [
          { label: "English", payload: "lang:en" },
          { label: "Bahasa Melayu", payload: "lang:ms" },
        ],
      ]);
      return;
    }
    this.state.step = "browsing";
    const welcome = this.lang === "ms" ? settings.welcomeMs : settings.welcomeEn;
    this.say(`👋 *${settings.businessName}*\n${welcome}`, this.mainMenuButtons());
  }

  private mainMenu() {
    this.state.step = "browsing";
    this.say(this.s.mainMenuPrompt, this.mainMenuButtons());
  }

  private mainMenuButtons(): Button[][] {
    const s = this.s;
    const rows: Button[][] = [
      [{ label: s.btnViewMenu, payload: "menu" }],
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
      rows.push([{ label: s.btnLanguage, payload: "switchlang" }]);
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
        label: `${itemName(item, this.lang)} · ${formatRM(item.priceCents)}${item.soldOut ? this.s.soldOutSuffix : ""}`,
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

  private addItem(itemId: string) {
    const item = this.findItem(itemId);
    if (!item) return this.showCategories();
    if (item.soldOut) {
      this.say(this.s.itemSoldOut(itemName(item, this.lang)), [
        [{ label: this.s.btnBackToMenu, payload: `cat:${item.categoryId}` }],
      ]);
      return;
    }

    const line = this.state.cart.find((l) => l.itemId === itemId);
    if (line) line.qty = Math.min(line.qty + 1, 99);
    else this.state.cart.push({ itemId, qty: 1 });

    const qty = this.state.cart.find((l) => l.itemId === itemId)!.qty;
    const { count, subtotal } = this.cartTotals();
    this.say(this.s.itemAdded(itemName(item, this.lang), qty, count, formatRM(subtotal)), [
      [{ label: `➕ ${itemName(item, this.lang)}`, payload: `add:${item.id}` }],
      [
        { label: this.s.btnAddMore, payload: `cat:${item.categoryId}` },
        { label: this.cartLabel(), payload: "cart" },
      ],
      [{ label: this.s.btnCheckout, payload: "checkout" }],
    ]);
  }

  private changeQty(itemId: string, delta: number) {
    const line = this.state.cart.find((l) => l.itemId === itemId);
    if (line) {
      line.qty = Math.min(line.qty + delta, 99);
      this.state.cart = this.state.cart.filter((l) => l.qty > 0);
    }
    this.showCart();
  }

  /** Drops lines whose item was deleted, hidden or sold out since it was added. */
  private pruneCart(): string[] {
    const removed: string[] = [];
    this.state.cart = this.state.cart.filter((line) => {
      const item = this.findItem(line.itemId);
      if (item && !item.soldOut) return true;
      if (item) removed.push(itemName(item, this.lang));
      return false;
    });
    return removed;
  }

  private cartTotals(): { count: number; subtotal: number } {
    let count = 0;
    let subtotal = 0;
    for (const line of this.state.cart) {
      const item = this.findItem(line.itemId);
      if (!item) continue;
      count += line.qty;
      subtotal += item.priceCents * line.qty;
    }
    return { count, subtotal };
  }

  private cartLines(cart: CartLine[]): string[] {
    return cart.flatMap((line) => {
      const item = this.findItem(line.itemId);
      return item ? [`${line.qty}× ${itemName(item, this.lang)} — ${formatRM(item.priceCents * line.qty)}`] : [];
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
    const text = [this.s.cartTitle, ...this.cartLines(this.state.cart), "", this.s.cartTotal(formatRM(subtotal)), this.s.cartHelp].join("\n");

    const rows: Button[][] = this.state.cart.map((line) => {
      const name = itemName(this.findItem(line.itemId)!, this.lang);
      return [
        { label: `➖ ${name}`, payload: `dec:${line.itemId}` },
        { label: `➕ ${name}`, payload: `inc:${line.itemId}` },
        { label: `🗑 ${name}`, payload: `rm:${line.itemId}` },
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
      const custom = this.lang === "ms" ? settings.pausedMessageMs : settings.pausedMessageEn;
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
    if (this.state.customerName && this.state.customerPhone) return this.showSummary();
    this.state.step = "awaitingName";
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
    this.showSummary();
  }

  private pricing() {
    const { subtotal } = this.cartTotals();
    const deliveryFee = this.state.fulfilment === "delivery" ? this.ctx.settings.deliveryFeeCents : 0;
    return { subtotal, deliveryFee, total: subtotal + deliveryFee };
  }

  private showSummary() {
    this.state.step = "confirming";
    const { deliveryFee, total } = this.pricing();
    const s = this.s;
    const lines = [
      s.summaryTitle,
      ...this.cartLines(this.state.cart),
      "",
      this.state.fulfilment === "delivery" ? s.summaryDelivery(this.state.address ?? "") : s.summaryPickup,
      ...(deliveryFee > 0 ? [s.summaryDeliveryFee(formatRM(deliveryFee))] : []),
      s.summaryTotal(formatRM(total)),
      s.summaryCustomer(this.state.customerName ?? "", this.state.customerPhone ?? ""),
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

    const { subtotal, deliveryFee, total } = this.pricing();
    const minutes =
      this.state.fulfilment === "delivery" ? this.ctx.settings.deliveryMinutes : this.ctx.settings.pickupMinutes;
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
        return { itemId: item.id, nameEn: item.nameEn, nameMs: item.nameMs, unitPriceCents: item.priceCents, qty: line.qty };
      }),
      subtotalCents: subtotal,
      deliveryFeeCents: deliveryFee,
      totalCents: total,
      estimatedReadyAt: new Date(this.ctx.now.getTime() + minutes * 60_000).toISOString(),
    });

    this.placedOrder = order;
    this.state.cart = [];
    this.state.step = "browsing";
    this.say(this.s.orderPlaced(formatOrderNumber(order.orderNumber), formatMYTime(order.estimatedReadyAt), minutes), [
      [{ label: this.s.btnTrack, payload: "track" }],
      [{ label: this.s.btnMainMenu, payload: "home" }],
    ]);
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
        [{ label: "🔄 " + this.s.btnTrack.replace(/^\S+\s/, ""), payload: "track" }],
        [{ label: this.s.btnMainMenu, payload: "home" }],
      ],
    );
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
    this.say(text, this.mainMenuButtons());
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
    buttons: [[{ label: s.btnTrack, payload: "track" }], [{ label: s.btnOrderAgain, payload: "menu" }]],
  };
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
