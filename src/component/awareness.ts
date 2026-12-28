import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";
import { DEFAULT_AWARENESS_TTL_MS } from "./utils";

const MAX_AWARENESS_BYTES = 64 * 1024;
const MIN_AWARENESS_TTL_MS = 5_000;
const MAX_AWARENESS_TTL_MS = 5 * 60_000;

export const pushAwareness = mutation({
  args: {
    docId: v.string(),
    clientId: v.number(),
    update: v.bytes(),
    ttlMs: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (args.update.byteLength > MAX_AWARENESS_BYTES) {
      throw new Error(
        `Awareness update size (${args.update.byteLength} bytes) exceeds maximum allowed (${MAX_AWARENESS_BYTES} bytes)`,
      );
    }

    const ttlMs = Math.max(
      MIN_AWARENESS_TTL_MS,
      Math.min(args.ttlMs ?? DEFAULT_AWARENESS_TTL_MS, MAX_AWARENESS_TTL_MS),
    );
    const now = Date.now();
    const expiresAt = now + ttlMs;

    const existing = await ctx.db
      .query("awareness")
      .withIndex("by_doc_id_and_client_id", (q) =>
        q.eq("docId", args.docId).eq("clientId", args.clientId),
      )
      .unique();

    if (existing?.cleanupJobId) {
      await ctx.scheduler.cancel(existing.cleanupJobId).catch(() => undefined);
    }

    const cleanupJobId = await ctx.scheduler.runAfter(ttlMs, internal.awareness.cleanupClient, {
      docId: args.docId,
      clientId: args.clientId,
      expectedExpiresAt: expiresAt,
    });

    if (existing) {
      await ctx.db.patch(existing._id, {
        update: args.update,
        updatedAt: now,
        expiresAt,
        cleanupJobId,
      });
    } else {
      await ctx.db.insert("awareness", {
        docId: args.docId,
        clientId: args.clientId,
        update: args.update,
        updatedAt: now,
        expiresAt,
        cleanupJobId,
      });
    }

    return null;
  },
});

export const pullAwareness = query({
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
    const rows = await ctx.db
      .query("awareness")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .collect();

    return rows.map((row) => ({
      clientId: row.clientId,
      update: row.update,
      updatedAt: row.updatedAt,
    }));
  },
});

export const removeAwareness = mutation({
  args: {
    docId: v.string(),
    clientId: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("awareness")
      .withIndex("by_doc_id_and_client_id", (q) =>
        q.eq("docId", args.docId).eq("clientId", args.clientId),
      )
      .unique();

    if (existing) {
      if (existing.cleanupJobId) {
        await ctx.scheduler.cancel(existing.cleanupJobId).catch(() => undefined);
      }
      await ctx.db.delete(existing._id);
    }

    return null;
  },
});

export const cleanupClient = internalMutation({
  args: {
    docId: v.string(),
    clientId: v.number(),
    expectedExpiresAt: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("awareness")
      .withIndex("by_doc_id_and_client_id", (q) =>
        q.eq("docId", args.docId).eq("clientId", args.clientId),
      )
      .unique();

    if (existing && existing.expiresAt <= args.expectedExpiresAt) {
      await ctx.db.delete(existing._id);
    }

    return null;
  },
});
