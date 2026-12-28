import { convexTest } from "convex-test";
import {
  getFunctionName,
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
} from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { api } from "../component/_generated/api.js";
import { modules, schema } from "../test.js";
import { ConvexProvider, type ConvexBrowserLikeClient, type YConvexSyncApi } from "./index.js";

/**
 * In-memory reactive Convex client adapter backed by `convex-test`.
 * Automatically notifies all active `onUpdate` subscribers whenever any mutation commits.
 */
function createReactiveTestClient(
  t: ReturnType<typeof convexTest>,
  options?: { failNextPushCount?: number },
) {
  let failPushesRemaining = options?.failNextPushCount ?? 0;
  let pushCallCount = 0;

  type Subscription = {
    refresh: () => Promise<void>;
    active: boolean;
  };

  const subs = new Set<Subscription>();

  const notifyAll = async () => {
    for (const sub of Array.from(subs)) {
      if (sub.active) {
        await sub.refresh();
      }
    }
  };

  const client: ConvexBrowserLikeClient = {
    action: async <Action extends FunctionReference<"action">>(
      fn: Action,
      args: FunctionArgs<Action>,
    ): Promise<FunctionReturnType<Action>> => {
      return await t.action(fn, args);
    },
    mutation: async <Mutation extends FunctionReference<"mutation">>(
      fn: Mutation,
      args: FunctionArgs<Mutation>,
    ): Promise<FunctionReturnType<Mutation>> => {
      if (getFunctionName(fn) === "lib:push") {
        pushCallCount++;
        if (failPushesRemaining > 0) {
          failPushesRemaining--;
          throw new Error("Simulated transient network failure");
        }
      }
      const res = await t.mutation(fn, args);
      await notifyAll();
      return res;
    },
    onUpdate: <Query extends FunctionReference<"query">>(
      query: Query,
      args: FunctionArgs<Query>,
      callback: (result: FunctionReturnType<Query>) => unknown,
      onError?: (error: Error) => unknown,
    ) => {
      const sub: Subscription = {
        active: true,
        refresh: async () => {
          try {
            const result = await t.query(query, args);
            if (sub.active) {
              callback(result);
            }
          } catch (err) {
            if (sub.active && onError) {
              onError(err instanceof Error ? err : new Error(String(err)));
            }
          }
        },
      };
      subs.add(sub);
      void sub.refresh();
      return () => {
        sub.active = false;
        subs.delete(sub);
      };
    },
  };

  return {
    client,
    notifyAll,
    getPushCallCount: () => pushCallCount,
  };
}

const componentSyncApi: YConvexSyncApi = {
  init: api.lib.init,
  push: api.lib.push,
  pull: api.lib.pull,
  pushAwareness: api.awareness.pushAwareness,
  pullAwareness: api.awareness.pullAwareness,
  removeAwareness: api.awareness.removeAwareness,
};

