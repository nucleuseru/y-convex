# Backend API Reference (`y-convex`)

The root package export `y-convex` provides the server-side helpers for your Convex backend:

```ts
import {
  exposeApi,
  YConvex,
  type ExposeApiOptions,
  type YConvexOptions,
  type StoreDocumentPayload,
  type StoreDocumentReference,
} from "y-convex";
```

---

## 1. `exposeApi(component, options?)`

Creates the 13 public Convex endpoints that wrap `components.yconvex` with your app's authorization, validation, seeding, and projection hooks.

```ts
const api = exposeApi(components.yconvex, options);
```

### Generated Endpoints

| Export              | Convex Type | Auth Guard | Arguments                                                                    | Return Value                                                                                                                                                                                                  |
| ------------------- | ----------- | ---------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `init`              | `action`    | `read`     | `{ docId: string, stateVector: ArrayBuffer }`                                | `{ update: ArrayBuffer \| null, updateUrl: string \| null, updateEncoding: "v1" \| "v2", serverStateVector: ArrayBuffer, latestSeq: number, snapshotGeneration: number, gcDisabled: boolean }`                |
| `push`              | `mutation`  | `write`    | `{ docId: string, update: ArrayBuffer, encoding?: "v1" \| "v2" }`            | `{ seq: number, snapshotGeneration: number, inserted: boolean }`                                                                                                                                              |
| `generateUploadUrl` | `mutation`  | `write`    | `{ docId: string }`                                                          | `string` (one-time Convex Storage upload URL)                                                                                                                                                                 |
| `pushLarge`         | `action`    | `write`    | `{ docId: string, storageId: Id<"_storage">, encoding?: "v1" \| "v2" }`      | `{ seq: number, snapshotGeneration: number, inserted: boolean }`                                                                                                                                              |
| `pull`              | `query`     | `read`     | `{ docId: string, afterSeq?: number, snapshotGeneration?: number }`          | `{ update: ArrayBuffer, latestSeq: number, snapshotGeneration: number, needsResync: boolean }`                                                                                                                |
| `pushAwareness`     | `mutation`  | `write`    | `{ docId: string, clientId: number, update: ArrayBuffer }`                   | `null`                                                                                                                                                                                                        |
| `pullAwareness`     | `query`     | `read`     | `{ docId: string }`                                                          | `Array<{ clientId: number, update: ArrayBuffer, updatedAt: number }>`                                                                                                                                         |
| `removeAwareness`   | `mutation`  | `write`    | `{ docId: string, clientId: number }`                                        | `null`                                                                                                                                                                                                        |
| `saveVersion`       | `action`    | `write`    | `{ docId: string, name?: string, description?: string, createdBy?: string }` | `{ versionId: string, docId: string, name?: string, description?: string, createdBy?: string, createdAt: number, seq: number }`                                                                               |
| `listVersions`      | `query`     | `read`     | `{ docId: string, limit?: number }`                                          | `Array<{ versionId: string, docId: string, name?: string, description?: string, createdBy?: string, createdAt: number, seq: number }>`                                                                        |
| `getVersionState`   | `action`    | `read`     | `{ docId: string, versionId: string, format?: "v1" \| "v2" }`                | `null \| { versionId: string, docId: string, name?: string, description?: string, createdBy?: string, createdAt: number, seq: number, state: ArrayBuffer, encoding: "v1" \| "v2", yjsSnapshot: ArrayBuffer }` |
| `restoreVersion`    | `action`    | `write`    | `{ docId: string, versionId: string, compensatingUpdate?: ArrayBuffer }`     | `{ docId: string, seq: number, snapshotGeneration: number }`                                                                                                                                                  |
| `deleteVersion`     | `mutation`  | `write`    | `{ docId: string, versionId: string }`                                       | `boolean`                                                                                                                                                                                                     |

> **Version ownership check**: `getVersionState`, `restoreVersion`, and `deleteVersion` always pass `docId` to the component and throw `"Version does not belong to the specified document"` if `versionId` belongs to another document. This prevents cross-document IDOR when authorizing by `docId`.

---

### `ExposeApiOptions`

Every field is optional.

```ts
export type StoreDocumentPayload = {
  docId: string;
  seq: number;
  snapshotGeneration: number;
};

export type StoreDocumentReference = FunctionReference<
  "action" | "mutation",
  "internal" | "public",
  StoreDocumentPayload
>;
```

