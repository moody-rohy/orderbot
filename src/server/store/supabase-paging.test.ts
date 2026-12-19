import { describe, expect, it } from "vitest";
import { SupabaseStore } from "./supabase-store";

/** Stands in for supabase-js: records each query's range and serves that slice of `total` rows. */
function fakeDb(total: number) {
  const ranges: Array<[number, number]> = [];
  const rows = Array.from({ length: total }, (_, i) => ({ id: `o${i}`, tenant_id: "t1", lines: [], created_at: new Date(0).toISOString() }));
  const chain: Record<string, unknown> = {};
  for (const m of ["from", "select", "eq", "gte", "lt", "order"]) chain[m] = () => chain;
  chain.range = async (from: number, to: number) => {
    ranges.push([from, to]);
    return { data: rows.slice(from, to + 1), error: null };
  };
  return { db: chain, ranges };
}

describe("SupabaseStore.listOrders paging", () => {
  it("reads past PostgREST's 1000-row page until the rows run out", async () => {
    const store = new SupabaseStore("http://localhost:54321", "test-key");
    const { db, ranges } = fakeDb(2500);
    Object.assign(store, { db });
    const orders = await store.listOrders("t1", { since: new Date(0) });
    expect(orders).toHaveLength(2500);
    expect(ranges).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });

  it("stops at an explicit limit", async () => {
    const store = new SupabaseStore("http://localhost:54321", "test-key");
    const { db, ranges } = fakeDb(2500);
    Object.assign(store, { db });
    expect(await store.listOrders("t1", { limit: 1 })).toHaveLength(1);
    expect(ranges).toEqual([[0, 0]]);
  });
});
