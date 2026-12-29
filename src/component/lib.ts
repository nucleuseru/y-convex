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
} from "./_generated/server";
import { encodingValidator } from "./schema";
import {
  DEFAULT_COMPACTION_THRESHOLD,
  DEFAULT_INLINE_UPDATE_THRESHOLD,
  DEFAULT_MAX_UPDATE_BYTES,
  MAX_PULL_BATCH,
  TEMP_STORAGE_TTL_MS,
  clampPositiveInt,
  diffV2ForClientV1,
  encodeStateVectorFromV2,
  getEmptyUpdateV1,
  hasUpdateContent,
  isCompactionLockActive,
  isEmptyStateVector,
  mergeSnapshotsAndUpdatesToV2,
  mergeUpdatesV1,
  toArrayBuffer,
  type UpdateEncoding,
} from "./utils";

const docMetaPublicValidator = v.object({
  docId: v.string(),
  seq: v.number(),
  snapshotGeneration: v.number(),
  pendingUpdateCount: v.number(),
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
  }> => {
    const threshold = clampPositiveInt(args.compactionThreshold, DEFAULT_COMPACTION_THRESHOLD, 1);
    const inlineLimit = clampPositiveInt(
      args.inlineThresholdBytes,
      DEFAULT_INLINE_UPDATE_THRESHOLD,
      0,
    );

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
    const singleSnapshotFastPath =
      isEmptyStateVector(clientSv) && updates.length === 0 && snapshots.length === 1;

    // Fast path: fresh client with a single large V2 snapshot and no pending updates
    if (singleSnapshotFastPath && mergedV2.byteLength > inlineLimit) {
      const snapshotUrl = await ctx.storage.getUrl(snapshots[0].fileId);
      if (snapshotUrl) {
        return {
          update: null,
          updateUrl: snapshotUrl,
          updateEncoding: "v2",
          serverStateVector: toArrayBuffer(serverStateVector),
          latestSeq,
          snapshotGeneration,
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
      };
    }

    // Reuse the existing V2 snapshot directly when V1 exceeded inlineLimit but V2 didn't
    if (singleSnapshotFastPath) {
      const snapshotUrl = await ctx.storage.getUrl(snapshots[0].fileId);
      if (snapshotUrl) {
        return {
          update: null,
          updateUrl: snapshotUrl,
          updateEncoding: "v2",
          serverStateVector: toArrayBuffer(serverStateVector),
          latestSeq,
          snapshotGeneration,
        };
      }
    }

    // Large diff offload: store V2-compressed diff in Convex Storage with automatic TTL cleanup
    const diffV2 = Y.diffUpdateV2(
      mergedV2,
      clientSv.byteLength === 0 ? new Uint8Array([0]) : clientSv,
    );
    const tempFileId = await ctx.storage.store(new Blob([toArrayBuffer(diffV2)]));
    const updateUrl = await ctx.storage.getUrl(tempFileId);

    if (!updateUrl) {
      await ctx.storage.delete(tempFileId);
      return {
        update: toArrayBuffer(diffV1),
        updateUrl: null,
        updateEncoding: "v1",
        serverStateVector: toArrayBuffer(serverStateVector),
        latestSeq,
        snapshotGeneration,
      };
    }

    await ctx.scheduler.runAfter(TEMP_STORAGE_TTL_MS, internal.lib.deleteTempFile, {
      fileId: tempFileId,
    });

    return {
      update: null,
      updateUrl,
      updateEncoding: "v2",
      serverStateVector: toArrayBuffer(serverStateVector),
      latestSeq,
      snapshotGeneration,
    };
  },
});

