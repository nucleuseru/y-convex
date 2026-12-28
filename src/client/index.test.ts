import { convexTest } from "convex-test";
import { componentsGeneric, defineSchema, makeFunctionReference } from "convex/server";
import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import type { ComponentApi } from "../component/_generated/component.js";
import { register } from "../test.js";
import { YConvex, exposeApi } from "./index.js";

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
});