| Option                      | Type                                                                                                                                                                         | Default               | Description                                                                                                                                                                                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`                      | `(ctx: AnyAuthCtx, docId: string, mode: "read" \| "write") => Promise<void> \| void`                                                                                         | —                     | Unified auth guard called first on every read (`"read"`) and write (`"write"`) endpoint. Throw to deny.                                                                                                                                                                     |
| `checkRead`                 | `(ctx: AnyQueryCtx \| AnyActionCtx, docId: string) => Promise<void> \| void`                                                                                                 | —                     | Read-specific auth guard called after `auth` on `init`, `pull`, `pullAwareness`, `listVersions`, `getVersionState`.                                                                                                                                                         |
| `checkWrite`                | `(ctx: AnyMutationCtx \| AnyActionCtx, docId: string) => Promise<void> \| void`                                                                                              | —                     | Write-specific auth guard called after `auth` on `push`, `generateUploadUrl`, `pushLarge`, `pushAwareness`, `removeAwareness`, `saveVersion`, `restoreVersion`, `deleteVersion`.                                                                                            |
| `onLoadDocument`            | `(ctx: AnyActionCtx, info: { docId: string; doc: Y.Doc }) => Promise<void> \| void`                                                                                          | —                     | Invoked during `init` only when `docId` does not yet exist in `documents`. Mutate `info.doc` to seed initial content. Persisted atomically via `seedIfEmpty` (or `seedLargeIfEmptyFromChunks` if > `maxUpdateBytes`). Does **not** trigger `onUpdate` or `onStoreDocument`. |
| `beforeUpdate`              | `(ctx: AnyMutationCtx \| AnyActionCtx, info: { docId: string; update: Uint8Array; encoding: "v1" \| "v2"; isLargePush: boolean }) => Promise<void> \| void`                  | —                     | Pre-commit validation hook invoked before writing in `push` (`isLargePush: false`) and `pushLarge` (`isLargePush: true`). Throw to abort the write.                                                                                                                         |
| `onUpdate`                  | `(ctx: AnyMutationCtx \| AnyActionCtx, info: { docId: string; update: Uint8Array; seq: number; snapshotGeneration: number; isLargePush: boolean }) => Promise<void> \| void` | —                     | Post-commit hook invoked only when `result.inserted === true` (non-empty updates) in `push` and `pushLarge`.                                                                                                                                                                |
| `onStoreDocument`           | `StoreDocumentReference`                                                                                                                                                     | —                     | Reference to an `internalAction`, `internalMutation`, `action`, or `mutation` receiving `{ docId, seq, snapshotGeneration }` on a debounced schedule after `push`, `pushLarge`, or `restoreVersion`.                                                                        |
| `onStoreDocumentDebounceMs` | `number`                                                                                                                                                                     | `2_000`               | Trailing debounce window (ms) after each write before invoking `onStoreDocument`.                                                                                                                                                                                           |
| `onStoreDocumentMaxWaitMs`  | `number`                                                                                                                                                                     | `10_000`              | Maximum delay cap (ms) under continuous editing before `onStoreDocument` is forced to run. Clamped to `>= onStoreDocumentDebounceMs`.                                                                                                                                       |
| `maxUpdateBytes`            | `number`                                                                                                                                                                     | `524_288` (512 KiB)   | Max inline V1 byte size accepted by `push` (and max inline seed size before `onLoadDocument` switches to chunked large seeding).                                                                                                                                            |
| `maxLargeUpdateBytes`       | `number`                                                                                                                                                                     | `16_777_216` (16 MiB) | Max byte size accepted by `pushLarge` and large `onLoadDocument` seeds.                                                                                                                                                                                                     |
| `compactionThreshold`       | `number`                                                                                                                                                                     | `100`                 | Pending incremental update count that triggers background V2 snapshot compaction.                                                                                                                                                                                           |
| `inlineThresholdBytes`      | `number`                                                                                                                                                                     | `524_288` (512 KiB)   | Diff byte size above which `init` returns an `updateUrl` (V2 storage blob) instead of inline `update` bytes.                                                                                                                                                                |
| `awarenessTtlMs`            | `number`                                                                                                                                                                     | `30_000`              | Ephemeral awareness row expiration TTL in ms (clamped internally to `5_000`–`300_000`).                                                                                                                                                                                     |

See [Auth & Server Lifecycle Hooks](./lifecycle-hooks-and-auth.md) for detailed patterns and edge cases for every hook.

---

## 2. `YConvex` Server-Side SDK Class

Use `YConvex` inside your own Convex queries, mutations, actions, crons, HTTP actions, or AI agent workflows to manipulate Yjs documents directly on the server.

```ts
import { YConvex } from "y-convex";

import { components } from "./_generated/api";

