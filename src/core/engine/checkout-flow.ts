import { itemName, paymentProofEnabled, malaysianPhoneSchema } from "../domain";
import { formatRM } from "../money";
import { formatMYTime, preorderSlots } from "../time";
import { formatOrderNumber } from "./i18n";
import type { Button } from "./types";
import { NOTE_MAX, clean, readyMinutes, hhmm } from "./helpers";
import { findPromo, promoDiscount } from "../promo";
import { freePortions, stampsAfter } from "../loyalty";
import { MenuFlow } from "./menu-flow";

/** Checkout: pickup or delivery, contact details, note, time, summary, confirm, payment. */
export abstract class CheckoutFlow extends MenuFlow {
  protected checkout() {
    const removed = this.pruneCart();
    if (removed.length) this.say(this.s.itemSoldOut(removed.join(", ")));
    if (this.state.cart.length === 0) return this.showCart();
    if (!this.canOrder()) return;
    if (this.belowMinimum()) return;
    if (this.tooBusy()) return;

    if (!this.ctx.settings.deliveryEnabled) return this.chooseFulfilment("pickup");

    this.say(this.s.chooseFulfilment, [
      [
        { label: this.s.btnPickup, payload: "ful:pickup" },
        { label: this.s.btnDelivery, payload: "ful:delivery" },
      ],
      [{ label: this.s.btnEditCart, payload: "cart" }],
    ]);
  }

  protected chooseFulfilment(choice: string) {
    if (this.state.cart.length === 0) return this.showCart();

    if (choice === "delivery" && this.ctx.settings.deliveryEnabled) {
      this.state.fulfilment = "delivery";
      if (this.ctx.settings.deliveryZones.length) return this.askZone();
      this.state.zone = null;
      this.state.step = "awaitingAddress";
      this.say(this.s.askAddress);
      return;
    }
    if (choice === "delivery") this.say(this.s.deliveryUnavailable);
    this.state.fulfilment = "pickup";
    this.state.address = null;
    this.state.zone = null;
    this.askNameOrContinue();
  }

  protected askZone(gone = false) {
    const s = this.s;
    this.state.step = "choosingZone";
    const buttons = this.ctx.settings.deliveryZones.map((z, i) => [{ label: s.zoneButton(z.name, formatRM(z.feeCents)), payload: `zone:${i}` }]);
    this.say(gone ? s.zoneGone : s.askZone, [...buttons, [{ label: s.btnPickup, payload: "ful:pickup" }]]);
  }

  /** The picked area, if the shop still delivers there. */
  protected currentZone() {
    return this.state.zone ? this.ctx.settings.deliveryZones.find((z) => z.name === this.state.zone) : undefined;
  }

  protected chooseZone(arg: string) {
    if (this.state.step !== "choosingZone" || this.state.fulfilment !== "delivery") return this.mainMenu();
    const zone = this.ctx.settings.deliveryZones[Number(arg)];
    if (!zone) return this.askZone(true);
    this.state.zone = zone.name;
    this.state.step = "awaitingAddress";
    this.say(this.s.askAddress);
  }

  protected receiveAddress(text: string) {
    const address = clean(text);
    if (address.length < 10 || address.length > 300) {
      this.say(this.s.addressTooShort);
      return;
    }
    this.state.address = address;
    this.askNameOrContinue();
  }

  /** Returning customers skip name/phone — we remember them from the last order. */
  protected askNameOrContinue() {
    if (this.state.customerName && this.state.customerPhone) return this.askNote();
    this.state.step = "awaitingName";
    if (!this.state.privacyNoticeShown) {
      this.state.privacyNoticeShown = true;
      this.say(this.s.privacyNotice(this.ctx.settings.businessName, this.ctx.settings.privacyUrl));
    }
    this.say(this.s.askName);
  }

  protected receiveName(text: string) {
    const name = clean(text);
    if (name.length < 2 || name.length > 40) {
      this.say(this.s.nameInvalid);
      return;
    }
    this.state.customerName = name;
    this.state.step = "awaitingPhone";
    this.say(this.s.askPhone);
  }

  protected receivePhone(text: string) {
    const parsed = malaysianPhoneSchema.safeParse(text);
    if (!parsed.success) {
      this.say(this.s.phoneInvalid);
      return;
    }
    this.state.customerPhone = parsed.data;
    this.askNote();
  }

  /** Optional, asked on every order: the kitchen note is per order, not remembered. */
  protected askNote() {
    this.state.step = "awaitingNote";
    this.state.note = null;
    this.say(this.s.askNote, [[{ label: this.s.btnSkip, payload: "nonote" }]]);
  }

