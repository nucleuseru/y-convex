import {
  actionGeneric,
  createFunctionHandle,
  mutationGeneric,
  queryGeneric,
  type FunctionReference,
  type GenericActionCtx,
  type GenericDataModel,
  type GenericMutationCtx,
  type GenericQueryCtx,
} from "convex/server";
import { v } from "convex/values";
import * as Y from "yjs";

import type { ComponentApi } from "../component/_generated/component";

const encodingValidator = v.union(v.literal("v1"), v.literal("v2"));
const DEFAULT_MAX_UPDATE_BYTES = 512 * 1024;
const DEFAULT_MAX_LARGE_UPDATE_BYTES = 16 * 1024 * 1024;
const STAGE_CHUNK_BYTES = 512 * 1024;

type AnyQueryCtx = GenericQueryCtx<GenericDataModel>;
type AnyMutationCtx = GenericMutationCtx<GenericDataModel>;
type AnyActionCtx = GenericActionCtx<GenericDataModel>;
type AnyAuthCtx = AnyQueryCtx | AnyMutationCtx | AnyActionCtx;

type RunQueryCtx = Pick<AnyQueryCtx, "runQuery">;
type RunMutationCtx = Pick<AnyMutationCtx, "runMutation">;
type RunActionCtx = Pick<AnyActionCtx, "runAction" | "runMutation" | "runQuery">;

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function hasUpdateContentV1(update: Uint8Array): boolean {
  if (update.byteLength === 0) return false;
  const decoded = Y.decodeUpdate(update);
  if (decoded.structs.length > 0) return true;
  for (const items of decoded.ds.clients.values()) {
    if (items.length > 0) return true;
  }
  return false;
}

export type StoreDocumentPayload = {
  docId: string;
  seq: number;
  snapshotGeneration: number;
};

export type StoreDocumentReference = FunctionReference<
  "action" | "mutation",
  "internal" | "public",
  StoreDocumentPayload
>;

export interface ExposeApiOptions {
  /**
   * Unified authorization guard called for both read and write operations.
   * Throw an error to deny access.
   */
  auth?: (ctx: AnyAuthCtx, docId: string, mode: "read" | "write") => Promise<void> | void;
  /**
   * Called before read operations (`init`, `pull`, `pullAwareness`, `listVersions`, `getVersionState`).
   * Throw an error to deny read access.
   */
  checkRead?: (ctx: AnyQueryCtx | AnyActionCtx, docId: string) => Promise<void> | void;
  /**
   * Called before write operations (`push`, `generateUploadUrl`, `pushLarge`, `pushAwareness`,
   * `removeAwareness`, `saveVersion`, `restoreVersion`, `deleteVersion`).
   * Throw an error to deny write access (for example, to enforce read-only permissions).
   */
  checkWrite?: (ctx: AnyMutationCtx | AnyActionCtx, docId: string) => Promise<void> | void;
  /**
   * Called during `init` only when a document does not yet exist.
   * Mutate `doc` directly to seed initial content; persisted atomically so concurrent
   * first-load callers never double-seed. Does not trigger `onUpdate` or `onStoreDocument`.
   */
  onLoadDocument?: (
    ctx: AnyActionCtx,
    info: {
      docId: string;
      doc: Y.Doc;
    },
  ) => Promise<void> | void;
  /**
   * Pre-commit validator invoked before persisting updates in `push` and `pushLarge`.
   * Throw an error to reject the write.
   */
  beforeUpdate?: (
    ctx: AnyMutationCtx | AnyActionCtx,
    info: {
      docId: string;
      update: Uint8Array;
      encoding: "v1" | "v2";
      isLargePush: boolean;
    },
  ) => Promise<void> | void;
  /**
   * Hook invoked after a non-empty Yjs update is persisted via `push` or `pushLarge`.
   */
  onUpdate?: (
    ctx: AnyMutationCtx | AnyActionCtx,
    info: {
      docId: string;
      update: Uint8Array;
      seq: number;
      snapshotGeneration: number;
      isLargePush: boolean;
    },
  ) => Promise<void> | void;
  /**
   * Internal action or mutation invoked on a debounced schedule after writes settle
   * (`push`, `pushLarge`, `restoreVersion`) so apps can project Yjs docs to Convex tables.
   */
  onStoreDocument?: StoreDocumentReference;
  /** Trailing debounce delay for `onStoreDocument` in ms (default: 2_000). */
  onStoreDocumentDebounceMs?: number;
  /** Maximum wait cap for `onStoreDocument` under continuous edits in ms (default: 10_000). */
  onStoreDocumentMaxWaitMs?: number;
  /** Maximum accepted inline update size in bytes (default: 512 KiB). */
  maxUpdateBytes?: number;
  /** Maximum accepted storage-backed large update size in bytes (default: 16 MiB). */
  maxLargeUpdateBytes?: number;
  /** Incremental update count threshold for automatic compaction (default: 100). */
  compactionThreshold?: number;
  /** Byte threshold above which `init` returns a storage URL instead of inline bytes (default: 512 KiB). */
  inlineThresholdBytes?: number;
  /** Awareness TTL in milliseconds before automatic expiration cleanup (default: 30_000). */
  awarenessTtlMs?: number;
}

