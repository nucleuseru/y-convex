import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";

import { toArrayBuffer } from "../shared.js";
import { modules, schema } from "../test.js";
import { api, internal } from "./_generated/api.js";

afterEach(() => {
  vi.useRealTimers();
});

describe("component awareness engine (awareness.ts)", () => {
  it("stores, refreshes with a single reusable cleanup job, isolates docs, removes, and expires rows", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const payloadA = new Uint8Array([1, 2, 3]);
    const payloadB = new Uint8Array([4, 5, 6]);
    const payloadB2 = new Uint8Array([7, 8, 9]);

    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-a",
      clientId: 10,
      update: toArrayBuffer(payloadA),
      ttlMs: 10_000,
    });
    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-a",
      clientId: 20,
      update: toArrayBuffer(payloadB),
      ttlMs: 10_000,
    });
    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-b",
      clientId: 30,
      update: toArrayBuffer(payloadA),
      ttlMs: 10_000,
    });

    const row20Initial = await t.run(async (ctx) =>
      ctx.db
        .query("awareness")
        .withIndex("by_doc_id_and_client_id", (q) => q.eq("docId", "room-a").eq("clientId", 20))
        .unique(),
    );
    expect(row20Initial?.cleanupJobId).toBeDefined();

    // Refreshing client 20 extends expiresAt without rescheduling churn
    vi.advanceTimersByTime(6_000);
    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-a",
      clientId: 20,
      update: toArrayBuffer(payloadB2),
      ttlMs: 10_000,
    });

    const row20Refreshed = await t.run(async (ctx) =>
      ctx.db
        .query("awareness")
        .withIndex("by_doc_id_and_client_id", (q) => q.eq("docId", "room-a").eq("clientId", 20))
        .unique(),
    );
    expect(row20Refreshed?.cleanupJobId).toBe(row20Initial?.cleanupJobId);
    expect(new Uint8Array(row20Refreshed!.update)).toEqual(payloadB2);

    // Room isolation
    const roomARows = await t.query(api.awareness.pullAwareness, { docId: "room-a" });
    expect(roomARows.map((r) => r.clientId).sort((a, b) => a - b)).toEqual([10, 20]);
    const roomBRows = await t.query(api.awareness.pullAwareness, { docId: "room-b" });
    expect(roomBRows.map((r) => r.clientId)).toEqual([30]);

    // Explicit remove deletes immediately
    await t.mutation(api.awareness.removeAwareness, { docId: "room-a", clientId: 10 });
    expect(
      (await t.query(api.awareness.pullAwareness, { docId: "room-a" })).map((r) => r.clientId),
    ).toEqual([20]);

    // Removing a non-existent client is a safe no-op
    await t.mutation(api.awareness.removeAwareness, { docId: "room-a", clientId: 999 });

    // Scheduled cleanup reschedules once for client 20, then deletes after expiry
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.query(api.awareness.pullAwareness, { docId: "room-a" })).toEqual([]);
    expect(await t.query(api.awareness.pullAwareness, { docId: "room-b" })).toEqual([]);
  });

  it("rejects oversized awareness updates and clamps invalid or extreme ttlMs values", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const oversized = new Uint8Array(64 * 1024 + 1);
    await expect(
      t.mutation(api.awareness.pushAwareness, {
        docId: "room-limit",
        clientId: 1,
        update: toArrayBuffer(oversized),
      }),
    ).rejects.toThrow(/exceeds maximum allowed/);

    const now = Date.now();
    // NaN ttl falls back to default 30s; tiny ttl clamps to 5s; huge ttl clamps to 5m
    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-ttl",
      clientId: 1,
      update: toArrayBuffer(new Uint8Array([1])),
      ttlMs: Number.NaN,
    });
    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-ttl",
      clientId: 2,
      update: toArrayBuffer(new Uint8Array([2])),
      ttlMs: 100,
    });
    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-ttl",
      clientId: 3,
      update: toArrayBuffer(new Uint8Array([3])),
      ttlMs: 999_999_999,
    });

    const rows = await t.run(async (ctx) =>
      ctx.db
        .query("awareness")
        .withIndex("by_doc_id", (q) => q.eq("docId", "room-ttl"))
        .collect(),
    );
    const byId = new Map(rows.map((r) => [r.clientId, r]));
    expect(byId.get(1)!.expiresAt - now).toBe(30_000);
    expect(byId.get(2)!.expiresAt - now).toBe(5_000);
    expect(byId.get(3)!.expiresAt - now).toBe(300_000);
  });

  it("ignores stale cleanupClient jobs targeting a deleted row even after the same clientId reconnects", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-race",
      clientId: 42,
      update: toArrayBuffer(new Uint8Array([1])),
      ttlMs: 10_000,
    });

    const oldRow = await t.run(async (ctx) =>
      ctx.db
        .query("awareness")
        .withIndex("by_doc_id_and_client_id", (q) => q.eq("docId", "room-race").eq("clientId", 42))
        .unique(),
    );
    const oldRowId = oldRow!._id;

    // Remove and immediately recreate same (docId, clientId)
    await t.mutation(api.awareness.removeAwareness, { docId: "room-race", clientId: 42 });
    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-race",
      clientId: 42,
      update: toArrayBuffer(new Uint8Array([2])),
      ttlMs: 20_000,
    });

    const newRowBefore = await t.run(async (ctx) =>
      ctx.db
        .query("awareness")
        .withIndex("by_doc_id_and_client_id", (q) => q.eq("docId", "room-race").eq("clientId", 42))
        .unique(),
    );

    // Simulate stale cleanup job for oldRowId firing late
    vi.advanceTimersByTime(15_000);
    await t.mutation(internal.awareness.cleanupClient, { rowId: oldRowId });

    // New row must remain untouched with its original cleanupJobId
    const newRowAfter = await t.run(async (ctx) =>
      ctx.db
        .query("awareness")
        .withIndex("by_doc_id_and_client_id", (q) => q.eq("docId", "room-race").eq("clientId", 42))
        .unique(),
    );
    expect(newRowAfter).not.toBeNull();
    expect(newRowAfter?._id).toBe(newRowBefore?._id);
    expect(newRowAfter?.cleanupJobId).toBe(newRowBefore?.cleanupJobId);
    expect(new Uint8Array(newRowAfter!.update)).toEqual(new Uint8Array([2]));
  });
});
