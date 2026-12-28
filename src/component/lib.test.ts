import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { modules, schema } from "../test.js";
import { api, internal } from "./_generated/api.js";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("y-convex component core engine", () => {
  it("pushes and pulls Yjs updates incrementally with sequence cursors", async () => {
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    const updates: Uint8Array[] = [];
    doc.on("update", (u) => updates.push(u));

    doc.getText("content").insert(0, "hello");
    const first = await t.mutation(api.lib.push, {
      docId: "doc-1",
      update: toArrayBuffer(updates[0]),
    });
    expect(first).toEqual({ seq: 1, snapshotGeneration: 0, inserted: true });

    doc.getText("content").insert(5, " convex");
    const second = await t.mutation(api.lib.push, {
      docId: "doc-1",
      update: toArrayBuffer(updates[1]),
    });
    expect(second).toEqual({ seq: 2, snapshotGeneration: 0, inserted: true });

    // Pull full history
    const fullPull = await t.query(api.lib.pull, { docId: "doc-1" });
    expect(fullPull.latestSeq).toBe(2);
    expect(fullPull.needsResync).toBe(false);

    const replica = new Y.Doc();
    Y.applyUpdate(replica, new Uint8Array(fullPull.update));
    expect(replica.getText("content").toString()).toBe("hello convex");

    // Incremental pull afterSeq: 1 only gets update 2
    const deltaPull = await t.query(api.lib.pull, {
      docId: "doc-1",
      afterSeq: 1,
      snapshotGeneration: 0,
    });
    expect(deltaPull.latestSeq).toBe(2);
    expect(deltaPull.needsResync).toBe(false);

    const partial = new Y.Doc();
    Y.applyUpdate(partial, updates[0]);
    Y.applyUpdate(partial, new Uint8Array(deltaPull.update));
    expect(partial.getText("content").toString()).toBe("hello convex");
  });

  it("syncs pure deletion updates (DeleteSet-only transactions)", async () => {
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    const updates: Uint8Array[] = [];
    doc.on("update", (u) => updates.push(u));

    doc.getText("content").insert(0, "delete me please");
    doc.getMap("meta").set("k", "v");
    doc.getArray("items").push(["a", "b"]);

    for (const u of updates.splice(0)) {
      await t.mutation(api.lib.push, {
        docId: "doc-del",
        update: toArrayBuffer(u),
      });
    }

    // Perform pure deletions with zero new structs
    doc.getText("content").delete(0, 10);
    doc.getMap("meta").delete("k");
    doc.getArray("items").delete(0, 1);

    expect(updates.length).toBe(3);
    for (const delUpdate of updates) {
      const decoded = Y.decodeUpdate(delUpdate);
      expect(decoded.structs.length).toBe(0);
      expect(decoded.ds.clients.size).toBeGreaterThan(0);

      const res = await t.mutation(api.lib.push, {
        docId: "doc-del",
        update: toArrayBuffer(delUpdate),
      });
      expect(res.inserted).toBe(true);
    }

    const pulled = await t.query(api.lib.pull, { docId: "doc-del" });
    const replica = new Y.Doc();
    Y.applyUpdate(replica, new Uint8Array(pulled.update));

    expect(replica.getText("content").toString()).toBe("please");
    expect(replica.getMap("meta").has("k")).toBe(false);
    expect(replica.getArray("items").toArray()).toEqual(["b"]);
  });

  it("ignores empty updates and rejects oversized updates", async () => {
    const t = convexTest(schema, modules);

    const emptyDoc = new Y.Doc();
    const emptyUpdate = Y.encodeStateAsUpdate(emptyDoc);

    const res = await t.mutation(api.lib.push, {
      docId: "doc-empty",
      update: toArrayBuffer(emptyUpdate),
    });
    expect(res.inserted).toBe(false);

    const rows = await t.run(async (ctx) => ctx.db.query("updates").collect());
    expect(rows).toHaveLength(0);

    const bigDoc = new Y.Doc();
    bigDoc.getText("t").insert(0, "x".repeat(2048));
    await expect(
      t.mutation(api.lib.push, {
        docId: "doc-big",
        update: toArrayBuffer(Y.encodeStateAsUpdate(bigDoc)),
        maxUpdateBytes: 512,
      }),
    ).rejects.toThrow(/exceeds maximum allowed/);
  });

  it("isolates updates by docId and syncs all Yjs shared types", async () => {
    const t = convexTest(schema, modules);

    const docA = new Y.Doc();
    docA.getText("content").insert(0, "alpha");
    const frag = docA.getXmlFragment("xml");
    const el = new Y.XmlElement("paragraph");
    el.insert(0, [new Y.XmlText("rich text")]);
    frag.insert(0, [el]);

    await t.mutation(api.lib.push, {
      docId: "doc-a",
      update: toArrayBuffer(Y.encodeStateAsUpdate(docA)),
    });

    const pulledB = await t.query(api.lib.pull, { docId: "doc-b" });
    const replicaB = new Y.Doc();
    Y.applyUpdate(replicaB, new Uint8Array(pulledB.update));
    expect(replicaB.getText("content").toString()).toBe("");

    const pulledA = await t.query(api.lib.pull, { docId: "doc-a" });
    const replicaA = new Y.Doc();
    Y.applyUpdate(replicaA, new Uint8Array(pulledA.update));
    expect(replicaA.getText("content").toString()).toBe("alpha");
    expect(replicaA.getXmlFragment("xml").toJSON()).toBe("<paragraph>rich text</paragraph>");
  });

  it("compacts updates automatically on push into V2 snapshots and signals needsResync to lagging clients", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    const updates: Uint8Array[] = [];
    doc.on("update", (u) => updates.push(u));

    for (let i = 0; i < 5; i++) {
      doc.getText("content").insert(i, String(i));
    }

    for (const u of updates) {
      await t.mutation(api.lib.push, {
        docId: "doc-compact",
        update: toArrayBuffer(u),
        compactionThreshold: 5,
      });
    }

    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const remainingUpdates = await t.run(async (ctx) =>
      ctx.db
        .query("updates")
        .withIndex("by_doc_id_and_seq", (q) => q.eq("docId", "doc-compact"))
        .collect(),
    );
    const snapshots = await t.run(async (ctx) =>
      ctx.db
        .query("snapshots")
        .withIndex("by_doc_id", (q) => q.eq("docId", "doc-compact"))
        .collect(),
    );
    expect(remainingUpdates).toHaveLength(0);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].generation).toBe(1);
    expect(snapshots[0].upToSeq).toBe(5);

    // Lagging client stuck at afterSeq: 2, snapshotGeneration: 0 gets needsResync: true
    const laggingPull = await t.query(api.lib.pull, {
      docId: "doc-compact",
      afterSeq: 2,
      snapshotGeneration: 0,
    });
    expect(laggingPull.needsResync).toBe(true);
    expect(laggingPull.snapshotGeneration).toBe(1);

    // Client already caught up at afterSeq: 5 does NOT need resync
    const caughtUpPull = await t.query(api.lib.pull, {
      docId: "doc-compact",
      afterSeq: 5,
      snapshotGeneration: 0,
    });
    expect(caughtUpPull.needsResync).toBe(false);

    // Fresh client initializes cleanly from compacted V2 snapshot
    const freshClient = new Y.Doc();
    const initRes = await t.action(api.lib.init, {
      docId: "doc-compact",
      stateVector: toArrayBuffer(Y.encodeStateVector(freshClient)),
    });
    expect(initRes.snapshotGeneration).toBe(1);
    expect(initRes.latestSeq).toBe(5);
    expect(initRes.update).not.toBeNull();
    Y.applyUpdate(freshClient, new Uint8Array(initRes.update!));
    expect(freshClient.getText("content").toString()).toBe("01234");

    // Calling compactDocument when there are 0 updates does not crash
    await t.action(internal.lib.compactDocument, {
      docId: "doc-compact",
      lockTimestamp: Date.now(),
    });
  });

  it("offloads large initial diffs to Convex Storage URL", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    doc.getText("content").insert(0, "a".repeat(1024));
    await t.mutation(api.lib.push, {
      docId: "doc-offload",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
    });

    const freshClient = new Y.Doc();
    const initRes = await t.action(api.lib.init, {
      docId: "doc-offload",
      stateVector: toArrayBuffer(Y.encodeStateVector(freshClient)),
      inlineThresholdBytes: 64,
    });

    expect(initRes.update).toBeNull();
    expect(initRes.updateUrl).toBeTypeOf("string");
    expect(initRes.updateEncoding).toBe("v2");
  });

  it("supports cloneDoc, setDocConfig, getDocMeta, and deleteDoc cleanup", async () => {
    const t = convexTest(schema, modules);

    await t.mutation(api.lib.setDocConfig, {
      docId: "src-doc",
      gcDisabled: true,
    });

    const doc = new Y.Doc({ gc: false });
    doc.getText("content").insert(0, "clonable content");
    await t.mutation(api.lib.push, {
      docId: "src-doc",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
    });

    const meta = await t.query(api.lib.getDocMeta, { docId: "src-doc" });
    expect(meta?.gcDisabled).toBe(true);
    expect(meta?.seq).toBe(1);

    await t.action(api.lib.cloneDoc, {
      sourceDocId: "src-doc",
      targetDocId: "cloned-doc",
    });

    const clonedState = await t.action(api.lib.getDocState, {
      docId: "cloned-doc",
      format: "v1",
    });
    const clonedDoc = new Y.Doc();
    Y.applyUpdate(clonedDoc, new Uint8Array(clonedState.state));
    expect(clonedDoc.getText("content").toString()).toBe("clonable content");

    const deleted = await t.mutation(api.lib.deleteDoc, { docId: "src-doc" });
    expect(deleted.deletedUpdates).toBe(1);
    expect(await t.query(api.lib.getDocMeta, { docId: "src-doc" })).toBeNull();
  });
});