async function buildStoreScheduleArg(options: ExposeApiOptions | undefined): Promise<
  | {
      handle: string;
      debounceMs?: number;
      maxWaitMs?: number;
    }
  | undefined
> {
  if (!options?.onStoreDocument) return undefined;
  const handle = await createFunctionHandle(options.onStoreDocument);
  return {
    handle,
    debounceMs: options.onStoreDocumentDebounceMs,
    maxWaitMs: options.onStoreDocumentMaxWaitMs,
  };
}

async function stageBytesInChunks(
  ctx: Pick<RunActionCtx, "runAction">,
  component: ComponentApi,
  bytes: Uint8Array,
): Promise<string[]> {
  const chunkPromises: Array<Promise<string>> = [];
  for (let offset = 0; offset < bytes.byteLength; offset += STAGE_CHUNK_BYTES) {
    const slice = bytes.subarray(offset, Math.min(offset + STAGE_CHUNK_BYTES, bytes.byteLength));
    chunkPromises.push(
      ctx.runAction(component.lib.stageUploadChunk, {
        chunk: toArrayBuffer(slice),
      }),
    );
  }
  return await Promise.all(chunkPromises);
}

async function assertRead(
  options: ExposeApiOptions | undefined,
  ctx: AnyQueryCtx | AnyActionCtx,
  docId: string,
) {
  if (options?.auth) {
    await options.auth(ctx, docId, "read");
  }
  if (options?.checkRead) {
    await options.checkRead(ctx, docId);
  }
}

async function assertWrite(
  options: ExposeApiOptions | undefined,
  ctx: AnyMutationCtx | AnyActionCtx,
  docId: string,
) {
  if (options?.auth) {
    await options.auth(ctx, docId, "write");
  }
  if (options?.checkWrite) {
    await options.checkWrite(ctx, docId);
  }
}