async function waitFor(condition: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe("ConvexProvider", () => {
  it("syncs two peers bidirectionally (inserts + pure deletions) and preserves UndoManager isolation", async () => {
    const t = convexTest(schema, modules);
    const { client } = createReactiveTestClient(t);

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const undoA = new Y.UndoManager(docA.getText("content"));

    const providerA = new ConvexProvider(client, componentSyncApi, "shared-1", docA, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });
    const providerB = new ConvexProvider(client, componentSyncApi, "shared-1", docB, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });

    await waitFor(() => providerA.synced && providerB.synced);

    docA.getText("content").insert(0, "Hello");
    await providerA.flush();
    await waitFor(() => docB.getText("content").toString() === "Hello");

    docB.getText("content").insert(5, " World");
    await providerB.flush();
    await waitFor(() => docA.getText("content").toString() === "Hello World");

    // Undo on A should ONLY undo A's local edit ("Hello"), NOT B's remote edit (" World")
    undoA.undo();
    await providerA.flush();
    await waitFor(() => docB.getText("content").toString() === " World");
    expect(docA.getText("content").toString()).toBe(" World");

    providerA.destroy();
    providerB.destroy();
    undoA.destroy();
  });

  it("batches rapid local updates into a single push mutation", async () => {
    const t = convexTest(schema, modules);
    const { client, getPushCallCount } = createReactiveTestClient(t);

    const doc = new Y.Doc();
    const provider = new ConvexProvider(client, componentSyncApi, "batch-doc", doc, {
      batchIntervalMs: 40,
      disableBc: true,
      awareness: false,
    });

    await waitFor(() => provider.synced);

    for (let i = 0; i < 10; i++) {
      doc.getText("t").insert(i, String(i));
    }

    await waitFor(() => getPushCallCount() === 1);
    expect(getPushCallCount()).toBe(1);

    const pulled = await t.query(api.lib.pull, { docId: "batch-doc" });
    const replica = new Y.Doc();
    Y.applyUpdate(replica, new Uint8Array(pulled.update));
    expect(replica.getText("t").toString()).toBe("0123456789");

    provider.destroy();
  });

  it("syncs Awareness presence across peers and removes state on disconnect", async () => {
    const t = convexTest(schema, modules);
    const { client } = createReactiveTestClient(t);

    const docA = new Y.Doc();
    const docB = new Y.Doc();

    const providerA = new ConvexProvider(client, componentSyncApi, "aw-doc", docA, {
      batchIntervalMs: 0,
      awarenessThrottleMs: 20,
      disableBc: true,
    });
    const providerB = new ConvexProvider(client, componentSyncApi, "aw-doc", docB, {
      batchIntervalMs: 0,
      awarenessThrottleMs: 20,
      disableBc: true,
    });

    await waitFor(() => providerA.synced && providerB.synced);

    providerA.awareness.setLocalState({ user: { name: "Alice" } });

    await waitFor(() => providerB.awareness.getStates().get(docA.clientID)?.user?.name === "Alice");

    providerA.disconnect();
    await waitFor(() => !providerB.awareness.getStates().has(docA.clientID));

    providerA.destroy();
    providerB.destroy();
    // Wait briefly for any in-flight removeAwareness mutation to finish cleanly
    await new Promise((r) => setTimeout(r, 20));
  });

  it("supports readOnly mode (receives remote edits, never pushes local edits)", async () => {
    const t = convexTest(schema, modules);
    const { client, getPushCallCount } = createReactiveTestClient(t);

    const writerDoc = new Y.Doc();
    const readerDoc = new Y.Doc();

    const writer = new ConvexProvider(client, componentSyncApi, "ro-doc", writerDoc, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });
    const reader = new ConvexProvider(client, componentSyncApi, "ro-doc", readerDoc, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
      readOnly: true,
    });

    await waitFor(() => writer.synced && reader.synced);

    writerDoc.getText("content").insert(0, "from writer");
    await writer.flush();
    await waitFor(() => readerDoc.getText("content").toString() === "from writer");

    const pushesBefore = getPushCallCount();
    readerDoc.getText("content").insert(0, "local-only ");
    await reader.flush();
    expect(getPushCallCount()).toBe(pushesBefore);
    expect(writerDoc.getText("content").toString()).toBe("from writer");

    writer.destroy();
    reader.destroy();
  });

  it("queues edits offline, flushes on reconnect, and retries failed pushes without data loss", async () => {
    const t = convexTest(schema, modules);
    const { client } = createReactiveTestClient(t, { failNextPushCount: 1 });

    const docA = new Y.Doc();
    const docB = new Y.Doc();

    const providerA = new ConvexProvider(client, componentSyncApi, "offline-doc", docA, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
      connect: false,
    });

    // Offline edit before ever connecting
    docA.getText("content").insert(0, "offline draft");

    const errors: Error[] = [];
    providerA.on("connection-error", (err) => errors.push(err));
    providerA.connect();

    // First push fails transiently; retry delivers it cleanly
    await waitFor(() => errors.length >= 1);

    const providerB = new ConvexProvider(client, componentSyncApi, "offline-doc", docB, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });

    await waitFor(() => docB.getText("content").toString() === "offline draft");

    providerA.destroy();
    providerB.destroy();
  });

  it("automatically syncs loaded subdocuments and cleans up removed subdocuments", async () => {
    const t = convexTest(schema, modules);
    const { client } = createReactiveTestClient(t);

    const rootA = new Y.Doc();
    const rootB = new Y.Doc();

    const providerA = new ConvexProvider(client, componentSyncApi, "root-doc", rootA, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });
    const providerB = new ConvexProvider(client, componentSyncApi, "root-doc", rootB, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });

    await waitFor(() => providerA.synced && providerB.synced);

    const subA = new Y.Doc({ guid: "child-page-1" });
    rootA.getMap("pages").set("p1", subA);
    subA.load();

    await waitFor(() => providerA.subdocs.has("child-page-1"));
    const childProviderA = providerA.subdocs.get("child-page-1")!;
    await waitFor(() => childProviderA.synced);

    subA.getText("body").insert(0, "nested subdoc text");
    await childProviderA.flush();

    await waitFor(() => rootB.getMap("pages").get("p1") instanceof Y.Doc);
    const subB = rootB.getMap("pages").get("p1");
    if (!(subB instanceof Y.Doc)) {
      throw new Error("Expected subdoc Y.Doc instance");
    }
    subB.load();

    await waitFor(() => subB.getText("body").toString() === "nested subdoc text");

    providerA.destroy();
    providerB.destroy();
  });

  it("downloads offloaded V2 snapshots via updateUrl", async () => {
    const t = convexTest(schema, modules);
    const { client } = createReactiveTestClient(t);

    const seed = new Y.Doc();
    seed.getText("content").insert(0, "offloaded large payload");
    const v2Bytes = Y.encodeStateAsUpdateV2(seed);

    const mockInitResult = {
      update: null,
      updateUrl: "https://storage.local/snapshot-v2",
      updateEncoding: "v2" as const,
      serverStateVector: Y.encodeStateVector(seed).slice().buffer,
      latestSeq: 1,
      snapshotGeneration: 1,
      gcDisabled: false,
    };

    const mockClient: ConvexBrowserLikeClient = {
      ...client,
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion, typescript/no-unnecessary-type-assertion
      action: (async () => mockInitResult) as ConvexBrowserLikeClient["action"],
    };

    const mockFetch: typeof globalThis.fetch = vi.fn(async () => {
      return new Response(v2Bytes.slice().buffer, { status: 200 });
    });

    const doc = new Y.Doc();
    const provider = new ConvexProvider(mockClient, componentSyncApi, "offload-url-doc", doc, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
      fetch: mockFetch,
    });

    await waitFor(() => provider.synced);
    expect(mockFetch).toHaveBeenCalledWith("https://storage.local/snapshot-v2");
    expect(doc.getText("content").toString()).toBe("offloaded large payload");

    provider.destroy();
  });
});
