import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  docSettings: defineTable({
    docId: v.string(),
    serverReadOnly: v.boolean(),
    updateCount: v.number(),
    lastUpdateBytes: v.number(),
    lastUpdateSeq: v.number(),
    lastPushWasLarge: v.optional(v.boolean()),
    lastUpdatedAt: v.number(),
  }).index("by_doc_id", ["docId"]),

  docProjections: defineTable({
    docId: v.string(),
    plainTextPreview: v.string(),
    wordCount: v.number(),
    charCount: v.number(),
    mapKeysCount: v.number(),
    arrayLength: v.number(),
    seq: v.number(),
    snapshotGeneration: v.number(),
    projectionCount: v.number(),
    projectedAt: v.number(),
  }).index("by_doc_id", ["docId"]),
});