const yconvex = new YConvex(components.yconvex, {
  maxUpdateBytes: 512 * 1024,
  compactionThreshold: 100,
});
```

### Constructor

```ts
new YConvex(component: ComponentApi, options?: YConvexOptions)
```

| Option                | Type     | Default   | Description                                                                          |
| --------------------- | -------- | --------- | ------------------------------------------------------------------------------------ |
| `maxUpdateBytes`      | `number` | `524_288` | Passed to `component.lib.push` during `applyUpdate`, `mutateDoc`, and `importState`. |
| `compactionThreshold` | `number` | `100`     | Passed to `component.lib.push` during `applyUpdate`, `mutateDoc`, and `importState`. |

> **Note**: Methods on `YConvex` call component functions directly and therefore **bypass** `exposeApi` hooks (`auth`, `checkRead`, `checkWrite`, `beforeUpdate`, `onUpdate`, `onStoreDocument`). Always enforce authorization inside your own Convex endpoints that call `YConvex`.

---

### Document Read & Inspection Methods

#### `getDocState(ctx, docId, options?)`

- **Required `ctx`**: Action (`runAction`)
- **Arguments**: `docId: string`, `options?: { format?: "v1" | "v2" }` (default `"v1"`)
- **Returns**:
  ```ts
  Promise<{
    state: Uint8Array;
    stateVector: Uint8Array;
    encoding: "v1" | "v2";
    seq: number;
    snapshotGeneration: number;
    gcDisabled: boolean;
  }>;
  ```
- Merges all compacted snapshots and pending updates on the server and returns the full document state and state vector.

#### `getDoc(ctx, docId, options?)`

- **Required `ctx`**: Action (`runAction`)
- **Arguments**: `docId: string`, `options?: { gc?: boolean }` (defaults to `!res.gcDisabled`)
- **Returns**: `Promise<Y.Doc>`
- Hydrates a live `Y.Doc` from V2 state. Useful for plain-text extraction, search projections, RAG chunking, or server-side validation.
- **Important**: Call `doc.destroy()` once you have extracted the values you need so memory is released cleanly.

#### `getDocMeta(ctx, docId)`

- **Required `ctx`**: Query, Mutation, or Action (`runQuery`)
- **Returns**:
  ```ts
  Promise<null | {
    docId: string;
    seq: number;
    snapshotGeneration: number;
    pendingUpdateCount: number;
    gcDisabled: boolean;
    updatedAt: number;
  }>;
  ```
- Cheap, database-only read (no File Storage fetches). Returns `null` if the document has never been created.

#### `exportState(ctx, docId, format?)`

- **Required `ctx`**: Action (`runAction`)
- **Arguments**: `docId: string`, `format: "v1" | "v2" = "v1"`
- **Returns**: `Promise<Uint8Array>`
- Convenience wrapper around `getDocState` returning only the encoded state bytes.

---

### Document Write & Lifecycle Methods

#### `applyUpdate(ctx, docId, update, options?)`

- **Required `ctx`**: Mutation or Action (`runMutation`)
- **Arguments**: `docId: string`, `update: Uint8Array`, `options?: { encoding?: "v1" | "v2" }`
- **Returns**: `Promise<{ seq: number; snapshotGeneration: number; inserted: boolean }>`
- Pushes raw Yjs update bytes directly into the document. All connected clients receive the edit reactively via `pull`. Empty / no-op updates return `inserted: false`.

#### `mutateDoc(ctx, docId, mutate, options?)`

- **Required `ctx`**: Action (`runAction`, `runMutation`, `runQuery`)
- **Arguments**:
  - `docId: string`
  - `mutate: (doc: Y.Doc) => void`
  - `options?: { gc?: boolean }`
- **Returns**:
  ```ts
  Promise<{
    doc: Y.Doc;
    seq: number;
    snapshotGeneration: number;
    inserted: boolean;
  }>;
  ```
- Hydrates the current document via `getDoc`, records `beforeSv = Y.encodeStateVector(doc)`, runs `mutate(doc)` inside `doc.transact(..., "y-convex-server")`, computes the minimal CRDT diff (`Y.encodeStateAsUpdate(doc, beforeSv)`), and persists it via `applyUpdate`.
- Because it computes a CRDT diff rather than replacing the document, concurrent edits by human users merge cleanly without data loss. Remember to call `result.doc.destroy()` if you do not keep using the returned `doc`.

#### `importState(ctx, docId, state, format?)`

- **Required `ctx`**: Mutation or Action (`runMutation`)
- **Arguments**: `docId: string`, `state: Uint8Array`, `format: "v1" | "v2" = "v1"`
- **Returns**: `Promise<{ seq: number; snapshotGeneration: number; inserted: boolean }>`
- Merges an exported V1 or V2 Yjs update/snapshot into `docId` (equivalent to `applyUpdate(ctx, docId, state, { encoding: format })`).

#### `setDocConfig(ctx, docId, config)`

- **Required `ctx`**: Mutation or Action (`runMutation`)
- **Arguments**: `docId: string`, `config: { gcDisabled: boolean }`
- **Returns**: Updated `DocMeta` (`{ docId, seq, snapshotGeneration, pendingUpdateCount, gcDisabled, updatedAt }`).
- Creates the `documents` metadata row if it does not yet exist (`seq: 0`). Setting `gcDisabled: true` preserves Yjs tombstones for snapshot diffing and version inspection.

#### `cloneDoc(ctx, sourceDocId, targetDocId, options?)`

- **Required `ctx`**: Action (`runAction`)
- **Arguments**: `sourceDocId: string`, `targetDocId: string`, `options?: { gcDisabled?: boolean }` (defaults to source doc's `gcDisabled`)
- **Returns**: `Promise<{ seq: number; snapshotGeneration: number }>`
- Copies the merged V2 state of `sourceDocId` into a new snapshot in `targetDocId` (replacing any prior state in `targetDocId`). Does not copy version history or awareness rows.

#### `deleteDoc(ctx, docId)`

- **Required `ctx`**: Mutation or Action (`runMutation`)
- **Returns**:
  ```ts
  Promise<{
    deletedUpdates: number;
    deletedSnapshots: number;
    deletedAwareness: number;
    deletedVersions: number;
  }>;
  ```
- Atomically removes the `documents` row, all `updates`, all `snapshots` (and their `_storage` files), all `awareness` rows, all `versions` (and their `_storage` files), and cancels any pending `storeJobId` and awareness `cleanupJobId` scheduled jobs.

---

### Version History Methods

#### `saveVersion(ctx, docId, meta?)`

- **Required `ctx`**: Action (`runAction`)
- **Arguments**: `docId: string`, `meta?: { name?: string; description?: string; createdBy?: string }`
- **Returns**: `Promise<{ versionId: string; docId: string; name?: string; description?: string; createdBy?: string; createdAt: number; seq: number }>`
- Captures the full merged V2 state into component `_storage` along with an encoded `Y.Snapshot` (`yjsSnapshot`).

#### `listVersions(ctx, docId, options?)`

- **Required `ctx`**: Query, Mutation, or Action (`runQuery`)
- **Arguments**: `docId: string`, `options?: { limit?: number }` (default `50`, clamped to `1..200`)
- **Returns**: Newest-first array of version summaries.

#### `getVersionState(ctx, versionId, options?)`

- **Required `ctx`**: Action (`runAction`)
- **Arguments**: `versionId: string`, `options?: { docId?: string; format?: "v1" | "v2" }` (default `"v1"`)
- **Returns**: `null` if missing, otherwise:
  ```ts
  {
    versionId: string;
    docId: string;
    name?: string;
    description?: string;
    createdBy?: string;
    createdAt: number;
    seq: number;
    state: Uint8Array;
    encoding: "v1" | "v2";
    yjsSnapshot: Uint8Array;
  }
  ```

#### `getVersionDoc(ctx, versionId, options?)`

- **Required `ctx`**: Action (`runAction`)
- **Arguments**: `versionId: string`, `options?: { docId?: string; gc?: boolean }` (default `gc: true`)
- **Returns**: `Promise<Y.Doc | null>`
- Convenience wrapper around `getVersionState` that hydrates a `Y.Doc` directly from the version's V2 state. Remember to call `doc.destroy()` after reading.

#### `restoreVersion(ctx, versionId, options?)`

- **Required `ctx`**: Action (`runAction`)
- **Arguments**: `versionId: string`, `options?: { docId?: string; compensatingUpdate?: Uint8Array }`
- **Returns**: `Promise<{ docId: string; seq: number; snapshotGeneration: number }>`
- Supports two restore modes (see [Version History & Restore Modes](./features-and-recipes.md#version-history--garbage-collection)):
  1. **Snapshot replacement** (omit `compensatingUpdate`): replaces server state with the version's V2 snapshot and increments `snapshotGeneration`.
  2. **CRDT compensating restore** (provide `compensatingUpdate`): pushes a normal forward CRDT update so live connected clients converge in-place without needing to recreate their `Y.Doc`.

#### `deleteVersion(ctx, versionId, options?)`

- **Required `ctx`**: Mutation or Action (`runMutation`)
- **Arguments**: `versionId: string`, `options?: { docId?: string }`
- **Returns**: `Promise<boolean>` (`true` if deleted, `false` if not found). Also deletes the version's `_storage` blob.
