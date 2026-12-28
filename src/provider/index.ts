import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import type { GenericId } from "convex/values";
import { ObservableV2 } from "lib0/observable";
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import * as Y from "yjs";

export type ConnectionStatus = "connecting" | "connected" | "disconnected";

export interface YConvexInitResult {
  update: ArrayBuffer | null;
  updateUrl: string | null;
  updateEncoding: "v1" | "v2";
  serverStateVector: ArrayBuffer;
  latestSeq: number;
  snapshotGeneration: number;
  gcDisabled: boolean;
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
    { docId: string; update: ArrayBuffer; encoding?: "v1" | "v2" },
    YConvexPushResult
  >;
  generateUploadUrl?: FunctionReference<"mutation", "public", { docId: string }, string>;
  pushLarge?: FunctionReference<
    "action",
    "public",
    { docId: string; storageId: GenericId<"_storage">; encoding?: "v1" | "v2" },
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
  synced: (event: { state: boolean }) => void;
  status: (event: { status: ConnectionStatus }) => void;
  unsyncedChanges: (event: { count: number; hasUnsyncedChanges: boolean }) => void;
  "connection-error": (error: Error) => void;
  awareness: (states: Map<number, Record<string, unknown>>) => void;
  "subdoc-provider": (event: { guid: string; subdoc: Y.Doc; provider: ConvexProvider }) => void;
};

export interface ConvexProviderOptions {
  /** Automatically connect on construction (default: true). */
  connect?: boolean;
  /**
   * Awareness configuration:
   * - `true` (default): create an `Awareness` instance and sync it if awareness API endpoints exist.
   * - `false`: create a local-only `Awareness` instance without syncing awareness to Convex.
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
  /** Automatically sync loaded Yjs subdocuments (default: true). */
  subdocs?: boolean;
  /** Custom docId mapper for subdocuments (default: `${parentDocId}:${subdoc.guid}`). */
  subdocId?: (parentDocId: string, subdoc: Y.Doc) => string;
  /** Maximum exponential backoff delay in ms for retrying failed sync/push calls (default: 10_000). */
  maxRetryDelayMs?: number;
  /** Byte threshold above which outbound updates are V2-encoded before pushing (default: 16 KiB). */
  v2EncodeThresholdBytes?: number;
  /** Byte threshold above which V2 outbound updates are uploaded to Convex Storage via `pushLarge` (default: 512 KiB). */
  maxInlinePushBytes?: number;
  /** Custom fetch implementation for downloading offloaded snapshots and uploading large pushes. */
  fetch?: typeof globalThis.fetch;
}

type BroadcastMessage =
  | { type: "sync"; update: Uint8Array }
  | { type: "sync-request"; stateVector: Uint8Array }
  | { type: "awareness"; update: Uint8Array };

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function hasUpdateContent(update: Uint8Array): boolean {
  if (update.byteLength === 0) return false;
  const decoded = Y.decodeUpdate(update);
  if (decoded.structs.length > 0) return true;
  for (const items of decoded.ds.clients.values()) {
    if (items.length > 0) return true;
  }
  return false;
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}

function subscribeToQuery<Query extends FunctionReference<"query">>(
  client: ConvexProviderClient,
  query: Query,
  args: FunctionArgs<Query>,
  onResult: (result: FunctionReturnType<Query>) => void,
  onError: (error: Error) => void,
): () => void {
  if ("watchQuery" in client) {
    const watch = client.watchQuery(query, args);
    const read = () => {
      try {
        const result = watch.localQueryResult();
        if (result !== undefined) {
          onResult(result);
        }
      } catch (err) {
        onError(toError(err));
      }
    };
    const unsubscribe = watch.onUpdate(read);
    read();
    return unsubscribe;
  }

  return client.onUpdate(query, args, onResult, onError);
}

