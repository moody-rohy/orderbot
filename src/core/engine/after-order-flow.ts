import { lineLabel, type Order, type OrderLine } from "../domain";
import { formatClock, formatMYTime, myDayKey, orderingStatus } from "../time";
import { formatOrderNumber } from "./i18n";
import type { CartLine } from "./types";
import { lineKey } from "./helpers";
import { CheckoutFlow } from "./checkout-flow";

/** After an order: tracking, cancelling, reordering, FAQ and forget-me. */
export abstract class AfterOrderFlow extends CheckoutFlow {
  // ---------- Tracking & FAQ ----------

  /** rate:<orderId>:<1–5> from the completed-order message. */
  protected async rate(arg: string) {
    const m = /^(.+):([1-5])$/.exec(arg);
    if (!m || !this.deps.rateOrder) return this.mainMenu();
    const n = Number(m[2]);
    const saved = await this.deps.rateOrder(m[1], n);
    this.say(saved ? this.s.rateThanks(n) : this.s.rateAlready, this.mainMenuButtons());
  }

  protected async track() {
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
  protected customerCanCancel(order: Order): boolean {
    const windowMs = this.ctx.settings.cancelWindowMinutes * 60_000;
    return order.status === "new" && this.ctx.now.getTime() - Date.parse(order.createdAt) < windowMs;
  }

  protected async askCancel(orderId: string) {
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

  protected async cancelOrder(orderId: string) {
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
  protected async reorder() {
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
  protected cartLineFromOrder(line: OrderLine): CartLine | null {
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

  protected faq(topic: string) {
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
  protected forgetMe() {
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
  protected hoursText(): string {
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
