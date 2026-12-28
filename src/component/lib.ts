import type { FunctionHandle } from "convex/server";
import { v } from "convex/values";
import * as Y from "yjs";

import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type ActionCtx,
  type MutationCtx,
} from "./_generated/server";
import { encodingValidator, storeDocumentOptionsValidator } from "./schema";
import {
  DEFAULT_COMPACTION_THRESHOLD,
  DEFAULT_INLINE_UPDATE_THRESHOLD,
  DEFAULT_MAX_LARGE_UPDATE_BYTES,
  DEFAULT_MAX_UPDATE_BYTES,
  DEFAULT_STORE_DEBOUNCE_MS,
  DEFAULT_STORE_MAX_WAIT_MS,
  MAX_PULL_BATCH,
  TEMP_STORAGE_TTL_MS,
  concatUint8Arrays,
  diffV2ForClientV1,
  encodeStateVectorFromV2,
  getEmptyUpdateV1,
  hasUpdateContent,
  hasUpdateContentV2,
  isCompactionLockActive,
  isEmptyStateVector,
  mergeSnapshotsAndUpdatesToV2,
  mergeUpdatesV1,
  toArrayBuffer,
  type UpdateEncoding,
} from "./utils";

type StoreDocumentScheduleOptions = {
  handle: string;
  debounceMs?: number;
  maxWaitMs?: number;
};

type StoreDocumentFunctionHandle = FunctionHandle<
  "action" | "mutation",
  { docId: string; seq: number; snapshotGeneration: number }
>;

async function scheduleStoreIfConfigured(
  ctx: MutationCtx,
  docMetaId: Id<"documents">,
  docMeta: {
    docId: string;
    storeJobId?: Id<"_scheduled_functions">;
    storeFirstPendingAt?: number;
  },
  options: StoreDocumentScheduleOptions | undefined,
  now: number,
): Promise<void> {
  if (!options) return;

  if (docMeta.storeJobId) {
    await ctx.scheduler.cancel(docMeta.storeJobId).catch(() => undefined);
  }

  const debounceMs = Math.max(0, options.debounceMs ?? DEFAULT_STORE_DEBOUNCE_MS);
  const maxWaitMs = Math.max(debounceMs, options.maxWaitMs ?? DEFAULT_STORE_MAX_WAIT_MS);
  const firstPendingAt = docMeta.storeFirstPendingAt ?? now;
  const elapsed = Math.max(0, now - firstPendingAt);
  const remainingMaxWait = Math.max(0, maxWaitMs - elapsed);
  const delay = Math.min(debounceMs, remainingMaxWait);

  const jobId = await ctx.scheduler.runAfter(delay, internal.lib.executeScheduledStore, {
    docId: docMeta.docId,
    handle: options.handle,
  });

  await ctx.db.patch(docMetaId, {
    storeJobId: jobId,
    storeFirstPendingAt: firstPendingAt,
  });
}

const docMetaPublicValidator = v.object({
  docId: v.string(),
  seq: v.number(),
  snapshotGeneration: v.number(),
  pendingUpdateCount: v.number(),
  gcDisabled: v.boolean(),
  updatedAt: v.number(),
});