export const exposeApi = (component: ComponentApi, options?: ExposeApiOptions) => {
  const init = actionGeneric({
    args: {
      docId: v.string(),
      stateVector: v.bytes(),
    },
    returns: v.object({
      update: v.union(v.bytes(), v.null()),
      updateUrl: v.union(v.string(), v.null()),
      updateEncoding: encodingValidator,
      serverStateVector: v.bytes(),
      latestSeq: v.number(),
      snapshotGeneration: v.number(),
      gcDisabled: v.boolean(),
    }),
    handler: async (ctx, args) => {
      await assertRead(options, ctx, args.docId);

      if (options?.onLoadDocument) {
        const existingMeta = await ctx.runQuery(component.lib.getDocMeta, {
          docId: args.docId,
        });
        if (!existingMeta) {
          const seedDoc = new Y.Doc();
          let seedV1: Uint8Array;
          try {
            await options.onLoadDocument(ctx, { docId: args.docId, doc: seedDoc });
            seedV1 = Y.encodeStateAsUpdate(seedDoc);
          } finally {
            seedDoc.destroy();
          }

          if (hasUpdateContentV1(seedV1)) {
            const maxInline = options.maxUpdateBytes ?? DEFAULT_MAX_UPDATE_BYTES;
            if (seedV1.byteLength <= maxInline) {
              await ctx.runMutation(component.lib.seedIfEmpty, {
                docId: args.docId,
                update: toArrayBuffer(seedV1),
                maxUpdateBytes: maxInline,
              });
            } else {
              const seedV2 = Y.convertUpdateFormatV1ToV2(seedV1);
              const chunkFileIds = await stageBytesInChunks(ctx, component, seedV2);
              await ctx.runAction(component.lib.seedLargeIfEmptyFromChunks, {
                docId: args.docId,
                chunkFileIds,
                encoding: "v2",
                maxLargeUpdateBytes: options.maxLargeUpdateBytes,
              });
            }
          }
        }
      }

      return await ctx.runAction(component.lib.init, {
        docId: args.docId,
        stateVector: args.stateVector,
        compactionThreshold: options?.compactionThreshold,
        inlineThresholdBytes: options?.inlineThresholdBytes,
      });
    },
  });

  const push = mutationGeneric({
    args: {
      docId: v.string(),
      update: v.bytes(),
      encoding: v.optional(encodingValidator),
    },
    returns: v.object({
      seq: v.number(),
      snapshotGeneration: v.number(),
      inserted: v.boolean(),
    }),
    handler: async (ctx, args) => {
      await assertWrite(options, ctx, args.docId);
      const updateBytes = new Uint8Array(args.update);
      const encoding = args.encoding ?? "v1";

      if (options?.beforeUpdate) {
        await options.beforeUpdate(ctx, {
          docId: args.docId,
          update: updateBytes,
          encoding,
          isLargePush: false,
        });
      }

      const onStoreDocument = await buildStoreScheduleArg(options);
      const result = await ctx.runMutation(component.lib.push, {
        docId: args.docId,
        update: args.update,
        encoding,
        maxUpdateBytes: options?.maxUpdateBytes,
        compactionThreshold: options?.compactionThreshold,
        onStoreDocument,
      });
      if (result.inserted && options?.onUpdate) {
        await options.onUpdate(ctx, {
          docId: args.docId,
          update: updateBytes,
          seq: result.seq,
          snapshotGeneration: result.snapshotGeneration,
          isLargePush: false,
        });
      }
      return result;
    },
  });

  const generateUploadUrl = mutationGeneric({
    args: {
      docId: v.string(),
    },
    returns: v.string(),
    handler: async (ctx, args) => {
      await assertWrite(options, ctx, args.docId);
      return await ctx.storage.generateUploadUrl();
    },
  });

  const pushLarge = actionGeneric({
    args: {
      docId: v.string(),
      storageId: v.id("_storage"),
      encoding: v.optional(encodingValidator),
    },
    returns: v.object({
      seq: v.number(),
      snapshotGeneration: v.number(),
      inserted: v.boolean(),
    }),
    handler: async (ctx, args) => {
      await assertWrite(options, ctx, args.docId);
      try {
        const blob = await ctx.storage.get(args.storageId);
        if (!blob) {
          throw new Error(`Uploaded update blob not found: ${args.storageId}`);
        }
        const maxLarge = options?.maxLargeUpdateBytes ?? DEFAULT_MAX_LARGE_UPDATE_BYTES;
        if (blob.size > maxLarge) {
          throw new Error(
            `Large update size (${blob.size} bytes) exceeds maximum allowed (${maxLarge} bytes)`,
          );
        }

        const updateBytes = new Uint8Array(await blob.arrayBuffer());
        const encoding = args.encoding ?? "v2";

        if (options?.beforeUpdate) {
          await options.beforeUpdate(ctx, {
            docId: args.docId,
            update: updateBytes,
            encoding,
            isLargePush: true,
          });
        }

        const chunkFileIds = await stageBytesInChunks(ctx, component, updateBytes);
        const onStoreDocument = await buildStoreScheduleArg(options);
        const result = await ctx.runAction(component.lib.pushLargeFromChunks, {
          docId: args.docId,
          chunkFileIds,
          encoding,
          maxLargeUpdateBytes: maxLarge,
          onStoreDocument,
        });

        if (result.inserted && options?.onUpdate) {
          await options.onUpdate(ctx, {
            docId: args.docId,
            update: updateBytes,
            seq: result.seq,
            snapshotGeneration: result.snapshotGeneration,
            isLargePush: true,
          });
        }

        return result;
      } finally {
        await ctx.storage.delete(args.storageId).catch(() => undefined);
      }
    },
  });

  const pull = queryGeneric({
    args: {
      docId: v.string(),
      afterSeq: v.optional(v.number()),
      snapshotGeneration: v.optional(v.number()),
    },
    returns: v.object({
      update: v.bytes(),
      latestSeq: v.number(),
      snapshotGeneration: v.number(),
      needsResync: v.boolean(),
    }),
    handler: async (ctx, args) => {
      await assertRead(options, ctx, args.docId);
      return await ctx.runQuery(component.lib.pull, args);
    },
  });

  const pushAwareness = mutationGeneric({
    args: {
      docId: v.string(),
      clientId: v.number(),
      update: v.bytes(),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
      await assertWrite(options, ctx, args.docId);
      return await ctx.runMutation(component.awareness.pushAwareness, {
        ...args,
        ttlMs: options?.awarenessTtlMs,
      });
    },
  });

  const pullAwareness = queryGeneric({
    args: {
      docId: v.string(),
    },
    returns: v.array(
      v.object({
        clientId: v.number(),
        update: v.bytes(),
        updatedAt: v.number(),
      }),
    ),
    handler: async (ctx, args) => {
      await assertRead(options, ctx, args.docId);
      return await ctx.runQuery(component.awareness.pullAwareness, args);
    },
  });

  const removeAwareness = mutationGeneric({
    args: {
      docId: v.string(),
      clientId: v.number(),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
      await assertWrite(options, ctx, args.docId);
      return await ctx.runMutation(component.awareness.removeAwareness, args);
    },
  });

  const saveVersion = actionGeneric({
    args: {
      docId: v.string(),
      name: v.optional(v.string()),
      description: v.optional(v.string()),
      createdBy: v.optional(v.string()),
    },
    returns: v.object({
      versionId: v.string(),
      docId: v.string(),
      name: v.optional(v.string()),
      description: v.optional(v.string()),
      createdBy: v.optional(v.string()),
      createdAt: v.number(),
      seq: v.number(),
    }),
    handler: async (ctx, args) => {
      await assertWrite(options, ctx, args.docId);
      return await ctx.runAction(component.versions.saveVersion, args);
    },
  });

  const listVersions = queryGeneric({
    args: {
      docId: v.string(),
      limit: v.optional(v.number()),
    },
    returns: v.array(
      v.object({
        versionId: v.string(),
        docId: v.string(),
        name: v.optional(v.string()),
        description: v.optional(v.string()),
        createdBy: v.optional(v.string()),
        createdAt: v.number(),
        seq: v.number(),
      }),
    ),
    handler: async (ctx, args) => {
      await assertRead(options, ctx, args.docId);
      return await ctx.runQuery(component.versions.listVersions, args);
    },
  });

  const getVersionState = actionGeneric({
    args: {
      docId: v.string(),
      versionId: v.string(),
      format: v.optional(encodingValidator),
    },
    returns: v.union(
      v.null(),
      v.object({
        versionId: v.string(),
        docId: v.string(),
        name: v.optional(v.string()),
        description: v.optional(v.string()),
        createdBy: v.optional(v.string()),
        createdAt: v.number(),
        seq: v.number(),
        state: v.bytes(),
        encoding: encodingValidator,
        yjsSnapshot: v.bytes(),
      }),
    ),
    handler: async (ctx, args) => {
      await assertRead(options, ctx, args.docId);
      return await ctx.runAction(component.versions.getVersionState, args);
    },
  });

  const restoreVersion = actionGeneric({
    args: {
      docId: v.string(),
      versionId: v.string(),
      compensatingUpdate: v.optional(v.bytes()),
    },
    returns: v.object({
      docId: v.string(),
      seq: v.number(),
      snapshotGeneration: v.number(),
    }),
    handler: async (ctx, args) => {
      await assertWrite(options, ctx, args.docId);
      const onStoreDocument = await buildStoreScheduleArg(options);
      return await ctx.runAction(component.versions.restoreVersion, {
        ...args,
        onStoreDocument,
      });
    },
  });

  const deleteVersion = mutationGeneric({
    args: {
      docId: v.string(),
      versionId: v.string(),
    },
    returns: v.boolean(),
    handler: async (ctx, args) => {
      await assertWrite(options, ctx, args.docId);
      return await ctx.runMutation(component.versions.deleteVersion, args);
    },
  });

  return {
    init,
    push,
    generateUploadUrl,
    pushLarge,
    pull,
    pushAwareness,
    pullAwareness,
    removeAwareness,
    saveVersion,
    listVersions,
    getVersionState,
    restoreVersion,
    deleteVersion,
  };
};

