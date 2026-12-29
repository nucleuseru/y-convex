import {
  actionGeneric,
  mutationGeneric,
  queryGeneric,
  type GenericActionCtx,
  type GenericDataModel,
  type GenericMutationCtx,
  type GenericQueryCtx,
} from "convex/server";
import { v } from "convex/values";
import * as Y from "yjs";

import type { ComponentApi } from "../component/_generated/component";
import { toArrayBuffer } from "../shared";

const encodingValidator = v.union(v.literal("v1"), v.literal("v2"));

type AnyQueryCtx = GenericQueryCtx<GenericDataModel>;
type AnyMutationCtx = GenericMutationCtx<GenericDataModel>;
type AnyActionCtx = GenericActionCtx<GenericDataModel>;
type AnyAuthCtx = AnyQueryCtx | AnyMutationCtx | AnyActionCtx;

type RunQueryCtx = Pick<AnyQueryCtx, "runQuery">;
type RunMutationCtx = Pick<AnyMutationCtx, "runMutation">;
type RunActionCtx = Pick<AnyActionCtx, "runAction" | "runMutation" | "runQuery">;

export interface ExposeApiOptions {
  /**
   * Unified authorization guard called for both read and write operations.
   * Throw an error to deny access.
   */
  auth?: (ctx: AnyAuthCtx, docId: string, mode: "read" | "write") => Promise<void> | void;
  /**
   * Called before read operations (`init`, `pull`, `pullAwareness`).
   * Throw an error to deny read access.
   */
  checkRead?: (ctx: AnyQueryCtx | AnyActionCtx, docId: string) => Promise<void> | void;
  /**
   * Called before write operations (`push`, and by default `pushAwareness` / `removeAwareness`).
   * Throw an error to deny write access (for example, to enforce read-only permissions).
   */
  checkWrite?: (ctx: AnyMutationCtx | AnyActionCtx, docId: string) => Promise<void> | void;
  /**
   * Optional guard for awareness mutations (`pushAwareness`, `removeAwareness`).
   * When omitted, falls back to `auth(..., "write")` and `checkWrite`.
   * When provided, invokes `auth(..., "read")` (if set) and `checkAwarenessWrite` instead of
   * `checkWrite`, allowing read-only viewers to publish presence/cursors with
   * `ConvexProvider`'s `awarenessWriteInReadOnly: true`.
   */
  checkAwarenessWrite?: (ctx: AnyMutationCtx, docId: string) => Promise<void> | void;
  /** Maximum accepted inline update size in bytes (default: 512 KiB). */
  maxUpdateBytes?: number;
  /** Incremental update count threshold for automatic compaction (default: 100). */
  compactionThreshold?: number;
  /** Byte threshold above which `init` returns a storage URL instead of inline bytes (default: 512 KiB). */
  inlineThresholdBytes?: number;
  /** Awareness TTL in milliseconds before automatic expiration cleanup (default: 30_000). */
  awarenessTtlMs?: number;
}

async function assertRead(
  options: ExposeApiOptions | undefined,
  ctx: AnyQueryCtx | AnyActionCtx,
  docId: string,
) {
  if (options?.auth) {
    await options.auth(ctx, docId, "read");
  }
  if (options?.checkRead) {
    await options.checkRead(ctx, docId);
  }
}

async function assertWrite(
  options: ExposeApiOptions | undefined,
  ctx: AnyMutationCtx | AnyActionCtx,
  docId: string,
) {
  if (options?.auth) {
    await options.auth(ctx, docId, "write");
  }
  if (options?.checkWrite) {
    await options.checkWrite(ctx, docId);
  }
}

async function assertAwarenessWrite(
  options: ExposeApiOptions | undefined,
  ctx: AnyMutationCtx,
  docId: string,
) {
  if (options?.checkAwarenessWrite) {
    if (options.auth) {
      await options.auth(ctx, docId, "read");
    }
    await options.checkAwarenessWrite(ctx, docId);
    return;
  }
  await assertWrite(options, ctx, docId);
}