/**
 * Standard, framework-agnostic Yjs provider backed by Convex.
 *
 * Compatible with `ConvexClient` (vanilla JS, Vue, Svelte, Solid, Node),
 * `ConvexReactClient`, and Yjs editor bindings (Tiptap, ProseMirror,
 * CodeMirror, Monaco, BlockNote, Quill, etc.).
 */
export class ConvexProvider extends ObservableV2<ConvexProviderEvents> {
  public readonly doc: Y.Doc;
  public readonly docId: string;
  public readonly awareness: Awareness;
  public readonly subdocs: Map<string, ConvexProvider> = new Map();

  private readonly client: ConvexProviderClient;
  private readonly api: YConvexSyncApi;
  private readonly ownsAwareness: boolean;
  private readonly syncAwarenessEnabled: boolean;
  private readonly readOnly: boolean;
  private readonly awarenessWriteInReadOnly: boolean;
  private readonly batchIntervalMs: number;
  private readonly awarenessThrottleMs: number;
  private readonly awarenessHeartbeatMs: number;
  private readonly cursorAdvanceBatchSize: number;
  private readonly disableBc: boolean;
  private readonly bcChannelPrefix: string;
  private readonly syncSubdocs: boolean;
  private readonly mapSubdocId: (parentDocId: string, subdoc: Y.Doc) => string;
  private readonly maxRetryDelayMs: number;
  private readonly v2EncodeThresholdBytes: number;
  private readonly maxInlinePushBytes: number;
  private readonly fetchFn: typeof globalThis.fetch | undefined;

  private connectionStatus: ConnectionStatus = "disconnected";
  private syncedState = false;
  private whenSyncedPromise: Promise<void>;
  private resolveWhenSynced: (() => void) | undefined;
  private readonly waitForSyncRejecters: Set<(error: Error) => void> = new Set();
  private shouldConnect = false;
  private destroyed = false;
  private syncAttemptId = 0;

  private subscribedAfterSeq = 0;
  private appliedSeq = 0;
  private snapshotGeneration = 0;

  private pendingUpdates: Uint8Array[] = [];
  private inFlightUpdateCount = 0;
  private lastEmittedUnsyncedCount = 0;
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retryAttempt = 0;
  private flushingPromise: Promise<void> | undefined;

  private unsubscribePull: (() => void) | undefined;
  private unsubscribeAwareness: (() => void) | undefined;

  private awarenessThrottleTimer: ReturnType<typeof setTimeout> | undefined;
  private awarenessHeartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private awarenessDirty = false;
  private remoteAwarenessClients: Set<number> = new Set();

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

    if (options.awareness instanceof Awareness) {
      this.awareness = options.awareness;
      this.ownsAwareness = false;
    } else {
      this.awareness = new Awareness(doc);
      this.ownsAwareness = true;
    }

    const hasAwarenessApi = Boolean(api.pushAwareness && api.pullAwareness);
    this.syncAwarenessEnabled = options.awareness !== false && hasAwarenessApi;
    this.readOnly = options.readOnly ?? false;
    this.awarenessWriteInReadOnly = options.awarenessWriteInReadOnly ?? false;
    this.batchIntervalMs = Math.max(0, options.batchIntervalMs ?? 50);
    this.awarenessThrottleMs = Math.max(20, options.awarenessThrottleMs ?? 150);
    this.awarenessHeartbeatMs = Math.max(2_000, options.awarenessHeartbeatMs ?? 15_000);
    this.cursorAdvanceBatchSize = Math.max(1, options.cursorAdvanceBatchSize ?? 20);
    this.disableBc = options.disableBc ?? false;
    this.bcChannelPrefix = options.bcChannelPrefix ?? "y-convex";
    this.syncSubdocs = options.subdocs ?? true;
    this.mapSubdocId = options.subdocId ?? ((parentId, subdoc) => `${parentId}:${subdoc.guid}`);
    this.maxRetryDelayMs = Math.max(1_000, options.maxRetryDelayMs ?? 10_000);
    this.v2EncodeThresholdBytes = Math.max(0, options.v2EncodeThresholdBytes ?? 16 * 1024);
    this.maxInlinePushBytes = Math.max(1_024, options.maxInlinePushBytes ?? 512 * 1024);
    this.fetchFn = options.fetch ?? globalThis.fetch;

