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
      cloneDoc: FunctionReference<
        "action",
        "internal",
        { gcDisabled?: boolean; sourceDocId: string; targetDocId: string },
        { seq: number; snapshotGeneration: number },
        Name
      >;
      deleteDoc: FunctionReference<
        "mutation",
        "internal",
        { docId: string },
        {
          deletedAwareness: number;
          deletedSnapshots: number;
          deletedUpdates: number;
          deletedVersions: number;
        },
        Name
      >;
      generateUploadUrl: FunctionReference<
        "mutation",
        "internal",
        {},
        string,
        Name
      >;
      getDocMeta: FunctionReference<
        "query",
        "internal",
        { docId: string },
        null | {
          docId: string;
          gcDisabled: boolean;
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
          gcDisabled: boolean;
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
          gcDisabled: boolean;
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
          encoding?: "v1" | "v2";
          maxUpdateBytes?: number;
          onStoreDocument?: {
            debounceMs?: number;
            handle: string;
            maxWaitMs?: number;
          };
          update: ArrayBuffer;
        },
        { inserted: boolean; seq: number; snapshotGeneration: number },
        Name
      >;
      pushLarge: FunctionReference<
        "action",
        "internal",
        {
          docId: string;
          encoding?: "v1" | "v2";
          maxLargeUpdateBytes?: number;
          onStoreDocument?: {
            debounceMs?: number;
            handle: string;
            maxWaitMs?: number;
          };
          storageId: string;
        },
        { inserted: boolean; seq: number; snapshotGeneration: number },
        Name
      >;
      pushLargeFromChunks: FunctionReference<
        "action",
        "internal",
        {
          chunkFileIds: Array<string>;
          docId: string;
          encoding?: "v1" | "v2";
          maxLargeUpdateBytes?: number;
          onStoreDocument?: {
            debounceMs?: number;
            handle: string;
            maxWaitMs?: number;
          };
        },
        { inserted: boolean; seq: number; snapshotGeneration: number },
        Name
      >;
      seedIfEmpty: FunctionReference<
        "mutation",
        "internal",
        {
          docId: string;
          encoding?: "v1" | "v2";
          maxUpdateBytes?: number;
          update: ArrayBuffer;
        },
        { seeded: boolean; seq: number; snapshotGeneration: number },
        Name
      >;
      seedLargeIfEmptyFromChunks: FunctionReference<
        "action",
        "internal",
        {
          chunkFileIds: Array<string>;
          docId: string;
          encoding?: "v1" | "v2";
          maxLargeUpdateBytes?: number;
        },
        { seeded: boolean; seq: number; snapshotGeneration: number },
        Name
      >;
      setDocConfig: FunctionReference<
        "mutation",
        "internal",
        { docId: string; gcDisabled: boolean },
        {
          docId: string;
          gcDisabled: boolean;
          pendingUpdateCount: number;
          seq: number;
          snapshotGeneration: number;
          updatedAt: number;
        },
        Name
      >;
      stageUploadChunk: FunctionReference<
        "action",
        "internal",
        { chunk: ArrayBuffer },
        string,
        Name
      >;
    };
    versions: {
      deleteVersion: FunctionReference<
        "mutation",
        "internal",
        { docId?: string; versionId: string },
        boolean,
        Name
      >;
      getVersionState: FunctionReference<
        "action",
        "internal",
        { docId?: string; format?: "v1" | "v2"; versionId: string },
        null | {
          createdAt: number;
          createdBy?: string;
          description?: string;
          docId: string;
          encoding: "v1" | "v2";
          name?: string;
          seq: number;
          state: ArrayBuffer;
          versionId: string;
          yjsSnapshot: ArrayBuffer;
        },
        Name
      >;
      listVersions: FunctionReference<
        "query",
        "internal",
        { docId: string; limit?: number },
        Array<{
          createdAt: number;
          createdBy?: string;
          description?: string;
          docId: string;
          name?: string;
          seq: number;
          versionId: string;
        }>,
        Name
      >;
      restoreVersion: FunctionReference<
        "action",
        "internal",
        {
          compensatingUpdate?: ArrayBuffer;
          docId?: string;
          onStoreDocument?: {
            debounceMs?: number;
            handle: string;
            maxWaitMs?: number;
          };
          versionId: string;
        },
        { docId: string; seq: number; snapshotGeneration: number },
        Name
      >;
      saveVersion: FunctionReference<
        "action",
        "internal",
        {
          createdBy?: string;
          description?: string;
          docId: string;
          name?: string;
        },
        {
          createdAt: number;
          createdBy?: string;
          description?: string;
          docId: string;
          name?: string;
          seq: number;
          versionId: string;
        },
        Name
      >;
    };
  };