export interface YConvexOptions {
  maxUpdateBytes?: number;
  compactionThreshold?: number;
}

/**
 * Server-side client for reading, mutating, exporting, cloning, versioning,
 * and deleting Yjs documents directly from Convex backend functions (queries,
 * mutations, actions, crons, AI agents, or webhooks).
 */
export class YConvex {
  constructor(
    private readonly component: ComponentApi,
    private readonly options?: YConvexOptions,
  ) {}

  async getDocState(
    ctx: Pick<RunActionCtx, "runAction">,
    docId: string,
    options?: { format?: "v1" | "v2" },
  ) {
    const res = await ctx.runAction(this.component.lib.getDocState, {
      docId,
      format: options?.format,
    });
    return {
      state: new Uint8Array(res.state),
      stateVector: new Uint8Array(res.stateVector),
      encoding: res.encoding,
      seq: res.seq,
      snapshotGeneration: res.snapshotGeneration,
      gcDisabled: res.gcDisabled,
    };
  }

  /**
   * Hydrates and returns a live `Y.Doc` on the Convex server.
   * Useful for extracting plain text/JSON for search indexing, RAG, or previews.
   */
  async getDoc(
    ctx: Pick<RunActionCtx, "runAction">,
    docId: string,
    options?: { gc?: boolean },
  ): Promise<Y.Doc> {
    const res = await this.getDocState(ctx, docId, { format: "v2" });
    const doc = new Y.Doc({ gc: options?.gc ?? !res.gcDisabled });
    if (res.state.byteLength > 0) {
      Y.applyUpdateV2(doc, res.state);
    }
    return doc;
  }

