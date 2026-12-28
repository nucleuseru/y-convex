import { v } from "convex/values";
import { YConvex } from "y-convex";

import { components } from "./_generated/api";
import { action, internalMutation, internalQuery, mutation, query } from "./_generated/server";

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

export const recordUpdateHook = internalMutation({
  args: {
    docId: v.string(),
    byteLength: v.number(),
    seq: v.number(),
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
        lastUpdatedAt: now,
      });
    } else {
      await ctx.db.insert("docSettings", {
        docId: args.docId,
        serverReadOnly: false,
        updateCount: 1,
        lastUpdateBytes: args.byteLength,
        lastUpdateSeq: args.seq,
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
