import { exposeApi } from "y-convex";
import * as Y from "yjs";

import { components, internal } from "./_generated/api";
import { EXAMPLE_COMPACTION_THRESHOLD } from "./documents";

const FORBIDDEN_TOKEN = "FORBIDDEN_WORD";

function containsForbiddenToken(update: Uint8Array, encoding: "v1" | "v2"): boolean {
  const decoded = encoding === "v2" ? Y.decodeUpdateV2(update) : Y.decodeUpdate(update);
  for (const struct of decoded.structs) {
    if ("content" in struct && struct.content && "str" in struct.content) {
      const text = struct.content.str;
      if (typeof text === "string" && text.includes(FORBIDDEN_TOKEN)) {
        return true;
      }
    }
  }
  return false;
}

export const {
  init,
  push,
  generateUploadUrl,
  pushLarge,
  pull,
  pushAwareness,
  pullAwareness,
  removeAwareness,
  saveVersion,
  listVersions,
  getVersionState,
  restoreVersion,
  deleteVersion,
} = exposeApi(components.yconvex, {
  compactionThreshold: EXAMPLE_COMPACTION_THRESHOLD,
  onStoreDocument: internal.documents.projectDocument,
  onStoreDocumentDebounceMs: 1_500,
  onStoreDocumentMaxWaitMs: 5_000,
  onLoadDocument: async (_ctx, { docId, doc }) => {
    if (docId === "seeded-demo") {
      doc
        .getText("content")
        .insert(
          0,
          "Welcome to seeded-demo! This text was lazily seeded by exposeApi's onLoadDocument hook on first init.",
        );
      doc.getMap("settings").set("seededBy", "onLoadDocument");
      doc.getArray("list").push(["Seeded item 1", "Seeded item 2"]);
    }
  },
  checkWrite: async (ctx, docId) => {
    // Subdocs inherit the parent document's server read-only lock
    const rootDocId = docId.split(":")[0];
    const settings = await ctx.runQuery(internal.documents.getDocSettingsInternal, {
      docId: rootDocId,
    });
    if (settings?.serverReadOnly) {
      throw new Error(`Document "${rootDocId}" is locked (server read-only)`);
    }
  },
  beforeUpdate: async (_ctx, { update, encoding }) => {
    if (containsForbiddenToken(update, encoding)) {
      throw new Error(`Rejected by beforeUpdate hook: content cannot contain "${FORBIDDEN_TOKEN}"`);
    }
  },
  onUpdate: async (ctx, { docId, update, seq, isLargePush }) => {
    const rootDocId = docId.split(":")[0];
    await ctx.runMutation(internal.documents.recordUpdateHook, {
      docId: rootDocId,
      byteLength: update.byteLength,
      seq,
      isLargePush,
    });
  },
});
