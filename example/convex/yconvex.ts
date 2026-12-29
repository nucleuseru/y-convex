import { exposeApi } from "y-convex";

import { components, internal } from "./_generated/api";
import { EXAMPLE_COMPACTION_THRESHOLD } from "./documents";

export const { init, push, pull, pushAwareness, pullAwareness, removeAwareness } = exposeApi(
  components.yconvex,
  {
    compactionThreshold: EXAMPLE_COMPACTION_THRESHOLD,
    checkWrite: async (ctx, docId) => {
      const settings = await ctx.runQuery(internal.documents.getDocSettingsInternal, { docId });
      if (settings?.serverReadOnly) {
        throw new Error(`Document "${docId}" is locked (server read-only)`);
      }
    },
  },
);
