import { convexTest } from "convex-test";
import {
  getFunctionName,
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
} from "convex/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Awareness, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";

import { api } from "../component/_generated/api.js";
import { modules, schema } from "../test.js";
import {
  ConvexProvider,
  type ConvexBrowserLikeClient,
  type ConvexReactLikeClient,
  type ConvexWatch,
  type YConvexSyncApi,
} from "./index.js";

const componentSyncApi: YConvexSyncApi = {
  init: api.lib.init,
  push: api.lib.push,
  pull: api.lib.pull,
  pushAwareness: api.awareness.pushAwareness,
  pullAwareness: api.awareness.pullAwareness,
  removeAwareness: api.awareness.removeAwareness,
};

interface TestClientControls {
  client: ConvexBrowserLikeClient;
  notifyAll: () => Promise<void>;
  drain: () => Promise<void>;
  counts: {
    init: number;
    push: number;
    pushAwareness: number;
    removeAwareness: number;
  };
  setFailPushCount: (n: number) => void;
  setFailInitCount: (n: number) => void;
  setFailPullError: (err: Error | null) => void;
  setPauseNotify: (paused: boolean) => void;
  setMaxInFlightAwarenessTracker: () => { getMaxConcurrent: () => number };
}

function createReactiveBrowserClient(t: ReturnType<typeof convexTest>): TestClientControls {
  let failPushes = 0;
  let failInits = 0;
  let pullError: Error | null = null;
  let pauseNotify = false;
  let activeAwarenessCalls = 0;
  let maxConcurrentAwareness = 0;

  const counts = {
    init: 0,
    push: 0,
    pushAwareness: 0,
    removeAwareness: 0,
  };

  type Sub = {
    active: boolean;
    refresh: () => Promise<void>;
  };
  const subs = new Set<Sub>();
  const inFlight = new Set<Promise<unknown>>();

  const track = <T>(p: Promise<T>): Promise<T> => {
    inFlight.add(p);
    void p.finally(() => inFlight.delete(p));
    return p;
  };

  const drain = async () => {
    while (inFlight.size > 0) {
      await Promise.allSettled(Array.from(inFlight));
    }
  };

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
      if (getFunctionName(fn) === "lib:init") {
        counts.init++;
        if (failInits > 0) {
          failInits--;
          throw new Error("Simulated init failure");
        }
      }
      return await track(t.action(fn, args));
    },
    mutation: async <Mutation extends FunctionReference<"mutation">>(
      fn: Mutation,
      args: FunctionArgs<Mutation>,
    ): Promise<FunctionReturnType<Mutation>> => {
      const name = getFunctionName(fn);
      if (name === "lib:push") {
        counts.push++;
        if (failPushes > 0) {
          failPushes--;
          throw new Error("Simulated push failure");
        }
      }
      if (name === "awareness:pushAwareness" || name === "awareness:removeAwareness") {
        if (name === "awareness:pushAwareness") counts.pushAwareness++;
        if (name === "awareness:removeAwareness") counts.removeAwareness++;
        activeAwarenessCalls++;
        maxConcurrentAwareness = Math.max(maxConcurrentAwareness, activeAwarenessCalls);
        try {
          await new Promise((r) => setTimeout(r, 15));
          const res = await track(t.mutation(fn, args));
          if (!pauseNotify) await notifyAll();
          return res;
        } finally {
          activeAwarenessCalls--;
        }
      }

      const res = await track(t.mutation(fn, args));
      if (!pauseNotify) {
        await notifyAll();
      }
      return res;
    },
    onUpdate: <Query extends FunctionReference<"query">>(
      query: Query,
      args: FunctionArgs<Query>,
      callback: (result: FunctionReturnType<Query>) => unknown,
      onError?: (error: Error) => unknown,
    ) => {
      const sub: Sub = {
        active: true,
        refresh: async () => {
          if (pullError && getFunctionName(query) === "lib:pull") {
            if (sub.active && onError) onError(pullError);
            return;
          }
          try {
            const result = await track(t.query(query, args));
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
    drain,
    counts,
    setFailPushCount: (n) => {
      failPushes = n;
    },
    setFailInitCount: (n) => {
      failInits = n;
    },
    setFailPullError: (err) => {
      pullError = err;
    },
    setPauseNotify: (paused) => {
      pauseNotify = paused;
    },
    setMaxInFlightAwarenessTracker: () => ({
      getMaxConcurrent: () => maxConcurrentAwareness,
    }),
  };
}

function createFakeBroadcastChannelClass() {
  const channelsByName = new Map<string, Set<FakeBroadcastChannel>>();

  class FakeBroadcastChannel {
    public readonly name: string;
    public onmessage: ((this: BroadcastChannel, ev: MessageEvent) => unknown) | null = null;
    public onmessageerror: ((this: BroadcastChannel, ev: MessageEvent) => unknown) | null = null;
    private readonly listeners = new Set<(event: { data: unknown }) => void>();
    private closed = false;

    constructor(name: string) {
      this.name = name;
      let group = channelsByName.get(name);
      if (!group) {
        group = new Set();
        channelsByName.set(name, group);
      }
      group.add(this);
    }

    addEventListener(type: string, listener: (event: { data: unknown }) => void) {
      if (type === "message") {
        this.listeners.add(listener);
      }
    }

    removeEventListener(type: string, listener: (event: { data: unknown }) => void) {
      if (type === "message") {
        this.listeners.delete(listener);
      }
    }

    dispatchEvent(): boolean {
      return true;
    }

    postMessage(data: unknown) {
      if (this.closed) throw new Error("Channel is closed");
      const group = channelsByName.get(this.name);
      if (!group) return;
      for (const peer of Array.from(group)) {
        if (peer === this || peer.closed) continue;
        const cloned = structuredClone(data);
        queueMicrotask(() => {
          if (peer.closed) return;
          for (const listener of Array.from(peer.listeners)) {
            listener({ data: cloned });
          }
        });
      }
    }

    close() {
      this.closed = true;
      channelsByName.get(this.name)?.delete(this);
      this.listeners.clear();
    }
  }

  return FakeBroadcastChannel;
}

async function waitFor(condition: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

const originalBroadcastChannel = globalThis.BroadcastChannel;

afterEach(() => {
  vi.useRealTimers();
  globalThis.BroadcastChannel = originalBroadcastChannel;
});

describe("ConvexProvider core sync & CRDT invariants", () => {
  it("syncs two peers bidirectionally (inserts + pure deletions) and preserves UndoManager isolation", async () => {
    const t = convexTest(schema, modules);
    const { client, drain } = createReactiveBrowserClient(t);

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const undoA = new Y.UndoManager(docA.getText("content"));

    const providerA = new ConvexProvider(client, componentSyncApi, "bidir-1", docA, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });
    const providerB = new ConvexProvider(client, componentSyncApi, "bidir-1", docB, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });

    await Promise.all([providerA.whenSynced, providerB.whenSynced]);

    docA.getText("content").insert(0, "Hello");
    await providerA.flush();
    await waitFor(() => docB.getText("content").toString() === "Hello");

    docB.getText("content").insert(5, " Convex");
    await providerB.flush();
    await waitFor(() => docA.getText("content").toString() === "Hello Convex");

    // Undo on A reverts ONLY A's edit ("Hello") via a pure DeleteSet update
    undoA.undo();
    await providerA.flush();
    await waitFor(() => docB.getText("content").toString() === " Convex");
    expect(docA.getText("content").toString()).toBe(" Convex");

    providerA.destroy();
    providerB.destroy();
    undoA.destroy();
    await drain();
  });

  it("does NOT spuriously push DeleteSets when connecting or resyncing a document that contains deletions", async () => {
    const t = convexTest(schema, modules);
    const { client, counts, drain } = createReactiveBrowserClient(t);

    // Seed a document with insertions and deletions
    const writerDoc = new Y.Doc();
    const writer = new ConvexProvider(client, componentSyncApi, "del-no-echo", writerDoc, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });
    await writer.whenSynced;

    writerDoc.getText("content").insert(0, "hello world");
    writerDoc.getText("content").delete(5, 6);
    await writer.flush();

    const pushesAfterWrite = counts.push;
    const seqAfterWrite = (await t.query(api.lib.getDocMeta, { docId: "del-no-echo" }))!.seq;

    // Fresh writable client connects and resyncs WITHOUT editing -> MUST perform 0 pushes
    const readerDoc = new Y.Doc();
    const peer = new ConvexProvider(client, componentSyncApi, "del-no-echo", readerDoc, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });
    await peer.whenSynced;
    expect(readerDoc.getText("content").toString()).toBe("hello");
    expect(counts.push).toBe(pushesAfterWrite);

    // Calling resync() or disconnect()+connect() MUST also perform 0 pushes
    await peer.resync();
    peer.disconnect();
    peer.connect();
    await peer.whenSynced;
    expect(counts.push).toBe(pushesAfterWrite);
    expect((await t.query(api.lib.getDocMeta, { docId: "del-no-echo" }))!.seq).toBe(seqAfterWrite);

    writer.destroy();
    peer.destroy();
    await drain();
  });

  it("never skips remote updates when local push completes ahead of in-flight pull notifications", async () => {
    const t = convexTest(schema, modules);
    const { client, notifyAll, drain, setPauseNotify } = createReactiveBrowserClient(t);

    const docA = new Y.Doc();
    const docB = new Y.Doc();

    // Small cursorAdvanceBatchSize = 3 to exercise cursor advancement immediately
    const providerA = new ConvexProvider(client, componentSyncApi, "no-skip", docA, {
      batchIntervalMs: 0,
      cursorAdvanceBatchSize: 3,
      disableBc: true,
      awareness: false,
    });
    const providerB = new ConvexProvider(client, componentSyncApi, "no-skip", docB, {
      batchIntervalMs: 0,
      cursorAdvanceBatchSize: 3,
      disableBc: true,
      awareness: false,
    });
    await Promise.all([providerA.whenSynced, providerB.whenSynced]);

    // Pause query notifications while B pushes 5 updates (seq 1..5),
    // then A pushes 1 local update (seq 6). A must NOT advance appliedSeq to 6 before pulling 1..5!
    setPauseNotify(true);
    for (let i = 0; i < 5; i++) {
      docB.getText("content").insert(i, String(i));
      await providerB.flush();
    }

    docA.getText("content").insert(0, "A");
    await providerA.flush();

    // Now deliver pull updates to both clients
    setPauseNotify(false);
    await notifyAll();
    await waitFor(() => docA.getText("content").toString().includes("01234"));
    await waitFor(() => docB.getText("content").toString().includes("A"));
    expect(docA.getText("content").toString()).toBe(docB.getText("content").toString());

    providerA.destroy();
    providerB.destroy();
    await drain();
  });

  it("batches rapid local updates and syncs pre-seeded + offline edits (inserts and pure deletions)", async () => {
    const t = convexTest(schema, modules);
    const { client, counts, drain } = createReactiveBrowserClient(t);

    // Pre-seeded Y.Doc edited BEFORE ConvexProvider construction
    const docA = new Y.Doc();
    docA.getText("content").insert(0, "seed");

    const providerA = new ConvexProvider(client, componentSyncApi, "batch-offline", docA, {
      batchIntervalMs: 35,
      disableBc: true,
      awareness: false,
    });
    await providerA.whenSynced;
    expect(counts.push).toBe(1);

    // Rapid burst coalesces into a single push
    const pushesBeforeBurst = counts.push;
    for (let i = 0; i < 8; i++) {
      docA.getText("content").insert(docA.getText("content").length, String(i));
    }
    await waitFor(() => counts.push === pushesBeforeBurst + 1);
    expect(counts.push).toBe(pushesBeforeBurst + 1);

    // Disconnect -> make offline pure deletion + insert -> reconnect
    providerA.disconnect();
    docA.getText("content").delete(0, 4); // pure deletion of "seed"
    // Calling flush() while disconnected MUST NOT send network mutations
    await providerA.flush();
    expect(counts.push).toBe(pushesBeforeBurst + 1);

    providerA.connect();
    await providerA.whenSynced;

    const docB = new Y.Doc();
    const providerB = new ConvexProvider(client, componentSyncApi, "batch-offline", docB, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });
    await providerB.whenSynced;
    expect(docB.getText("content").toString()).toBe("01234567");

    providerA.destroy();
    providerB.destroy();
    await drain();
  });

  it("resyncs cleanly across server compaction and across document delete-and-recreate", async () => {
    const t = convexTest(schema, modules);
    const { client, notifyAll, drain } = createReactiveBrowserClient(t);

    // Use a custom syncApi with compactionThreshold: 3
    const compactApi: YConvexSyncApi = {
      ...componentSyncApi,
      push: api.lib.push,
    };

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const providerA = new ConvexProvider(client, compactApi, "compact-live", docA, {
      batchIntervalMs: 0,
      cursorAdvanceBatchSize: 10,
      disableBc: true,
      awareness: false,
    });
    const providerB = new ConvexProvider(client, compactApi, "compact-live", docB, {
      batchIntervalMs: 0,
      cursorAdvanceBatchSize: 10,
      disableBc: true,
      awareness: false,
    });
    await Promise.all([providerA.whenSynced, providerB.whenSynced]);

    // Push 3 updates directly with compactionThreshold: 3 to force compaction
    const seed = new Y.Doc();
    for (let i = 0; i < 3; i++) {
      const before = Y.encodeStateVector(seed);
      seed.getText("content").insert(i, String(i));
      await t.mutation(api.lib.push, {
        docId: "compact-live",
        update: Y.encodeStateAsUpdate(seed, before).slice().buffer,
        compactionThreshold: 3,
      });
    }
    // Wait for scheduled compactDocument (runAfter 0) to commit snapshotGeneration: 1
    await new Promise((r) => setTimeout(r, 20));
    await t.finishInProgressScheduledFunctions();
    await notifyAll();

    // Both providers detect needsResync and converge to "012"
    await waitFor(() => docA.getText("content").toString() === "012");
    await waitFor(() => docB.getText("content").toString() === "012");

    // Delete and recreate document with fresh seq: 1 while peer A is subscribed at afterSeq: 3
    await t.mutation(api.lib.deleteDoc, { docId: "compact-live" });
    const freshServer = new Y.Doc();
    freshServer.getText("fresh").insert(0, "reborn");
    await t.mutation(api.lib.push, {
      docId: "compact-live",
      update: Y.encodeStateAsUpdate(freshServer).slice().buffer,
    });
    await notifyAll();

    await waitFor(() => docA.getText("fresh").toString() === "reborn");

    providerA.destroy();
    providerB.destroy();
    await drain();
    await t.finishInProgressScheduledFunctions();
  });

  it("handles watchQuery cached synchronous results without re-entrant subscription leaks", async () => {
    const t = convexTest(schema, modules);

    // Seed 1 update and compact so afterSeq: 0 immediately returns needsResync: true
    const seed = new Y.Doc();
    seed.getText("c").insert(0, "cached-resync");
    await t.mutation(api.lib.push, {
      docId: "watch-reentrant",
      update: Y.encodeStateAsUpdate(seed).slice().buffer,
      compactionThreshold: 1,
    });
    await new Promise((r) => setTimeout(r, 20));
    await t.finishInProgressScheduledFunctions();

    let activeWatchCount = 0;
    let firstPull = true;

    const reactLikeClient: ConvexReactLikeClient = {
      action: async (fn, args) => t.action(fn, args),
      mutation: async (fn, args) => t.mutation(fn, args),
      watchQuery: <Query extends FunctionReference<"query">>(
        _query: Query,
        args: FunctionArgs<Query>,
      ): ConvexWatch<FunctionReturnType<Query>> => {
        const listeners = new Set<() => void>();
        // Simulate ConvexReactClient returning a cached needsResync result on first watch
        const cachedResult = firstPull
          ? ({
              update: new Uint8Array([0, 0]).buffer,
              latestSeq: 1,
              snapshotGeneration: 1,
              needsResync: true,
            } as unknown as FunctionReturnType<Query>)
          : ({
              update: new Uint8Array([0, 0]).buffer,
              latestSeq: (args as { afterSeq?: number }).afterSeq ?? 1,
              snapshotGeneration: 1,
              needsResync: false,
            } as unknown as FunctionReturnType<Query>);
        firstPull = false;

        return {
          onUpdate: (cb) => {
            activeWatchCount++;
            listeners.add(cb);
            return () => {
              if (listeners.delete(cb)) {
                activeWatchCount--;
              }
            };
          },
          localQueryResult: () => cachedResult,
        };
      },
    };

    const doc = new Y.Doc();
    const provider = new ConvexProvider(reactLikeClient, componentSyncApi, "watch-reentrant", doc, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });

    await waitFor(() => doc.getText("c").toString() === "cached-resync" && provider.synced);
    // Allow microtasks from cached resync to settle
    await new Promise((r) => setTimeout(r, 30));
    expect(activeWatchCount).toBe(1);

    provider.destroy();
    expect(activeWatchCount).toBe(0);
    await t.finishInProgressScheduledFunctions();
  });
});

