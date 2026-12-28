import { v } from "convex/values";
import * as Y from "yjs";

import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { loadDocStateV2 } from "./lib";
import { encodingValidator, storeDocumentOptionsValidator } from "./schema";
import { toArrayBuffer, type UpdateEncoding } from "./utils";

const versionSummaryValidator = v.object({
  versionId: v.id("versions"),
  docId: v.string(),
  name: v.optional(v.string()),
  description: v.optional(v.string()),
  createdBy: v.optional(v.string()),
  createdAt: v.number(),
  seq: v.number(),
});

export const saveVersion = action({
  args: {
    docId: v.string(),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    createdBy: v.optional(v.string()),
  },
  returns: versionSummaryValidator,
  handler: async (
    ctx,
    args,
  ): Promise<{
    versionId: Id<"versions">;
    docId: string;
    name?: string;
    description?: string;
    createdBy?: string;
    createdAt: number;
    seq: number;
  }> => {
    const { mergedV2, docMeta } = await loadDocStateV2(ctx, args.docId);

    const tempDoc = new Y.Doc({ gc: !(docMeta?.gcDisabled ?? false) });
    Y.applyUpdateV2(tempDoc, mergedV2);
    const yjsSnapshot = Y.encodeSnapshot(Y.snapshot(tempDoc));
    tempDoc.destroy();

    const stateFileId = await ctx.storage.store(new Blob([toArrayBuffer(mergedV2)]));

    const createdAt = Date.now();
    const seq = docMeta?.seq ?? 0;

    try {
      const versionId: Id<"versions"> = await ctx.runMutation(internal.versions.insertVersion, {
        docId: args.docId,
        name: args.name,
        description: args.description,
        createdBy: args.createdBy,
        createdAt,
        yjsSnapshot: toArrayBuffer(yjsSnapshot),
        stateFileId,
        seq,
      });

      return {
        versionId,
        docId: args.docId,
        name: args.name,
        description: args.description,
        createdBy: args.createdBy,
        createdAt,
        seq,
      };
    } catch (error) {
      await ctx.storage.delete(stateFileId).catch(() => undefined);
      throw error;
    }
  },
});

export const listVersions = query({
  args: {
    docId: v.string(),
    limit: v.optional(v.number()),
  },
  returns: v.array(versionSummaryValidator),
  handler: async (ctx, args) => {
    const limit = Math.max(1, Math.min(args.limit ?? 50, 200));
    const rows = await ctx.db
      .query("versions")
      .withIndex("by_doc_id_and_created_at", (q) => q.eq("docId", args.docId))
      .order("desc")
      .take(limit);

    return rows.map((row) => ({
      versionId: row._id,
      docId: row.docId,
      name: row.name,
      description: row.description,
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      seq: row.seq,
    }));
  },
});

