import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import * as decoding from "lib0/decoding";
import { ObservableV2 } from "lib0/observable";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import * as Y from "yjs";

import { hasUpdateContent, toArrayBuffer } from "../shared";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";

export interface YConvexInitResult {
  update: ArrayBuffer | null;
  updateUrl: string | null;
  updateEncoding: "v1" | "v2";
  serverStateVector: ArrayBuffer;
  latestSeq: number;
  snapshotGeneration: number;
}

export interface YConvexPushResult {
  seq: number;
  snapshotGeneration: number;
  inserted: boolean;
}

export interface YConvexPullResult {
  update: ArrayBuffer;
  latestSeq: number;
  snapshotGeneration: number;
  needsResync: boolean;
}

export interface YConvexAwarenessRow {
  clientId: number;
  update: ArrayBuffer;
  updatedAt: number;
}

export interface YConvexSyncApi {
  init: FunctionReference<
    "action",
    "public",
    { docId: string; stateVector: ArrayBuffer },
    YConvexInitResult
  >;
  push: FunctionReference<
    "mutation",
    "public",
    { docId: string; update: ArrayBuffer },
    YConvexPushResult
  >;
  pull: FunctionReference<
    "query",
    "public",
    { docId: string; afterSeq?: number; snapshotGeneration?: number },
    YConvexPullResult
  >;
  pushAwareness?: FunctionReference<
    "mutation",
    "public",
    { docId: string; clientId: number; update: ArrayBuffer },
    null
  >;
  pullAwareness?: FunctionReference<"query", "public", { docId: string }, YConvexAwarenessRow[]>;
  removeAwareness?: FunctionReference<
    "mutation",
    "public",
    { docId: string; clientId: number },
    null
  >;
}

export interface ConvexWatch<T> {
  onUpdate(callback: () => void): () => void;
  localQueryResult(): T | undefined;
}

export interface ConvexReactLikeClient {
  action<Action extends FunctionReference<"action">>(
    action: Action,
    args: FunctionArgs<Action>,
  ): Promise<FunctionReturnType<Action>>;
  mutation<Mutation extends FunctionReference<"mutation">>(
    mutation: Mutation,
    args: FunctionArgs<Mutation>,
  ): Promise<FunctionReturnType<Mutation>>;
  watchQuery<Query extends FunctionReference<"query">>(
    query: Query,
    args: FunctionArgs<Query>,
  ): ConvexWatch<FunctionReturnType<Query>>;
}

export interface ConvexBrowserLikeClient {
  action<Action extends FunctionReference<"action">>(
    action: Action,
    args: FunctionArgs<Action>,
  ): Promise<FunctionReturnType<Action>>;
  mutation<Mutation extends FunctionReference<"mutation">>(
    mutation: Mutation,
    args: FunctionArgs<Mutation>,
  ): Promise<FunctionReturnType<Mutation>>;
  onUpdate<Query extends FunctionReference<"query">>(
    query: Query,
    args: FunctionArgs<Query>,
    callback: (result: FunctionReturnType<Query>) => unknown,
    onError?: (error: Error) => unknown,
  ): () => void;
}

export type ConvexProviderClient = ConvexReactLikeClient | ConvexBrowserLikeClient;

export type ConvexProviderEvents = {
  sync: (isSynced: boolean) => void;
  status: (event: { status: ConnectionStatus }) => void;
  "connection-error": (error: Error) => void;
};

export interface ConvexProviderOptions {
  /** Automatically connect on construction (default: true). */
  connect?: boolean;
  /**
   * Awareness configuration:
   * - `true` (default): create an `Awareness` instance and sync it if awareness API endpoints exist.
   * - `false`: create a local-only `Awareness` instance without syncing awareness to Convex or BroadcastChannel.
   * - `Awareness`: reuse an existing `Awareness` instance and sync it if awareness API endpoints exist.
   */
  awareness?: boolean | Awareness;
  /** Disable outbound document pushes (default: false). */
  readOnly?: boolean;
  /** Allow pushing local awareness state even when `readOnly` is true (default: false). */
  awarenessWriteInReadOnly?: boolean;
  /** Outbound local update batching window in ms (default: 50; set to 0 for immediate sends). */
  batchIntervalMs?: number;
  /** Throttle interval for outbound awareness updates in ms (default: 150). */
  awarenessThrottleMs?: number;
  /** Heartbeat interval to keep awareness TTL alive in ms (default: 15_000). */
  awarenessHeartbeatMs?: number;
  /** Number of new updates before advancing the `pull` query cursor (default: 20). */
  cursorAdvanceBatchSize?: number;
  /** Disable same-origin cross-tab BroadcastChannel sync (default: false). */
  disableBc?: boolean;
  /** BroadcastChannel name prefix (default: "y-convex"). */
  bcChannelPrefix?: string;
  /** Maximum exponential backoff delay in ms for retrying failed sync/push calls (default: 10_000). */
  maxRetryDelayMs?: number;
  /** Custom fetch implementation for downloading offloaded snapshots. */
  fetch?: typeof globalThis.fetch;
}