describe("ConvexProvider retries, error recovery, readOnly, and lifecycle", () => {
  it("retries failed init and failed pushes without infinite recursion, reflecting sync state honestly", async () => {
    const t = convexTest(schema, modules);
    const { client, counts, drain, setFailInitCount, setFailPushCount } =
      createReactiveBrowserClient(t);

    setFailInitCount(1);
    const doc = new Y.Doc();
    const errors: Error[] = [];
    const syncHistory: boolean[] = [];

    const provider = new ConvexProvider(client, componentSyncApi, "retry-doc", doc, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
      maxRetryDelayMs: 1_000,
    });
    provider.on("connection-error", (err) => errors.push(err));
    provider.on("sync", (s) => syncHistory.push(s));

    // Init fails once then retries after 500ms and succeeds
    await waitFor(() => provider.synced, 2500);
    expect(errors.length).toBe(1);
    expect(counts.init).toBe(2);

    // Fail the next push and call flush() concurrently: must NOT tight-loop bypass backoff
    setFailPushCount(1);
    const pushesBefore = counts.push;
    doc.getText("content").insert(0, "important");

    await Promise.all([provider.flush(), provider.flush()]);
    expect(counts.push).toBe(pushesBefore + 1);
    expect(provider.synced).toBe(false);
    expect(errors.length).toBe(2);

    // Backoff retry succeeds -> synced recovers back to true and data is persisted
    await waitFor(() => provider.synced, 2500);
    const state = await t.action(api.lib.getDocState, { docId: "retry-doc" });
    const replica = new Y.Doc();
    Y.applyUpdate(replica, new Uint8Array(state.state));
    expect(replica.getText("content").toString()).toBe("important");

    provider.destroy();
    await drain();
  });

  it("handles pull query errors and recovers synced state when pull resumes", async () => {
    const t = convexTest(schema, modules);
    const { client, notifyAll, drain, setFailPullError } = createReactiveBrowserClient(t);

    const doc = new Y.Doc();
    const errors: Error[] = [];
    const provider = new ConvexProvider(client, componentSyncApi, "pull-err", doc, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
    });
    provider.on("connection-error", (e) => errors.push(e));
    await provider.whenSynced;

    setFailPullError(new Error("Read denied temporarily"));
    await notifyAll();
    expect(provider.synced).toBe(false);
    expect(errors[errors.length - 1]?.message).toBe("Read denied temporarily");

    setFailPullError(null);
    await notifyAll();
    expect(provider.synced).toBe(true);

    provider.destroy();
    await drain();
  });

  it("downloads offloaded V2 snapshots via updateUrl and retries on HTTP error", async () => {
    const t = convexTest(schema, modules);
    const { client, drain } = createReactiveBrowserClient(t);

    const seed = new Y.Doc();
    seed.getText("content").insert(0, "offloaded snapshot");
    const v2Bytes = Y.encodeStateAsUpdateV2(seed);

    const initAction: ConvexBrowserLikeClient["action"] = async <
      Action extends FunctionReference<"action">,
    >() => {
      const payload = {
        update: null,
        updateUrl: "https://storage.example/v2-snap",
        updateEncoding: "v2" as const,
        serverStateVector: Y.encodeStateVector(seed).slice().buffer,
        latestSeq: 1,
        snapshotGeneration: 1,
      };
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion, typescript/no-unnecessary-type-assertion
      return payload as unknown as FunctionReturnType<Action>;
    };

    const mockClient: ConvexBrowserLikeClient = {
      ...client,
      action: initAction,
    };

    let fetchAttempts = 0;
    const mockFetch: typeof globalThis.fetch = vi.fn(async () => {
      fetchAttempts++;
      if (fetchAttempts === 1) {
        return new Response("gone", { status: 503 });
      }
      return new Response(v2Bytes.slice().buffer, { status: 200 });
    });

    const doc = new Y.Doc();
    const provider = new ConvexProvider(mockClient, componentSyncApi, "offload-doc", doc, {
      batchIntervalMs: 0,
      disableBc: true,
      awareness: false,
      fetch: mockFetch,
    });

    await waitFor(() => provider.synced, 2500);
    expect(fetchAttempts).toBe(2);
    expect(doc.getText("content").toString()).toBe("offloaded snapshot");

    provider.destroy();
    await drain();
  });

  it("enforces readOnly mode (never pushes edits, never calls awareness write/remove) and resync() reconnects cleanly from disconnected state", async () => {
    const t = convexTest(schema, modules);
    const { client, counts, drain } = createReactiveBrowserClient(t);

    const writerDoc = new Y.Doc();
    const readerDoc = new Y.Doc();

    const writer = new ConvexProvider(client, componentSyncApi, "ro-test", writerDoc, {
      batchIntervalMs: 0,
      disableBc: true,
    });
    const reader = new ConvexProvider(client, componentSyncApi, "ro-test", readerDoc, {
      connect: false,
      batchIntervalMs: 0,
      disableBc: true,
      readOnly: true,
    });

    await writer.whenSynced;
    writer.awareness.setLocalState({ name: "Writer" });

    // Calling resync() from disconnected state MUST set up awareness too!
    await reader.resync();
    await waitFor(() => reader.awareness.getStates().get(writerDoc.clientID)?.name === "Writer");

    writerDoc.getText("content").insert(0, "official");
    await writer.flush();
    await waitFor(() => readerDoc.getText("content").toString() === "official");

    const pushesBefore = counts.push;
    const awPushBefore = counts.pushAwareness;
    const awRemoveBefore = counts.removeAwareness;

    // Local edits and local awareness updates on readOnly client never hit server
    readerDoc.getText("content").insert(0, "local-");
    reader.awareness.setLocalState({ name: "Reader" });
    await reader.flush();
    reader.disconnect();

    expect(counts.push).toBe(pushesBefore);
    expect(counts.pushAwareness).toBe(awPushBefore);
    expect(counts.removeAwareness).toBe(awRemoveBefore);

    // Destroying Y.Doc destroys provider cleanly
    writerDoc.destroy();
    expect(writer.status).toBe("disconnected");

    reader.destroy();
    await drain();
    await t.mutation(api.lib.deleteDoc, { docId: "ro-test" });
    await t.finishInProgressScheduledFunctions();
  });

  it("handles browser offline, online, pagehide, and bfcache pageshow events", async () => {
    const t = convexTest(schema, modules);
    const { client, counts, drain } = createReactiveBrowserClient(t);

    const listeners = new Map<string, Set<EventListener>>();
    const origAdd = globalThis.addEventListener;
    const origRemove = globalThis.removeEventListener;

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    globalThis.addEventListener = ((type: string, fn: EventListener) => {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    }) as typeof globalThis.addEventListener;

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    globalThis.removeEventListener = ((type: string, fn: EventListener) => {
      listeners.get(type)?.delete(fn);
    }) as typeof globalThis.removeEventListener;

    const fire = (type: string, event: Event) => {
      for (const fn of Array.from(listeners.get(type) ?? [])) {
        fn(event);
      }
    };

    try {
      const doc = new Y.Doc();
      const provider = new ConvexProvider(client, componentSyncApi, "browser-events", doc, {
        batchIntervalMs: 500,
        awarenessThrottleMs: 20,
        disableBc: true,
      });
      await provider.whenSynced;
      provider.awareness.setLocalState({ name: "Tab" });
      await waitFor(() => counts.pushAwareness >= 1);

      // offline flips status to disconnected and synced to false
      fire("offline", new Event("offline"));
      expect(provider.status).toBe("disconnected");
      expect(provider.synced).toBe(false);

      // online triggers resync and restores synced state
      const initsBeforeOnline = counts.init;
      fire("online", new Event("online"));
      await waitFor(() => provider.synced && counts.init > initsBeforeOnline);

      // pagehide flushes pending edits and removes awareness
      const pushesBeforeHide = counts.push;
      const removesBeforeHide = counts.removeAwareness;
      doc.getText("content").insert(0, "flush-on-hide");
      fire("pagehide", new Event("pagehide"));
      await waitFor(
        () => counts.push > pushesBeforeHide && counts.removeAwareness > removesBeforeHide,
      );

      // bfcache pageshow (persisted: true) triggers resync
      const initsBeforeShow = counts.init;
      const persistedEvent = Object.assign(new Event("pageshow"), { persisted: true });
      fire("pageshow", persistedEvent);
      await waitFor(() => counts.init > initsBeforeShow && provider.synced);

      provider.destroy();
      expect(listeners.get("online")?.size ?? 0).toBe(0);
      expect(listeners.get("offline")?.size ?? 0).toBe(0);
      expect(listeners.get("pagehide")?.size ?? 0).toBe(0);
      expect(listeners.get("pageshow")?.size ?? 0).toBe(0);

      await drain();
      await t.mutation(api.lib.deleteDoc, { docId: "browser-events" });
    } finally {
      globalThis.addEventListener = origAdd;
      globalThis.removeEventListener = origRemove;
    }
  });
});

