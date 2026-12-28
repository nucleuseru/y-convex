import { convexTest } from "convex-test";
import {
  componentsGeneric,
  defineSchema,
  internalMutationGeneric,
  makeFunctionReference,
} from "convex/server";
import { v, type GenericId } from "convex/values";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import type { ComponentApi } from "../component/_generated/component.js";
import { register } from "../test.js";
import { YConvex, exposeApi, type StoreDocumentPayload } from "./index.js";

afterEach(() => {
  vi.useRealTimers();
});

// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const components = componentsGeneric() as unknown as { yconvex: ComponentApi };

function makeComponentApi(): ComponentApi {
  return components.yconvex;
}

describe("YConvex server client & exposeApi", () => {
  it("hydrates, mutates, exports, imports, clones, versions, and deletes docs on the server", async () => {
    const t = convexTest(defineSchema({}), {
      "./_generated/api.ts": async () => ({}),
    });
    register(t, "yconvex");

    const component = makeComponentApi();
    const yconvex = new YConvex(component);

    const serverCtx = {
      runQuery: t.query.bind(t),
      runMutation: t.mutation.bind(t),
      runAction: t.action.bind(t),
    };

    const mutated = await yconvex.mutateDoc(serverCtx, "server-doc", (doc) => {
      doc.getText("body").insert(0, "Written by AI agent");
      doc.getMap("meta").set("author", "bot");
    });
    expect(mutated.inserted).toBe(true);
    expect(mutated.seq).toBe(1);

    const hydrated = await yconvex.getDoc(serverCtx, "server-doc");
    expect(hydrated.getText("body").toString()).toBe("Written by AI agent");
    expect(hydrated.getMap("meta").get("author")).toBe("bot");

    const exportedV2 = await yconvex.exportState(serverCtx, "server-doc", "v2");
    expect(exportedV2.byteLength).toBeGreaterThan(0);

    await yconvex.importState(serverCtx, "imported-doc", exportedV2, "v2");
    const imported = await yconvex.getDoc(serverCtx, "imported-doc");
    expect(imported.getText("body").toString()).toBe("Written by AI agent");

    const ver = await yconvex.saveVersion(serverCtx, "server-doc", {
      name: "initial",
      createdBy: "bot",
    });
    const versions = await yconvex.listVersions(serverCtx, "server-doc");
    expect(versions).toHaveLength(1);
    expect(versions[0].versionId).toBe(ver.versionId);

    const verDoc = await yconvex.getVersionDoc(serverCtx, ver.versionId, {
      docId: "server-doc",
    });
    expect(verDoc?.getText("body").toString()).toBe("Written by AI agent");

    await yconvex.cloneDoc(serverCtx, "server-doc", "cloned-server-doc");
    const cloned = await yconvex.getDoc(serverCtx, "cloned-server-doc");
    expect(cloned.getText("body").toString()).toBe("Written by AI agent");

    const deleted = await yconvex.deleteDoc(serverCtx, "server-doc");
    expect(deleted.deletedUpdates).toBe(1);
    expect(deleted.deletedVersions).toBe(1);
    expect(await yconvex.getDocMeta(serverCtx, "server-doc")).toBeNull();
  });

  it("enforces checkRead, checkWrite, auth identity, and invokes onUpdate in exposeApi", async () => {
    const component = makeComponentApi();
    const onUpdate = vi.fn();

    const exposed = exposeApi(component, {
      checkRead: async (ctx, docId) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity || docId === "forbidden") {
          throw new Error("Read denied");
        }
      },
      checkWrite: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity || identity.subject !== "writer-1") {
          throw new Error("Write denied");
        }
      },
      onUpdate,
    });

    const t = convexTest(defineSchema({}), {
      "./_generated/api.ts": async () => ({}),
      "./yconvex.ts": async () => exposed,
    });
    register(t, "yconvex");

    const pushRef = makeFunctionReference<
      "mutation",
      { docId: string; update: ArrayBuffer },
      { seq: number; snapshotGeneration: number; inserted: boolean }
    >("yconvex:push");
    const pullRef = makeFunctionReference<
      "query",
      { docId: string; afterSeq?: number; snapshotGeneration?: number },
      { update: ArrayBuffer; latestSeq: number; snapshotGeneration: number; needsResync: boolean }
    >("yconvex:pull");

    const doc = new Y.Doc();
    doc.getText("content").insert(0, "hello");
    const updateBuf = doc ? Y.encodeStateAsUpdate(doc).slice().buffer : new ArrayBuffer(0);

    const reader = t.withIdentity({ subject: "reader-1" });
    const writer = t.withIdentity({ subject: "writer-1" });

    // Anonymous and reader-1 are rejected on write
    await expect(t.mutation(pushRef, { docId: "doc-1", update: updateBuf })).rejects.toThrow(
      "Write denied",
    );
    await expect(reader.mutation(pushRef, { docId: "doc-1", update: updateBuf })).rejects.toThrow(
      "Write denied",
    );
    expect(onUpdate).not.toHaveBeenCalled();

    // writer-1 succeeds and invokes onUpdate
    const pushRes = await writer.mutation(pushRef, { docId: "doc-1", update: updateBuf });
    expect(pushRes.inserted).toBe(true);
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate.mock.calls[0][1].docId).toBe("doc-1");
    expect(onUpdate.mock.calls[0][1].seq).toBe(1);

    // Anonymous read denied, forbidden doc denied, reader-1 allowed
    await expect(t.query(pullRef, { docId: "doc-1" })).rejects.toThrow("Read denied");
    await expect(reader.query(pullRef, { docId: "forbidden" })).rejects.toThrow("Read denied");

    const pullRes = await reader.query(pullRef, { docId: "doc-1" });
    expect(pullRes.latestSeq).toBe(1);
  });

  it("supports onLoadDocument seeding, beforeUpdate validation, pushLarge, and debounced onStoreDocument", async () => {
    vi.useFakeTimers();
    const component = makeComponentApi();
    const storeCalls: StoreDocumentPayload[] = [];
    const onLoadSpy = vi.fn();
    const onUpdateSpy = vi.fn();

    const recordStoreProjection = internalMutationGeneric({
      args: {
        docId: v.string(),
        seq: v.number(),
        snapshotGeneration: v.number(),
      },
      handler: async (_ctx, args) => {
        storeCalls.push(args);
      },
    });

    const onStoreRef = makeFunctionReference<"mutation", StoreDocumentPayload, null>(
      "projections:recordStoreProjection",
    );

    const exposed = exposeApi(component, {
      onLoadDocument: async (_ctx, { docId, doc }) => {
        onLoadSpy(docId);
        doc.getText("content").insert(0, `Seeded:${docId}`);
      },
      beforeUpdate: async (_ctx, { update, encoding }) => {
        const decoded = encoding === "v2" ? Y.decodeUpdateV2(update) : Y.decodeUpdate(update);
        for (const struct of decoded.structs) {
          if (
            "content" in struct &&
            struct.content &&
            "str" in struct.content &&
            typeof struct.content.str === "string" &&
            struct.content.str.includes("BLOCKED")
          ) {
            throw new Error("Blocked by beforeUpdate");
          }
        }
      },
      onUpdate: (_ctx, info) => {
        onUpdateSpy(info);
      },
      onStoreDocument: onStoreRef,
      onStoreDocumentDebounceMs: 500,
      onStoreDocumentMaxWaitMs: 1_200,
    });

    const t = convexTest(defineSchema({}), {
      "./_generated/api.ts": async () => ({}),
      "./yconvex.ts": async () => exposed,
      "./projections.ts": async () => ({ recordStoreProjection }),
    });
    register(t, "yconvex");

    const initRef = makeFunctionReference<
      "action",
      { docId: string; stateVector: ArrayBuffer },
      {
        update: ArrayBuffer | null;
        updateUrl: string | null;
        updateEncoding: "v1" | "v2";
        serverStateVector: ArrayBuffer;
        latestSeq: number;
        snapshotGeneration: number;
        gcDisabled: boolean;
      }
    >("yconvex:init");
    const pushRef = makeFunctionReference<
      "mutation",
      { docId: string; update: ArrayBuffer; encoding?: "v1" | "v2" },
      { seq: number; snapshotGeneration: number; inserted: boolean }
    >("yconvex:push");
    const pushLargeRef = makeFunctionReference<
      "action",
      { docId: string; storageId: GenericId<"_storage">; encoding?: "v1" | "v2" },
      { seq: number; snapshotGeneration: number; inserted: boolean }
    >("yconvex:pushLarge");
    const saveVersionRef = makeFunctionReference<
      "action",
      { docId: string; name?: string },
      { versionId: string; docId: string; seq: number }
    >("yconvex:saveVersion");
    const restoreVersionRef = makeFunctionReference<
      "action",
      { docId: string; versionId: string },
      { docId: string; seq: number; snapshotGeneration: number }
    >("yconvex:restoreVersion");

    // 1. First init invokes onLoadDocument and does NOT trigger onUpdate or onStoreDocument
    const emptySv = Y.encodeStateVector(new Y.Doc()).slice().buffer;
    const init1 = await t.action(initRef, { docId: "lifecycle-doc", stateVector: emptySv });
    expect(onLoadSpy).toHaveBeenCalledTimes(1);
    expect(onUpdateSpy).not.toHaveBeenCalled();

    const clientDoc = new Y.Doc();
    Y.applyUpdate(clientDoc, new Uint8Array(init1.update!));
    expect(clientDoc.getText("content").toString()).toBe("Seeded:lifecycle-doc");

    // Advancing timers confirms seeding did not schedule onStoreDocument
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(storeCalls).toHaveLength(0);

    // Second init on existing doc does NOT re-run onLoadDocument
    await t.action(initRef, { docId: "lifecycle-doc", stateVector: emptySv });
    expect(onLoadSpy).toHaveBeenCalledTimes(1);

    // 2. beforeUpdate rejects blocked inline push
    const badDoc = new Y.Doc();
    badDoc.getText("content").insert(0, "contains BLOCKED text");
    await expect(
      t.mutation(pushRef, {
        docId: "lifecycle-doc",
        update: Y.encodeStateAsUpdate(badDoc).slice().buffer,
      }),
    ).rejects.toThrow("Blocked by beforeUpdate");
    expect(onUpdateSpy).not.toHaveBeenCalled();

    // 3. Rapid valid pushes debounce into a single onStoreDocument execution
    const svBefore = Y.encodeStateVector(clientDoc);
    clientDoc.getText("content").insert(clientDoc.getText("content").length, " + edit1");
    await t.mutation(pushRef, {
      docId: "lifecycle-doc",
      update: Y.encodeStateAsUpdate(clientDoc, svBefore).slice().buffer,
    });

    vi.advanceTimersByTime(300);
    const svBefore2 = Y.encodeStateVector(clientDoc);
    clientDoc.getText("content").insert(clientDoc.getText("content").length, " + edit2");
    await t.mutation(pushRef, {
      docId: "lifecycle-doc",
      update: Y.encodeStateAsUpdate(clientDoc, svBefore2).slice().buffer,
    });

    // Save a version before testing pushLarge
    const savedVer = await t.action(saveVersionRef, { docId: "lifecycle-doc", name: "v1" });

    // Let debounced timer fire once for both edits
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(storeCalls).toHaveLength(1);
    expect(storeCalls[0]).toEqual({
      docId: "lifecycle-doc",
      seq: 3,
      snapshotGeneration: 0,
    });
    expect(onUpdateSpy).toHaveBeenCalledTimes(2);
    expect(onUpdateSpy.mock.calls[0][0].isLargePush).toBe(false);

    // 4. pushLarge validates beforeUpdate, commits snapshot, fires onUpdate(isLargePush=true), cleans up blob, and schedules onStoreDocument
    const badLargeId = await t.run(async (ctx) => {
      return await ctx.storage.store(new Blob([Y.encodeStateAsUpdateV2(badDoc).slice().buffer]));
    });
    await expect(
      t.action(pushLargeRef, {
        docId: "lifecycle-doc",
        storageId: badLargeId,
        encoding: "v2",
      }),
    ).rejects.toThrow("Blocked by beforeUpdate");
    expect(await t.run(async (ctx) => ctx.storage.get(badLargeId))).toBeNull();

    const svBeforeLarge = Y.encodeStateVector(clientDoc);
    clientDoc.getText("content").insert(clientDoc.getText("content").length, " + LARGE");
    const largeV2 = Y.convertUpdateFormatV1ToV2(Y.encodeStateAsUpdate(clientDoc, svBeforeLarge));
    const goodLargeId = await t.run(async (ctx) => {
      return await ctx.storage.store(new Blob([largeV2.slice().buffer]));
    });

    const largeRes = await t.action(pushLargeRef, {
      docId: "lifecycle-doc",
      storageId: goodLargeId,
      encoding: "v2",
    });
    expect(largeRes).toEqual({ seq: 4, snapshotGeneration: 1, inserted: true });
    expect(await t.run(async (ctx) => ctx.storage.get(goodLargeId))).toBeNull();
    expect(onUpdateSpy).toHaveBeenCalledTimes(3);
    expect(onUpdateSpy.mock.calls[2][0].isLargePush).toBe(true);

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(storeCalls).toHaveLength(2);
    expect(storeCalls[1]).toEqual({
      docId: "lifecycle-doc",
      seq: 4,
      snapshotGeneration: 1,
    });

    // 5. restoreVersion also triggers debounced onStoreDocument
    await t.action(restoreVersionRef, {
      docId: "lifecycle-doc",
      versionId: savedVer.versionId,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(storeCalls).toHaveLength(3);
    expect(storeCalls[2].seq).toBe(5);
  });
});
