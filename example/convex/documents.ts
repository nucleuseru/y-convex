import { v } from "convex/values";
import { YConvex } from "y-convex";
import * as Y from "yjs";

import { components } from "./_generated/api";
import { action, internalQuery, mutation, query } from "./_generated/server";

export const EXAMPLE_COMPACTION_THRESHOLD = 25;

const yconvex = new YConvex(components.yconvex, {
  compactionThreshold: EXAMPLE_COMPACTION_THRESHOLD,
});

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
      .query("docLocks")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
  },
});

export const getDocSettingsInternal = internalQuery({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("docLocks")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
  },
});

export const setServerReadOnly = mutation({
  args: {
    docId: v.string(),
    serverReadOnly: v.boolean(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("docLocks")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        serverReadOnly: args.serverReadOnly,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("docLocks", {
        docId: args.docId,
        serverReadOnly: args.serverReadOnly,
        updatedAt: now,
      });
    }
    return args.serverReadOnly;
  },
});

export const serverAppendText = action({
  args: {
    docId: v.string(),
    text: v.string(),
  },
  handler: async (ctx, args) => {
    const doc = await yconvex.getDoc(ctx, args.docId);
    const beforeSv = Y.encodeStateVector(doc);
    const yText = doc.getText("content");
    const prefix = yText.length > 0 ? "\n" : "";
    yText.insert(yText.length, `${prefix}${args.text}`);
    const diff = Y.encodeStateAsUpdate(doc, beforeSv);
    doc.destroy();

    return await yconvex.applyUpdate(ctx, args.docId, diff);
  },
});

export const deleteDoc = mutation({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    const result = await yconvex.deleteDoc(ctx, args.docId);
    const settings = await ctx.db
      .query("docLocks")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
    if (settings) {
      await ctx.db.delete(settings._id);
    }
    return result;
  },
});
