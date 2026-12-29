/* eslint-disable */
/**
 * Generated `ComponentApi` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type { FunctionReference } from "convex/server";

/**
 * A utility for referencing a Convex component's exposed API.
 *
 * Useful when expecting a parameter like `components.myComponent`.
 * Usage:
 * ```ts
 * async function myFunction(ctx: QueryCtx, component: ComponentApi) {
 *   return ctx.runQuery(component.someFile.someQuery, { ...args });
 * }
 * ```
 */
export type ComponentApi<Name extends string | undefined = string | undefined> =
  {
    awareness: {
      pullAwareness: FunctionReference<
        "query",
        "internal",
        { docId: string },
        Array<{ clientId: number; update: ArrayBuffer; updatedAt: number }>,
        Name
      >;
      pushAwareness: FunctionReference<
        "mutation",
        "internal",
        {
          clientId: number;
          docId: string;
          ttlMs?: number;
          update: ArrayBuffer;
        },
        null,
        Name
      >;
      removeAwareness: FunctionReference<
        "mutation",
        "internal",
        { clientId: number; docId: string },
        null,
        Name
      >;
    };
    lib: {
      deleteDoc: FunctionReference<
        "mutation",
        "internal",
        { docId: string },
        {
          deletedAwareness: number;
          deletedSnapshots: number;
          deletedUpdates: number;
        },
        Name
      >;
      getDocMeta: FunctionReference<
        "query",
        "internal",
        { docId: string },
        null | {
          docId: string;
          pendingUpdateCount: number;
          seq: number;
          snapshotGeneration: number;
          updatedAt: number;
        },
        Name
      >;
      getDocState: FunctionReference<
        "action",
        "internal",
        { docId: string; format?: "v1" | "v2" },
        {
          encoding: "v1" | "v2";
          seq: number;
          snapshotGeneration: number;
          state: ArrayBuffer;
          stateVector: ArrayBuffer;
        },
        Name
      >;
      init: FunctionReference<
        "action",
        "internal",
        {
          compactionThreshold?: number;
          docId: string;
          inlineThresholdBytes?: number;
          stateVector: ArrayBuffer;
        },
        {
          latestSeq: number;
          serverStateVector: ArrayBuffer;
          snapshotGeneration: number;
          update: ArrayBuffer | null;
          updateEncoding: "v1" | "v2";
          updateUrl: string | null;
        },
        Name
      >;
      pull: FunctionReference<
        "query",
        "internal",
        { afterSeq?: number; docId: string; snapshotGeneration?: number },
        {
          latestSeq: number;
          needsResync: boolean;
          snapshotGeneration: number;
          update: ArrayBuffer;
        },
        Name
      >;
      push: FunctionReference<
        "mutation",
        "internal",
        {
          compactionThreshold?: number;
          docId: string;
          maxUpdateBytes?: number;
          update: ArrayBuffer;
        },
        { inserted: boolean; seq: number; snapshotGeneration: number },
        Name
      >;
    };
  };
