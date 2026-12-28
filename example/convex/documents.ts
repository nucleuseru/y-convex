import { v } from "convex/values";
import { YConvex } from "y-convex";

import { components, internal } from "./_generated/api";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";

export const EXAMPLE_COMPACTION_THRESHOLD = 25;

const yconvex = new YConvex(components.yconvex, {
  compactionThreshold: EXAMPLE_COMPACTION_THRESHOLD,
});

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export const getDocMeta = query({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    return await yconvex.getDocMeta(ctx, args.docId);
  },
});

export const getDocSettings = query({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("docSettings")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
  },
});

export const getDocSettingsInternal = internalQuery({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("docSettings")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
  },
});

export const getDocProjection = query({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("docProjections")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
  },
});

export const upsertDocProjection = internalMutation({
  args: {
    docId: v.string(),
    plainTextPreview: v.string(),
    wordCount: v.number(),
    charCount: v.number(),
    mapKeysCount: v.number(),
    arrayLength: v.number(),
    seq: v.number(),
    snapshotGeneration: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("docProjections")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        plainTextPreview: args.plainTextPreview,
        wordCount: args.wordCount,
        charCount: args.charCount,
        mapKeysCount: args.mapKeysCount,
        arrayLength: args.arrayLength,
        seq: args.seq,
        snapshotGeneration: args.snapshotGeneration,
        projectionCount: existing.projectionCount + 1,
        projectedAt: now,
      });
    } else {
      await ctx.db.insert("docProjections", {
        docId: args.docId,
        plainTextPreview: args.plainTextPreview,
        wordCount: args.wordCount,
        charCount: args.charCount,
        mapKeysCount: args.mapKeysCount,
        arrayLength: args.arrayLength,
        seq: args.seq,
        snapshotGeneration: args.snapshotGeneration,
        projectionCount: 1,
        projectedAt: now,
      });
    }
  },
});

export const projectDocument = internalAction({
  args: {
    docId: v.string(),
    seq: v.number(),
    snapshotGeneration: v.number(),
  },
  handler: async (ctx, args) => {
    const doc = await yconvex.getDoc(ctx, args.docId);
    const fullText = doc.getText("content").toString();
    const trimmed = fullText.trim();
    const wordCount = trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
    const mapKeysCount = doc.getMap("settings").size;
    const arrayLength = doc.getArray("list").length;
    doc.destroy();

    await ctx.runMutation(internal.documents.upsertDocProjection, {
      docId: args.docId,
      plainTextPreview: fullText.slice(0, 140),
      wordCount,
      charCount: fullText.length,
      mapKeysCount,
      arrayLength,
      seq: args.seq,
      snapshotGeneration: args.snapshotGeneration,
    });
  },
});

export const recordUpdateHook = internalMutation({
  args: {
    docId: v.string(),
    byteLength: v.number(),
    seq: v.number(),
    isLargePush: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("docSettings")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        updateCount: existing.updateCount + 1,
        lastUpdateBytes: args.byteLength,
        lastUpdateSeq: args.seq,
        lastPushWasLarge: args.isLargePush ?? false,
        lastUpdatedAt: now,
      });
    } else {
      await ctx.db.insert("docSettings", {
        docId: args.docId,
        serverReadOnly: false,
        updateCount: 1,
        lastUpdateBytes: args.byteLength,
        lastUpdateSeq: args.seq,
        lastPushWasLarge: args.isLargePush ?? false,
        lastUpdatedAt: now,
      });
    }
  },
});

export const setServerReadOnly = mutation({
  args: {
    docId: v.string(),
    serverReadOnly: v.boolean(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("docSettings")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        serverReadOnly: args.serverReadOnly,
        lastUpdatedAt: now,
      });
    } else {
      await ctx.db.insert("docSettings", {
        docId: args.docId,
        serverReadOnly: args.serverReadOnly,
        updateCount: 0,
        lastUpdateBytes: 0,
        lastUpdateSeq: 0,
        lastUpdatedAt: now,
      });
    }
    return args.serverReadOnly;
  },
});

export const setDocConfig = mutation({
  args: {
    docId: v.string(),
    gcDisabled: v.boolean(),
  },
  handler: async (ctx, args) => {
    return await yconvex.setDocConfig(ctx, args.docId, {
      gcDisabled: args.gcDisabled,
    });
  },
});

export const serverAppendText = action({
  args: {
    docId: v.string(),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    const res = await yconvex.mutateDoc(ctx, args.docId, (doc) => {
      const yText = doc.getText("content");
      const prefix = yText.length > 0 ? "\n" : "";
      yText.insert(yText.length, `${prefix}${args.text}`);
    });
    return {
      seq: res.seq,
      snapshotGeneration: res.snapshotGeneration,
      inserted: res.inserted,
    };
  },
});

export const serverInspectDoc = action({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    const [doc, v1State, v2State] = await Promise.all([
      yconvex.getDoc(ctx, args.docId),
      yconvex.exportState(ctx, args.docId, "v1"),
      yconvex.exportState(ctx, args.docId, "v2"),
    ]);
    const text = doc.getText("content").toString();
    const map = doc.getMap("settings").toJSON();
    const array = doc.getArray("list").toArray();
    const xml = doc.getXmlFragment("xml").toJSON();
    doc.destroy();

    return {
      text,
      map,
      array,
      xml,
      v1Bytes: v1State.byteLength,
      v2Bytes: v2State.byteLength,
    };
  },
});

export const exportState = action({
  args: {
    docId: v.string(),
    format: v.union(v.literal("v1"), v.literal("v2")),
  },
  handler: async (ctx, args) => {
    const bytes = await yconvex.exportState(ctx, args.docId, args.format);
    return {
      format: args.format,
      byteLength: bytes.byteLength,
      base64: bytesToBase64(bytes),
    };
  },
});

export const importState = mutation({
  args: {
    docId: v.string(),
    base64: v.string(),
    format: v.union(v.literal("v1"), v.literal("v2")),
  },
  handler: async (ctx, args) => {
    const bytes = base64ToBytes(args.base64);
    return await yconvex.importState(ctx, args.docId, bytes, args.format);
  },
});

export const cloneDoc = action({
  args: {
    sourceDocId: v.string(),
    targetDocId: v.string(),
  },
  handler: async (ctx, args) => {
    return await yconvex.cloneDoc(ctx, args.sourceDocId, args.targetDocId);
  },
});

export const deleteDoc = mutation({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    const result = await yconvex.deleteDoc(ctx, args.docId);
    const settings = await ctx.db
      .query("docSettings")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
    if (settings) {
      await ctx.db.delete(settings._id);
    }
    return result;
  },
});