export const push = mutation({
  args: {
    docId: v.string(),
    update: v.bytes(),
    maxUpdateBytes: v.optional(v.number()),
    compactionThreshold: v.optional(v.number()),
  },
  returns: v.object({
    seq: v.number(),
    snapshotGeneration: v.number(),
    inserted: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const maxBytes = clampPositiveInt(args.maxUpdateBytes, DEFAULT_MAX_UPDATE_BYTES, 1);
    const threshold = clampPositiveInt(args.compactionThreshold, DEFAULT_COMPACTION_THRESHOLD, 1);
    const v1Bytes = new Uint8Array(args.update);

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
    let documentRowId: Id<"documents">;

    if (existingDoc) {
      documentRowId = existingDoc._id;
      nextSeq = existingDoc.seq + 1;
      nextPending = existingDoc.pendingUpdateCount + 1;
      snapshotGeneration = existingDoc.snapshotGeneration;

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

      documentRowId = await ctx.db.insert("documents", {
        docId: args.docId,
        seq: nextSeq,
        snapshotGeneration,
        snapshotUpToSeq: 0,
        pendingUpdateCount: nextPending,
        compactingSince: shouldCompact ? now : undefined,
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
        documentRowId,
        lockTimestamp: now,
        compactionThreshold: threshold,
      });
    }

    return {
      seq: nextSeq,
      snapshotGeneration,
      inserted: true,
    };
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

    const afterSeq = Math.max(0, args.afterSeq ?? 0);

    // Detect document delete-and-recreate (client cursor ahead of current document sequence)
    if (afterSeq > docMeta.seq) {
      return {
        update: toArrayBuffer(getEmptyUpdateV1()),
        latestSeq: docMeta.seq,
        snapshotGeneration: docMeta.snapshotGeneration,
        needsResync: true,
      };
    }

    // Detect if compaction already pruned updates at or after the client's sequence cursor
    let snapshotUpToSeq = docMeta.snapshotUpToSeq ?? 0;
    if (docMeta.snapshotGeneration > 0 && docMeta.snapshotUpToSeq === undefined) {
      const snapshots = await ctx.db
        .query("snapshots")
        .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
        .collect();
      snapshotUpToSeq = snapshots.reduce((max, s) => Math.max(max, s.upToSeq), 0);
    }

    if (afterSeq < snapshotUpToSeq) {
      return {
        update: toArrayBuffer(getEmptyUpdateV1()),
        latestSeq: docMeta.seq,
        snapshotGeneration: docMeta.snapshotGeneration,
        needsResync: true,
      };
    }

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
    const latestSeq = updates.length > 0 ? updates[updates.length - 1].seq : docMeta.seq;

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
      updatedAt: meta.updatedAt,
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
  }),
  handler: async (ctx, args) => {
    const [docMeta, updates, snapshots, awarenessRows] = await Promise.all([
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
    ]);

    const tasks: Array<Promise<unknown>> = [];

    if (docMeta) {
      tasks.push(ctx.db.delete(docMeta._id));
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

    await Promise.all(tasks);

    return {
      deletedUpdates: updates.length,
      deletedSnapshots: snapshots.length,
      deletedAwareness: awarenessRows.length,
    };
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
        snapshotUpToSeq: v.optional(v.number()),
        pendingUpdateCount: v.number(),
        compactingSince: v.optional(v.number()),
        updatedAt: v.number(),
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
    const threshold = clampPositiveInt(args.compactionThreshold, DEFAULT_COMPACTION_THRESHOLD, 1);
    const now = Date.now();
    const docMeta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    if (
      !docMeta ||
      docMeta.pendingUpdateCount < threshold ||
      isCompactionLockActive(docMeta.compactingSince, now)
    ) {
      return false;
    }

    await ctx.db.patch(docMeta._id, { compactingSince: now });

    await ctx.scheduler.runAfter(0, internal.lib.compactDocument, {
      docId: args.docId,
      documentRowId: docMeta._id,
      lockTimestamp: now,
      compactionThreshold: threshold,
    });
    return true;
  },
});

export const commitSnapshot = internalMutation({
  args: {
    docId: v.string(),
    documentRowId: v.optional(v.id("documents")),
    fileId: v.id("_storage"),
    upToSeq: v.number(),
    replacedUpdateIds: v.array(v.id("updates")),
    replacedSnapshotIds: v.array(v.id("snapshots")),
    lockTimestamp: v.number(),
    compactionThreshold: v.number(),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const threshold = clampPositiveInt(args.compactionThreshold, DEFAULT_COMPACTION_THRESHOLD, 1);
    const docMeta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    // Verify we still hold the compaction lock on the exact same document row
    if (
      !docMeta ||
      docMeta.compactingSince !== args.lockTimestamp ||
      (args.documentRowId !== undefined && docMeta._id !== args.documentRowId)
    ) {
      await ctx.storage.delete(args.fileId).catch(() => undefined);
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
        // Defer storage blob deletion so concurrent in-flight init downloads don't 404
        deleteTasks.push(
          ctx.scheduler.runAfter(TEMP_STORAGE_TTL_MS, internal.lib.deleteTempFile, {
            fileId: existing.fileId,
          }),
        );
      }
    }

    await Promise.all(deleteTasks);

    const remainingUpdates = await ctx.db
      .query("updates")
      .withIndex("by_doc_id_and_seq", (q) => q.eq("docId", args.docId))
      .collect();

    const now = Date.now();
    const needsAnotherPass = remainingUpdates.length >= threshold;

    await ctx.db.patch(docMeta._id, {
      snapshotGeneration: nextGeneration,
      snapshotUpToSeq: Math.max(docMeta.snapshotUpToSeq ?? 0, args.upToSeq),
      pendingUpdateCount: remainingUpdates.length,
      compactingSince: needsAnotherPass ? now : undefined,
      updatedAt: now,
    });

    if (needsAnotherPass) {
      await ctx.scheduler.runAfter(0, internal.lib.compactDocument, {
        docId: args.docId,
        documentRowId: docMeta._id,
        lockTimestamp: now,
        compactionThreshold: threshold,
      });
    }

    return true;
  },
});