  /**
   * Pushes a raw Yjs update directly from the server into a collaborative document.
   */
  async applyUpdate(
    ctx: RunMutationCtx,
    docId: string,
    update: Uint8Array,
    options?: { encoding?: "v1" | "v2" },
  ) {
    return await ctx.runMutation(this.component.lib.push, {
      docId,
      update: toArrayBuffer(update),
      encoding: options?.encoding,
      maxUpdateBytes: this.options?.maxUpdateBytes,
      compactionThreshold: this.options?.compactionThreshold,
    });
  }

  /**
   * Loads the document, executes a server-side mutation callback on the hydrated `Y.Doc`,
   * computes the minimal CRDT diff, and persists it for all connected clients.
   */
  async mutateDoc(
    ctx: RunActionCtx,
    docId: string,
    mutate: (doc: Y.Doc) => void,
    options?: { gc?: boolean },
  ) {
    const doc = await this.getDoc(ctx, docId, options);
    const beforeSv = Y.encodeStateVector(doc);
    doc.transact(() => {
      mutate(doc);
    }, "y-convex-server");
    const diff = Y.encodeStateAsUpdate(doc, beforeSv);
    const result = await this.applyUpdate(ctx, docId, diff);
    return {
      doc,
      ...result,
    };
  }

  async getDocMeta(ctx: RunQueryCtx, docId: string) {
    return await ctx.runQuery(this.component.lib.getDocMeta, { docId });
  }