  protected receiveNote(text: string) {
    const note = clean(text);
    if (note.length > NOTE_MAX) {
      this.say(this.s.noteTooLong(NOTE_MAX), [[{ label: this.s.btnSkip, payload: "nonote" }]]);
      return;
    }
    this.state.note = note || null;
    this.askTimeOrSummary();
  }

  protected skipNote() {
    // Only meaningful while the question is open; a late tap just re-shows where we are.
    if (this.state.step === "confirming") return this.showSummary();
    if (this.state.step !== "awaitingNote") return this.mainMenu();
    this.state.note = null;
    this.askTimeOrSummary();
  }

  protected baseMinutes(): number {
    return this.state.fulfilment === "delivery" ? this.ctx.settings.deliveryMinutes : this.ctx.settings.pickupMinutes;
  }

  protected slots(): Date[] {
    return this.ctx.settings.preOrders ? preorderSlots(this.ctx.settings, this.ctx.now, this.baseMinutes()) : [];
  }

  /** Pre-orders: "as soon as possible" or a time later today, as buttons. Skipped when off or no slot is left. */
  protected askTimeOrSummary(retry = false) {
    this.state.scheduledFor = null;
    const slots = this.slots();
    if (slots.length === 0) return this.showSummary();
    this.state.step = "choosingTime";
    const times = slots.map((d) => ({ label: formatMYTime(d), payload: `when:${hhmm(d)}` }));
    const rows: Button[][] = [[{ label: this.s.btnAsap(this.baseMinutes()), payload: "when:asap" }]];
    for (let i = 0; i < times.length; i += 2) rows.push(times.slice(i, i + 2));
    this.say(retry ? `${this.s.timeGone}\n${this.s.askWhen}` : this.s.askWhen, rows);
  }