export const init = action({
  args: {
    docId: v.string(),
    stateVector: v.bytes(),
    compactionThreshold: v.optional(v.number()),
    inlineThresholdBytes: v.optional(v.number()),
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
  handler: async (
    ctx,
    args,
  ): Promise<{
    update: ArrayBuffer | null;
    updateUrl: string | null;
    updateEncoding: UpdateEncoding;
    serverStateVector: ArrayBuffer;
    latestSeq: number;
    snapshotGeneration: number;
    gcDisabled: boolean;
  }> => {
    const threshold = args.compactionThreshold ?? DEFAULT_COMPACTION_THRESHOLD;
    const inlineLimit = args.inlineThresholdBytes ?? DEFAULT_INLINE_UPDATE_THRESHOLD;

    const { mergedV2, updates, snapshots, docMeta } = await loadDocStateV2(ctx, args.docId);

    if (updates.length >= threshold) {
      await ctx.runMutation(internal.lib.requestCompaction, {
        docId: args.docId,
        compactionThreshold: threshold,
      });
    }

    const clientSv = new Uint8Array(args.stateVector);
    const serverStateVector = encodeStateVectorFromV2(mergedV2);
    const latestSeq = docMeta?.seq ?? 0;
    const snapshotGeneration = docMeta?.snapshotGeneration ?? 0;
    const gcDisabled = docMeta?.gcDisabled ?? false;

    // Fast path: fresh client with a single large V2 snapshot and no pending updates
    if (
      isEmptyStateVector(clientSv) &&
      updates.length === 0 &&
      snapshots.length === 1 &&
      mergedV2.byteLength > inlineLimit
    ) {
      const snapshotUrl = await ctx.storage.getUrl(snapshots[0].fileId);
      if (snapshotUrl) {
        return {
          update: null,
          updateUrl: snapshotUrl,
          updateEncoding: "v2",
          serverStateVector: toArrayBuffer(serverStateVector),
          latestSeq,
          snapshotGeneration,
          gcDisabled,
        };
      }
    }

    const diffV1 = diffV2ForClientV1(mergedV2, clientSv);

    if (diffV1.byteLength <= inlineLimit) {
      return {
        update: toArrayBuffer(diffV1),
        updateUrl: null,
        updateEncoding: "v1",
        serverStateVector: toArrayBuffer(serverStateVector),
        latestSeq,
        snapshotGeneration,
        gcDisabled,
      };
    }

    // Large diff offload: store V2-compressed diff in Convex Storage with automatic TTL cleanup
    const diffV2 = Y.diffUpdateV2(
      mergedV2,
      clientSv.byteLength === 0 ? new Uint8Array([0]) : clientSv,
    );
    const tempFileId = await ctx.storage.store(new Blob([toArrayBuffer(diffV2)]));
    const updateUrl = await ctx.storage.getUrl(tempFileId);

    await ctx.scheduler.runAfter(TEMP_STORAGE_TTL_MS, internal.lib.deleteTempFile, {
      fileId: tempFileId,
    });

    if (!updateUrl) {
      await ctx.storage.delete(tempFileId);
      return {
        update: toArrayBuffer(diffV1),
        updateUrl: null,
        updateEncoding: "v1",
        serverStateVector: toArrayBuffer(serverStateVector),
        latestSeq,
        snapshotGeneration,
        gcDisabled,
      };
    }

    return {
      update: null,
      updateUrl,
      updateEncoding: "v2",
      serverStateVector: toArrayBuffer(serverStateVector),
      latestSeq,
      snapshotGeneration,
      gcDisabled,
    };
  },
});

export const push = mutation({
  args: {
    docId: v.string(),
    update: v.bytes(),
    maxUpdateBytes: v.optional(v.number()),
    compactionThreshold: v.optional(v.number()),
    encoding: v.optional(encodingValidator),
    onStoreDocument: v.optional(storeDocumentOptionsValidator),
  },
  returns: v.object({
    seq: v.number(),
    snapshotGeneration: v.number(),
    inserted: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const maxBytes = args.maxUpdateBytes ?? DEFAULT_MAX_UPDATE_BYTES;
    const threshold = args.compactionThreshold ?? DEFAULT_COMPACTION_THRESHOLD;

    let v1Bytes: Uint8Array = new Uint8Array(args.update);
    if (args.encoding === "v2") {
      if (v1Bytes.byteLength > maxBytes * 2) {
        throw new Error(
          `Update size (${v1Bytes.byteLength} bytes) exceeds maximum allowed (${maxBytes * 2} bytes)`,
        );
      }
      v1Bytes = Y.convertUpdateFormatV2ToV1(v1Bytes);
    }

    if (v1Bytes.byteLength > maxBytes) {
      throw new Error(
        `Update size (${v1Bytes.byteLength} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
      );
    }

    const existingDoc = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    if (!hasUpdateContent(v1Bytes)) {
      return {
        seq: existingDoc?.seq ?? 0,
        snapshotGeneration: existingDoc?.snapshotGeneration ?? 0,
        inserted: false,
      };
    }

    const now = Date.now();
    let nextSeq: number;
    let nextPending: number;
    let snapshotGeneration: number;
    let shouldCompact = false;
    let docMetaId: Id<"documents">;

    if (existingDoc) {
      nextSeq = existingDoc.seq + 1;
      nextPending = existingDoc.pendingUpdateCount + 1;
      snapshotGeneration = existingDoc.snapshotGeneration;
      docMetaId = existingDoc._id;

      const lockActive = isCompactionLockActive(existingDoc.compactingSince, now);
      if (nextPending >= threshold && !lockActive) {
        shouldCompact = true;
      }

      await ctx.db.patch(existingDoc._id, {
        seq: nextSeq,
        pendingUpdateCount: nextPending,
        updatedAt: now,
        ...(shouldCompact ? { compactingSince: now } : {}),
      });
    } else {
      nextSeq = 1;
      nextPending = 1;
      snapshotGeneration = 0;
      shouldCompact = nextPending >= threshold;

      docMetaId = await ctx.db.insert("documents", {
        docId: args.docId,
        seq: nextSeq,
        snapshotGeneration,
        pendingUpdateCount: nextPending,
        compactingSince: shouldCompact ? now : undefined,
        gcDisabled: false,
        updatedAt: now,
      });
    }

    await ctx.db.insert("updates", {
      docId: args.docId,
      seq: nextSeq,
      update: toArrayBuffer(v1Bytes),
    });

    if (shouldCompact) {
      await ctx.scheduler.runAfter(0, internal.lib.compactDocument, {
        docId: args.docId,
        lockTimestamp: now,
        compactionThreshold: threshold,
      });
    }

    await scheduleStoreIfConfigured(
      ctx,
      docMetaId,
      {
        docId: args.docId,
        storeJobId: existingDoc?.storeJobId,
        storeFirstPendingAt: existingDoc?.storeFirstPendingAt,
      },
      args.onStoreDocument,
      now,
    );

    return {
      seq: nextSeq,
      snapshotGeneration,
      inserted: true,
    };
  },
});

/**
 * Atomically seeds a document ONLY if it does not yet exist.
 * Concurrent first-load callers never double-seed.
 */
export const seedIfEmpty = mutation({
  args: {
    docId: v.string(),
    update: v.bytes(),
    encoding: v.optional(encodingValidator),
    maxUpdateBytes: v.optional(v.number()),
  },
  returns: v.object({
    seeded: v.boolean(),
    seq: v.number(),
    snapshotGeneration: v.number(),
  }),
  handler: async (ctx, args) => {
    const existingDoc = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    if (existingDoc) {
      return {
        seeded: false,
        seq: existingDoc.seq,
        snapshotGeneration: existingDoc.snapshotGeneration,
      };
    }

    const maxBytes = args.maxUpdateBytes ?? DEFAULT_MAX_UPDATE_BYTES;
    let v1Bytes: Uint8Array = new Uint8Array(args.update);
    if (args.encoding === "v2") {
      v1Bytes = Y.convertUpdateFormatV2ToV1(v1Bytes);
    }

    if (v1Bytes.byteLength > maxBytes) {
      throw new Error(
        `Seed update size (${v1Bytes.byteLength} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
      );
    }

    if (!hasUpdateContent(v1Bytes)) {
      return { seeded: false, seq: 0, snapshotGeneration: 0 };
    }

    const now = Date.now();
    await ctx.db.insert("documents", {
      docId: args.docId,
      seq: 1,
      snapshotGeneration: 0,
      pendingUpdateCount: 1,
      gcDisabled: false,
      updatedAt: now,
    });
    await ctx.db.insert("updates", {
      docId: args.docId,
      seq: 1,
      update: toArrayBuffer(v1Bytes),
    });

    return { seeded: true, seq: 1, snapshotGeneration: 0 };
  },
});

export const generateUploadUrl = mutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl();
  },
});

