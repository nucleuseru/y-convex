import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { modules, schema } from "../test.js";
import { api } from "./_generated/api.js";

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

describe("y-convex component", () => {
  it("pushes and pulls Yjs updates across documents", async () => {
    const t = convexTest(schema, modules);

    const clientDoc = new Y.Doc();
    clientDoc.getText("content").insert(0, "hello convex");
    const update = Y.encodeStateAsUpdate(clientDoc);

    await t.mutation(api.lib.push, {
      docId: "doc-1",
      update: toArrayBuffer(update),
    });

    const pulled = await t.query(api.lib.pull, { docId: "doc-1" });
    const replica = new Y.Doc();
    Y.applyUpdate(replica, new Uint8Array(pulled));

    expect(replica.getText("content").toString()).toBe("hello convex");
  });

  it("ignores empty updates on push", async () => {
    const t = convexTest(schema, modules);

    const emptyDoc = new Y.Doc();
    const emptyUpdate = Y.encodeStateAsUpdate(emptyDoc);

    await t.mutation(api.lib.push, {
      docId: "doc-empty",
      update: toArrayBuffer(emptyUpdate),
    });

    const rows = await t.run(async (ctx) => ctx.db.query("update").collect());
    expect(rows).toHaveLength(0);
  });

  it("isolates updates by docId", async () => {
    const t = convexTest(schema, modules);

    const docA = new Y.Doc();
    docA.getText("content").insert(0, "alpha");
    await t.mutation(api.lib.push, {
      docId: "doc-a",
      update: toArrayBuffer(Y.encodeStateAsUpdate(docA)),
    });

    const pulledB = await t.query(api.lib.pull, { docId: "doc-b" });
    const replicaB = new Y.Doc();
    Y.applyUpdate(replicaB, new Uint8Array(pulledB));

    expect(replicaB.getText("content").toString()).toBe("");
  });

  it("initializes a client with diff updates and server state vector", async () => {
    const t = convexTest(schema, modules);

    const serverSeed = new Y.Doc();
    serverSeed.getText("content").insert(0, "from server");
    await t.mutation(api.lib.push, {
      docId: "doc-init",
      update: toArrayBuffer(Y.encodeStateAsUpdate(serverSeed)),
    });

    const freshClient = new Y.Doc();
    const { update, serverStateVector } = await t.action(api.lib.init, {
      docId: "doc-init",
      stateVector: toArrayBuffer(Y.encodeStateVector(freshClient)),
    });

    Y.applyUpdate(freshClient, new Uint8Array(update));
    expect(freshClient.getText("content").toString()).toBe("from server");
    expect(new Uint8Array(serverStateVector).byteLength).toBeGreaterThan(0);
  });
});
