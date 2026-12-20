import type { Fulfilment, Lang, Menu, NewOrder, Order, TenantSettings } from "../domain";

export type Step =
  | "start"
  | "browsing"
  | "awaitingAddress"
  | "awaitingName"
  | "awaitingPhone"
  | "awaitingNote"
  | "confirming"
  | "choosingTime"
  | "awaitingPromo"
  | "choosingZone"
  | "choosingOptions"
  | "awaitingPaymentProof";

export interface CartLine {
  itemId: string;
  qty: number;
  /** Chosen option ids, sorted. Same item + same options = same line. Missing in old saved states. */
  optionIds: string[];
}

/** An item whose options are being chosen, before it goes into the cart. */
export interface PendingLine {
  itemId: string;
  optionIds: string[];
  /** Index into the item's option groups (by sortOrder) currently being asked. */
  groupIdx: number;
}

/** Everything the bot remembers about one customer chat. Persisted as JSON. */
export interface ConversationState {
  step: Step;
  lang: Lang | null;
  cart: CartLine[];
  fulfilment: Fulfilment | null;
  address: string | null;
  customerName: string | null;
  customerPhone: string | null;
  pendingLine: PendingLine | null;
  /** Note for the kitchen for the order being placed; cleared after each order. */
  note: string | null;
  /** Order waiting for a payment screenshot (step awaitingPaymentProof). */
  paymentOrderId: string | null;
  /** PDPA notice shown before the first name/phone question. Missing on older chats = not yet. */
  privacyNoticeShown?: boolean;
  /** Pre-order time picked at checkout (ISO). null/missing = as soon as possible. */
  scheduledFor?: string | null;
  /** Promo code applied at the summary; cleared after each order. */
  promoCode?: string | null;
  /** Delivery area picked at checkout (shops with delivery zones). */
  zone?: string | null;
  /** Unrecognised messages in a row (the fallback offers the shop phone from 2). */
  misses?: number;
}

export const initialState = (): ConversationState => ({
  step: "start",
  lang: null,
  cart: [],
  fulfilment: null,
  address: null,
  customerName: null,
  customerPhone: null,
  pendingLine: null,
  note: null,
  paymentOrderId: null,
  privacyNoticeShown: false,
});

/** What a customer did: typed text, or tapped a button (carrying its payload). */
export type Inbound =
  | { kind: "text"; text: string }
  | { kind: "button"; payload: string }
  /** A photo. `ref` is opaque to the engine; the runtime knows how to fetch it (e.g. "tg:<file_id>"). */
  | { kind: "photo"; ref: string };

export interface Button {
  label: string;
  /** Opaque payload, max 64 bytes (Telegram callback_data limit). */
  payload: string;
}

export interface OutboundMessage {
  text: string;
  /** Rows of buttons. Adapters decide how to render them per platform. */
  buttons?: Button[][];
  /** Image shown with the text (Telegram photo caption, WhatsApp image, simulator <img>). */
  imageUrl?: string;
}

export interface EngineContext {
  settings: TenantSettings;
  menu: Menu;
  channel: NewOrder["channel"];
  chatId: string;
  now: Date;
}

/** Side effects the engine needs, injected so the engine stays pure and testable. */
export interface EngineDeps {
  placeOrder(order: Omit<NewOrder, "tenantId">): Promise<Order>;
  findLatestOrder(): Promise<Order | null>;
  /**
   * Cancels one of this chat's orders if it is still "new" and inside the cancel window.
   * Atomic in the store, so it can't race the owner starting to prepare it.
   */
  cancelOrder(orderId: string): Promise<"ok" | "tooLate">;
  /** Stores a payment screenshot for one of this chat's orders. */
  attachPaymentProof(orderId: string, photoRef: string): Promise<PaymentProofResult>;
  /** Orders still New or Preparing, for a ready time that follows the queue. Missing = 0. */
  openOrderCount?(): Promise<number>;
  /** Portions of this item this phone number bought before (not cancelled), for loyalty stamps. */
  loyaltyBought?(phone: string, itemId: string): Promise<number>;
  /** Saves a 1–5 rating on one of this chat's completed orders; false if not allowed or already rated. */
  rateOrder?(orderId: string, rating: number): Promise<boolean>;
}

/** "ok" = stored and marked proof_sent; "alreadyPaid" = nothing to do; "failed" = couldn't fetch or store it. */
export type PaymentProofResult = "ok" | "alreadyPaid" | "failed";

export interface EngineResult {
  state: ConversationState;
  replies: OutboundMessage[];
  placedOrder?: Order;
}