describe("y-convex awareness module", () => {
  it("stores, queries, removes, and expires per-client awareness rows", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const payload1 = new Uint8Array([1, 2, 3, 4]);
    const payload2 = new Uint8Array([5, 6, 7, 8]);

    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-1",
      clientId: 101,
      update: toArrayBuffer(payload1),
      ttlMs: 10_000,
    });
    await t.mutation(api.awareness.pushAwareness, {
      docId: "room-1",
      clientId: 202,
      update: toArrayBuffer(payload2),
      ttlMs: 10_000,
    });

    const rows = await t.query(api.awareness.pullAwareness, {
      docId: "room-1",
    });
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.clientId).sort((a, b) => a - b)).toEqual([101, 202]);

    await t.mutation(api.awareness.removeAwareness, {
      docId: "room-1",
      clientId: 101,
    });
    const afterRemove = await t.query(api.awareness.pullAwareness, {
      docId: "room-1",
    });
    expect(afterRemove).toHaveLength(1);
    expect(afterRemove[0].clientId).toBe(202);

    // Advance timers past TTL so scheduled cleanup deletes client 202
    vi.advanceTimersByTime(11_000);
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    const afterExpiry = await t.query(api.awareness.pullAwareness, {
      docId: "room-1",
    });
    expect(afterExpiry).toHaveLength(0);
  });
});