type BroadcastMessage =
  | { type: "sync"; update: Uint8Array }
  | { type: "sync-request"; stateVector: Uint8Array }
  | { type: "awareness"; update: Uint8Array }
  | { type: "awareness-remove"; clientId: number };

function isAwarenessLike(value: unknown): value is Awareness {
  if (value instanceof Awareness) return true;
  if (typeof value !== "object" || value === null) return false;
  return (
    typeof Reflect.get(value, "getStates") === "function" &&
    typeof Reflect.get(value, "getLocalState") === "function" &&
    typeof Reflect.get(value, "setLocalState") === "function" &&
    typeof Reflect.get(value, "on") === "function" &&
    typeof Reflect.get(value, "off") === "function" &&
    Reflect.get(value, "states") instanceof Map &&
    Reflect.get(value, "meta") instanceof Map
  );
}

function isPayloadTooLargeError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /exceeds maximum allowed/i.test(message);
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function readAwarenessClock(update: Uint8Array, expectedClientId: number): number | undefined {
  try {
    const decoder = decoding.createDecoder(update);
    const len = decoding.readVarUint(decoder);
    for (let i = 0; i < len; i++) {
      const clientId = decoding.readVarUint(decoder);
      const clock = decoding.readVarUint(decoder);
      decoding.readVarString(decoder);
      if (clientId === expectedClientId) {
        return clock;
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function subscribeToQuery<Query extends FunctionReference<"query">>(
  client: ConvexProviderClient,
  query: Query,
  args: FunctionArgs<Query>,
  onResult: (result: FunctionReturnType<Query>) => void,
  onError: (error: Error) => void,
): () => void {
  if ("watchQuery" in client) {
    let active = true;
    const watch = client.watchQuery(query, args);
    const read = () => {
      if (!active) return;
      try {
        const result = watch.localQueryResult();
        if (result !== undefined && active) {
          onResult(result);
        }
      } catch (err) {
        if (active) {
          onError(toError(err));
        }
      }
    };
    const rawUnsubscribe = watch.onUpdate(read);
    const unsubscribe = () => {
      if (!active) return;
      active = false;
      rawUnsubscribe();
    };
    // Deliver any cached result asynchronously so callers store `unsubscribe` before
    // any re-entrant resync or cursor-advance resubscription runs.
    queueMicrotask(read);
    return unsubscribe;
  }

  let initialized = false;
  let active = true;
  const rawUnsubscribe = client.onUpdate(
    query,
    args,
    (result) => {
      if (!active) return;
      if (!initialized) {
        queueMicrotask(() => {
          if (active) onResult(result);
        });
        return;
      }
      onResult(result);
    },
    (err) => {
      if (!active) return;
      if (!initialized) {
        queueMicrotask(() => {
          if (active) onError(toError(err));
        });
        return;
      }
      onError(toError(err));
    },
  );
  initialized = true;
  return () => {
    if (!active) return;
    active = false;
    rawUnsubscribe();
  };
}

/**
 * Standard, framework-agnostic Yjs provider backed by Convex (modeled after `y-websocket`).
 *
 * Compatible with `ConvexClient` (vanilla JS, Vue, Svelte, Solid, Node),
 * `ConvexReactClient`, and Yjs editor bindings (Tiptap, ProseMirror,
 * CodeMirror, Monaco, BlockNote, Quill, etc.).
 */
export class ConvexProvider extends ObservableV2<ConvexProviderEvents> {
  public readonly doc: Y.Doc;
  public readonly docId: string;
  public readonly awareness: Awareness;

  private readonly client: ConvexProviderClient;
  private readonly api: YConvexSyncApi;
  private readonly ownsAwareness: boolean;
  private readonly awarenessEnabled: boolean;
  private readonly syncAwarenessEnabled: boolean;
  private readonly readOnly: boolean;
  private readonly awarenessWriteInReadOnly: boolean;
  private readonly batchIntervalMs: number;
  private readonly awarenessThrottleMs: number;
  private readonly awarenessHeartbeatMs: number;
  private readonly cursorAdvanceBatchSize: number;
  private readonly disableBc: boolean;
  private readonly bcChannelPrefix: string;
  private readonly maxRetryDelayMs: number;
  private readonly fetchFn: typeof globalThis.fetch | undefined;

  private connectionStatus: ConnectionStatus = "disconnected";
  private syncedState = false;
  private initialSyncComplete = false;
  private hasSyncedOnce = false;
  private pullHasError = false;
  private whenSyncedPromise: Promise<void>;
  private resolveWhenSynced: (() => void) | undefined;
  private shouldConnect = false;
  private destroyed = false;
  private syncAttemptId = 0;
  private syncInProgressPromise: Promise<void> | undefined;
  private needsInitialPush: boolean;

  private subscribedAfterSeq = 0;
  private appliedSeq = 0;
  private snapshotGeneration = 0;

  private pendingUpdates: Uint8Array[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retryAttempt = 0;
  private flushingPromise: Promise<void> | undefined;
  private lastFlushFailed = false;

  private unsubscribePull: (() => void) | undefined;
  private unsubscribeAwareness: (() => void) | undefined;

  private awarenessThrottleTimer: ReturnType<typeof setTimeout> | undefined;
  private awarenessHeartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private awarenessDirty = false;
  private awarenessPushInFlight = false;
  private hasPushedAwareness = false;
  private convexAwarenessUpdatedAt = new Map<number, number>();
  private convexAwarenessClocks = new Map<number, number>();

  private bc: BroadcastChannel | undefined;

  constructor(
    client: ConvexProviderClient,
    api: YConvexSyncApi,
    docId: string,
    doc: Y.Doc,
    options: ConvexProviderOptions = {},
  ) {
    super();
    this.client = client;
    this.api = api;
    this.docId = docId;
    this.doc = doc;

    if (isAwarenessLike(options.awareness)) {
      this.awareness = options.awareness;
      this.ownsAwareness = false;
    } else {
      this.awareness = new Awareness(doc);
      this.ownsAwareness = true;
    }

    const hasAwarenessApi = Boolean(api.pushAwareness && api.pullAwareness);
    this.awarenessEnabled = options.awareness !== false;
    this.syncAwarenessEnabled = this.awarenessEnabled && hasAwarenessApi;
    this.readOnly = options.readOnly ?? false;
    this.awarenessWriteInReadOnly = options.awarenessWriteInReadOnly ?? false;
    this.batchIntervalMs = Math.max(0, options.batchIntervalMs ?? 50);
    this.awarenessThrottleMs = Math.max(20, options.awarenessThrottleMs ?? 150);
    this.awarenessHeartbeatMs = Math.max(2_000, options.awarenessHeartbeatMs ?? 15_000);
    this.cursorAdvanceBatchSize = Math.max(1, options.cursorAdvanceBatchSize ?? 20);
    this.disableBc = options.disableBc ?? false;
    this.bcChannelPrefix = options.bcChannelPrefix ?? "y-convex";
    this.maxRetryDelayMs = Math.max(1_000, options.maxRetryDelayMs ?? 10_000);
    this.fetchFn = options.fetch ?? globalThis.fetch;

    // Only compute a pre-sync local diff if the Y.Doc already contained data before this
    // provider attached (e.g. pre-seeded or loaded offline). Subsequent edits are captured
    // incrementally by handleDocUpdate so DeleteSets from the server are never echoed back.
    this.needsInitialPush = !this.readOnly && hasUpdateContent(Y.encodeStateAsUpdate(doc));

    this.whenSyncedPromise = new Promise<void>((resolve) => {
      this.resolveWhenSynced = resolve;
    });

    this.doc.on("update", this.handleDocUpdate);
    this.doc.on("destroy", this.handleDocDestroy);
    this.awareness.on("update", this.handleAwarenessUpdate);

    if (options.connect ?? true) {
      this.connect();
    }
  }

  get status(): ConnectionStatus {
    return this.connectionStatus;
  }

  get synced(): boolean {
    return this.syncedState;
  }

  /**
   * Promise that resolves when the provider reaches the synced state.
   * Resets to a fresh pending promise on `disconnect()` or `resync()`.
   */
  get whenSynced(): Promise<void> {
    return this.whenSyncedPromise;
  }

  private setStatus(next: ConnectionStatus) {
    if (this.connectionStatus === next) return;
    this.connectionStatus = next;
    this.emit("status", [{ status: next }]);
  }

  private setSynced(next: boolean) {
    if (this.syncedState === next) return;
    this.syncedState = next;
    if (next) {
      this.resolveWhenSynced?.();
      this.resolveWhenSynced = undefined;
    } else if (!this.resolveWhenSynced) {
      this.whenSyncedPromise = new Promise<void>((resolve) => {
        this.resolveWhenSynced = resolve;
      });
    }
    this.emit("sync", [next]);
  }

  public connect(): void {
    if (this.destroyed || this.shouldConnect) return;
    this.shouldConnect = true;
    this.retryAttempt = 0;

    this.setupBroadcastChannel();
    this.attachBrowserListeners();
    this.setupAwarenessSync();
    void this.performSync();
  }

  public disconnect(): void {
    if (!this.shouldConnect && this.connectionStatus === "disconnected") return;
    this.shouldConnect = false;
    this.initialSyncComplete = false;
    this.pullHasError = false;
    this.syncAttemptId++;

    if (
      this.canBroadcastAwareness() &&
      (this.hasPushedAwareness || this.hasLocalAwarenessClock())
    ) {
      this.broadcastMessage({ type: "awareness-remove", clientId: this.doc.clientID });
    }

    this.clearTimers();
    this.teardownSubscriptions();
    this.teardownBroadcastChannel();
    this.detachBrowserListeners();

    if (this.hasPushedAwareness && this.canWriteAwareness() && this.api.removeAwareness) {
      this.hasPushedAwareness = false;
      void this.client
        .mutation(this.api.removeAwareness, {
          docId: this.docId,
          clientId: this.doc.clientID,
        })
        .catch(() => undefined);
    } else {
      this.hasPushedAwareness = false;
    }

    this.clearRemoteAwarenessStates();

    this.setSynced(false);
    this.setStatus("disconnected");
  }

  public async resync(): Promise<void> {
    if (this.destroyed) return;
    if (!this.shouldConnect) {
      this.shouldConnect = true;
      this.retryAttempt = 0;
      this.setupBroadcastChannel();
      this.attachBrowserListeners();
      this.setupAwarenessSync();
    } else {
      this.teardownPullSubscription();
      this.initialSyncComplete = false;
      this.pullHasError = false;
      this.setSynced(false);
      if (this.canWriteAwareness() && this.hasLocalAwarenessClock()) {
        this.scheduleAwarenessPush();
      }
    }
    await this.performSync();
  }

  public async flush(): Promise<void> {
    if (this.flushTimer !== undefined) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }

    if (this.readOnly || !this.shouldConnect || this.destroyed) {
      if (this.flushingPromise) {
        await this.flushingPromise;
      }
      return;
    }

    if (!this.initialSyncComplete) {
      if (this.syncInProgressPromise) {
        await this.syncInProgressPromise;
      }
      if (!this.initialSyncComplete || !this.shouldConnect || this.destroyed || this.readOnly) {
        return;
      }
    }

    // Cancel pending backoff timer when flushing explicitly or on new activity
    if (this.retryTimer !== undefined) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }

    if (this.pendingUpdates.length === 0) {
      if (this.flushingPromise) {
        await this.flushingPromise;
      }
      return;
    }

    if (this.flushingPromise) {
      await this.flushingPromise;
      if (
        !this.lastFlushFailed &&
        this.pendingUpdates.length > 0 &&
        this.shouldConnect &&
        this.initialSyncComplete &&
        !this.destroyed
      ) {
        await this.flush();
      }
      return;
    }

    const run = async () => {
      this.lastFlushFailed = false;
      const chunks: Uint8Array[][] = [];
      while (
        (chunks.length > 0 || this.pendingUpdates.length > 0) &&
        this.shouldConnect &&
        this.initialSyncComplete &&
        !this.destroyed &&
        !this.readOnly
      ) {
        const nextChunk = chunks.shift();
        const batch = nextChunk ?? this.pendingUpdates;
        if (!nextChunk) {
          this.pendingUpdates = [];
        }
        const merged = batch.length === 1 ? batch[0] : Y.mergeUpdates(batch);

        if (!hasUpdateContent(merged)) {
          continue;
        }

        try {
          await this.client.mutation(this.api.push, {
            docId: this.docId,
            update: toArrayBuffer(merged),
          });
          this.retryAttempt = 0;
        } catch (err) {
          if (this.handlePushError(err, batch, merged, chunks)) {
            continue;
          }
          return;
        }
      }

      if (
        this.pendingUpdates.length === 0 &&
        !this.lastFlushFailed &&
        !this.pullHasError &&
        this.shouldConnect &&
        this.initialSyncComplete &&
        !this.destroyed
      ) {
        this.setSynced(true);
      }
    };

    const promise = run().finally(() => {
      if (this.flushingPromise === promise) {
        this.flushingPromise = undefined;
      }
    });
    this.flushingPromise = promise;
    await promise;
  }

  /**
   * Handles a failed `push` mutation. Returns `true` if `flush()` should continue
   * processing bisected chunks, or `false` to stop the current flush loop.
   */
  private handlePushError(
    err: unknown,
    batch: Uint8Array[],
    merged: Uint8Array,
    chunks: Uint8Array[][],
  ): boolean {
    if (isPayloadTooLargeError(err) && batch.length > 1) {
      // Bisect merged batch in causal order so valid individual updates can still be pushed
      const mid = Math.ceil(batch.length / 2);
      chunks.unshift(batch.slice(0, mid), batch.slice(mid));
      return true;
    }

    // Re-queue failed update(s) in causal order so no edits are lost or cause Yjs clock gaps
    this.pendingUpdates = [merged, ...chunks.flat(), ...this.pendingUpdates];
    this.lastFlushFailed = true;
    if (this.shouldConnect && !this.destroyed) {
      this.setSynced(false);
      this.emit("connection-error", [toError(err)]);
      if (!isPayloadTooLargeError(err)) {
        this.scheduleRetry(() => {
          void this.flush();
        });
      }
    }
    return false;
  }

  public override destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    this.doc.off("update", this.handleDocUpdate);
    this.doc.off("destroy", this.handleDocDestroy);
    this.awareness.off("update", this.handleAwarenessUpdate);

    this.disconnect();

    if (this.ownsAwareness) {
      removeAwarenessStates(this.awareness, [this.doc.clientID], this);
      this.awareness.destroy();
    }

    super.destroy();
  }

  private async performSync(): Promise<void> {
    if (this.destroyed || !this.shouldConnect) return;

    if (this.retryTimer !== undefined) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
    if (this.flushTimer !== undefined) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }

    const attempt = ++this.syncAttemptId;
    this.initialSyncComplete = false;
    this.pullHasError = false;
    this.setStatus("connecting");

    const run = async () => {
      try {
        const stateVector = Y.encodeStateVector(this.doc);
        const result = await this.client.action(this.api.init, {
          docId: this.docId,
          stateVector: toArrayBuffer(stateVector),
        });

        if (attempt !== this.syncAttemptId || !this.shouldConnect || this.destroyed) {
          return;
        }

        const initialBytes = await this.resolveInitPayload(result);

        if (attempt !== this.syncAttemptId || !this.shouldConnect || this.destroyed) {
          return;
        }

        // Compute pre-existing local diff BEFORE applying initialBytes so deletions received
        // from the server are never echoed back as local pushes.
        if (!this.readOnly && this.needsInitialPush) {
          const localDiff = Y.encodeStateAsUpdate(
            this.doc,
            new Uint8Array(result.serverStateVector),
          );
          if (hasUpdateContent(localDiff)) {
            this.pendingUpdates.unshift(localDiff);
          }
          this.needsInitialPush = false;
        }

        if (initialBytes.byteLength > 0) {
          if (result.updateEncoding === "v2") {
            Y.applyUpdateV2(this.doc, initialBytes, this);
          } else {
            Y.applyUpdate(this.doc, initialBytes, this);
          }
        }

        this.subscribedAfterSeq = result.latestSeq;
        this.appliedSeq = result.latestSeq;
        this.snapshotGeneration = result.snapshotGeneration;
        this.retryAttempt = 0;
        this.initialSyncComplete = true;
        this.hasSyncedOnce = true;

        this.subscribePull();
        this.setStatus("connected");

        if (!this.readOnly && this.pendingUpdates.length > 0) {
          await this.flush();
          if (attempt !== this.syncAttemptId || !this.shouldConnect || this.destroyed) {
            return;
          }
          if (this.pendingUpdates.length === 0 && !this.lastFlushFailed && !this.pullHasError) {
            this.setSynced(true);
          }
        } else {
          this.setSynced(true);
        }
      } catch (err) {
        if (attempt !== this.syncAttemptId || !this.shouldConnect || this.destroyed) {
          return;
        }
        this.emit("connection-error", [toError(err)]);
        this.setSynced(false);
        this.setStatus("disconnected");
        this.scheduleRetry(() => {
          if (this.shouldConnect && !this.destroyed) {
            void this.performSync();
          }
        });
      }
    };

    const promise = run().finally(() => {
      if (this.syncInProgressPromise === promise) {
        this.syncInProgressPromise = undefined;
      }
    });
    this.syncInProgressPromise = promise;
    await promise;
  }

  private async resolveInitPayload(result: YConvexInitResult): Promise<Uint8Array> {
    if (result.update !== null) {
      return new Uint8Array(result.update);
    }
    if (result.updateUrl !== null) {
      if (!this.fetchFn) {
        throw new Error(
          "ConvexProvider requires a `fetch` implementation to download offloaded snapshots",
        );
      }
      const response = await this.fetchFn(result.updateUrl);
      if (!response.ok) {
        throw new Error(`Failed to fetch offloaded Yjs snapshot: HTTP ${response.status}`);
      }
      return new Uint8Array(await response.arrayBuffer());
    }
    return new Uint8Array();
  }

  private subscribePull(): void {
    this.teardownPullSubscription();
    if (!this.shouldConnect || this.destroyed) return;

    this.unsubscribePull = subscribeToQuery(
      this.client,
      this.api.pull,
      {
        docId: this.docId,
        afterSeq: this.subscribedAfterSeq,
        snapshotGeneration: this.snapshotGeneration,
      },
      (result) => {
        if (!this.shouldConnect || this.destroyed) return;
        this.pullHasError = false;

        if (result.needsResync) {
          void this.resync();
          return;
        }

        const updateBytes = new Uint8Array(result.update);
        if (updateBytes.byteLength > 0 && hasUpdateContent(updateBytes)) {
          Y.applyUpdate(this.doc, updateBytes, this);
        }

        this.appliedSeq = result.latestSeq;
        this.snapshotGeneration = result.snapshotGeneration;

        if (this.pendingUpdates.length === 0 && !this.lastFlushFailed && this.initialSyncComplete) {
          this.setSynced(true);
        }

        if (this.appliedSeq - this.subscribedAfterSeq >= this.cursorAdvanceBatchSize) {
          this.subscribedAfterSeq = this.appliedSeq;
          this.subscribePull();
        }
      },
      (error) => {
        if (!this.shouldConnect || this.destroyed) return;
        this.pullHasError = true;
        this.setSynced(false);
        this.emit("connection-error", [error]);
      },
    );
  }

  private teardownPullSubscription(): void {
    if (this.unsubscribePull) {
      this.unsubscribePull();
      this.unsubscribePull = undefined;
    }
  }

  private teardownSubscriptions(): void {
    this.teardownPullSubscription();
    if (this.unsubscribeAwareness) {
      this.unsubscribeAwareness();
      this.unsubscribeAwareness = undefined;
    }
  }

  private clearRemoteAwarenessStates(): void {
    const remoteIds: number[] = [];
    for (const clientId of this.awareness.getStates().keys()) {
      if (clientId !== this.doc.clientID) {
        remoteIds.push(clientId);
      }
    }
    if (remoteIds.length > 0) {
      removeAwarenessStates(this.awareness, remoteIds, this);
      for (const id of remoteIds) {
        this.awareness.meta.delete(id);
      }
    }
    this.convexAwarenessUpdatedAt.clear();
    this.convexAwarenessClocks.clear();
  }

  private setupAwarenessSync(): void {
    if (!this.syncAwarenessEnabled || !this.api.pullAwareness) return;
    if (this.unsubscribeAwareness) {
      this.unsubscribeAwareness();
      this.unsubscribeAwareness = undefined;
    }

    this.unsubscribeAwareness = subscribeToQuery(
      this.client,
      this.api.pullAwareness,
      { docId: this.docId },
      (rows) => {
        if (!this.shouldConnect || this.destroyed) return;

        const seenConvex = new Set<number>();
        for (const row of rows) {
          if (row.clientId === this.doc.clientID) continue;
          seenConvex.add(row.clientId);

          if (this.convexAwarenessUpdatedAt.get(row.clientId) === row.updatedAt) {
            continue;
          }

          const bytes = new Uint8Array(row.update);
          if (bytes.byteLength === 0) continue;

          const rowClock = readAwarenessClock(bytes, row.clientId);
          const prevConvexClock = this.convexAwarenessClocks.get(row.clientId);

          // Reset stale clock metadata when a peer connects fresh or recreated its Awareness
          // instance on the same doc.clientID (clock jumped backwards), while preserving
          // newer clocks already delivered via BroadcastChannel.
          if (
            !this.awareness.states.has(row.clientId) ||
            (prevConvexClock !== undefined && rowClock !== undefined && rowClock < prevConvexClock)
          ) {
            this.awareness.meta.delete(row.clientId);
          }

          try {
            applyAwarenessUpdate(this.awareness, bytes, this);
          } catch (err) {
            this.emit("connection-error", [toError(err)]);
          }

          this.convexAwarenessUpdatedAt.set(row.clientId, row.updatedAt);
          if (rowClock !== undefined) {
            this.convexAwarenessClocks.set(row.clientId, rowClock);
          }
        }

        const removed: number[] = [];
        for (const prevId of Array.from(this.convexAwarenessUpdatedAt.keys())) {
          if (!seenConvex.has(prevId)) {
            this.convexAwarenessUpdatedAt.delete(prevId);
            this.convexAwarenessClocks.delete(prevId);
            removed.push(prevId);
          }
        }
        if (removed.length > 0) {
          removeAwarenessStates(this.awareness, removed, this);
          for (const id of removed) {
            this.awareness.meta.delete(id);
          }
        }
      },
      (error) => {
        if (!this.shouldConnect || this.destroyed) return;
        this.emit("connection-error", [error]);
      },
    );

    if (this.canWriteAwareness() && this.hasLocalAwarenessClock()) {
      this.scheduleAwarenessPush();
    }

    if (this.awarenessHeartbeatTimer !== undefined) {
      clearInterval(this.awarenessHeartbeatTimer);
    }
    this.awarenessHeartbeatTimer = setInterval(() => {
      if (
        this.shouldConnect &&
        !this.destroyed &&
        this.canWriteAwareness() &&
        this.hasLocalAwarenessClock()
      ) {
        // Re-setting the same local state increments y-protocols' clock without emitting
        // "change", keeping both Convex TTL and remote peers' 30s timeout alive.
        this.awareness.setLocalState(this.awareness.getLocalState());
      }
    }, this.awarenessHeartbeatMs);
  }

  private hasLocalAwarenessClock(): boolean {
    return (
      this.awareness.getLocalState() !== null &&
      (this.awareness.meta.get(this.doc.clientID)?.clock ?? 0) > 0
    );
  }

  private canBroadcastAwareness(): boolean {
    if (!this.awarenessEnabled) return false;
    if (this.readOnly && !this.awarenessWriteInReadOnly) return false;
    return true;
  }

  private canWriteAwareness(): boolean {
    if (!this.syncAwarenessEnabled || !this.api.pushAwareness) return false;
    if (this.readOnly && !this.awarenessWriteInReadOnly) return false;
    return true;
  }

  private scheduleAwarenessPush(): void {
    if (!this.canWriteAwareness() || !this.shouldConnect || this.destroyed) {
      return;
    }
    // Leading + trailing throttle serialized so at most one awareness mutation is in flight.
    if (this.awarenessThrottleTimer === undefined && !this.awarenessPushInFlight) {
      this.awarenessDirty = false;
      this.awarenessThrottleTimer = setTimeout(() => {
        this.awarenessThrottleTimer = undefined;
        if (
          this.awarenessDirty &&
          !this.awarenessPushInFlight &&
          this.shouldConnect &&
          !this.destroyed
        ) {
          this.awarenessDirty = false;
          void this.pushLocalAwareness();
        }
      }, this.awarenessThrottleMs);
      void this.pushLocalAwareness();
      return;
    }

    this.awarenessDirty = true;
  }

  private async pushLocalAwareness(): Promise<void> {
    if (
      !this.canWriteAwareness() ||
      !this.api.pushAwareness ||
      !this.shouldConnect ||
      this.destroyed ||
      this.awarenessPushInFlight
    ) {
      return;
    }

    this.awarenessPushInFlight = true;
    try {
      const localState = this.awareness.getLocalState();
      if (localState === null) {
        if (this.hasPushedAwareness && this.api.removeAwareness) {
          this.hasPushedAwareness = false;
          await this.client.mutation(this.api.removeAwareness, {
            docId: this.docId,
            clientId: this.doc.clientID,
          });
        }
        return;
      }

      if ((this.awareness.meta.get(this.doc.clientID)?.clock ?? 0) === 0) {
        return;
      }

      const encoded = encodeAwarenessUpdate(this.awareness, [this.doc.clientID]);
      this.hasPushedAwareness = true;
      await this.client.mutation(this.api.pushAwareness, {
        docId: this.docId,
        clientId: this.doc.clientID,
        update: toArrayBuffer(encoded),
      });
    } catch (err) {
      if (this.shouldConnect && !this.destroyed) {
        this.emit("connection-error", [toError(err)]);
      }
    } finally {
      this.awarenessPushInFlight = false;
      if (
        this.awarenessDirty &&
        this.awarenessThrottleTimer === undefined &&
        this.shouldConnect &&
        !this.destroyed
      ) {
        this.awarenessDirty = false;
        void this.pushLocalAwareness();
      }
    }
  }

  private readonly handleDocDestroy = (): void => {
    this.destroy();
  };

  private readonly handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === this || this.destroyed || this.readOnly) return;

    this.broadcastMessage({ type: "sync", update });

    // Before the first sync completes (e.g. async y-indexeddb hydration or edits while
    // init is in flight), mark needsInitialPush so performSync diffs the doc against
    // serverStateVector instead of pushing already-synced history.
    if (!this.hasSyncedOnce) {
      this.needsInitialPush = true;
      return;
    }

    this.pendingUpdates.push(update);

    if (!this.initialSyncComplete || !this.shouldConnect) return;

    if (this.batchIntervalMs === 0) {
      void this.flush();
      return;
    }

    if (this.flushTimer === undefined) {
      this.flushTimer = setTimeout(() => {
        this.flushTimer = undefined;
        void this.flush();
      }, this.batchIntervalMs);
    }
  };

  private readonly handleAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    if (origin === this || this.destroyed || !this.awarenessEnabled) return;

    const localClientId = this.doc.clientID;
    const localChanged =
      added.includes(localClientId) ||
      updated.includes(localClientId) ||
      removed.includes(localClientId);
    if (!localChanged) return;

    if (this.awareness.getLocalState() === null) {
      if (this.canBroadcastAwareness()) {
        this.broadcastMessage({ type: "awareness-remove", clientId: localClientId });
      }
      if (this.hasPushedAwareness && this.canWriteAwareness() && this.shouldConnect) {
        if (this.awarenessThrottleTimer !== undefined) {
          clearTimeout(this.awarenessThrottleTimer);
          this.awarenessThrottleTimer = undefined;
        }
        if (this.awarenessPushInFlight) {
          this.awarenessDirty = true;
        } else {
          void this.pushLocalAwareness();
        }
      }
      return;
    }

    if (this.canBroadcastAwareness() && this.hasLocalAwarenessClock()) {
      const encoded = encodeAwarenessUpdate(this.awareness, [localClientId]);
      this.broadcastMessage({ type: "awareness", update: encoded });
    }

    this.scheduleAwarenessPush();
  };

  private setupBroadcastChannel(): void {
    if (this.disableBc || typeof globalThis.BroadcastChannel !== "function" || this.bc) {
      return;
    }

    const channel = new globalThis.BroadcastChannel(`${this.bcChannelPrefix}:${this.docId}`);
    channel.addEventListener("message", (event: MessageEvent<BroadcastMessage>) => {
      if (this.destroyed || !this.shouldConnect) return;
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "sync" && msg.update) {
        const bytes = new Uint8Array(msg.update);
        if (bytes.byteLength > 0) {
          try {
            Y.applyUpdate(this.doc, bytes, this);
          } catch {
            // Ignore malformed cross-tab payloads
          }
        }
      } else if (msg.type === "sync-request" && msg.stateVector) {
        if (!this.readOnly) {
          try {
            const remoteSv = new Uint8Array(msg.stateVector);
            const diff = Y.encodeStateAsUpdate(this.doc, remoteSv);
            if (hasUpdateContent(diff)) {
              this.broadcastMessage({ type: "sync", update: diff });
            }
          } catch {
            // Ignore malformed state vectors
          }
        }
        if (this.canBroadcastAwareness() && this.hasLocalAwarenessClock()) {
          const awUpdate = encodeAwarenessUpdate(this.awareness, [this.doc.clientID]);
          this.broadcastMessage({ type: "awareness", update: awUpdate });
        }
      } else if (msg.type === "awareness" && msg.update && this.awarenessEnabled) {
        const bytes = new Uint8Array(msg.update);
        if (bytes.byteLength > 0) {
          try {
            applyAwarenessUpdate(this.awareness, bytes, this);
          } catch {
            // Ignore malformed cross-tab awareness payloads
          }
        }
      } else if (
        msg.type === "awareness-remove" &&
        typeof msg.clientId === "number" &&
        this.awarenessEnabled
      ) {
        removeAwarenessStates(this.awareness, [msg.clientId], this);
        this.awareness.meta.delete(msg.clientId);
        this.convexAwarenessUpdatedAt.delete(msg.clientId);
        this.convexAwarenessClocks.delete(msg.clientId);
      }
    });
    this.bc = channel;

    this.broadcastMessage({
      type: "sync-request",
      stateVector: Y.encodeStateVector(this.doc),
    });
  }

  private broadcastMessage(msg: BroadcastMessage): void {
    if (!this.bc) return;
    try {
      // BroadcastChannel.postMessage takes a single argument (no targetOrigin)
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      this.bc.postMessage(msg);
    } catch {
      // Ignore closed-channel errors during teardown
    }
  }

  private teardownBroadcastChannel(): void {
    if (!this.bc) return;
    try {
      this.bc.close();
    } catch {
      // Ignore close errors
    }
    this.bc = undefined;
  }

  private readonly handleOnline = (): void => {
    if (this.shouldConnect && !this.destroyed) {
      void this.resync();
    }
  };

  private readonly handleOffline = (): void => {
    if (this.shouldConnect && !this.destroyed) {
      this.setSynced(false);
      this.setStatus("disconnected");
    }
  };

  private readonly handlePageHide = (): void => {
    if (!this.shouldConnect || this.destroyed) return;
    if (
      this.canBroadcastAwareness() &&
      (this.hasPushedAwareness || this.hasLocalAwarenessClock())
    ) {
      this.broadcastMessage({ type: "awareness-remove", clientId: this.doc.clientID });
    }
    if (this.pendingUpdates.length > 0 && !this.readOnly) {
      void this.flush();
    }
    if (this.hasPushedAwareness && this.canWriteAwareness() && this.api.removeAwareness) {
      this.hasPushedAwareness = false;
      void this.client
        .mutation(this.api.removeAwareness, {
          docId: this.docId,
          clientId: this.doc.clientID,
        })
        .catch(() => undefined);
    }
  };

  private readonly handlePageShow = (event: Event): void => {
    if (
      "persisted" in event &&
      Boolean((event as { persisted?: unknown }).persisted) &&
      this.shouldConnect &&
      !this.destroyed
    ) {
      void this.resync();
    }
  };

  private attachBrowserListeners(): void {
    if (typeof globalThis.addEventListener !== "function") return;
    globalThis.addEventListener("online", this.handleOnline);
    globalThis.addEventListener("offline", this.handleOffline);
    globalThis.addEventListener("pagehide", this.handlePageHide);
    globalThis.addEventListener("pageshow", this.handlePageShow);
  }

  private detachBrowserListeners(): void {
    if (typeof globalThis.removeEventListener !== "function") return;
    globalThis.removeEventListener("online", this.handleOnline);
    globalThis.removeEventListener("offline", this.handleOffline);
    globalThis.removeEventListener("pagehide", this.handlePageHide);
    globalThis.removeEventListener("pageshow", this.handlePageShow);
  }

  private scheduleRetry(fn: () => void): void {
    if (this.retryTimer !== undefined || !this.shouldConnect || this.destroyed) {
      return;
    }
    const delay = Math.min(500 * 2 ** this.retryAttempt, this.maxRetryDelayMs);
    this.retryAttempt = Math.min(this.retryAttempt + 1, 10);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (this.shouldConnect && !this.destroyed) {
        fn();
      }
    }, delay);
  }

  private clearTimers(): void {
    if (this.flushTimer !== undefined) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }
    if (this.retryTimer !== undefined) {
      clearTimeout(this.retryTimer);
      this.retryTimer = undefined;
    }
    if (this.awarenessThrottleTimer !== undefined) {
      clearTimeout(this.awarenessThrottleTimer);
      this.awarenessThrottleTimer = undefined;
    }
    if (this.awarenessHeartbeatTimer !== undefined) {
      clearInterval(this.awarenessHeartbeatTimer);
      this.awarenessHeartbeatTimer = undefined;
    }
    this.awarenessDirty = false;
  }
}

export { Awareness } from "y-protocols/awareness";
