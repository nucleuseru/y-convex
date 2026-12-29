import { convexTest } from "convex-test";
import { componentsGeneric, defineSchema, makeFunctionReference } from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import type { ComponentApi } from "../component/_generated/component.js";
import { toArrayBuffer } from "../shared.js";
import { register } from "../test.js";
import { YConvex, exposeApi } from "./index.js";

// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const components = componentsGeneric() as unknown as { yconvex: ComponentApi };

afterEach(() => {
  vi.useRealTimers();
});

describe("exposeApi authorization & option forwarding", () => {
  it("enforces unified auth, checkRead, and checkWrite across all six endpoints", async () => {
    const authCalls: Array<{ docId: string; mode: "read" | "write" }> = [];
    const exposed = exposeApi(components.yconvex, {
      auth: async (ctx, docId, mode) => {
        authCalls.push({ docId, mode });
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) {
          throw new Error("Unauthenticated");
        }
      },
      checkRead: async (_ctx, docId) => {
        if (docId === "secret-doc") {
          throw new Error("Read forbidden");
        }
      },
      checkWrite: async (ctx, docId) => {
        const identity = await ctx.auth.getUserIdentity();
        if (identity?.subject !== "editor" || docId === "locked-doc") {
          throw new Error("Write forbidden");
        }
      },
      maxUpdateBytes: 256,
      awarenessTtlMs: 8_000,
    });

    const t = convexTest(defineSchema({}), {
      "./_generated/api.ts": async () => ({}),
      "./yconvex.ts": async () => exposed,
    });
    register(t, "yconvex");

    const initRef = makeFunctionReference<
      "action",
      { docId: string; stateVector: ArrayBuffer },
      { latestSeq: number }
    >("yconvex:init");
    const pushRef = makeFunctionReference<
      "mutation",
      { docId: string; update: ArrayBuffer },
      { seq: number; snapshotGeneration: number; inserted: boolean }
    >("yconvex:push");
    const pullRef = makeFunctionReference<
      "query",
      { docId: string; afterSeq?: number; snapshotGeneration?: number },
      { latestSeq: number }
    >("yconvex:pull");
    const pushAwRef = makeFunctionReference<
      "mutation",
      { docId: string; clientId: number; update: ArrayBuffer },
      null
    >("yconvex:pushAwareness");
    const pullAwRef = makeFunctionReference<
      "query",
      { docId: string },
      Array<{ clientId: number }>
    >("yconvex:pullAwareness");
    const removeAwRef = makeFunctionReference<
      "mutation",
      { docId: string; clientId: number },
      null
    >("yconvex:removeAwareness");

    const doc = new Y.Doc();
    doc.getText("content").insert(0, "hello");
    const updateBuf = toArrayBuffer(Y.encodeStateAsUpdate(doc));
    const emptySv = toArrayBuffer(Y.encodeStateVector(new Y.Doc()));
    const awBuf = toArrayBuffer(new Uint8Array([1, 2, 3]));

    const viewer = t.withIdentity({ subject: "viewer" });
    const editor = t.withIdentity({ subject: "editor" });

    // Anonymous rejected on every endpoint
    await expect(t.action(initRef, { docId: "doc-1", stateVector: emptySv })).rejects.toThrow(
      "Unauthenticated",
    );
    await expect(t.mutation(pushRef, { docId: "doc-1", update: updateBuf })).rejects.toThrow(
      "Unauthenticated",
    );
    await expect(t.query(pullRef, { docId: "doc-1" })).rejects.toThrow("Unauthenticated");
    await expect(
      t.mutation(pushAwRef, { docId: "doc-1", clientId: 1, update: awBuf }),
    ).rejects.toThrow("Unauthenticated");
    await expect(t.query(pullAwRef, { docId: "doc-1" })).rejects.toThrow("Unauthenticated");
    await expect(t.mutation(removeAwRef, { docId: "doc-1", clientId: 1 })).rejects.toThrow(
      "Unauthenticated",
    );

    // Viewer can read non-secret docs but cannot write or mutate awareness
    await expect(viewer.query(pullRef, { docId: "secret-doc" })).rejects.toThrow("Read forbidden");
    await expect(
      viewer.action(initRef, { docId: "secret-doc", stateVector: emptySv }),
    ).rejects.toThrow("Read forbidden");
    await expect(viewer.query(pullAwRef, { docId: "secret-doc" })).rejects.toThrow(
      "Read forbidden",
    );

    await expect(viewer.mutation(pushRef, { docId: "doc-1", update: updateBuf })).rejects.toThrow(
      "Write forbidden",
    );
    await expect(
      viewer.mutation(pushAwRef, { docId: "doc-1", clientId: 1, update: awBuf }),
    ).rejects.toThrow("Write forbidden");
    await expect(viewer.mutation(removeAwRef, { docId: "doc-1", clientId: 1 })).rejects.toThrow(
      "Write forbidden",
    );

    // Editor cannot write locked doc
    await expect(
      editor.mutation(pushRef, { docId: "locked-doc", update: updateBuf }),
    ).rejects.toThrow("Write forbidden");

    // Editor writes & awareness succeed, maxUpdateBytes option is forwarded
    const pushRes = await editor.mutation(pushRef, { docId: "doc-1", update: updateBuf });
    expect(pushRes).toEqual({ seq: 1, snapshotGeneration: 0, inserted: true });

    const hugeDoc = new Y.Doc();
    hugeDoc.getText("content").insert(0, "x".repeat(1000));
    await expect(
      editor.mutation(pushRef, {
        docId: "doc-1",
        update: toArrayBuffer(Y.encodeStateAsUpdate(hugeDoc)),
      }),
    ).rejects.toThrow(/exceeds maximum allowed/);

    await editor.mutation(pushAwRef, { docId: "doc-1", clientId: 7, update: awBuf });
    expect((await viewer.query(pullAwRef, { docId: "doc-1" })).map((r) => r.clientId)).toEqual([7]);
    await editor.mutation(removeAwRef, { docId: "doc-1", clientId: 7 });
    expect(await viewer.query(pullAwRef, { docId: "doc-1" })).toEqual([]);

    const initRes = await viewer.action(initRef, { docId: "doc-1", stateVector: emptySv });
    expect(initRes.latestSeq).toBe(1);
    expect((await viewer.query(pullRef, { docId: "doc-1" })).latestSeq).toBe(1);
    expect(authCalls.some((c) => c.mode === "read")).toBe(true);
    expect(authCalls.some((c) => c.mode === "write")).toBe(true);
  });

  it("supports checkAwarenessWrite so read-only viewers can publish presence while document writes stay blocked", async () => {
    const exposed = exposeApi(components.yconvex, {
      auth: async (ctx, _docId, mode) => {
        const identity = await ctx.auth.getUserIdentity();
        if (!identity) {
          throw new Error("Unauthenticated");
        }
        if (mode === "write" && identity.subject !== "editor") {
          throw new Error("Write forbidden");
        }
      },
      checkWrite: async (ctx) => {
        const identity = await ctx.auth.getUserIdentity();
        if (identity?.subject !== "editor") {
          throw new Error("Write forbidden");
        }
      },
      checkAwarenessWrite: async (_ctx, docId) => {
        if (docId === "no-presence-doc") {
          throw new Error("Awareness forbidden");
        }
      },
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
    const pushAwRef = makeFunctionReference<
      "mutation",
      { docId: string; clientId: number; update: ArrayBuffer },
      null
    >("yconvex:pushAwareness");
    const pullAwRef = makeFunctionReference<
      "query",
      { docId: string },
      Array<{ clientId: number }>
    >("yconvex:pullAwareness");
    const removeAwRef = makeFunctionReference<
      "mutation",
      { docId: string; clientId: number },
      null
    >("yconvex:removeAwareness");

    const doc = new Y.Doc();
    doc.getText("content").insert(0, "hello");
    const updateBuf = toArrayBuffer(Y.encodeStateAsUpdate(doc));
    const awBuf = toArrayBuffer(new Uint8Array([1, 2, 3]));

    const viewer = t.withIdentity({ subject: "viewer" });

    // Anonymous is still blocked via auth(..., "read")
    await expect(
      t.mutation(pushAwRef, { docId: "doc-1", clientId: 1, update: awBuf }),
    ).rejects.toThrow("Unauthenticated");

    // Viewer cannot push document updates
    await expect(viewer.mutation(pushRef, { docId: "doc-1", update: updateBuf })).rejects.toThrow(
      "Write forbidden",
    );

    // Viewer CAN push and remove awareness on allowed docs
    await viewer.mutation(pushAwRef, { docId: "doc-1", clientId: 42, update: awBuf });
    expect((await viewer.query(pullAwRef, { docId: "doc-1" })).map((r) => r.clientId)).toEqual([
      42,
    ]);
    await viewer.mutation(removeAwRef, { docId: "doc-1", clientId: 42 });
    expect(await viewer.query(pullAwRef, { docId: "doc-1" })).toEqual([]);

    // checkAwarenessWrite can still deny specific docs
    await expect(
      viewer.mutation(pushAwRef, { docId: "no-presence-doc", clientId: 42, update: awBuf }),
    ).rejects.toThrow("Awareness forbidden");
  });
});

describe("YConvex server helper", () => {
  it("hydrates, updates (including pure deletions), inspects metadata, and deletes docs", async () => {
    const t = convexTest(defineSchema({}), {
      "./_generated/api.ts": async () => ({}),
    });
    register(t, "yconvex");

    const yconvex = new YConvex(components.yconvex, { maxUpdateBytes: 1024 });
    const ctx = {
      runQuery: t.query.bind(t),
      runMutation: t.mutation.bind(t),
      runAction: t.action.bind(t),
    };

    // Empty doc returns clean empty Y.Doc and null meta
    expect(await yconvex.getDocMeta(ctx, "missing")).toBeNull();
    const emptyDoc = await yconvex.getDoc(ctx, "missing");
    expect(emptyDoc.getText("body").toString()).toBe("");
    emptyDoc.destroy();

    // Server-side write
    const seed = new Y.Doc();
    seed.getText("body").insert(0, "hello server");
    const first = await yconvex.applyUpdate(ctx, "srv-1", Y.encodeStateAsUpdate(seed));
    expect(first).toEqual({ seq: 1, snapshotGeneration: 0, inserted: true });

    // Hydrate, mutate with pure deletion, push diff back
    const doc = await yconvex.getDoc(ctx, "srv-1");
    expect(doc.getText("body").toString()).toBe("hello server");
    const beforeSv = Y.encodeStateVector(doc);
    doc.getText("body").delete(0, 6);
    const delDiff = Y.encodeStateAsUpdate(doc, beforeSv);
    doc.destroy();

    const second = await yconvex.applyUpdate(ctx, "srv-1", delDiff);
    expect(second).toEqual({ seq: 2, snapshotGeneration: 0, inserted: true });

    const stateV1 = await yconvex.getDocState(ctx, "srv-1", { format: "v1" });
    expect(stateV1.encoding).toBe("v1");
    expect(stateV1.seq).toBe(2);
    const check = new Y.Doc();
    Y.applyUpdate(check, stateV1.state);
    expect(check.getText("body").toString()).toBe("server");
    check.destroy();

    // maxUpdateBytes option respected
    const oversized = new Y.Doc();
    oversized.getText("body").insert(0, "a".repeat(2048));
    await expect(
      yconvex.applyUpdate(ctx, "srv-1", Y.encodeStateAsUpdate(oversized)),
    ).rejects.toThrow(/exceeds maximum allowed/);

    // Metadata & deletion
    const meta = await yconvex.getDocMeta(ctx, "srv-1");
    expect(meta?.seq).toBe(2);

    const delRes = await yconvex.deleteDoc(ctx, "srv-1");
    expect(delRes.deletedUpdates).toBe(2);
    expect(await yconvex.getDocMeta(ctx, "srv-1")).toBeNull();
  });
});
