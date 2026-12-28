import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  docSettings: defineTable({
    docId: v.string(),
    serverReadOnly: v.boolean(),
    updateCount: v.number(),
    lastUpdateBytes: v.number(),
    lastUpdateSeq: v.number(),
    lastUpdatedAt: v.number(),
  }).index("by_doc_id", ["docId"]),
});