describe("ConvexProvider Awareness & BroadcastChannel", () => {
  it("skips initial clock=0 push, serializes awareness bursts, and accepts fresh Awareness reconnects on the same clientID", async () => {
    const t = convexTest(schema, modules);
    const { client, counts, drain, setMaxInFlightAwarenessTracker } =
      createReactiveBrowserClient(t);
    const tracker = setMaxInFlightAwarenessTracker();

    const docA = new Y.Doc();
    const docB = new Y.Doc();

    const providerA = new ConvexProvider(client, componentSyncApi, "aw-sync", docA, {
      batchIntervalMs: 0,
      awarenessThrottleMs: 25,
      disableBc: true,
    });
    const providerB = new ConvexProvider(client, componentSyncApi, "aw-sync", docB, {
      batchIntervalMs: 0,
      awarenessThrottleMs: 25,
      disableBc: true,
    });
    await Promise.all([providerA.whenSynced, providerB.whenSynced]);

    // Untouched clock=0 state must NOT have triggered wasted pushAwareness or removeAwareness on quick destroy
    expect(counts.pushAwareness).toBe(0);

    // Rapid burst of local awareness updates must serialize (max 1 concurrent mutation)
    for (let i = 1; i <= 5; i++) {
      providerA.awareness.setLocalState({ name: "Alice", pos: i });
    }
    await waitFor(() => providerB.awareness.getStates().get(docA.clientID)?.pos === 5);
    expect(tracker.getMaxConcurrent()).toBe(1);

    // Simulate StrictMode / option toggle: destroy providerA and recreate with SAME docA (clock resets to 1!)
    // Even if peer B only sees the new row (without observing empty intermediate row), B MUST accept clock=1.
    providerA.destroy();
    const providerA2 = new ConvexProvider(client, componentSyncApi, "aw-sync", docA, {
      batchIntervalMs: 0,
      awarenessThrottleMs: 25,
      disableBc: true,
    });
    await providerA2.whenSynced;
    providerA2.awareness.setLocalState({ name: "Alice v2", pos: 1 });

    await waitFor(() => providerB.awareness.getStates().get(docA.clientID)?.name === "Alice v2");

    // setLocalState(null) removes awareness on remote peer
    providerA2.awareness.setLocalState(null);
    await waitFor(() => !providerB.awareness.getStates().has(docA.clientID));

    providerA2.destroy();
    providerB.destroy();
    await drain();
    await t.mutation(api.lib.deleteDoc, { docId: "aw-sync" });
    await t.finishInProgressScheduledFunctions();
  });

  it("awareness heartbeat bumps clock without emitting redundant change events", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    const { client, counts, drain } = createReactiveBrowserClient(t);

    const doc = new Y.Doc();
    const provider = new ConvexProvider(client, componentSyncApi, "aw-heartbeat", doc, {
      batchIntervalMs: 0,
      awarenessThrottleMs: 20,
      awarenessHeartbeatMs: 2_000,
      disableBc: true,
    });
    await vi.advanceTimersByTimeAsync(50);
    await provider.whenSynced;

    let changeCount = 0;
    provider.awareness.on("change", () => changeCount++);

    provider.awareness.setLocalState({ name: "IdleUser" });
    await vi.advanceTimersByTimeAsync(50);
    expect(changeCount).toBe(1);
    const clockBefore = provider.awareness.meta.get(doc.clientID)!.clock;
    const pushesBefore = counts.pushAwareness;

    // Advance past one heartbeat interval: clock increments & pushes, but "change" does NOT re-fire
    await vi.advanceTimersByTimeAsync(2_100);
    expect(provider.awareness.meta.get(doc.clientID)!.clock).toBeGreaterThan(clockBefore);
    expect(counts.pushAwareness).toBeGreaterThan(pushesBefore);
    expect(changeCount).toBe(1);

    provider.destroy();
    await vi.advanceTimersByTimeAsync(50);
    await drain();
    await t.mutation(api.lib.deleteDoc, { docId: "aw-heartbeat" });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });

  it("syncs same-origin tabs via BroadcastChannel, respects awareness:false and readOnly, and prevents stale Convex rows from clobbering BC", async () => {
    const FakeBC = createFakeBroadcastChannelClass();
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    globalThis.BroadcastChannel = FakeBC as unknown as typeof BroadcastChannel;

    const t = convexTest(schema, modules);
    const { client, drain, setPauseNotify } = createReactiveBrowserClient(t);

    // 1) Two tabs with BC enabled, Convex notifications paused so sync happens via BC first
    setPauseNotify(true);
    const doc1 = new Y.Doc();
    const doc2 = new Y.Doc();
    const p1 = new ConvexProvider(client, componentSyncApi, "bc-room", doc1, {
      batchIntervalMs: 0,
      awarenessThrottleMs: 20,
      disableBc: false,
    });
    const p2 = new ConvexProvider(client, componentSyncApi, "bc-room", doc2, {
      batchIntervalMs: 0,
      awarenessThrottleMs: 20,
      disableBc: false,
    });
    await Promise.all([p1.whenSynced, p2.whenSynced]);

    doc1.getText("content").insert(0, "instant bc");
    await waitFor(() => doc2.getText("content").toString() === "instant bc");

    // BC delivers clock=2 (pos: 2) while Convex only received clock=1 (pos: 1) earlier
    p1.awareness.setLocalState({ name: "Tab1", pos: 1 });
    await waitFor(() => p2.awareness.getStates().get(doc1.clientID)?.pos === 1);
    p1.awareness.setLocalState({ name: "Tab1", pos: 2 });
    await waitFor(() => p2.awareness.getStates().get(doc1.clientID)?.pos === 2);

    // Even when Convex pullAwareness delivers older clock=1 row, p2 MUST keep pos: 2!
    const staleAw = new Awareness(new Y.Doc());
    staleAw.clientID = doc1.clientID;
    staleAw.setLocalState({ name: "Tab1", pos: 1 });
    await t.mutation(api.awareness.pushAwareness, {
      docId: "bc-room",
      clientId: doc1.clientID,
      update: encodeAwarenessUpdate(staleAw, [doc1.clientID]).slice().buffer,
    });
    staleAw.destroy();
    setPauseNotify(false);
    await new Promise((r) => setTimeout(r, 40));
    expect(p2.awareness.getStates().get(doc1.clientID)?.pos).toBe(2);

    // disconnect() on p2 MUST clear BC-discovered peers too
    p2.disconnect();
    expect(p2.awareness.getStates().has(doc1.clientID)).toBe(false);

    p1.destroy();
    p2.destroy();

    // 2) awareness: false MUST disable BroadcastChannel awareness too, and readOnly MUST NOT broadcast edits
    const docNoAw1 = new Y.Doc();
    const docNoAw2 = new Y.Doc();
    const pNoAw1 = new ConvexProvider(client, componentSyncApi, "bc-isolated", docNoAw1, {
      batchIntervalMs: 0,
      awareness: false,
      readOnly: true,
      disableBc: false,
    });
    const pNoAw2 = new ConvexProvider(client, componentSyncApi, "bc-isolated", docNoAw2, {
      batchIntervalMs: 0,
      awareness: false,
      disableBc: false,
    });
    await Promise.all([pNoAw1.whenSynced, pNoAw2.whenSynced]);

    docNoAw1.getText("content").insert(0, "should-stay-local");
    pNoAw1.awareness.setLocalState({ name: "Hidden" });
    await new Promise((r) => setTimeout(r, 40));

    expect(docNoAw2.getText("content").toString()).toBe("");
    expect(pNoAw2.awareness.getStates().has(docNoAw1.clientID)).toBe(false);

    pNoAw1.destroy();
    pNoAw2.destroy();
    await drain();
    await t.mutation(api.lib.deleteDoc, { docId: "bc-room" });
    await t.mutation(api.lib.deleteDoc, { docId: "bc-isolated" });
    await t.finishInProgressScheduledFunctions();
  });

  it("diffs async y-indexeddb hydration arriving before init completes instead of pushing redundant state", async () => {
    const t = convexTest(schema, modules);
    const { client: seedClient, drain: seedDrain } = createReactiveBrowserClient(t);

    // Seed server with a 5 KiB document
    const seedDoc = new Y.Doc();
    seedDoc.getText("content").insert(0, "a".repeat(5_000));
    const cachedSnapshot = Y.encodeStateAsUpdate(seedDoc);

    const seeder = new ConvexProvider(seedClient, componentSyncApi, "idb-async", seedDoc, {
      batchIntervalMs: 0,
      disableBc: true,
    });
    await seeder.whenSynced;
    seeder.destroy();
    await seedDrain();

    // Simulate reload with delayed init so IndexedDB hydration lands while init is in flight
    const base = createReactiveBrowserClient(t);
    const delayedClient: ConvexBrowserLikeClient = {
      ...base.client,
      action: async (fn, args) => {
        if (getFunctionName(fn) === "lib:init") {
          await new Promise((r) => setTimeout(r, 40));
        }
        return await base.client.action(fn, args);
      },
    };

    // 1) Pure already-synced IndexedDB state -> 0 pushes
    const reloadDoc = new Y.Doc();
    const provider = new ConvexProvider(delayedClient, componentSyncApi, "idb-async", reloadDoc, {
      batchIntervalMs: 0,
      disableBc: true,
    });
    await new Promise((r) => setTimeout(r, 5));
    Y.applyUpdate(reloadDoc, cachedSnapshot, { name: "y-indexeddb" });

    await provider.whenSynced;
    expect(reloadDoc.getText("content").toString()).toBe("a".repeat(5_000));
    expect(base.counts.push).toBe(0);
    provider.destroy();

    // 2) IndexedDB state + an offline edit -> pushes ONLY the small diff, not the 5 KiB base
    const offlineDoc = new Y.Doc();
    let pushedBytes = 0;
    const trackingClient: ConvexBrowserLikeClient = {
      ...delayedClient,
      mutation: async (fn, args) => {
        if (getFunctionName(fn) === "lib:push") {
          pushedBytes = (args as { update: ArrayBuffer }).update.byteLength;
        }
        return await delayedClient.mutation(fn, args);
      },
    };
    const provider2 = new ConvexProvider(
      trackingClient,
      componentSyncApi,
      "idb-async",
      offlineDoc,
      {
        batchIntervalMs: 0,
        disableBc: true,
      },
    );
    await new Promise((r) => setTimeout(r, 5));
    Y.applyUpdate(offlineDoc, cachedSnapshot, { name: "y-indexeddb" });
    offlineDoc.getText("content").insert(5_000, "-offline");

    await provider2.whenSynced;
    expect(base.counts.push).toBe(1);
    expect(pushedBytes).toBeLessThan(200);
    expect(offlineDoc.getText("content").toString()).toBe(`${"a".repeat(5_000)}-offline`);

    provider2.destroy();
    await base.drain();
    await t.mutation(api.lib.deleteDoc, { docId: "idb-async" });
    await t.finishInProgressScheduledFunctions();
  });

  it("bisects oversized merged batches and stops infinite retry loops on single oversized updates", async () => {
    const t = convexTest(schema, modules);
    const base = createReactiveBrowserClient(t);
    const maxBytes = 256;
    let rejectedCalls = 0;

    const limitedClient: ConvexBrowserLikeClient = {
      ...base.client,
      mutation: async (fn, args) => {
        if (getFunctionName(fn) === "lib:push") {
          const update = (args as { update: ArrayBuffer }).update;
          if (update.byteLength > maxBytes) {
            rejectedCalls++;
            throw new Error(
              `Update size (${update.byteLength} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
            );
          }
        }
        return await base.client.mutation(fn, args);
      },
    };

    const doc = new Y.Doc();
    const errors: string[] = [];
    const provider = new ConvexProvider(limitedClient, componentSyncApi, "size-limit", doc, {
      batchIntervalMs: 500,
      maxRetryDelayMs: 1_000,
      disableBc: true,
    });
    provider.on("connection-error", (err) => errors.push(err.message));
    await provider.whenSynced;

    // 1) Two valid updates (~160B each) that together exceed 256B -> bisected and both succeed!
    doc.getText("content").insert(0, "a".repeat(140));
    doc.getText("content").insert(140, "b".repeat(140));
    await provider.flush();

    expect(errors).toEqual([]);
    expect(provider.synced).toBe(true);

    // Verify server received both bisected chunks intact
    const readerDoc = new Y.Doc();
    const reader = new ConvexProvider(limitedClient, componentSyncApi, "size-limit", readerDoc, {
      readOnly: true,
      disableBc: true,
    });
    await reader.whenSynced;
    expect(readerDoc.getText("content").toString()).toBe(`${"a".repeat(140)}${"b".repeat(140)}`);

    // 2) Single oversized update (> 256B) -> emits error once, stays synced=false, does NOT retry in a loop
    const rejectedBefore = rejectedCalls;
    doc.getText("content").insert(280, "x".repeat(400));
    await provider.flush();

    expect(errors.length).toBe(1);
    expect(errors[0]).toMatch(/exceeds maximum allowed/);
    expect(provider.synced).toBe(false);
    expect(rejectedCalls).toBe(rejectedBefore + 1);

    // Wait past the 500ms initial retry backoff to verify no infinite retry loop was scheduled
    await new Promise((r) => setTimeout(r, 650));
    expect(rejectedCalls).toBe(rejectedBefore + 1);
    expect(errors.length).toBe(1);

    reader.destroy();
    provider.destroy();
    await base.drain();
    await t.mutation(api.lib.deleteDoc, { docId: "size-limit" });
    await t.finishInProgressScheduledFunctions();
  });

  it("accepts duck-typed external Awareness instances from different y-protocols copies", async () => {
    const t = convexTest(schema, modules);
    const { client, counts, drain } = createReactiveBrowserClient(t);

    const doc = new Y.Doc();
    const realAwareness = new Awareness(doc);
    let destroyed = false;
    const foreignAwareness = {
      doc: realAwareness.doc,
      clientID: realAwareness.clientID,
      states: realAwareness.states,
      meta: realAwareness.meta,
      getStates: () => realAwareness.getStates(),
      getLocalState: () => realAwareness.getLocalState(),
      setLocalState: (s: Record<string, unknown> | null) => realAwareness.setLocalState(s),
      setLocalStateField: (f: string, v: unknown) => realAwareness.setLocalStateField(f, v),
      on: realAwareness.on.bind(realAwareness),
      off: realAwareness.off.bind(realAwareness),
      emit: realAwareness.emit.bind(realAwareness),
      destroy: () => {
        destroyed = true;
        realAwareness.destroy();
      },
    };

    const provider = new ConvexProvider(client, componentSyncApi, "foreign-aw", doc, {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      awareness: foreignAwareness as unknown as Awareness,
      awarenessThrottleMs: 20,
      disableBc: true,
    });

    // Preserves the exact external instance rather than creating a disconnected one
    expect(provider.awareness).toBe(foreignAwareness);
    await provider.whenSynced;

    provider.awareness.setLocalState({ user: { name: "ForeignPeer" } });
    await waitFor(() => counts.pushAwareness > 0);
    await new Promise((r) => setTimeout(r, 40));
    await drain();
    const rows = await t.query(api.awareness.pullAwareness, { docId: "foreign-aw" });
    expect(rows.some((r) => r.clientId === doc.clientID)).toBe(true);

    // Destroying provider does not destroy caller-owned external Awareness
    provider.destroy();
    expect(destroyed).toBe(false);

    realAwareness.destroy();
    await drain();
    await t.mutation(api.lib.deleteDoc, { docId: "foreign-aw" });
    await t.finishInProgressScheduledFunctions();
  });
});
