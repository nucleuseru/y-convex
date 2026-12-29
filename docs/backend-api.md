# Backend API Reference (`y-convex`)

Import from `"y-convex"` inside your Convex backend functions (`convex/*.ts`).

## `exposeApi(component, options?)`

Creates public Convex endpoints wrapping the isolated `y-convex` component with optional authorization and tuning options.

```ts
import { exposeApi } from "y-convex";

import { components } from "./_generated/api";

export const { init, push, pull, pushAwareness, pullAwareness, removeAwareness } = exposeApi(
  components.yconvex,
  {
    auth: async (ctx, docId, mode) => {
      const identity = await ctx.auth.getUserIdentity();
      if (!identity) throw new Error("Unauthorized");
    },
  },
);
```

### Returned Endpoints

| Export            | Convex Type | Guard Called                                             | Description                                                                                                                              |
| ----------------- | ----------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `init`            | `action`    | `auth("read")`, `checkRead`                              | State-vector handshake returning missing diff (inline V1 or storage URL V2), `serverStateVector`, `latestSeq`, and `snapshotGeneration`. |
| `push`            | `mutation`  | `auth("write")`, `checkWrite`                            | Appends a V1 Yjs update for `docId`.                                                                                                     |
| `pull`            | `query`     | `auth("read")`, `checkRead`                              | Reactive incremental pull of updates after `afterSeq`, with `needsResync` gap detection.                                                 |
| `pushAwareness`   | `mutation`  | `checkAwarenessWrite` (or `auth("write")`, `checkWrite`) | Upserts a client's encoded awareness state with TTL refresh.                                                                             |
| `pullAwareness`   | `query`     | `auth("read")`, `checkRead`                              | Reactive query returning active awareness rows for `docId`.                                                                              |
| `removeAwareness` | `mutation`  | `checkAwarenessWrite` (or `auth("write")`, `checkWrite`) | Immediately removes a client's awareness row on disconnect.                                                                              |

### `ExposeApiOptions`

| Option                 | Type                                                             | Default             | Description                                                                                    |
| ---------------------- | ---------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------- |
| `auth`                 | `(ctx, docId, mode: "read" \| "write") => Promise<void> \| void` | —                   | Unified authorization guard called before every read or write operation. Throw to deny access. |
| `checkRead`            | `(ctx, docId) => Promise<void> \| void`                          | —                   | Additional read guard for `init`, `pull`, and `pullAwareness`.                                 |
| `checkWrite`           | `(ctx, docId) => Promise<void> \| void`                          | —                   | Additional write guard for `push` (and `pushAwareness`/`removeAwareness` by default).          |
| `checkAwarenessWrite`  | `(ctx, docId) => Promise<void> \| void`                          | —                   | Optional guard for `pushAwareness`/`removeAwareness` (uses `auth("read")` when set).           |
| `maxUpdateBytes`       | `number`                                                         | `524_288` (512 KiB) | Maximum inline V1 byte size accepted by `push`.                                                |
| `compactionThreshold`  | `number`                                                         | `100`               | Number of pending updates before automatic snapshot compaction triggers.                       |
| `inlineThresholdBytes` | `number`                                                         | `524_288` (512 KiB) | Byte threshold above which `init` returns a storage URL instead of inline bytes.               |
| `awarenessTtlMs`       | `number`                                                         | `30_000`            | Awareness TTL in milliseconds (clamped to `5_000..300_000`).                                   |

---

## `new YConvex(component, options?)`

Minimal server-side helper for reading, updating, and deleting persisted Yjs documents from your own Convex actions, mutations, or queries.

> **Note**: Methods on `YConvex` call component functions directly and **bypass** `exposeApi` auth guards. Always enforce authorization in your own Convex endpoints that call `YConvex`.

```ts
import { YConvex } from "y-convex";

import { components } from "./_generated/api";

const yconvex = new YConvex(components.yconvex, {
  compactionThreshold: 100,
  maxUpdateBytes: 512 * 1024,
});
```

### Methods

#### `getDoc(ctx, docId): Promise<Y.Doc>`

Hydrates and returns a live `Y.Doc` in a Convex action. Call `doc.destroy()` when finished.

#### `getDocState(ctx, docId, options?: { format?: "v1" | "v2" })`

Returns `{ state: Uint8Array, stateVector: Uint8Array, encoding: "v1" | "v2", seq: number, snapshotGeneration: number }`.

#### `getDocMeta(ctx, docId)`

Query helper returning `{ docId, seq, snapshotGeneration, pendingUpdateCount, updatedAt } | null`.

#### `applyUpdate(ctx, docId, update: Uint8Array)`

Mutation helper that pushes a raw V1 Yjs update directly from the server into a collaborative document. Returns `{ seq, snapshotGeneration, inserted }`.

#### `deleteDoc(ctx, docId)`

Mutation helper that deletes the document's metadata, updates, snapshots (including Convex File Storage blobs), and awareness rows (cancelling pending cleanup jobs). Returns `{ deletedUpdates, deletedSnapshots, deletedAwareness }`.