export const stageUploadChunk = action({
  args: {
    chunk: v.bytes(),
  },
  returns: v.id("_storage"),
  handler: async (ctx, args) => {
    return await ctx.storage.store(new Blob([args.chunk]));
  },
});

async function commitLargeUpdateBytes(
  ctx: ActionCtx,
  args: {
    docId: string;
    bytes: Uint8Array;
    encoding: UpdateEncoding;
    maxLargeUpdateBytes?: number;
    onStoreDocument?: StoreDocumentScheduleOptions;
  },
): Promise<{ seq: number; snapshotGeneration: number; inserted: boolean }> {
  const maxBytes = args.maxLargeUpdateBytes ?? DEFAULT_MAX_LARGE_UPDATE_BYTES;
  if (args.bytes.byteLength > maxBytes) {
    throw new Error(
      `Large update size (${args.bytes.byteLength} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
    );
  }

  const incomingV2 = args.encoding === "v2" ? args.bytes : Y.convertUpdateFormatV1ToV2(args.bytes);

  if (!hasUpdateContentV2(incomingV2)) {
    const existing: {
      docMeta: Doc<"documents"> | null;
    } = await ctx.runQuery(internal.lib.getData, { docId: args.docId });
    return {
      seq: existing.docMeta?.seq ?? 0,
      snapshotGeneration: existing.docMeta?.snapshotGeneration ?? 0,
      inserted: false,
    };
  }

  const { mergedV2, updates, snapshots } = await loadDocStateV2(ctx, args.docId);
  const nextMergedV2 = Y.mergeUpdatesV2([mergedV2, incomingV2]);
  const snapshotFileId = await ctx.storage.store(new Blob([toArrayBuffer(nextMergedV2)]));

  try {
    const committed: { seq: number; snapshotGeneration: number } = await ctx.runMutation(
      internal.lib.commitLargeSnapshot,
      {
        docId: args.docId,
        fileId: snapshotFileId,
        replacedUpdateIds: updates.map((u) => u._id),
        replacedSnapshotIds: snapshots.map((s) => s._id),
        onStoreDocument: args.onStoreDocument,
      },
    );
    return {
      seq: committed.seq,
      snapshotGeneration: committed.snapshotGeneration,
      inserted: true,
    };
  } catch (error) {
    await ctx.storage.delete(snapshotFileId).catch(() => undefined);
    throw error;
  }
}

export const pushLarge = action({
  args: {
    docId: v.string(),
    storageId: v.id("_storage"),
    encoding: v.optional(encodingValidator),
    maxLargeUpdateBytes: v.optional(v.number()),
    onStoreDocument: v.optional(storeDocumentOptionsValidator),
  },
  returns: v.object({
    seq: v.number(),
    snapshotGeneration: v.number(),
    inserted: v.boolean(),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{ seq: number; snapshotGeneration: number; inserted: boolean }> => {
    try {
      const blob = await ctx.storage.get(args.storageId);
      if (!blob) {
        throw new Error(`Uploaded update blob not found: ${args.storageId}`);
      }
      const maxBytes = args.maxLargeUpdateBytes ?? DEFAULT_MAX_LARGE_UPDATE_BYTES;
      if (blob.size > maxBytes) {
        throw new Error(
          `Large update size (${blob.size} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
        );
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return await commitLargeUpdateBytes(ctx, {
        docId: args.docId,
        bytes,
        encoding: args.encoding ?? "v2",
        maxLargeUpdateBytes: maxBytes,
        onStoreDocument: args.onStoreDocument,
      });
    } finally {
      await ctx.storage.delete(args.storageId).catch(() => undefined);
    }
  },
});

