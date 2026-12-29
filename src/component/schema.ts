import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const encodingValidator = v.union(v.literal("v1"), v.literal("v2"));

export default defineSchema({
  documents: defineTable({
    docId: v.string(),
    seq: v.number(),
    snapshotGeneration: v.number(),
    snapshotUpToSeq: v.optional(v.number()),
    pendingUpdateCount: v.number(),
    compactingSince: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_doc_id", ["docId"]),

  updates: defineTable({
    docId: v.string(),
    seq: v.number(),
    update: v.bytes(),
  }).index("by_doc_id_and_seq", ["docId", "seq"]),

  snapshots: defineTable({
    docId: v.string(),
    fileId: v.id("_storage"),
    generation: v.number(),
    upToSeq: v.number(),
  }).index("by_doc_id", ["docId"]),

  awareness: defineTable({
    docId: v.string(),
    clientId: v.number(),
    update: v.bytes(),
    updatedAt: v.number(),
    expiresAt: v.number(),
    cleanupJobId: v.optional(v.id("_scheduled_functions")),
  })
    .index("by_doc_id", ["docId"])
    .index("by_doc_id_and_client_id", ["docId", "clientId"]),
});