    this.whenSyncedPromise = new Promise<void>((resolve) => {
      this.resolveWhenSynced = resolve;
    });

    this.doc.on("update", this.handleDocUpdate);
    this.awareness.on("update", this.handleAwarenessUpdate);

    if (this.syncSubdocs) {
      this.doc.on("subdocs", this.handleSubdocs);
    }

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

  /** Compatibility alias for `synced` (used by some Tiptap/Hocuspocus integrations). */
  get isSynced(): boolean {
    return this.syncedState;
  }

  /** Compatibility alias for `doc` (used by some Tiptap/Hocuspocus integrations). */
  get document(): Y.Doc {
    return this.doc;
  }

  /**
   * Promise that resolves when the provider reaches the synced state.
   * Resets to a fresh pending promise on `disconnect()` or `resync()`.
   * Intentionally remains pending on `destroy()` to avoid unhandled rejections in React StrictMode.
   * Use `waitForSync(signal)` when you want cancellation/destruction to reject.
   */
  get whenSynced(): Promise<void> {
    return this.whenSyncedPromise;
  }

  /** Number of queued or in-flight local updates not yet acknowledged by Convex. */
  get unsyncedChanges(): number {
    if (this.readOnly) return 0;
    return this.pendingUpdates.length + this.inFlightUpdateCount;
  }

  /** Whether there are local edits not yet acknowledged by Convex. */
  get hasUnsyncedChanges(): boolean {
    return this.unsyncedChanges > 0;
  }

