import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Channel, Tenant } from "@/core/domain";

// Point the app at a throwaway local store before any server module reads the env.
process.env.LOCAL_DB_PATH = join(mkdtempSync(join(tmpdir(), "orderbot-race-")), "db.json");

const { getStore } = await import("./store");
const { DEMO_TENANT_ID } = await import("./seed/demo-data");
const { processIncoming, orderIdempotencyKey } = await import("./conversation");

let tenant: Tenant;
let kopiId: string;
let chatSeq = 0;

beforeAll(async () => {
  tenant = (await getStore().getTenant(DEMO_TENANT_ID))!;
  kopiId = (await getStore().getMenu(DEMO_TENANT_ID)).items.find((i) => i.nameEn === "Pulled Coffee")!.id; // no options: one tap adds it
});
afterEach(() => vi.restoreAllMocks());

/** A fresh chat with helpers to tap buttons / type text, optionally with platform update ids. */
function chat(channel: Channel = "whatsapp") {
  const chatId = `race-${++chatSeq}`;
  const send = (input: { kind: "text"; text: string } | { kind: "button"; payload: string }, updateId?: string) =>
    processIncoming({ tenant, channel, chatId, input, updateId });
  return {
    chatId,
    tap: (payload: string, updateId?: string) => send({ kind: "button", payload }, updateId),
    say: (text: string, updateId?: string) => send({ kind: "text", text }, updateId),
    state: async () => (await getStore().getConversation(DEMO_TENANT_ID, channel, chatId))!,
    orders: async () => (await getStore().listOrders(DEMO_TENANT_ID)).filter((o) => o.chatId === chatId),
  };
}

async function toConfirmStep(c: ReturnType<typeof chat>) {
  await c.say("hi");
  await c.tap("lang:en");
  await c.tap(`add:${kopiId}`);
  await c.tap("checkout");
  await c.tap("ful:pickup");
  await c.say("Moody");
  await c.say("012-345 6789");
  await c.tap("nonote");
  expect((await c.state()).state.step).toBe("confirming");
}

describe("concurrent messages on one chat", () => {
  it("two Confirm taps at once place exactly one order", async () => {
    const c = chat("whatsapp");
    await toConfirmStep(c);
    const saveSpy = vi.spyOn(getStore(), "saveConversation");

    const [a, b] = await Promise.all([c.tap("confirm", "wamid.c1"), c.tap("confirm", "wamid.c2")]);

    expect(await c.orders()).toHaveLength(1);
    const placed = [...a, ...b].filter((m) => m.text.includes("#"));
    expect(placed.length).toBeGreaterThanOrEqual(1);
    const { state } = await c.state();
    expect(state).toMatchObject({ step: "browsing", cart: [] });
    // The race really happened: one of the two saves was rejected and retried.
    const results = await Promise.all(saveSpy.mock.results.map((r) => r.value));
    expect(results).toContain(false);
  });

  it("two Add taps at once keep both (no lost cart update), even out of id order", async () => {
    const c = chat("telegram");
    await c.say("hi", "200");
    await c.tap("lang:en", "201");

    await Promise.all([c.tap(`add:${kopiId}`, "203"), c.tap(`add:${kopiId}`, "202")]);

    const { state, lastUpdateId } = await c.state();
    expect(state.cart).toEqual([{ itemId: kopiId, qty: 2, optionIds: [] }]);
    expect(lastUpdateId).toBe("203");
    // A real retry of an old update is still ignored.
    expect(await c.tap(`add:${kopiId}`, "202")).toEqual([]);
    expect((await c.state()).state.cart[0].qty).toBe(2);
  });

  it("a retry with a different message id after the order doesn't place a second one", async () => {
    const c = chat("whatsapp");
    await toConfirmStep(c);
    await c.tap("confirm", "wamid.first");
    await c.tap("confirm", "wamid.retry");
    expect(await c.orders()).toHaveLength(1);
  });

  it("re-runs once on a conflict, using the other writer's state", async () => {
    const c = chat("web");
    await c.say("hi");
    await c.tap("lang:en");
    const store = getStore();
    const realSave = store.saveConversation.bind(store);
    let injected = false;
    vi.spyOn(store, "saveConversation").mockImplementation(async (tid, ch, id, convo, expected) => {
      if (!injected) {
        injected = true;
        // Another request adds a Kopi Tarik and saves first.
        const other = (await store.getConversation(tid, ch, id))!;
        await realSave(
          tid,
          ch,
          id,
          { ...other, state: { ...other.state, cart: [{ itemId: kopiId, qty: 1, optionIds: [] }] } },
          expected,
        );
      }
      return realSave(tid, ch, id, convo, expected);
    });

    await c.tap(`add:${kopiId}`);
    expect((await c.state()).state.cart).toEqual([{ itemId: kopiId, qty: 2, optionIds: [] }]);
  });

  it("replies with the main menu, saving nothing, if the conflict persists", async () => {
    const c = chat("web");
    await c.say("hi");
    await c.tap("lang:en");
    const before = await c.state();
    vi.spyOn(getStore(), "saveConversation").mockResolvedValue(false);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const replies = await c.tap(`add:${kopiId}`);

    expect(replies.length).toBeGreaterThan(0);
    expect(replies.flatMap((r) => r.buttons ?? []).flat().map((b) => b.payload)).toContain("menu");
    vi.restoreAllMocks();
    expect(await c.state()).toEqual(before);
  });
});

describe("store safety nets", () => {
  it("saveConversation rejects a stale version", async () => {
    const store = getStore();
    const convo = { state: { ...(await chatState()) }, lastUpdateId: null };
    expect(await store.saveConversation(DEMO_TENANT_ID, "web", "cas-1", convo, 0)).toBe(true);
    expect(await store.saveConversation(DEMO_TENANT_ID, "web", "cas-1", convo, 0)).toBe(false);
    expect((await store.getConversation(DEMO_TENANT_ID, "web", "cas-1"))?.version).toBe(1);
    expect(await store.saveConversation(DEMO_TENANT_ID, "web", "cas-1", convo, 1)).toBe(true);
    expect((await store.getConversation(DEMO_TENANT_ID, "web", "cas-1"))?.version).toBe(2);
  });

  it("createOrder with the same idempotency key returns the first order", async () => {
    const store = getStore();
    const order = {
      tenantId: DEMO_TENANT_ID,
      channel: "web" as const,
      chatId: "idem-1",
      lang: "en" as const,
      customerName: "A",
      customerPhone: "0123456789",
      fulfilment: "pickup" as const,
      address: null,
      lines: [],
      subtotalCents: 0,
      deliveryFeeCents: 0,
      totalCents: 0,
      estimatedReadyAt: new Date().toISOString(),
      idempotencyKey: orderIdempotencyKey(DEMO_TENANT_ID, "web", "idem-1", 3),
    };
    const first = await store.createOrder(order);
    const again = await store.createOrder(order);
    expect(again.id).toBe(first.id);
    expect(again.orderNumber).toBe(first.orderNumber);
    expect(first).not.toHaveProperty("idempotencyKey");
    const other = await store.createOrder({ ...order, idempotencyKey: orderIdempotencyKey(DEMO_TENANT_ID, "web", "idem-1", 4) });
    expect(other.orderNumber).toBe(first.orderNumber + 1);
  });
});

async function chatState() {
  const { initialState } = await import("@/core/engine/types");
  return initialState();
}