  async setDocConfig(ctx: RunMutationCtx, docId: string, config: { gcDisabled: boolean }) {
    return await ctx.runMutation(this.component.lib.setDocConfig, {
      docId,
      gcDisabled: config.gcDisabled,
    });
  }

  async deleteDoc(ctx: RunMutationCtx, docId: string) {
    return await ctx.runMutation(this.component.lib.deleteDoc, { docId });
  }

  async cloneDoc(
    ctx: Pick<RunActionCtx, "runAction">,
    sourceDocId: string,
    targetDocId: string,
    options?: { gcDisabled?: boolean },
  ) {
    return await ctx.runAction(this.component.lib.cloneDoc, {
      sourceDocId,
      targetDocId,
      gcDisabled: options?.gcDisabled,
    });
  }

  async exportState(
    ctx: Pick<RunActionCtx, "runAction">,
    docId: string,
    format: "v1" | "v2" = "v1",
  ): Promise<Uint8Array> {
    const { state } = await this.getDocState(ctx, docId, { format });
    return state;
  }

  async importState(
    ctx: RunMutationCtx,
    docId: string,
    state: Uint8Array,
    format: "v1" | "v2" = "v1",
  ) {
    return await this.applyUpdate(ctx, docId, state, { encoding: format });
  }

  async saveVersion(
    ctx: Pick<RunActionCtx, "runAction">,
    docId: string,
    meta?: { name?: string; description?: string; createdBy?: string },
  ) {
    return await ctx.runAction(this.component.versions.saveVersion, {
      docId,
      name: meta?.name,
      description: meta?.description,
      createdBy: meta?.createdBy,
    });
  }

  async listVersions(ctx: RunQueryCtx, docId: string, options?: { limit?: number }) {
    return await ctx.runQuery(this.component.versions.listVersions, {
      docId,
      limit: options?.limit,
    });
  }

  async getVersionState(
    ctx: Pick<RunActionCtx, "runAction">,
    versionId: string,
    options?: { docId?: string; format?: "v1" | "v2" },
  ) {
    const res = await ctx.runAction(this.component.versions.getVersionState, {
      versionId,
      docId: options?.docId,
      format: options?.format,
    });
    if (!res) return null;
    return {
      ...res,
      state: new Uint8Array(res.state),
      yjsSnapshot: new Uint8Array(res.yjsSnapshot),
    };
  }

  async getVersionDoc(
    ctx: Pick<RunActionCtx, "runAction">,
    versionId: string,
    options?: { docId?: string; gc?: boolean },
  ): Promise<Y.Doc | null> {
    const res = await this.getVersionState(ctx, versionId, {
      docId: options?.docId,
      format: "v2",
    });
    if (!res) return null;
    const doc = new Y.Doc({ gc: options?.gc ?? true });
    if (res.state.byteLength > 0) {
      Y.applyUpdateV2(doc, res.state);
    }
    return doc;
  }

  async restoreVersion(
    ctx: Pick<RunActionCtx, "runAction">,
    versionId: string,
    options?: { docId?: string; compensatingUpdate?: Uint8Array },
  ) {
    return await ctx.runAction(this.component.versions.restoreVersion, {
      versionId,
      docId: options?.docId,
      compensatingUpdate: options?.compensatingUpdate
        ? toArrayBuffer(options.compensatingUpdate)
        : undefined,
    });
  }

  async deleteVersion(ctx: RunMutationCtx, versionId: string, options?: { docId?: string }) {
    return await ctx.runMutation(this.component.versions.deleteVersion, {
      versionId,
      docId: options?.docId,
    });
  }
}
