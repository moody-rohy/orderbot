import type { Fulfilment, Lang, Menu, NewOrder, Order, TenantSettings } from "../domain";

export type Step =
  | "start"
  | "browsing"
  | "awaitingAddress"
  | "awaitingName"
  | "awaitingPhone"
  | "awaitingNote"
  | "confirming"
  | "choosingOptions";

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
});

/** What a customer did: typed text, or tapped a button (carrying its payload). */
export type Inbound = { kind: "text"; text: string } | { kind: "button"; payload: string };

export interface Button {
  label: string;
  /** Opaque payload, max 64 bytes (Telegram callback_data limit). */
  payload: string;
}

export interface OutboundMessage {
  text: string;
  /** Rows of buttons. Adapters decide how to render them per platform. */
  buttons?: Button[][];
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
}

export interface EngineResult {
  state: ConversationState;
  replies: OutboundMessage[];
  placedOrder?: Order;
}
