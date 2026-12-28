import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const encodingValidator = v.union(v.literal("v1"), v.literal("v2"));

export const storeDocumentOptionsValidator = v.object({
  handle: v.string(),
  debounceMs: v.optional(v.number()),
  maxWaitMs: v.optional(v.number()),
});

export default defineSchema({
  documents: defineTable({
    docId: v.string(),
    seq: v.number(),
    snapshotGeneration: v.number(),
    pendingUpdateCount: v.number(),
    compactingSince: v.optional(v.number()),
    gcDisabled: v.boolean(),
    updatedAt: v.number(),
    storeJobId: v.optional(v.id("_scheduled_functions")),
    storeFirstPendingAt: v.optional(v.number()),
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

  versions: defineTable({
    docId: v.string(),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    createdBy: v.optional(v.string()),
    createdAt: v.number(),
    yjsSnapshot: v.bytes(),
    stateFileId: v.id("_storage"),
    seq: v.number(),
  })
    .index("by_doc_id", ["docId"])
    .index("by_doc_id_and_created_at", ["docId", "createdAt"]),
});