export const pushLargeFromChunks = action({
  args: {
    docId: v.string(),
    chunkFileIds: v.array(v.id("_storage")),
    encoding: v.optional(encodingValidator),
    maxLargeUpdateBytes: v.optional(v.number()),
    onStoreDocument: v.optional(storeDocumentOptionsValidator),
  },
  returns: v.object({
    seq: v.number(),
    snapshotGeneration: v.number(),
    inserted: v.boolean(),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{ seq: number; snapshotGeneration: number; inserted: boolean }> => {
    try {
      const maxBytes = args.maxLargeUpdateBytes ?? DEFAULT_MAX_LARGE_UPDATE_BYTES;
      const chunks: Uint8Array[] = [];
      let totalSize = 0;

      for (const fileId of args.chunkFileIds) {
        const blob = await ctx.storage.get(fileId);
        if (!blob) {
          throw new Error(`Uploaded chunk blob not found: ${fileId}`);
        }
        totalSize += blob.size;
        if (totalSize > maxBytes) {
          throw new Error(
            `Large update size (${totalSize} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
          );
        }
        chunks.push(new Uint8Array(await blob.arrayBuffer()));
      }

      const bytes = concatUint8Arrays(chunks);
      return await commitLargeUpdateBytes(ctx, {
        docId: args.docId,
        bytes,
        encoding: args.encoding ?? "v2",
        maxLargeUpdateBytes: maxBytes,
        onStoreDocument: args.onStoreDocument,
      });
    } finally {
      await Promise.all(
        args.chunkFileIds.map((id) => ctx.storage.delete(id).catch(() => undefined)),
      );
    }
  },
});

export const seedLargeIfEmptyFromChunks = action({
  args: {
    docId: v.string(),
    chunkFileIds: v.array(v.id("_storage")),
    encoding: v.optional(encodingValidator),
    maxLargeUpdateBytes: v.optional(v.number()),
  },
  returns: v.object({
    seeded: v.boolean(),
    seq: v.number(),
    snapshotGeneration: v.number(),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{ seeded: boolean; seq: number; snapshotGeneration: number }> => {
    try {
      const maxBytes = args.maxLargeUpdateBytes ?? DEFAULT_MAX_LARGE_UPDATE_BYTES;
      const chunks: Uint8Array[] = [];
      let totalSize = 0;
      for (const fileId of args.chunkFileIds) {
        const blob = await ctx.storage.get(fileId);
        if (!blob) {
          throw new Error(`Uploaded seed chunk not found: ${fileId}`);
        }
        totalSize += blob.size;
        if (totalSize > maxBytes) {
          throw new Error(
            `Seed update size (${totalSize} bytes) exceeds maximum allowed (${maxBytes} bytes)`,
          );
        }
        chunks.push(new Uint8Array(await blob.arrayBuffer()));
      }
      const raw = concatUint8Arrays(chunks);
      const v2Bytes = (args.encoding ?? "v2") === "v2" ? raw : Y.convertUpdateFormatV1ToV2(raw);

      if (!hasUpdateContentV2(v2Bytes)) {
        return { seeded: false, seq: 0, snapshotGeneration: 0 };
      }

      const snapshotFileId = await ctx.storage.store(new Blob([toArrayBuffer(v2Bytes)]));
      try {
        const result: { seeded: boolean; seq: number; snapshotGeneration: number } =
          await ctx.runMutation(internal.lib.commitSeedSnapshotIfEmpty, {
            docId: args.docId,
            fileId: snapshotFileId,
          });
        return result;
      } catch (error) {
        await ctx.storage.delete(snapshotFileId).catch(() => undefined);
        throw error;
      }
    } finally {
      await Promise.all(
        args.chunkFileIds.map((id) => ctx.storage.delete(id).catch(() => undefined)),
      );
    }
  },
});

export const pull = query({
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
    const docMeta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    if (!docMeta) {
      return {
        update: toArrayBuffer(getEmptyUpdateV1()),
        latestSeq: 0,
        snapshotGeneration: 0,
        needsResync: false,
      };
    }

    // Detect if compaction moved past the client's known sequence cursor
    if (
      args.snapshotGeneration !== undefined &&
      args.snapshotGeneration !== docMeta.snapshotGeneration
    ) {
      const latestSnapshot = await ctx.db
        .query("snapshots")
        .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
        .first();

      if (
        args.afterSeq === undefined ||
        !latestSnapshot ||
        args.afterSeq < latestSnapshot.upToSeq
      ) {
        return {
          update: toArrayBuffer(getEmptyUpdateV1()),
          latestSeq: docMeta.seq,
          snapshotGeneration: docMeta.snapshotGeneration,
          needsResync: true,
        };
      }
    }

    const afterSeq = args.afterSeq ?? 0;
    const updates = await ctx.db
      .query("updates")
      .withIndex("by_doc_id_and_seq", (q) => q.eq("docId", args.docId).gt("seq", afterSeq))
      .take(MAX_PULL_BATCH);

    // If the client fell more than MAX_PULL_BATCH updates behind, trigger a single merged resync
    if (updates.length === MAX_PULL_BATCH) {
      const lastBatchSeq = updates[updates.length - 1].seq;
      if (lastBatchSeq < docMeta.seq) {
        return {
          update: toArrayBuffer(getEmptyUpdateV1()),
          latestSeq: docMeta.seq,
          snapshotGeneration: docMeta.snapshotGeneration,
          needsResync: true,
        };
      }
    }

    const merged = mergeUpdatesV1(updates.map((u) => new Uint8Array(u.update)));
    const latestSeq =
      updates.length > 0 ? updates[updates.length - 1].seq : Math.max(afterSeq, docMeta.seq);

    return {
      update: toArrayBuffer(merged),
      latestSeq,
      snapshotGeneration: docMeta.snapshotGeneration,
      needsResync: false,
    };
  },
});

export const getDocMeta = query({
  args: {
    docId: v.string(),
  },
  returns: v.union(v.null(), docMetaPublicValidator),
  handler: async (ctx, args) => {
    const meta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
    if (!meta) return null;
    return {
      docId: meta.docId,
      seq: meta.seq,
      snapshotGeneration: meta.snapshotGeneration,
      pendingUpdateCount: meta.pendingUpdateCount,
      gcDisabled: meta.gcDisabled,
      updatedAt: meta.updatedAt,
    };
  },
});

export const setDocConfig = mutation({
  args: {
    docId: v.string(),
    gcDisabled: v.boolean(),
  },
  returns: docMetaPublicValidator,
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        gcDisabled: args.gcDisabled,
        updatedAt: now,
      });
      return {
        docId: existing.docId,
        seq: existing.seq,
        snapshotGeneration: existing.snapshotGeneration,
        pendingUpdateCount: existing.pendingUpdateCount,
        gcDisabled: args.gcDisabled,
        updatedAt: now,
      };
    }

    await ctx.db.insert("documents", {
      docId: args.docId,
      seq: 0,
      snapshotGeneration: 0,
      pendingUpdateCount: 0,
      gcDisabled: args.gcDisabled,
      updatedAt: now,
    });

    return {
      docId: args.docId,
      seq: 0,
      snapshotGeneration: 0,
      pendingUpdateCount: 0,
      gcDisabled: args.gcDisabled,
      updatedAt: now,
    };
  },
});

export const getDocState = action({
  args: {
    docId: v.string(),
    format: v.optional(encodingValidator),
  },
  returns: v.object({
    state: v.bytes(),
    stateVector: v.bytes(),
    encoding: encodingValidator,
    seq: v.number(),
    snapshotGeneration: v.number(),
    gcDisabled: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const format: UpdateEncoding = args.format ?? "v1";
    const { mergedV2, docMeta } = await loadDocStateV2(ctx, args.docId);
    const stateVector = encodeStateVectorFromV2(mergedV2);
    const state = format === "v2" ? mergedV2 : Y.convertUpdateFormatV2ToV1(mergedV2);

    return {
      state: toArrayBuffer(state),
      stateVector: toArrayBuffer(stateVector),
      encoding: format,
      seq: docMeta?.seq ?? 0,
      snapshotGeneration: docMeta?.snapshotGeneration ?? 0,
      gcDisabled: docMeta?.gcDisabled ?? false,
    };
  },
});

export const deleteDoc = mutation({
  args: {
    docId: v.string(),
  },
  returns: v.object({
    deletedUpdates: v.number(),
    deletedSnapshots: v.number(),
    deletedAwareness: v.number(),
    deletedVersions: v.number(),
  }),
  handler: async (ctx, args) => {
    const [docMeta, updates, snapshots, awarenessRows, versions] = await Promise.all([
      ctx.db
        .query("documents")
        .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
        .unique(),
      ctx.db
        .query("updates")
        .withIndex("by_doc_id_and_seq", (q) => q.eq("docId", args.docId))
        .collect(),
      ctx.db
        .query("snapshots")
        .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
        .collect(),
      ctx.db
        .query("awareness")
        .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
        .collect(),
      ctx.db
        .query("versions")
        .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
        .collect(),
    ]);

    const tasks: Array<Promise<unknown>> = [];

    if (docMeta) {
      tasks.push(ctx.db.delete(docMeta._id));
      if (docMeta.storeJobId) {
        tasks.push(ctx.scheduler.cancel(docMeta.storeJobId).catch(() => undefined));
      }
    }
    for (const row of updates) {
      tasks.push(ctx.db.delete(row._id));
    }
    for (const snap of snapshots) {
      tasks.push(ctx.db.delete(snap._id));
      tasks.push(ctx.storage.delete(snap.fileId));
    }
    for (const aw of awarenessRows) {
      tasks.push(ctx.db.delete(aw._id));
      if (aw.cleanupJobId) {
        tasks.push(ctx.scheduler.cancel(aw.cleanupJobId).catch(() => undefined));
      }
    }
    for (const ver of versions) {
      tasks.push(ctx.db.delete(ver._id));
      tasks.push(ctx.storage.delete(ver.stateFileId));
    }

    await Promise.all(tasks);

    return {
      deletedUpdates: updates.length,
      deletedSnapshots: snapshots.length,
      deletedAwareness: awarenessRows.length,
      deletedVersions: versions.length,
    };
  },
});

export const cloneDoc = action({
  args: {
    sourceDocId: v.string(),
    targetDocId: v.string(),
    gcDisabled: v.optional(v.boolean()),
  },
  returns: v.object({
    seq: v.number(),
    snapshotGeneration: v.number(),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{
    seq: number;
    snapshotGeneration: number;
  }> => {
    const { mergedV2, docMeta } = await loadDocStateV2(ctx, args.sourceDocId);
    const fileId = await ctx.storage.store(new Blob([toArrayBuffer(mergedV2)]));
    try {
      const result: { seq: number; snapshotGeneration: number } = await ctx.runMutation(
        internal.lib.replaceDocWithSnapshot,
        {
          docId: args.targetDocId,
          fileId,
          gcDisabled: args.gcDisabled ?? docMeta?.gcDisabled ?? false,
        },
      );
      return result;
    } catch (error) {
      await ctx.storage.delete(fileId);
      throw error;
    }
  },
});

export const getData = internalQuery({
  args: {
    docId: v.string(),
  },
  returns: v.object({
    docMeta: v.union(
      v.null(),
      v.object({
        _id: v.id("documents"),
        _creationTime: v.number(),
        docId: v.string(),
        seq: v.number(),
        snapshotGeneration: v.number(),
        pendingUpdateCount: v.number(),
        compactingSince: v.optional(v.number()),
        gcDisabled: v.boolean(),
        updatedAt: v.number(),
        storeJobId: v.optional(v.id("_scheduled_functions")),
        storeFirstPendingAt: v.optional(v.number()),
      }),
    ),
    snapshots: v.array(
      v.object({
        _id: v.id("snapshots"),
        _creationTime: v.number(),
        docId: v.string(),
        fileId: v.id("_storage"),
        generation: v.number(),
        upToSeq: v.number(),
      }),
    ),
    updates: v.array(
      v.object({
        _id: v.id("updates"),
        _creationTime: v.number(),
        docId: v.string(),
        seq: v.number(),
        update: v.bytes(),
      }),
    ),
  }),
  handler: async (ctx, args) => {
    const [docMeta, snapshots, updates] = await Promise.all([
      ctx.db
        .query("documents")
        .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
        .unique(),
      ctx.db
        .query("snapshots")
        .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
        .collect(),
      ctx.db
        .query("updates")
        .withIndex("by_doc_id_and_seq", (q) => q.eq("docId", args.docId))
        .collect(),
    ]);

    return { docMeta, snapshots, updates };
  },
});

export const requestCompaction = internalMutation({
  args: {
    docId: v.string(),
    compactionThreshold: v.number(),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const now = Date.now();
    const docMeta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    if (!docMeta || isCompactionLockActive(docMeta.compactingSince, now)) {
      return false;
    }

    await ctx.db.patch(docMeta._id, { compactingSince: now });

    await ctx.scheduler.runAfter(0, internal.lib.compactDocument, {
      docId: args.docId,
      lockTimestamp: now,
      compactionThreshold: args.compactionThreshold,
    });
    return true;
  },
});

export const commitSnapshot = internalMutation({
  args: {
    docId: v.string(),
    fileId: v.id("_storage"),
    upToSeq: v.number(),
    replacedUpdateIds: v.array(v.id("updates")),
    replacedSnapshotIds: v.array(v.id("snapshots")),
    lockTimestamp: v.number(),
    compactionThreshold: v.number(),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const docMeta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    // Verify we still hold the compaction lock to prevent races
    if (
      !docMeta ||
      (docMeta.compactingSince !== undefined && docMeta.compactingSince !== args.lockTimestamp)
    ) {
      await ctx.storage.delete(args.fileId);
      return false;
    }

    const nextGeneration = docMeta.snapshotGeneration + 1;

    await ctx.db.insert("snapshots", {
      docId: args.docId,
      fileId: args.fileId,
      generation: nextGeneration,
      upToSeq: args.upToSeq,
    });

    const deleteTasks: Array<Promise<unknown>> = [];
    for (const updateId of args.replacedUpdateIds) {
      const existing = await ctx.db.get(updateId);
      if (existing) {
        deleteTasks.push(ctx.db.delete(updateId));
      }
    }

    for (const snapshotId of args.replacedSnapshotIds) {
      const existing = await ctx.db.get(snapshotId);
      if (existing) {
        deleteTasks.push(ctx.db.delete(snapshotId));
        deleteTasks.push(ctx.storage.delete(existing.fileId));
      }
    }

    await Promise.all(deleteTasks);

    const remainingUpdates = await ctx.db
      .query("updates")
      .withIndex("by_doc_id_and_seq", (q) => q.eq("docId", args.docId))
      .collect();

    const now = Date.now();
    const needsAnotherPass = remainingUpdates.length >= args.compactionThreshold;

    await ctx.db.patch(docMeta._id, {
      snapshotGeneration: nextGeneration,
      pendingUpdateCount: remainingUpdates.length,
      compactingSince: needsAnotherPass ? now : undefined,
      updatedAt: now,
    });

    if (needsAnotherPass) {
      await ctx.scheduler.runAfter(0, internal.lib.compactDocument, {
        docId: args.docId,
        lockTimestamp: now,
        compactionThreshold: args.compactionThreshold,
      });
    }

    return true;
  },
});

export const releaseCompactionLock = internalMutation({
  args: {
    docId: v.string(),
    lockTimestamp: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const docMeta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    if (docMeta && docMeta.compactingSince === args.lockTimestamp) {
      await ctx.db.patch(docMeta._id, { compactingSince: undefined });
    }
    return null;
  },
});

export const compactDocument = internalAction({
  args: {
    docId: v.string(),
    lockTimestamp: v.number(),
    compactionThreshold: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const threshold = args.compactionThreshold ?? DEFAULT_COMPACTION_THRESHOLD;
    let fileId: Id<"_storage"> | undefined;

    try {
      const { mergedV2, updates, snapshots, docMeta } = await loadDocStateV2(ctx, args.docId);

      if (updates.length === 0) {
        await ctx.runMutation(internal.lib.releaseCompactionLock, {
          docId: args.docId,
          lockTimestamp: args.lockTimestamp,
        });
        return null;
      }

      const maxSeq = updates.reduce((acc, row) => Math.max(acc, row.seq), docMeta?.seq ?? 0);

      fileId = await ctx.storage.store(new Blob([toArrayBuffer(mergedV2)]));

      await ctx.runMutation(internal.lib.commitSnapshot, {
        docId: args.docId,
        fileId,
        upToSeq: maxSeq,
        replacedUpdateIds: updates.map((u) => u._id),
        replacedSnapshotIds: snapshots.map((s) => s._id),
        lockTimestamp: args.lockTimestamp,
        compactionThreshold: threshold,
      });
    } catch (error) {
      if (fileId) {
        await ctx.storage.delete(fileId).catch(() => undefined);
      }
      await ctx
        .runMutation(internal.lib.releaseCompactionLock, {
          docId: args.docId,
          lockTimestamp: args.lockTimestamp,
        })
        .catch(() => undefined);
      throw error;
    }

    return null;
  },
});

export const replaceDocWithSnapshot = internalMutation({
  args: {
    docId: v.string(),
    fileId: v.id("_storage"),
    gcDisabled: v.optional(v.boolean()),
    onStoreDocument: v.optional(storeDocumentOptionsValidator),
  },
  returns: v.object({
    seq: v.number(),
    snapshotGeneration: v.number(),
  }),
  handler: async (ctx, args) => {
    const [existingMeta, updates, snapshots] = await Promise.all([
      ctx.db
        .query("documents")
        .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
        .unique(),
      ctx.db
        .query("updates")
        .withIndex("by_doc_id_and_seq", (q) => q.eq("docId", args.docId))
        .collect(),
      ctx.db
        .query("snapshots")
        .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
        .collect(),
    ]);

    const deleteTasks: Array<Promise<unknown>> = [];
    for (const u of updates) deleteTasks.push(ctx.db.delete(u._id));
    for (const s of snapshots) {
      deleteTasks.push(ctx.db.delete(s._id));
      deleteTasks.push(ctx.storage.delete(s.fileId));
    }
    await Promise.all(deleteTasks);

    const now = Date.now();
    const nextSeq = (existingMeta?.seq ?? 0) + 1;
    const nextGen = (existingMeta?.snapshotGeneration ?? 0) + 1;

    await ctx.db.insert("snapshots", {
      docId: args.docId,
      fileId: args.fileId,
      generation: nextGen,
      upToSeq: nextSeq,
    });

    let docMetaId: Id<"documents">;
    if (existingMeta) {
      docMetaId = existingMeta._id;
      await ctx.db.patch(existingMeta._id, {
        seq: nextSeq,
        snapshotGeneration: nextGen,
        pendingUpdateCount: 0,
        compactingSince: undefined,
        gcDisabled: args.gcDisabled ?? existingMeta.gcDisabled,
        updatedAt: now,
      });
    } else {
      docMetaId = await ctx.db.insert("documents", {
        docId: args.docId,
        seq: nextSeq,
        snapshotGeneration: nextGen,
        pendingUpdateCount: 0,
        gcDisabled: args.gcDisabled ?? false,
        updatedAt: now,
      });
    }

    await scheduleStoreIfConfigured(
      ctx,
      docMetaId,
      {
        docId: args.docId,
        storeJobId: existingMeta?.storeJobId,
        storeFirstPendingAt: existingMeta?.storeFirstPendingAt,
      },
      args.onStoreDocument,
      now,
    );

    return { seq: nextSeq, snapshotGeneration: nextGen };
  },
});

export const commitLargeSnapshot = internalMutation({
  args: {
    docId: v.string(),
    fileId: v.id("_storage"),
    replacedUpdateIds: v.array(v.id("updates")),
    replacedSnapshotIds: v.array(v.id("snapshots")),
    onStoreDocument: v.optional(storeDocumentOptionsValidator),
  },
  returns: v.object({
    seq: v.number(),
    snapshotGeneration: v.number(),
  }),
  handler: async (ctx, args) => {
    const existingMeta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    const deleteTasks: Array<Promise<unknown>> = [];
    for (const updateId of args.replacedUpdateIds) {
      const existing = await ctx.db.get(updateId);
      if (existing) {
        deleteTasks.push(ctx.db.delete(updateId));
      }
    }
    for (const snapshotId of args.replacedSnapshotIds) {
      const existing = await ctx.db.get(snapshotId);
      if (existing) {
        deleteTasks.push(ctx.db.delete(snapshotId));
        deleteTasks.push(ctx.storage.delete(existing.fileId));
      }
    }
    await Promise.all(deleteTasks);

    const remainingUpdates = await ctx.db
      .query("updates")
      .withIndex("by_doc_id_and_seq", (q) => q.eq("docId", args.docId))
      .collect();

    const now = Date.now();
    const nextSeq = (existingMeta?.seq ?? 0) + 1;
    const nextGen = (existingMeta?.snapshotGeneration ?? 0) + 1;

    await ctx.db.insert("snapshots", {
      docId: args.docId,
      fileId: args.fileId,
      generation: nextGen,
      upToSeq: nextSeq,
    });

    let docMetaId: Id<"documents">;
    if (existingMeta) {
      docMetaId = existingMeta._id;
      await ctx.db.patch(existingMeta._id, {
        seq: nextSeq,
        snapshotGeneration: nextGen,
        pendingUpdateCount: remainingUpdates.length,
        compactingSince: undefined,
        updatedAt: now,
      });
    } else {
      docMetaId = await ctx.db.insert("documents", {
        docId: args.docId,
        seq: nextSeq,
        snapshotGeneration: nextGen,
        pendingUpdateCount: remainingUpdates.length,
        gcDisabled: false,
        updatedAt: now,
      });
    }

    await scheduleStoreIfConfigured(
      ctx,
      docMetaId,
      {
        docId: args.docId,
        storeJobId: existingMeta?.storeJobId,
        storeFirstPendingAt: existingMeta?.storeFirstPendingAt,
      },
      args.onStoreDocument,
      now,
    );

    return { seq: nextSeq, snapshotGeneration: nextGen };
  },
});

export const commitSeedSnapshotIfEmpty = internalMutation({
  args: {
    docId: v.string(),
    fileId: v.id("_storage"),
  },
  returns: v.object({
    seeded: v.boolean(),
    seq: v.number(),
    snapshotGeneration: v.number(),
  }),
  handler: async (ctx, args) => {
    const existingMeta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    if (existingMeta) {
      await ctx.storage.delete(args.fileId).catch(() => undefined);
      return {
        seeded: false,
        seq: existingMeta.seq,
        snapshotGeneration: existingMeta.snapshotGeneration,
      };
    }

    const now = Date.now();
    await ctx.db.insert("snapshots", {
      docId: args.docId,
      fileId: args.fileId,
      generation: 1,
      upToSeq: 1,
    });
    await ctx.db.insert("documents", {
      docId: args.docId,
      seq: 1,
      snapshotGeneration: 1,
      pendingUpdateCount: 0,
      gcDisabled: false,
      updatedAt: now,
    });

    return { seeded: true, seq: 1, snapshotGeneration: 1 };
  },
});

export const executeScheduledStore = internalMutation({
  args: {
    docId: v.string(),
    handle: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const docMeta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    if (!docMeta) return null;

    await ctx.db.patch(docMeta._id, {
      storeJobId: undefined,
      storeFirstPendingAt: undefined,
    });

    // The serialized FunctionHandle string was created by `createFunctionHandle` in the host app
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const storeHandle = args.handle as StoreDocumentFunctionHandle;
    await ctx.scheduler.runAfter(0, storeHandle, {
      docId: docMeta.docId,
      seq: docMeta.seq,
      snapshotGeneration: docMeta.snapshotGeneration,
    });

    return null;
  },
});

export const deleteTempFile = internalMutation({
  args: {
    fileId: v.id("_storage"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.storage.delete(args.fileId).catch(() => undefined);
    return null;
  },
});

export interface LoadedDocStateV2 {
  mergedV2: Uint8Array;
  updates: Array<Doc<"updates">>;
  snapshots: Array<Doc<"snapshots">>;
  docMeta: Doc<"documents"> | null;
}

export async function loadDocStateV2(ctx: ActionCtx, docId: string): Promise<LoadedDocStateV2> {
  const data: {
    docMeta: Doc<"documents"> | null;
    snapshots: Array<Doc<"snapshots">>;
    updates: Array<Doc<"updates">>;
  } = await ctx.runQuery(internal.lib.getData, { docId });
  const { docMeta, snapshots, updates } = data;

  const v2Snapshots = await Promise.all(
    snapshots.map(async (s) => {
      const file = await ctx.storage.get(s.fileId);
      if (!file) return new Uint8Array();
      return new Uint8Array(await file.arrayBuffer());
    }),
  );

  const v1Updates = updates.map((u) => new Uint8Array(u.update));
  const mergedV2 = mergeSnapshotsAndUpdatesToV2(v2Snapshots, v1Updates);

  return { mergedV2, updates, snapshots, docMeta };
}