describe("y-convex version history module", () => {
  it("saves, lists, reads, restores, deletes versions and enforces docId isolation", async () => {
    const t = convexTest(schema, modules);

    await t.mutation(api.lib.setDocConfig, {
      docId: "doc-ver",
      gcDisabled: true,
    });

    const doc = new Y.Doc({ gc: false });
    doc.getText("content").insert(0, "version one");
    await t.mutation(api.lib.push, {
      docId: "doc-ver",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
    });

    const v1 = await t.action(api.versions.saveVersion, {
      docId: "doc-ver",
      name: "v1",
      createdBy: "alice",
    });
    expect(v1.name).toBe("v1");
    expect(v1.seq).toBe(1);

    doc.getText("content").insert(11, " -> version two");
    await t.mutation(api.lib.push, {
      docId: "doc-ver",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
    });

    const v2 = await t.action(api.versions.saveVersion, {
      docId: "doc-ver",
      name: "v2",
    });
    expect(v2.seq).toBe(2);

    const list = await t.query(api.versions.listVersions, { docId: "doc-ver" });
    expect(list).toHaveLength(2);

    const v1State = await t.action(api.versions.getVersionState, {
      docId: "doc-ver",
      versionId: v1.versionId,
      format: "v1",
    });
    expect(v1State).not.toBeNull();
    expect(v1State?.yjsSnapshot).not.toBeNull();
    const hydratedV1 = new Y.Doc();
    Y.applyUpdate(hydratedV1, new Uint8Array(v1State!.state));
    expect(hydratedV1.getText("content").toString()).toBe("version one");

    // Cross-document IDOR guard rejects mismatched docId
    await expect(
      t.action(api.versions.getVersionState, {
        docId: "other-doc",
        versionId: v1.versionId,
      }),
    ).rejects.toThrow(/does not belong/);

    // Restore back to v1
    await t.action(api.versions.restoreVersion, {
      docId: "doc-ver",
      versionId: v1.versionId,
    });

    const restored = await t.action(api.lib.getDocState, {
      docId: "doc-ver",
      format: "v1",
    });
    const restoredDoc = new Y.Doc();
    Y.applyUpdate(restoredDoc, new Uint8Array(restored.state));
    expect(restoredDoc.getText("content").toString()).toBe("version one");

    // Delete v2
    const deleted = await t.mutation(api.versions.deleteVersion, {
      docId: "doc-ver",
      versionId: v2.versionId,
    });
    expect(deleted).toBe(true);
    expect(await t.query(api.versions.listVersions, { docId: "doc-ver" })).toHaveLength(1);
  });
});