export const getVersionState = action({
  args: {
    versionId: v.id("versions"),
    docId: v.optional(v.string()),
    format: v.optional(encodingValidator),
  },
  returns: v.union(
    v.null(),
    v.object({
      versionId: v.id("versions"),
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
  handler: async (
    ctx,
    args,
  ): Promise<null | {
    versionId: Id<"versions">;
    docId: string;
    name?: string;
    description?: string;
    createdBy?: string;
    createdAt: number;
    seq: number;
    state: ArrayBuffer;
    encoding: UpdateEncoding;
    yjsSnapshot: ArrayBuffer;
  }> => {
    const version: Doc<"versions"> | null = await ctx.runQuery(internal.versions.getVersionRow, {
      versionId: args.versionId,
    });
    if (!version) return null;
    if (args.docId !== undefined && version.docId !== args.docId) {
      throw new Error("Version does not belong to the specified document");
    }

    const blob = await ctx.storage.get(version.stateFileId);
    if (!blob) return null;

    const v2Bytes = new Uint8Array(await blob.arrayBuffer());
    const targetFormat: UpdateEncoding = args.format ?? "v1";
    const stateBytes = targetFormat === "v2" ? v2Bytes : Y.convertUpdateFormatV2ToV1(v2Bytes);

    return {
      versionId: version._id,
      docId: version.docId,
      name: version.name,
      description: version.description,
      createdBy: version.createdBy,
      createdAt: version.createdAt,
      seq: version.seq,
      state: toArrayBuffer(stateBytes),
      encoding: targetFormat,
      yjsSnapshot: version.yjsSnapshot,
    };
  },
});

export const restoreVersion = action({
  args: {
    versionId: v.id("versions"),
    docId: v.optional(v.string()),
    /**
     * Optional CRDT compensating update computed from the target version state.
     * When provided, it is pushed as a normal update so live connected clients converge in-place.
     * When omitted, the stored server state is replaced directly with the version's V2 snapshot.
     */
    compensatingUpdate: v.optional(v.bytes()),
    onStoreDocument: v.optional(storeDocumentOptionsValidator),
  },
  returns: v.object({
    docId: v.string(),
    seq: v.number(),
    snapshotGeneration: v.number(),
  }),
  handler: async (
    ctx,
    args,
  ): Promise<{
    docId: string;
    seq: number;
    snapshotGeneration: number;
  }> => {
    const version: Doc<"versions"> | null = await ctx.runQuery(internal.versions.getVersionRow, {
      versionId: args.versionId,
    });
    if (!version) {
      throw new Error(`Version not found: ${args.versionId}`);
    }
    if (args.docId !== undefined && version.docId !== args.docId) {
      throw new Error("Version does not belong to the specified document");
    }

    if (args.compensatingUpdate) {
      const pushed: {
        seq: number;
        snapshotGeneration: number;
        inserted: boolean;
      } = await ctx.runMutation(api.lib.push, {
        docId: version.docId,
        update: args.compensatingUpdate,
        onStoreDocument: args.onStoreDocument,
      });
      return {
        docId: version.docId,
        seq: pushed.seq,
        snapshotGeneration: pushed.snapshotGeneration,
      };
    }

    const blob = await ctx.storage.get(version.stateFileId);
    if (!blob) {
      throw new Error(`Version storage file missing for: ${args.versionId}`);
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const newFileId = await ctx.storage.store(new Blob([toArrayBuffer(bytes)]));

    try {
      const result: { seq: number; snapshotGeneration: number } = await ctx.runMutation(
        internal.lib.replaceDocWithSnapshot,
        {
          docId: version.docId,
          fileId: newFileId,
          onStoreDocument: args.onStoreDocument,
        },
      );
      return {
        docId: version.docId,
        seq: result.seq,
        snapshotGeneration: result.snapshotGeneration,
      };
    } catch (error) {
      await ctx.storage.delete(newFileId).catch(() => undefined);
      throw error;
    }
  },
});

export const deleteVersion = mutation({
  args: {
    versionId: v.id("versions"),
    docId: v.optional(v.string()),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.versionId);
    if (!existing) return false;
    if (args.docId !== undefined && existing.docId !== args.docId) {
      throw new Error("Version does not belong to the specified document");
    }

    await Promise.all([
      ctx.db.delete(existing._id),
      ctx.storage.delete(existing.stateFileId).catch(() => undefined),
    ]);
    return true;
  },
});

export const insertVersion = internalMutation({
  args: {
    docId: v.string(),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    createdBy: v.optional(v.string()),
    createdAt: v.number(),
    yjsSnapshot: v.bytes(),
    stateFileId: v.id("_storage"),
    seq: v.number(),
  },
  returns: v.id("versions"),
  handler: async (ctx, args) => {
    return await ctx.db.insert("versions", args);
  },
});

export const getVersionRow = internalQuery({
  args: {
    versionId: v.id("versions"),
  },
  returns: v.union(
    v.null(),
    v.object({
      _id: v.id("versions"),
      _creationTime: v.number(),
      docId: v.string(),
      name: v.optional(v.string()),
      description: v.optional(v.string()),
      createdBy: v.optional(v.string()),
      createdAt: v.number(),
      yjsSnapshot: v.bytes(),
      stateFileId: v.id("_storage"),
      seq: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    return await ctx.db.get(args.versionId);
  },
});
