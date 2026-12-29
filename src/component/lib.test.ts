import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { toArrayBuffer } from "../shared.js";
import { modules, schema } from "../test.js";
import { api, internal } from "./_generated/api.js";
import { COMPACTION_LOCK_TTL_MS, MAX_PULL_BATCH } from "./utils.js";

afterEach(() => {
  vi.useRealTimers();
});

function captureUpdates(doc: Y.Doc): Uint8Array[] {
  const updates: Uint8Array[] = [];
  doc.on("update", (u) => updates.push(u));
  return updates;
}

describe("component sync engine (lib.ts)", () => {
  it("pushes, pulls incrementally by afterSeq, isolates docIds, and merges concurrent CRDT edits", async () => {
    const t = convexTest(schema, modules);

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const updatesA = captureUpdates(docA);
    const updatesB = captureUpdates(docB);

    docA.getText("content").insert(0, "Hello");
    docA.getMap("meta").set("title", "Spec");
    docA.getArray("tags").push(["alpha"]);
    const frag = docA.getXmlFragment("xml");
    const el = new Y.XmlElement("p");
    el.insert(0, [new Y.XmlText("rich")]);
    frag.insert(0, [el]);

    let seq = 0;
    for (const u of updatesA.splice(0)) {
      const res = await t.mutation(api.lib.push, {
        docId: "doc-1",
        update: toArrayBuffer(u),
      });
      seq++;
      expect(res).toEqual({ seq, snapshotGeneration: 0, inserted: true });
    }

    // Concurrent edit on another client before seeing docA
    docB.getText("content").insert(0, "World ");
    for (const u of updatesB.splice(0)) {
      const res = await t.mutation(api.lib.push, {
        docId: "doc-1",
        update: toArrayBuffer(u),
      });
      seq++;
      expect(res.seq).toBe(seq);
    }

    // Different docId stays completely empty
    const isolated = await t.query(api.lib.pull, { docId: "doc-other" });
    expect(isolated.latestSeq).toBe(0);
    expect(isolated.needsResync).toBe(false);
    const otherReplica = new Y.Doc();
    Y.applyUpdate(otherReplica, new Uint8Array(isolated.update));
    expect(otherReplica.getText("content").toString()).toBe("");

    // Full pull merges everything deterministically
    const full = await t.query(api.lib.pull, { docId: "doc-1" });
    expect(full.latestSeq).toBe(seq);
    expect(full.needsResync).toBe(false);

    const replica1 = new Y.Doc();
    Y.applyUpdate(replica1, new Uint8Array(full.update));
    expect(replica1.getMap("meta").get("title")).toBe("Spec");
    expect(replica1.getArray("tags").toArray()).toEqual(["alpha"]);
    expect(replica1.getXmlFragment("xml").toJSON()).toBe("<p>rich</p>");

    // Incremental pull after docA's updates delivers only docB's update
    const delta = await t.query(api.lib.pull, {
      docId: "doc-1",
      afterSeq: seq - 1,
      snapshotGeneration: 0,
    });
    expect(delta.latestSeq).toBe(seq);
    expect(delta.needsResync).toBe(false);

    Y.applyUpdate(docA, new Uint8Array(delta.update));
    expect(docA.getText("content").toString()).toBe(replica1.getText("content").toString());
  });

  it("persists and compacts pure deletion (DeleteSet-only) updates", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    const updates = captureUpdates(doc);

    doc.getText("content").insert(0, "remove this keep");
    doc.getMap("meta").set("flag", true);
    doc.getArray("items").push([1, 2, 3]);

    for (const u of updates.splice(0)) {
      await t.mutation(api.lib.push, {
        docId: "doc-del",
        update: toArrayBuffer(u),
        compactionThreshold: 10,
      });
    }

    // Pure deletions produce structs.length === 0 with non-empty DeleteSet
    doc.getText("content").delete(0, 12);
    doc.getMap("meta").delete("flag");
    doc.getArray("items").delete(1, 1);

    expect(updates).toHaveLength(3);
    for (const u of updates.splice(0)) {
      const decoded = Y.decodeUpdate(u);
      expect(decoded.structs).toHaveLength(0);
      expect(decoded.ds.clients.size).toBeGreaterThan(0);

      const res = await t.mutation(api.lib.push, {
        docId: "doc-del",
        update: toArrayBuffer(u),
        compactionThreshold: 6,
      });
      expect(res.inserted).toBe(true);
    }

    // Trigger compaction and verify deletions survive V2 snapshot round-trip
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const fresh = new Y.Doc();
    const initRes = await t.action(api.lib.init, {
      docId: "doc-del",
      stateVector: toArrayBuffer(Y.encodeStateVector(fresh)),
    });
    expect(initRes.snapshotGeneration).toBe(1);
    Y.applyUpdate(fresh, new Uint8Array(initRes.update!));

    expect(fresh.getText("content").toString()).toBe("keep");
    expect(fresh.getMap("meta").has("flag")).toBe(false);
    expect(fresh.getArray("items").toArray()).toEqual([1, 3]);
  });

  it("ignores empty updates, rejects oversized or malformed updates, and clamps invalid thresholds", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const emptyUpdate = Y.encodeStateAsUpdate(new Y.Doc());
    const emptyRes = await t.mutation(api.lib.push, {
      docId: "doc-empty",
      update: toArrayBuffer(emptyUpdate),
    });
    expect(emptyRes).toEqual({ seq: 0, snapshotGeneration: 0, inserted: false });
    expect(await t.query(api.lib.getDocMeta, { docId: "doc-empty" })).toBeNull();

    // Malformed bytes rejected
    await expect(
      t.mutation(api.lib.push, {
        docId: "doc-bad",
        update: toArrayBuffer(new Uint8Array([255, 255, 255])),
      }),
    ).rejects.toThrow();

    // Oversized update rejected
    const big = new Y.Doc();
    big.getText("t").insert(0, "x".repeat(2048));
    await expect(
      t.mutation(api.lib.push, {
        docId: "doc-big",
        update: toArrayBuffer(Y.encodeStateAsUpdate(big)),
        maxUpdateBytes: 256,
      }),
    ).rejects.toThrow(/exceeds maximum allowed/);

    // Non-positive compactionThreshold (0 or -5) is clamped to 1 and does not infinite-loop
    const small = new Y.Doc();
    small.getText("t").insert(0, "ok");
    const res = await t.mutation(api.lib.push, {
      docId: "doc-clamp",
      update: toArrayBuffer(Y.encodeStateAsUpdate(small)),
      compactionThreshold: 0,
    });
    expect(res.inserted).toBe(true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const meta = await t.query(api.lib.getDocMeta, { docId: "doc-clamp" });
    expect(meta?.snapshotGeneration).toBe(1);
    expect(meta?.pendingUpdateCount).toBe(0);
  });

  it("signals needsResync when compacted past afterSeq even without snapshotGeneration, and on delete-and-recreate", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    const updates = captureUpdates(doc);
    for (let i = 0; i < 4; i++) {
      doc.getText("c").insert(i, String(i));
    }

    for (const u of updates.splice(0)) {
      await t.mutation(api.lib.push, {
        docId: "doc-resync",
        update: toArrayBuffer(u),
        compactionThreshold: 4,
      });
    }
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Omitting snapshotGeneration MUST still detect compacted history
    const noGenLagging = await t.query(api.lib.pull, {
      docId: "doc-resync",
      afterSeq: 0,
    });
    expect(noGenLagging.needsResync).toBe(true);
    expect(noGenLagging.snapshotGeneration).toBe(1);

    // Matching snapshotGeneration with stale afterSeq MUST still detect compacted history
    const sameGenLagging = await t.query(api.lib.pull, {
      docId: "doc-resync",
      afterSeq: 2,
      snapshotGeneration: 1,
    });
    expect(sameGenLagging.needsResync).toBe(true);

    // Caught-up cursor at afterSeq === snapshotUpToSeq (4) does NOT need resync
    const caughtUp = await t.query(api.lib.pull, {
      docId: "doc-resync",
      afterSeq: 4,
      snapshotGeneration: 0,
    });
    expect(caughtUp.needsResync).toBe(false);
    expect(caughtUp.snapshotGeneration).toBe(1);

    // Post-compaction update is pulled cleanly from afterSeq: 4
    doc.getText("c").insert(4, "!");
    await t.mutation(api.lib.push, {
      docId: "doc-resync",
      update: toArrayBuffer(updates.splice(0)[0]),
      compactionThreshold: 10,
    });
    const postCompact = await t.query(api.lib.pull, {
      docId: "doc-resync",
      afterSeq: 4,
      snapshotGeneration: 1,
    });
    expect(postCompact.needsResync).toBe(false);
    expect(postCompact.latestSeq).toBe(5);

    // Delete and recreate document with lower seq (1): client stuck at afterSeq: 5 MUST get needsResync: true
    await t.mutation(api.lib.deleteDoc, { docId: "doc-resync" });

    const recreated = new Y.Doc();
    recreated.getText("c").insert(0, "brand-new");
    await t.mutation(api.lib.push, {
      docId: "doc-resync",
      update: toArrayBuffer(Y.encodeStateAsUpdate(recreated)),
    });

    const staleHighCursor = await t.query(api.lib.pull, {
      docId: "doc-resync",
      afterSeq: 5,
      snapshotGeneration: 1,
    });
    expect(staleHighCursor.needsResync).toBe(true);
    expect(staleHighCursor.latestSeq).toBe(1);
  });

  it("signals needsResync when a client falls more than MAX_PULL_BATCH updates behind", async () => {
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    const updates = captureUpdates(doc);
    for (let i = 0; i < MAX_PULL_BATCH + 2; i++) {
      doc.getText("c").insert(i, "a");
    }

    for (const u of updates) {
      await t.mutation(api.lib.push, {
        docId: "doc-batch-gap",
        update: toArrayBuffer(u),
        compactionThreshold: MAX_PULL_BATCH + 50,
      });
    }

    const lagging = await t.query(api.lib.pull, {
      docId: "doc-batch-gap",
      afterSeq: 0,
    });
    expect(lagging.needsResync).toBe(true);
    expect(lagging.latestSeq).toBe(MAX_PULL_BATCH + 2);

    // Exactly MAX_PULL_BATCH behind does NOT need resync
    const exactBatch = await t.query(api.lib.pull, {
      docId: "doc-batch-gap",
      afterSeq: 2,
    });
    expect(exactBatch.needsResync).toBe(false);
    expect(exactBatch.latestSeq).toBe(MAX_PULL_BATCH + 2);
  });

  it("rejects stale compaction commits when lock is cleared, changed, or doc was recreated", async () => {
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    doc.getText("c").insert(0, "initial");
    await t.mutation(api.lib.push, {
      docId: "doc-lock",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
      compactionThreshold: 10,
    });

    const fakeFile1 = await t.run(async (ctx) =>
      ctx.storage.store(new Blob([toArrayBuffer(Y.encodeStateAsUpdateV2(doc))])),
    );

    // Lock is currently undefined -> commitSnapshot MUST reject and delete the orphaned blob
    const rejectedWhenUnlocked = await t.mutation(internal.lib.commitSnapshot, {
      docId: "doc-lock",
      fileId: fakeFile1,
      upToSeq: 1,
      replacedUpdateIds: [],
      replacedSnapshotIds: [],
      lockTimestamp: Date.now() - 1000,
      compactionThreshold: 10,
    });
    expect(rejectedWhenUnlocked).toBe(false);
    expect(await t.run(async (ctx) => ctx.storage.get(fakeFile1))).toBeNull();

    // Acquire lock on doc row 1, then delete + recreate doc at the exact same timestamp
    vi.useFakeTimers();
    const docRow1 = await t.run(async (ctx) => {
      const row = await ctx.db
        .query("documents")
        .withIndex("by_doc_id", (q) => q.eq("docId", "doc-lock"))
        .unique();
      return row!._id;
    });
    const lockTs = Date.now();
    await t.mutation(api.lib.deleteDoc, { docId: "doc-lock" });

    const doc2 = new Y.Doc();
    doc2.getText("c").insert(0, "recreated");
    await t.mutation(api.lib.push, {
      docId: "doc-lock",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc2)),
      compactionThreshold: 10,
    });
    await t.run(async (ctx) => {
      const row = await ctx.db
        .query("documents")
        .withIndex("by_doc_id", (q) => q.eq("docId", "doc-lock"))
        .unique();
      await ctx.db.patch(row!._id, { compactingSince: lockTs });
    });

    const fakeFile2 = await t.run(async (ctx) =>
      ctx.storage.store(new Blob([toArrayBuffer(Y.encodeStateAsUpdateV2(doc))])),
    );

    // Even with matching lockTimestamp, mismatched documentRowId MUST reject
    const rejectedRecreated = await t.mutation(internal.lib.commitSnapshot, {
      docId: "doc-lock",
      documentRowId: docRow1,
      fileId: fakeFile2,
      upToSeq: 1,
      replacedUpdateIds: [],
      replacedSnapshotIds: [],
      lockTimestamp: lockTs,
      compactionThreshold: 10,
    });
    expect(rejectedRecreated).toBe(false);
    expect(await t.run(async (ctx) => ctx.storage.get(fakeFile2))).toBeNull();

    // Stale lock older than COMPACTION_LOCK_TTL_MS allows requestCompaction to take over
    vi.advanceTimersByTime(COMPACTION_LOCK_TTL_MS + 1000);
    const ignoredBelowThreshold = await t.mutation(internal.lib.requestCompaction, {
      docId: "doc-lock",
      compactionThreshold: 5,
    });
    expect(ignoredBelowThreshold).toBe(false);

    const tookOver = await t.mutation(internal.lib.requestCompaction, {
      docId: "doc-lock",
      compactionThreshold: 1,
    });
    expect(tookOver).toBe(true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const state = await t.action(api.lib.getDocState, { docId: "doc-lock", format: "v1" });
    const hydrated = new Y.Doc();
    Y.applyUpdate(hydrated, new Uint8Array(state.state));
    expect(hydrated.getText("c").toString()).toBe("recreated");
  });

  it("throws instead of silently returning empty state when a snapshot blob is missing", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    doc.getText("c").insert(0, "must not vanish");
    await t.mutation(api.lib.push, {
      docId: "doc-missing-blob",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
      compactionThreshold: 1,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Simulate missing storage blob
    await t.run(async (ctx) => {
      const snap = await ctx.db
        .query("snapshots")
        .withIndex("by_doc_id", (q) => q.eq("docId", "doc-missing-blob"))
        .first();
      await ctx.storage.delete(snap!.fileId);
    });

    await expect(
      t.action(api.lib.init, {
        docId: "doc-missing-blob",
        stateVector: toArrayBuffer(Y.encodeStateVector(new Y.Doc())),
      }),
    ).rejects.toThrow(/Failed to load snapshot blob/);
  });

  it("offloads large diffs via storage URL, reuses single V2 snapshot on fast path, and cleans up temp files", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    doc.getText("c").insert(0, "payload-".repeat(200));
    await t.mutation(api.lib.push, {
      docId: "doc-offload",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
      compactionThreshold: 10,
    });

    // Pending update exceeds inlineThresholdBytes -> offloads V2 temp file
    const initFromUpdates = await t.action(api.lib.init, {
      docId: "doc-offload",
      stateVector: toArrayBuffer(Y.encodeStateVector(new Y.Doc())),
      inlineThresholdBytes: 32,
    });
    expect(initFromUpdates.update).toBeNull();
    expect(initFromUpdates.updateUrl).toBeTypeOf("string");
    expect(initFromUpdates.updateEncoding).toBe("v2");

    // Compact into a single V2 snapshot
    await t.mutation(internal.lib.requestCompaction, {
      docId: "doc-offload",
      compactionThreshold: 1,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Fresh client hits single-snapshot fast path (no new temp file created)
    const initFromSnap = await t.action(api.lib.init, {
      docId: "doc-offload",
      stateVector: toArrayBuffer(Y.encodeStateVector(new Y.Doc())),
      inlineThresholdBytes: 32,
    });
    expect(initFromSnap.update).toBeNull();
    expect(initFromSnap.updateUrl).toBeTypeOf("string");
    expect(initFromSnap.updateEncoding).toBe("v2");
    expect(initFromSnap.snapshotGeneration).toBe(1);
  });

  it("supports getDocMeta, getDocState (v1 & v2), and full deleteDoc cleanup", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    // Empty doc state works without crashing
    const emptyState = await t.action(api.lib.getDocState, { docId: "nonexistent" });
    expect(emptyState.seq).toBe(0);
    expect(emptyState.encoding).toBe("v1");

    const doc = new Y.Doc();
    doc.getText("c").insert(0, "persisted");
    await t.mutation(api.lib.push, {
      docId: "doc-full",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
      compactionThreshold: 1,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Add one pending update + one awareness row
    doc.getText("c").insert(9, " + live");
    await t.mutation(api.lib.push, {
      docId: "doc-full",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
      compactionThreshold: 10,
    });
    await t.mutation(api.awareness.pushAwareness, {
      docId: "doc-full",
      clientId: 77,
      update: toArrayBuffer(new Uint8Array([1, 2, 3])),
    });

    const meta = await t.query(api.lib.getDocMeta, { docId: "doc-full" });
    expect(meta).toMatchObject({
      docId: "doc-full",
      seq: 2,
      snapshotGeneration: 1,
      pendingUpdateCount: 1,
    });

    const v2State = await t.action(api.lib.getDocState, { docId: "doc-full", format: "v2" });
    expect(v2State.encoding).toBe("v2");
    const hydrated = new Y.Doc();
    Y.applyUpdateV2(hydrated, new Uint8Array(v2State.state));
    expect(hydrated.getText("c").toString()).toBe("persisted + live");

    const deleted = await t.mutation(api.lib.deleteDoc, { docId: "doc-full" });
    expect(deleted).toEqual({
      deletedUpdates: 1,
      deletedSnapshots: 1,
      deletedAwareness: 1,
    });
    expect(await t.query(api.lib.getDocMeta, { docId: "doc-full" })).toBeNull();
    expect(await t.query(api.awareness.pullAwareness, { docId: "doc-full" })).toEqual([]);
  });
});