export const exposeApi = (component: ComponentApi, options?: ExposeApiOptions) => {
  const init = actionGeneric({
    args: {
      docId: v.string(),
      stateVector: v.bytes(),
    },
    returns: v.object({
      update: v.union(v.bytes(), v.null()),
      updateUrl: v.union(v.string(), v.null()),
      updateEncoding: encodingValidator,
      serverStateVector: v.bytes(),
      latestSeq: v.number(),
      snapshotGeneration: v.number(),
    }),
    handler: async (ctx, args) => {
      await assertRead(options, ctx, args.docId);
      return await ctx.runAction(component.lib.init, {
        docId: args.docId,
        stateVector: args.stateVector,
        compactionThreshold: options?.compactionThreshold,
        inlineThresholdBytes: options?.inlineThresholdBytes,
      });
    },
  });

  const push = mutationGeneric({
    args: {
      docId: v.string(),
      update: v.bytes(),
    },
    returns: v.object({
      seq: v.number(),
      snapshotGeneration: v.number(),
      inserted: v.boolean(),
    }),
    handler: async (ctx, args) => {
      await assertWrite(options, ctx, args.docId);
      return await ctx.runMutation(component.lib.push, {
        docId: args.docId,
        update: args.update,
        maxUpdateBytes: options?.maxUpdateBytes,
        compactionThreshold: options?.compactionThreshold,
      });
    },
  });

  const pull = queryGeneric({
    args: {
      docId: v.string(),
      afterSeq: v.optional(v.number()),
      snapshotGeneration: v.optional(v.number()),
    },
    returns: v.object({
      update: v.bytes(),
      latestSeq: v.number(),
      snapshotGeneration: v.number(),
      needsResync: v.boolean(),
    }),
    handler: async (ctx, args) => {
      await assertRead(options, ctx, args.docId);
      return await ctx.runQuery(component.lib.pull, args);
    },
  });

  const pushAwareness = mutationGeneric({
    args: {
      docId: v.string(),
      clientId: v.number(),
      update: v.bytes(),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
      await assertAwarenessWrite(options, ctx, args.docId);
      return await ctx.runMutation(component.awareness.pushAwareness, {
        ...args,
        ttlMs: options?.awarenessTtlMs,
      });
    },
  });

  const pullAwareness = queryGeneric({
    args: {
      docId: v.string(),
    },
    returns: v.array(
      v.object({
        clientId: v.number(),
        update: v.bytes(),
        updatedAt: v.number(),
      }),
    ),
    handler: async (ctx, args) => {
      await assertRead(options, ctx, args.docId);
      return await ctx.runQuery(component.awareness.pullAwareness, args);
    },
  });

  const removeAwareness = mutationGeneric({
    args: {
      docId: v.string(),
      clientId: v.number(),
    },
    returns: v.null(),
    handler: async (ctx, args) => {
      await assertAwarenessWrite(options, ctx, args.docId);
      return await ctx.runMutation(component.awareness.removeAwareness, args);
    },
  });

  return {
    init,
    push,
    pull,
    pushAwareness,
    pullAwareness,
    removeAwareness,
  };
};

export interface YConvexOptions {
  maxUpdateBytes?: number;
  compactionThreshold?: number;
}

/**
 * Minimal server-side helper for reading, updating, and deleting persisted Yjs documents
 * from Convex backend functions.
 */
export class YConvex {
  constructor(
    private readonly component: ComponentApi,
    private readonly options?: YConvexOptions,
  ) {}

  async getDocState(
    ctx: Pick<RunActionCtx, "runAction">,
    docId: string,
    options?: { format?: "v1" | "v2" },
  ) {
    const res = await ctx.runAction(this.component.lib.getDocState, {
      docId,
      format: options?.format,
    });
    return {
      state: new Uint8Array(res.state),
      stateVector: new Uint8Array(res.stateVector),
      encoding: res.encoding,
      seq: res.seq,
      snapshotGeneration: res.snapshotGeneration,
    };
  }

  /**
   * Hydrates and returns a live `Y.Doc` on the Convex server.
   */
  async getDoc(ctx: Pick<RunActionCtx, "runAction">, docId: string): Promise<Y.Doc> {
    const res = await this.getDocState(ctx, docId, { format: "v2" });
    const doc = new Y.Doc();
    if (res.state.byteLength > 0) {
      Y.applyUpdateV2(doc, res.state);
    }
    return doc;
  }

  /**
   * Pushes a raw V1 Yjs update directly from the server into a document.
   */
  async applyUpdate(ctx: RunMutationCtx, docId: string, update: Uint8Array) {
    return await ctx.runMutation(this.component.lib.push, {
      docId,
      update: toArrayBuffer(update),
      maxUpdateBytes: this.options?.maxUpdateBytes,
      compactionThreshold: this.options?.compactionThreshold,
    });
  }

  async getDocMeta(ctx: RunQueryCtx, docId: string) {
    return await ctx.runQuery(this.component.lib.getDocMeta, { docId });
  }

  async deleteDoc(ctx: RunMutationCtx, docId: string) {
    return await ctx.runMutation(this.component.lib.deleteDoc, { docId });
  }
}
