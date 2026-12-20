import type { Lang, Order } from "../domain";
import { t, type Strings } from "./i18n";
import type { Button, ConversationState, EngineContext, EngineDeps, EngineResult, OutboundMessage, Inbound } from "./types";

/** State, replies and the small things every flow uses. */
export abstract class SessionBase {
  protected replies: OutboundMessage[] = [];
  protected placedOrder?: Order;
  /** Portions of the loyalty item this customer bought before; loaded at the start of the turn. */
  protected loyaltyBefore = 0;
  /** Orders New or Preparing, loaded only when checking out against the busy limit. */
  protected openOrders: number | null = null;

  constructor(
    protected state: ConversationState,
    protected ctx: EngineContext,
    protected deps: EngineDeps,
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

  protected get s(): Strings {
    return t(this.state.lang);
  }

  protected get lang(): Lang {
    return this.state.lang ?? "en";
  }

  protected missedThisTurn = false;

  /**
   * "Didn't get that". From the second miss in a row, also the shop's phone number (if set),
   * so a stuck customer can just call.
   */
  protected fallback() {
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

  protected say(text: string, buttons?: Button[][]) {
    this.replies.push(buttons?.length ? { text, buttons } : { text });
  }

  /** Loads what this turn's synchronous steps need from the store: the busy-limit queue and the loyalty count. */
  async loadTurn(input: Inbound): Promise<void> {
    const limit = this.ctx.settings.busyLimit;
    if (limit > 0 && this.deps.openOrderCount && input.kind === "button" && (input.payload === "checkout" || input.payload === "confirm")) {
      this.openOrders = await this.deps.openOrderCount();
    }
    await this.loadLoyalty();
  }

  /** Loads the loyalty count once per turn (the engine's steps are synchronous). */
  async loadLoyalty(): Promise<void> {
    const loyalty = this.ctx.settings.loyalty;
    if (!loyalty || !this.state.customerPhone || !this.deps.loyaltyBought) return;
    // Only the steps that end in the summary or Confirm need it.
    if (!["awaitingNote", "choosingTime", "confirming", "awaitingPromo"].includes(this.state.step)) return;
    this.loyaltyBefore = await this.deps.loyaltyBought(this.state.customerPhone, loyalty.itemId);
  }

  // Defined by later layers, used by earlier ones.
  protected abstract greet(): void;
  protected abstract mainMenu(): void;
  protected abstract mainMenuButtons(): Button[][];
  protected abstract cartLabel(): string;
  protected abstract cartThresholdLines(subtotal: number): string[];
}
