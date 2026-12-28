import { exposeApi } from "y-convex";

import { components, internal } from "./_generated/api";
import { EXAMPLE_COMPACTION_THRESHOLD } from "./documents";

export const {
  init,
  push,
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
  onUpdate: async (ctx, { docId, update, seq }) => {
    const rootDocId = docId.split(":")[0];
    await ctx.runMutation(internal.documents.recordUpdateHook, {
      docId: rootDocId,
      byteLength: update.byteLength,
      seq,
    });
  },
});
