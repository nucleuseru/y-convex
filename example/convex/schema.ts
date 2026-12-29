import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  docLocks: defineTable({
    docId: v.string(),
    serverReadOnly: v.boolean(),
    updatedAt: v.number(),
  }).index("by_doc_id", ["docId"]),
});
