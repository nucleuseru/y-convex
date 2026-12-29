import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalMutation, mutation, query } from "./_generated/server";

const DEFAULT_AWARENESS_TTL_MS = 30 * 1000;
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

    const rawTtl =
      args.ttlMs !== undefined && Number.isFinite(args.ttlMs)
        ? args.ttlMs
        : DEFAULT_AWARENESS_TTL_MS;
    const ttlMs = Math.max(MIN_AWARENESS_TTL_MS, Math.min(rawTtl, MAX_AWARENESS_TTL_MS));
    const now = Date.now();
    const expiresAt = now + ttlMs;

    const existing = await ctx.db
      .query("awareness")
      .withIndex("by_doc_id_and_client_id", (q) =>
        q.eq("docId", args.docId).eq("clientId", args.clientId),
      )
      .unique();

    if (existing) {
      // Reuse the existing cleanup timer instead of cancelling/rescheduling on every cursor move.
      // When cleanupClient wakes up, it checks expiresAt and reschedules itself if still alive.
      const cleanupJobId =
        existing.cleanupJobId ??
        (await ctx.scheduler.runAfter(ttlMs, internal.awareness.cleanupClient, {
          rowId: existing._id,
        }));

      await ctx.db.patch(existing._id, {
        update: args.update,
        updatedAt: now,
        expiresAt,
        cleanupJobId,
      });
    } else {
      const rowId = await ctx.db.insert("awareness", {
        docId: args.docId,
        clientId: args.clientId,
        update: args.update,
        updatedAt: now,
        expiresAt,
      });
      const cleanupJobId = await ctx.scheduler.runAfter(ttlMs, internal.awareness.cleanupClient, {
        rowId,
      });
      await ctx.db.patch(rowId, { cleanupJobId });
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
    rowId: v.id("awareness"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db.get(args.rowId);
    if (!existing) return null;

    const now = Date.now();
    if (existing.expiresAt > now) {
      const remainingMs = existing.expiresAt - now;
      const nextJobId = await ctx.scheduler.runAfter(
        remainingMs,
        internal.awareness.cleanupClient,
        {
          rowId: existing._id,
        },
      );
      await ctx.db.patch(existing._id, { cleanupJobId: nextJobId });
      return null;
    }

    await ctx.db.delete(existing._id);
    return null;
  },
});