  /**
   * Imperatively awaits synchronization, rejecting if `signal` aborts or if the
   * provider is destroyed before syncing completes.
   */
  public waitForSync(signal?: AbortSignal): Promise<void> {
    if (this.syncedState) {
      return Promise.resolve();
    }
    if (this.destroyed) {
      return Promise.reject(new Error("ConvexProvider was destroyed before sync"));
    }
    if (signal?.aborted) {
      return Promise.reject(toError(signal.reason ?? new Error("waitForSync aborted")));
    }

    return new Promise<void>((resolve, reject) => {
      const cleanup = () => {
        this.off("sync", onSync);
        this.waitForSyncRejecters.delete(onDestroy);
        if (signal) {
          signal.removeEventListener("abort", onAbort);
        }
      };

      const onSync = (synced: boolean) => {
        if (!synced) return;
        cleanup();
        resolve();
      };

      const onDestroy = (error: Error) => {
        cleanup();
        reject(error);
      };

      const onAbort = () => {
        cleanup();
        reject(toError(signal?.reason ?? new Error("waitForSync aborted")));
      };

      this.on("sync", onSync);
      this.waitForSyncRejecters.add(onDestroy);
      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }
    });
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
    this.emit("synced", [{ state: next }]);
  }

  private emitUnsyncedChangesIfChanged(): void {
    const count = this.unsyncedChanges;
    if (count === this.lastEmittedUnsyncedCount) return;
    this.lastEmittedUnsyncedCount = count;
    this.emit("unsyncedChanges", [{ count, hasUnsyncedChanges: count > 0 }]);
  }

  public connect(): void {
    if (this.destroyed || this.shouldConnect) return;
    this.shouldConnect = true;
    this.retryAttempt = 0;

    this.setupBroadcastChannel();
    this.attachBrowserListeners();
    this.attachLoadedSubdocs();

    for (const child of this.subdocs.values()) {
      child.connect();
    }

    void this.performSync();
  }

  public disconnect(): void {
    if (!this.shouldConnect && this.connectionStatus === "disconnected") return;
    this.shouldConnect = false;
    this.syncAttemptId++;

    this.clearTimers();
    this.teardownSubscriptions();
    this.teardownBroadcastChannel();
    this.detachBrowserListeners();

    if (this.syncAwarenessEnabled && this.api.removeAwareness) {
      void this.client
        .mutation(this.api.removeAwareness, {
          docId: this.docId,
          clientId: this.doc.clientID,
        })
        .catch(() => undefined);
    }

    if (this.remoteAwarenessClients.size > 0) {
      removeAwarenessStates(this.awareness, Array.from(this.remoteAwarenessClients), this);
      this.remoteAwarenessClients.clear();
    }

    for (const child of this.subdocs.values()) {
      child.disconnect();
    }

    this.setSynced(false);
    this.setStatus("disconnected");
  }

  public async resync(): Promise<void> {
    if (this.destroyed) return;
    this.shouldConnect = true;
    this.teardownPullSubscription();
    this.setSynced(false);
    await this.performSync();
  }

  public async flush(): Promise<void> {
    if (this.flushTimer !== undefined) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }

    if (this.readOnly || this.pendingUpdates.length === 0) {
      if (this.flushingPromise) {
        await this.flushingPromise;
      }
      return;
    }

    if (this.flushingPromise) {
      await this.flushingPromise;
      if (this.pendingUpdates.length > 0 && !this.destroyed) {
        await this.flush();
      }
      return;
    }

    const run = async () => {
      while (this.pendingUpdates.length > 0 && !this.destroyed) {
        const batch = this.pendingUpdates;
        this.pendingUpdates = [];
        this.inFlightUpdateCount = batch.length;
        const merged = batch.length === 1 ? batch[0] : Y.mergeUpdates(batch);

        if (!hasUpdateContent(merged)) {
          this.inFlightUpdateCount = 0;
          this.emitUnsyncedChangesIfChanged();
          continue;
        }

        try {
          const { result, usedLargePush } = await this.sendUpdate(merged);
          this.retryAttempt = 0;
          this.inFlightUpdateCount = 0;
          this.emitUnsyncedChangesIfChanged();

          if (usedLargePush && result.inserted) {
            if (result.seq === this.appliedSeq + 1) {
              this.appliedSeq = result.seq;
              this.subscribedAfterSeq = result.seq;
              this.snapshotGeneration = result.snapshotGeneration;
              if (this.shouldConnect && !this.destroyed) {
                this.subscribePull();
              }
            }
          } else if (result.seq > this.appliedSeq) {
            this.appliedSeq = result.seq;
          }
        } catch (err) {
          // Put failed batch back at the front so edits are never lost
          this.pendingUpdates = [merged, ...this.pendingUpdates];
          this.inFlightUpdateCount = 0;
          this.emitUnsyncedChangesIfChanged();
          this.emit("connection-error", [toError(err)]);
          this.scheduleRetry(() => {
            void this.flush();
          });
          return;
        }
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

  public override destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    this.doc.off("update", this.handleDocUpdate);
    this.awareness.off("update", this.handleAwarenessUpdate);
    if (this.syncSubdocs) {
      this.doc.off("subdocs", this.handleSubdocs);
    }

    this.disconnect();

    for (const child of this.subdocs.values()) {
      child.destroy();
    }
    this.subdocs.clear();

    if (this.ownsAwareness) {
      removeAwarenessStates(this.awareness, [this.doc.clientID], this);
      this.awareness.destroy();
    }

    const destroyError = new Error("ConvexProvider was destroyed before sync");
    for (const rejectWaiter of Array.from(this.waitForSyncRejecters)) {
      rejectWaiter(destroyError);
    }
    this.waitForSyncRejecters.clear();

    super.destroy();
  }

  private async sendUpdate(
    mergedV1: Uint8Array,
  ): Promise<{ result: YConvexPushResult; usedLargePush: boolean }> {
    if (mergedV1.byteLength < this.v2EncodeThresholdBytes) {
      const result = await this.client.mutation(this.api.push, {
        docId: this.docId,
        update: toArrayBuffer(mergedV1),
      });
      return { result, usedLargePush: false };
    }

    const v2Bytes = Y.convertUpdateFormatV1ToV2(mergedV1);
    if (v2Bytes.byteLength <= this.maxInlinePushBytes) {
      const result = await this.client.mutation(this.api.push, {
        docId: this.docId,
        update: toArrayBuffer(v2Bytes),
        encoding: "v2",
      });
      return { result, usedLargePush: false };
    }

    if (this.api.generateUploadUrl && this.api.pushLarge) {
      if (!this.fetchFn) {
        throw new Error(
          "ConvexProvider requires a `fetch` implementation to upload large Yjs updates",
        );
      }

      const uploadUrl = await this.client.mutation(this.api.generateUploadUrl, {
        docId: this.docId,
      });
      const response = await this.fetchFn(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: toArrayBuffer(v2Bytes),
      });
      if (!response.ok) {
        throw new Error(`Failed to upload large Yjs update: HTTP ${response.status}`);
      }
      const json: unknown = await response.json();
      const storageId =
        json && typeof json === "object" && "storageId" in json ? json.storageId : undefined;
      if (typeof storageId !== "string" || storageId.length === 0) {
        throw new Error("Large update upload did not return a valid storageId");
      }

      const result = await this.client.action(this.api.pushLarge, {
        docId: this.docId,
        // Convex storage upload endpoint returns a valid Id<"_storage"> string
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        storageId: storageId as GenericId<"_storage">,
        encoding: "v2",
      });
      return { result, usedLargePush: true };
    }

    const result = await this.client.mutation(this.api.push, {
      docId: this.docId,
      update: toArrayBuffer(v2Bytes),
      encoding: "v2",
    });
    return { result, usedLargePush: false };
  }

  private async performSync(): Promise<void> {
    if (this.destroyed || !this.shouldConnect) return;

    const attempt = ++this.syncAttemptId;
    this.setStatus("connecting");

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

      if (!this.readOnly) {
        const localDiff = Y.encodeStateAsUpdate(this.doc, new Uint8Array(result.serverStateVector));
        if (hasUpdateContent(localDiff)) {
          this.pendingUpdates.unshift(localDiff);
          this.emitUnsyncedChangesIfChanged();
        }
      }

      this.subscribePull();
      this.setupAwarenessSync();

      this.setStatus("connected");
      this.setSynced(true);

      if (!this.readOnly && this.pendingUpdates.length > 0) {
        await this.flush();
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

        if (result.needsResync) {
          void this.resync();
          return;
        }

        const updateBytes = new Uint8Array(result.update);
        if (updateBytes.byteLength > 0 && hasUpdateContent(updateBytes)) {
          Y.applyUpdate(this.doc, updateBytes, this);
        }

        if (result.latestSeq > this.appliedSeq) {
          this.appliedSeq = result.latestSeq;
        }
        this.snapshotGeneration = result.snapshotGeneration;

        if (this.appliedSeq - this.subscribedAfterSeq >= this.cursorAdvanceBatchSize) {
          this.subscribedAfterSeq = this.appliedSeq;
          this.subscribePull();
        }
      },
      (error) => {
        if (!this.shouldConnect || this.destroyed) return;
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

        const seenRemote = new Set<number>();
        for (const row of rows) {
          if (row.clientId === this.doc.clientID) continue;
          seenRemote.add(row.clientId);
          const bytes = new Uint8Array(row.update);
          if (bytes.byteLength > 0) {
            applyAwarenessUpdate(this.awareness, bytes, this);
          }
        }

        const removed: number[] = [];
        for (const prevId of this.remoteAwarenessClients) {
          if (!seenRemote.has(prevId)) {
            removed.push(prevId);
          }
        }
        if (removed.length > 0) {
          removeAwarenessStates(this.awareness, removed, this);
        }
        this.remoteAwarenessClients = seenRemote;
      },
      (error) => {
        if (!this.shouldConnect || this.destroyed) return;
        this.emit("connection-error", [error]);
      },
    );

    if (this.canWriteAwareness() && this.awareness.getLocalState() !== null) {
      void this.pushLocalAwareness();
    }

    if (this.awarenessHeartbeatTimer !== undefined) {
      clearInterval(this.awarenessHeartbeatTimer);
    }
    this.awarenessHeartbeatTimer = setInterval(() => {
      if (
        this.shouldConnect &&
        !this.destroyed &&
        this.canWriteAwareness() &&
        this.awareness.getLocalState() !== null
      ) {
        void this.pushLocalAwareness();
      }
    }, this.awarenessHeartbeatMs);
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
    this.awarenessDirty = true;
    if (this.awarenessThrottleTimer !== undefined) return;

    this.awarenessThrottleTimer = setTimeout(() => {
      this.awarenessThrottleTimer = undefined;
      if (this.awarenessDirty) {
        this.awarenessDirty = false;
        void this.pushLocalAwareness();
      }
    }, this.awarenessThrottleMs);
  }

  private async pushLocalAwareness(): Promise<void> {
    if (!this.canWriteAwareness() || !this.api.pushAwareness) return;
    const localState = this.awareness.getLocalState();
    if (localState === null) {
      if (this.api.removeAwareness) {
        await this.client
          .mutation(this.api.removeAwareness, {
            docId: this.docId,
            clientId: this.doc.clientID,
          })
          .catch((err) => this.emit("connection-error", [toError(err)]));
      }
      return;
    }

    const encoded = encodeAwarenessUpdate(this.awareness, [this.doc.clientID]);
    await this.client
      .mutation(this.api.pushAwareness, {
        docId: this.docId,
        clientId: this.doc.clientID,
        update: toArrayBuffer(encoded),
      })
      .catch((err) => this.emit("connection-error", [toError(err)]));
  }

  private readonly handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === this || this.destroyed) return;

    this.broadcastMessage({ type: "sync", update });

    if (this.readOnly) return;

    this.pendingUpdates.push(update);
    this.emitUnsyncedChangesIfChanged();

    if (!this.syncedState || !this.shouldConnect) return;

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
    this.emit("awareness", [this.awareness.getStates() as Map<number, Record<string, unknown>>]);

    if (origin === this || this.destroyed) return;

    const changedClients = [...added, ...updated, ...removed];
    if (changedClients.length === 0) return;

    const encoded = encodeAwarenessUpdate(this.awareness, changedClients);
    this.broadcastMessage({ type: "awareness", update: encoded });

    if (changedClients.includes(this.doc.clientID)) {
      if (this.awareness.getLocalState() === null) {
        if (this.syncAwarenessEnabled && this.api.removeAwareness && this.shouldConnect) {
          void this.client
            .mutation(this.api.removeAwareness, {
              docId: this.docId,
              clientId: this.doc.clientID,
            })
            .catch(() => undefined);
        }
      } else {
        this.scheduleAwarenessPush();
      }
    }
  };

  private readonly handleSubdocs = ({
    added,
    removed,
    loaded,
  }: {
    added: Set<Y.Doc>;
    removed: Set<Y.Doc>;
    loaded: Set<Y.Doc>;
  }): void => {
    for (const subdoc of removed) {
      const existing = this.subdocs.get(subdoc.guid);
      if (existing) {
        existing.destroy();
        this.subdocs.delete(subdoc.guid);
      }
    }

    for (const subdoc of added) {
      if (subdoc.shouldLoad) {
        this.attachSubdoc(subdoc);
      }
    }

    for (const subdoc of loaded) {
      this.attachSubdoc(subdoc);
    }
  };

  private attachLoadedSubdocs(): void {
    if (!this.syncSubdocs) return;
    for (const subdoc of this.doc.subdocs) {
      if (subdoc.shouldLoad) {
        this.attachSubdoc(subdoc);
      }
    }
  }

  private attachSubdoc(subdoc: Y.Doc): void {
    if (this.subdocs.has(subdoc.guid) || this.destroyed) return;
    const childDocId = this.mapSubdocId(this.docId, subdoc);
    const childProvider = new ConvexProvider(this.client, this.api, childDocId, subdoc, {
      connect: this.shouldConnect,
      awareness: this.syncAwarenessEnabled,
      readOnly: this.readOnly,
      awarenessWriteInReadOnly: this.awarenessWriteInReadOnly,
      batchIntervalMs: this.batchIntervalMs,
      awarenessThrottleMs: this.awarenessThrottleMs,
      awarenessHeartbeatMs: this.awarenessHeartbeatMs,
      cursorAdvanceBatchSize: this.cursorAdvanceBatchSize,
      disableBc: this.disableBc,
      bcChannelPrefix: this.bcChannelPrefix,
      subdocs: this.syncSubdocs,
      subdocId: this.mapSubdocId,
      maxRetryDelayMs: this.maxRetryDelayMs,
      v2EncodeThresholdBytes: this.v2EncodeThresholdBytes,
      maxInlinePushBytes: this.maxInlinePushBytes,
      fetch: this.fetchFn,
    });
    this.subdocs.set(subdoc.guid, childProvider);
    this.emit("subdoc-provider", [{ guid: subdoc.guid, subdoc, provider: childProvider }]);
  }

  private setupBroadcastChannel(): void {
    if (this.disableBc || typeof globalThis.BroadcastChannel !== "function" || this.bc) {
      return;
    }

    const channel = new globalThis.BroadcastChannel(`${this.bcChannelPrefix}:${this.docId}`);
    channel.addEventListener("message", (event: MessageEvent<BroadcastMessage>) => {
      if (this.destroyed) return;
      const msg = event.data;
      if (!msg || typeof msg !== "object") return;

      if (msg.type === "sync" && msg.update) {
        const bytes = new Uint8Array(msg.update);
        if (bytes.byteLength > 0) {
          Y.applyUpdate(this.doc, bytes, this);
        }
      } else if (msg.type === "sync-request" && msg.stateVector) {
        const remoteSv = new Uint8Array(msg.stateVector);
        const diff = Y.encodeStateAsUpdate(this.doc, remoteSv);
        if (hasUpdateContent(diff)) {
          this.broadcastMessage({ type: "sync", update: diff });
        }
        if (this.awareness.getLocalState() !== null) {
          const awUpdate = encodeAwarenessUpdate(this.awareness, [this.doc.clientID]);
          this.broadcastMessage({ type: "awareness", update: awUpdate });
        }
      } else if (msg.type === "awareness" && msg.update) {
        const bytes = new Uint8Array(msg.update);
        if (bytes.byteLength > 0) {
          applyAwarenessUpdate(this.awareness, bytes, this);
        }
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
    if (this.pendingUpdates.length > 0 && !this.readOnly) {
      void this.flush();
    }
    if (this.syncAwarenessEnabled && this.api.removeAwareness) {
      void this.client
        .mutation(this.api.removeAwareness, {
          docId: this.docId,
          clientId: this.doc.clientID,
        })
        .catch(() => undefined);
    }
  };

  private attachBrowserListeners(): void {
    if (typeof globalThis.addEventListener !== "function") return;
    globalThis.addEventListener("online", this.handleOnline);
    globalThis.addEventListener("offline", this.handleOffline);
    globalThis.addEventListener("pagehide", this.handlePageHide);
  }

  private detachBrowserListeners(): void {
    if (typeof globalThis.removeEventListener !== "function") return;
    globalThis.removeEventListener("online", this.handleOnline);
    globalThis.removeEventListener("offline", this.handleOffline);
    globalThis.removeEventListener("pagehide", this.handlePageHide);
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
  }
}

export { Awareness } from "y-protocols/awareness";