export const releaseCompactionLock = internalMutation({
  args: {
    docId: v.string(),
    documentRowId: v.optional(v.id("documents")),
    lockTimestamp: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const docMeta = await ctx.db
      .query("documents")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();

    if (
      docMeta &&
      docMeta.compactingSince === args.lockTimestamp &&
      (args.documentRowId === undefined || docMeta._id === args.documentRowId)
    ) {
      await ctx.db.patch(docMeta._id, { compactingSince: undefined });
    }
    return null;
  },
});

export const compactDocument = internalAction({
  args: {
    docId: v.string(),
    documentRowId: v.optional(v.id("documents")),
    lockTimestamp: v.number(),
    compactionThreshold: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const threshold = clampPositiveInt(args.compactionThreshold, DEFAULT_COMPACTION_THRESHOLD, 1);
    let fileId: Id<"_storage"> | undefined;

    try {
      const { mergedV2, updates, snapshots, docMeta } = await loadDocStateV2(ctx, args.docId);

      if (
        !docMeta ||
        docMeta.compactingSince !== args.lockTimestamp ||
        (args.documentRowId !== undefined && docMeta._id !== args.documentRowId) ||
        updates.length === 0
      ) {
        await ctx.runMutation(internal.lib.releaseCompactionLock, {
          docId: args.docId,
          documentRowId: args.documentRowId,
          lockTimestamp: args.lockTimestamp,
        });
        return null;
      }

      const maxSeq = updates.reduce(
        (acc, row) => Math.max(acc, row.seq),
        docMeta.snapshotUpToSeq ?? 0,
      );

      fileId = await ctx.storage.store(new Blob([toArrayBuffer(mergedV2)]));

      await ctx.runMutation(internal.lib.commitSnapshot, {
        docId: args.docId,
        documentRowId: args.documentRowId,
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
          documentRowId: args.documentRowId,
          lockTimestamp: args.lockTimestamp,
        })
        .catch(() => undefined);
      throw error;
    }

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

interface LoadedDocStateV2 {
  mergedV2: Uint8Array;
  updates: Array<Doc<"updates">>;
  snapshots: Array<Doc<"snapshots">>;
  docMeta: Doc<"documents"> | null;
}

const MAX_SNAPSHOT_LOAD_ATTEMPTS = 3;

async function loadDocStateV2(ctx: ActionCtx, docId: string): Promise<LoadedDocStateV2> {
  for (let attempt = 0; attempt < MAX_SNAPSHOT_LOAD_ATTEMPTS; attempt++) {
    const data: {
      docMeta: Doc<"documents"> | null;
      snapshots: Array<Doc<"snapshots">>;
      updates: Array<Doc<"updates">>;
    } = await ctx.runQuery(internal.lib.getData, { docId });
    const { docMeta, snapshots, updates } = data;

    let missingBlob = false;
    const v2Snapshots = await Promise.all(
      snapshots.map(async (s) => {
        const file = await ctx.storage.get(s.fileId);
        if (!file) {
          missingBlob = true;
          return new Uint8Array();
        }
        return new Uint8Array(await file.arrayBuffer());
      }),
    );

    if (missingBlob) {
      // Snapshot may have been replaced concurrently; re-read metadata and retry
      continue;
    }

    const v1Updates = updates.map((u) => new Uint8Array(u.update));
    const mergedV2 = mergeSnapshotsAndUpdatesToV2(v2Snapshots, v1Updates);

    return { mergedV2, updates, snapshots, docMeta };
  }

  throw new Error(`Failed to load snapshot blob for document "${docId}" after retries`);
}