  protected chooseTime(arg: string) {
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
  protected freeDelivery(subtotal: number): boolean {
    const above = this.ctx.settings.freeDeliveryAboveCents;
    return above > 0 && subtotal >= above;
  }

  protected pricing() {
    const { subtotal } = this.cartTotals();
    const delivery = this.state.fulfilment === "delivery";
    const freeDelivery = delivery && this.ctx.settings.deliveryFeeCents > 0 && this.freeDelivery(subtotal);
    const zones = this.ctx.settings.deliveryZones;
    const baseFee = zones.length ? (this.currentZone()?.feeCents ?? this.ctx.settings.deliveryFeeCents) : this.ctx.settings.deliveryFeeCents;
    const deliveryFee = delivery && !freeDelivery ? baseFee : 0;
    const promo = this.state.promoCode ? findPromo(this.ctx.settings.promoCodes, this.state.promoCode) : undefined;
    const discount = promo ? promoDiscount(promo, subtotal) : 0;
    const stamp = this.loyaltyDiscount();
    return { subtotal, deliveryFee, freeDelivery, discount, stamp, total: Math.max(0, subtotal - discount - stamp) + deliveryFee };
  }

  /** Says how much is missing and keeps the customer at the cart. Checked at checkout and again at confirm. */
  protected belowMinimum(): boolean {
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
  protected cartThresholdLines(subtotal: number): string[] {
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

  /** Free loyalty portions in this cart, at the item's base price (options are still paid). */
  protected loyaltyDiscount(): number {
    const loyalty = this.ctx.settings.loyalty;
    const item = loyalty && this.findItem(loyalty.itemId);
    if (!loyalty || !item || !this.state.customerPhone) return 0;
    return freePortions(this.loyaltyBefore, this.inCart(item.id), loyalty.every) * item.priceCents;
  }

  /** Busy hour: the kitchen already has busyLimit open orders. The cart and details are kept. */
  protected tooBusy(): boolean {
    const limit = this.ctx.settings.busyLimit;
    if (!limit || this.openOrders === null || this.openOrders < limit) return false;
    this.say(this.s.busy(this.openOrders), [[{ label: this.s.btnMainMenu, payload: "home" }]]);
    return true;
  }

  protected askPromo() {
    if (this.state.step !== "confirming" && this.state.step !== "awaitingPromo") return this.mainMenu();
    if (!this.ctx.settings.promoCodes.length) return this.showSummary();
    this.state.step = "awaitingPromo";
    this.say(this.s.askPromo, [[{ label: this.s.btnSkip, payload: "nopromo" }]]);
  }

  protected skipPromo() {
    if (this.state.step !== "awaitingPromo") return this.mainMenu();
    this.showSummary();
  }

  protected receivePromo(text: string) {
    const promo = findPromo(this.ctx.settings.promoCodes, text);
    const retry = [[{ label: this.s.btnSkip, payload: "nopromo" }]];
    if (!promo) return this.say(this.s.promoInvalid, retry);
    const { subtotal } = this.cartTotals();
    const off = promoDiscount(promo, subtotal);
    if (off === 0) return this.say(this.s.promoMinSpend(promo.code, formatRM(promo.minSubtotalCents)), retry);
    this.state.promoCode = promo.code;
    this.say(this.s.promoApplied(promo.code, formatRM(off)));
    this.showSummary();
  }

  protected showSummary() {
    this.state.step = "confirming";
    const { deliveryFee, freeDelivery, discount, stamp, total } = this.pricing();
    const s = this.s;
    const stampItem = this.ctx.settings.loyalty && this.findItem(this.ctx.settings.loyalty.itemId);
    const lines = [
      s.summaryTitle,
      ...this.cartLines(this.state.cart),
      "",
      this.state.fulfilment === "delivery" ? s.summaryDelivery(this.state.address ?? "") : s.summaryPickup,
      ...(this.state.fulfilment === "delivery" && this.state.zone ? [s.summaryZone(this.state.zone)] : []),
      ...(deliveryFee > 0 ? [s.summaryDeliveryFee(formatRM(deliveryFee))] : []),
      ...(freeDelivery ? [s.summaryFreeDelivery(formatRM(this.ctx.settings.freeDeliveryAboveCents))] : []),
      ...(discount > 0 ? [s.summaryDiscount(this.state.promoCode!, formatRM(discount))] : []),
      ...(stamp > 0 && stampItem ? [s.summaryStamp(itemName(stampItem, this.lang), formatRM(stamp))] : []),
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
      ...(this.ctx.settings.promoCodes.length ? [[{ label: s.btnPromo, payload: "promo" }]] : []),
      [
        { label: s.btnEditCart, payload: "cart" },
        { label: s.btnCancel, payload: "cancel" },
      ],
    ]);
  }

  protected async confirm() {
    if (this.state.step !== "confirming" && this.state.step !== "awaitingPromo") return this.mainMenu();

    const removed = this.pruneCart();
    if (removed.length) {
      this.say(this.s.itemSoldOut(removed.join(", ")));
      return this.showCart();
    }
    // Others may have bought the last portions since this cart was filled.
    const trimmed = this.capToStock();
    if (trimmed.length) {
      this.say(trimmed.join("\n"));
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
    // …or got too busy.
    if (this.tooBusy()) return;
    // …or stopped delivering to the customer's area.
    if (this.state.fulfilment === "delivery" && this.ctx.settings.deliveryZones.length && !this.currentZone()) return this.askZone(true);

    const { subtotal, deliveryFee, discount, stamp, total } = this.pricing();
    // The shop may have removed the code, or the cart dropped below its minimum.
    if (this.state.promoCode && discount === 0) {
      this.state.promoCode = null;
      this.say(this.s.promoGone);
      return this.showSummary();
    }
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
      address:
        this.state.fulfilment === "delivery"
          ? this.state.zone && this.state.address
            ? `${this.state.zone}: ${this.state.address}`
            : this.state.address
          : null,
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
      ...(discount + stamp > 0
        ? { discountCents: discount + stamp, promoCode: [discount > 0 ? this.state.promoCode : null, stamp > 0 ? "STAMP" : null].filter(Boolean).join("+") }
        : {}),
      estimatedReadyAt: scheduled ?? new Date(asap).toISOString(),
      scheduledFor: scheduled,
    });

    this.placedOrder = order;
    this.state.cart = [];
    this.state.note = null;
    this.state.scheduledFor = null;
    this.state.promoCode = null;
    this.state.step = "browsing";
    const orderNo = formatOrderNumber(order.orderNumber);
    const placedText = scheduled
      ? this.s.orderScheduled(orderNo, formatMYTime(scheduled))
      : this.s.orderPlaced(orderNo, formatMYTime(order.estimatedReadyAt), minutes);
    const loyalty = this.ctx.settings.loyalty;
    const loyaltyItem = loyalty && order.lines.some((l) => l.itemId === loyalty.itemId) ? this.findItem(loyalty.itemId) : undefined;
    if (loyalty && loyaltyItem) {
      const qty = order.lines.filter((l) => l.itemId === loyalty.itemId).reduce((n, l) => n + l.qty, 0);
      this.say(this.s.stampProgress(stampsAfter(this.loyaltyBefore, qty, loyalty.every), loyalty.every, itemName(loyaltyItem, this.lang)));
    }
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

  protected async receivePhoto(ref: string) {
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

  protected payLater() {
    if (this.state.step === "awaitingPaymentProof") this.state.step = "browsing";
    this.state.paymentOrderId = null;
    this.say(this.s.payLater, this.mainMenuButtons());
  }

}