describe("y-convex v2 seeding, large push, and debounced store scheduling", () => {
  it("atomically seeds empty documents via seedIfEmpty without double-seeding", async () => {
    const t = convexTest(schema, modules);

    const seedDocA = new Y.Doc();
    seedDocA.getText("content").insert(0, "initial template A");
    const first = await t.mutation(api.lib.seedIfEmpty, {
      docId: "seed-doc",
      update: toArrayBuffer(Y.encodeStateAsUpdate(seedDocA)),
    });
    expect(first).toEqual({ seeded: true, seq: 1, snapshotGeneration: 0 });

    // Second concurrent/duplicate seed is a no-op
    const seedDocB = new Y.Doc();
    seedDocB.getText("content").insert(0, "duplicate template B");
    const second = await t.mutation(api.lib.seedIfEmpty, {
      docId: "seed-doc",
      update: toArrayBuffer(Y.encodeStateAsUpdate(seedDocB)),
    });
    expect(second).toEqual({ seeded: false, seq: 1, snapshotGeneration: 0 });

    const state = await t.action(api.lib.getDocState, { docId: "seed-doc", format: "v1" });
    const replica = new Y.Doc();
    Y.applyUpdate(replica, new Uint8Array(state.state));
    expect(replica.getText("content").toString()).toBe("initial template A");
  });

  it("commits large updates via pushLarge and pushLargeFromChunks and cleans up temp blobs", async () => {
    const t = convexTest(schema, modules);

    // Seed an initial small update
    const doc = new Y.Doc();
    doc.getText("content").insert(0, "prefix:");
    await t.mutation(api.lib.push, {
      docId: "large-doc",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
    });

    // Build a large V2 update and store it in component storage
    const bigEditDoc = new Y.Doc();
    Y.applyUpdate(bigEditDoc, Y.encodeStateAsUpdate(doc));
    const beforeSv = Y.encodeStateVector(bigEditDoc);
    bigEditDoc.getText("content").insert(7, "A".repeat(4096));
    const diffV2 = Y.convertUpdateFormatV1ToV2(Y.encodeStateAsUpdate(bigEditDoc, beforeSv));

    const storageId = await t.run(async (ctx) => {
      return await ctx.storage.store(new Blob([toArrayBuffer(diffV2)]));
    });

    const uploadUrl = await t.mutation(api.lib.generateUploadUrl, {});
    expect(uploadUrl).toContain("http");

    const res = await t.action(api.lib.pushLarge, {
      docId: "large-doc",
      storageId,
      encoding: "v2",
    });
    expect(res).toEqual({ seq: 2, snapshotGeneration: 1, inserted: true });

    // Temp upload blob was deleted in finally
    const leftover = await t.run(async (ctx) => ctx.storage.get(storageId));
    expect(leftover).toBeNull();

    // Old client at generation 0 sees needsResync: true
    const stalePull = await t.query(api.lib.pull, {
      docId: "large-doc",
      afterSeq: 1,
      snapshotGeneration: 0,
    });
    expect(stalePull.needsResync).toBe(true);

    // Verify full merged state via getDocState
    const hydrated = new Y.Doc();
    const docState = await t.action(api.lib.getDocState, { docId: "large-doc", format: "v2" });
    Y.applyUpdateV2(hydrated, new Uint8Array(docState.state));
    expect(hydrated.getText("content").toString()).toBe(`prefix:${"A".repeat(4096)}`);

    // Also test pushLargeFromChunks with 2 chunks and size rejection
    const chunkEditDoc = new Y.Doc();
    Y.applyUpdateV2(chunkEditDoc, new Uint8Array(docState.state));
    const sv2 = Y.encodeStateVector(chunkEditDoc);
    chunkEditDoc.getText("content").insert(chunkEditDoc.getText("content").length, ":suffix");
    const diff2V2 = Y.convertUpdateFormatV1ToV2(Y.encodeStateAsUpdate(chunkEditDoc, sv2));
    const mid = Math.ceil(diff2V2.byteLength / 2);

    const chunk1 = await t.action(api.lib.stageUploadChunk, {
      chunk: toArrayBuffer(diff2V2.subarray(0, mid)),
    });
    const chunk2 = await t.action(api.lib.stageUploadChunk, {
      chunk: toArrayBuffer(diff2V2.subarray(mid)),
    });

    const chunkedRes = await t.action(api.lib.pushLargeFromChunks, {
      docId: "large-doc",
      chunkFileIds: [chunk1, chunk2],
      encoding: "v2",
    });
    expect(chunkedRes).toEqual({ seq: 3, snapshotGeneration: 2, inserted: true });

    const finalState = await t.action(api.lib.getDocState, { docId: "large-doc", format: "v2" });
    const finalDoc = new Y.Doc();
    Y.applyUpdateV2(finalDoc, new Uint8Array(finalState.state));
    expect(finalDoc.getText("content").toString()).toBe(`prefix:${"A".repeat(4096)}:suffix`);

    // Oversized pushLarge rejects and still deletes temp storage blob
    const rejectedStorageId = await t.run(async (ctx) => {
      return await ctx.storage.store(new Blob([toArrayBuffer(diffV2)]));
    });
    await expect(
      t.action(api.lib.pushLarge, {
        docId: "large-doc",
        storageId: rejectedStorageId,
        encoding: "v2",
        maxLargeUpdateBytes: 128,
      }),
    ).rejects.toThrow(/exceeds maximum allowed/);
    expect(await t.run(async (ctx) => ctx.storage.get(rejectedStorageId))).toBeNull();
  });

  it("cancels pending storeJobId cleanly when deleteDoc is called", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);

    const doc = new Y.Doc();
    doc.getText("content").insert(0, "ephemeral");
    await t.mutation(api.lib.push, {
      docId: "cancel-store-doc",
      update: toArrayBuffer(Y.encodeStateAsUpdate(doc)),
      onStoreDocument: {
        handle: "function://app/noop",
        debounceMs: 5_000,
        maxWaitMs: 10_000,
      },
    });

    const beforeDelete = await t.run(async (ctx) =>
      ctx.db
        .query("documents")
        .withIndex("by_doc_id", (q) => q.eq("docId", "cancel-store-doc"))
        .unique(),
    );
    expect(beforeDelete?.storeJobId).toBeDefined();

    await t.mutation(api.lib.deleteDoc, { docId: "cancel-store-doc" });
    expect(await t.query(api.lib.getDocMeta, { docId: "cancel-store-doc" })).toBeNull();
  });
});
