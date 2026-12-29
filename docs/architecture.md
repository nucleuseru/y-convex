# Architecture & Sync Engine

This document explains how `y-convex` stores Yjs documents inside Convex, how clients synchronize incrementally without WebSocket servers, and how compaction, large payloads, awareness, and subdocuments work under the hood.

---

## 1. Isolated Component Data Model

`y-convex` is implemented as a Convex component (`src/component/schema.ts`). All five tables and all snapshot/version blobs live inside the component's isolated database and `_storage` namespace.

### `documents`

One metadata row per `docId`. Indexed by `by_doc_id` (`["docId"]`).

| Field                 | Type                          | Description                                                                                                                                                                              |
| --------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docId`               | `string`                      | Unique document identifier (subdocs default to `${parentDocId}:${subdoc.guid}`).                                                                                                         |
| `seq`                 | `number`                      | Monotonically increasing sequence number incremented on every persisted write (`push`, `pushLarge`, `seedIfEmpty`, `replaceDocWithSnapshot`, `cloneDoc`).                                |
| `snapshotGeneration`  | `number`                      | Monotonically increasing counter incremented whenever a V2 snapshot is committed (compaction, `pushLarge`, `seedLargeIfEmptyFromChunks`, `restoreVersion` snapshot replace, `cloneDoc`). |
| `pendingUpdateCount`  | `number`                      | Count of incremental rows currently in `updates` awaiting compaction.                                                                                                                    |
| `compactingSince`     | `number?`                     | Timestamp (ms) acting as a single-flight compaction lease lock (`COMPACTION_LOCK_TTL_MS = 60_000`).                                                                                      |
| `gcDisabled`          | `boolean`                     | When `true`, signals that Yjs tombstones should be preserved (`new Y.Doc({ gc: false })`) for richer version inspection/diffing.                                                         |
| `updatedAt`           | `number`                      | Epoch ms of the most recent write or config update.                                                                                                                                      |
| `storeJobId`          | `Id<"_scheduled_functions">?` | Active scheduled `internal.lib.executeScheduledStore` job ID for debounced `onStoreDocument`.                                                                                            |
| `storeFirstPendingAt` | `number?`                     | Epoch ms when the current un-flushed `onStoreDocument` debounce window began (used to enforce `maxWaitMs`).                                                                              |

### `updates`

Append-only log of incremental V1 Yjs updates since the latest compacted snapshot. Indexed by `by_doc_id_and_seq` (`["docId", "seq"]`).

| Field    | Type     | Description                                                                                                                                                 |
| -------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docId`  | `string` | Document identifier.                                                                                                                                        |
| `seq`    | `number` | Sequence number assigned atomically inside `push` or `seedIfEmpty`.                                                                                         |
| `update` | `bytes`  | V1-encoded Yjs update bytes. (If a client sends V2 inline, `push` converts it to V1 before storage so `pull` can merge rows cheaply with `Y.mergeUpdates`). |

### `snapshots`

Compacted V2-encoded document snapshots stored in component `_storage`. Indexed by `by_doc_id` (`["docId"]`).

| Field        | Type             | Description                                                                                                               |
| ------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `docId`      | `string`         | Document identifier.                                                                                                      |
| `fileId`     | `Id<"_storage">` | Pointer to the V2-encoded Yjs update blob in component File Storage.                                                      |
| `generation` | `number`         | Snapshot generation matching `documents.snapshotGeneration`.                                                              |
| `upToSeq`    | `number`         | Highest `seq` incorporated into this snapshot. Used by `pull` to detect whether a client's cursor fell behind compaction. |

### `awareness`

Per-client ephemeral presence state. Indexed by `by_doc_id` (`["docId"]`) and `by_doc_id_and_client_id` (`["docId", "clientId"]`).

| Field          | Type                          | Description                                                                                             |
| -------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| `docId`        | `string`                      | Document identifier.                                                                                    |
| `clientId`     | `number`                      | Yjs `doc.clientID`.                                                                                     |
| `update`       | `bytes`                       | Binary payload from `y-protocols/awareness` `encodeAwarenessUpdate`.                                    |
| `updatedAt`    | `number`                      | Last heartbeat/update epoch ms.                                                                         |
| `expiresAt`    | `number`                      | Scheduled expiration epoch ms (`now + ttlMs`).                                                          |
| `cleanupJobId` | `Id<"_scheduled_functions">?` | Scheduled `internal.awareness.cleanupClient` job ID (cancelled and replaced on every update/heartbeat). |

### `versions`

Named point-in-time snapshots of documents. Indexed by `by_doc_id` (`["docId"]`) and `by_doc_id_and_created_at` (`["docId", "createdAt"]`).

| Field         | Type             | Description                                                                                         |
| ------------- | ---------------- | --------------------------------------------------------------------------------------------------- |
| `docId`       | `string`         | Document identifier.                                                                                |
| `name`        | `string?`        | Optional human-readable label.                                                                      |
| `description` | `string?`        | Optional description.                                                                               |
| `createdBy`   | `string?`        | Optional author identifier.                                                                         |
| `createdAt`   | `number`         | Creation epoch ms.                                                                                  |
| `yjsSnapshot` | `bytes`          | Encoded `Y.Snapshot` (`Y.encodeSnapshot(Y.snapshot(tempDoc))`) for Yjs snapshot diffing/inspection. |
| `stateFileId` | `Id<"_storage">` | Full V2-encoded document state blob in component File Storage.                                      |
| `seq`         | `number`         | Document `seq` at the time the version was captured.                                                |

---

## 2. End-to-End Sync Protocol

Synchronization uses three Convex primitives: an **action** for initial handshake (`init`), a **reactive query** for real-time tailing (`pull`), and a **mutation or action** for outbound writes (`push` / `pushLarge`).

```mermaid
sequenceDiagram
  participant Client as ConvexProvider
  participant Init as exposeApi.init (Action)
  participant Pull as exposeApi.pull (Reactive Query)
  participant Push as exposeApi.push / pushLarge

  Client->>Init: init({ docId, stateVector })
  Note over Init: 1. assertRead<br/>2. onLoadDocument if doc missing (atomic seedIfEmpty)<br/>3. Load snapshots + updates -> mergedV2<br/>4. Compute diff vs client stateVector
  Init-->>Client: { update | updateUrl, updateEncoding, serverStateVector, latestSeq, snapshotGeneration, gcDisabled }

  Note over Client: Apply remote diff with origin=provider<br/>Compute localDiff = encodeStateAsUpdate(doc, serverStateVector)<br/>Queue localDiff if non-empty

  Client->>Pull: subscribe pull({ docId, afterSeq: latestSeq, snapshotGeneration })
  Note over Client: status = "connected", synced = true, whenSynced resolves

  opt Local edits exist (offline / pre-connect)
    Client->>Push: flush() -> push or pushLarge
    Push-->>Client: { seq, snapshotGeneration, inserted }
  end

  loop Real-time collaboration
    Pull-->>Client: Reactive update when new seq > afterSeq
    Note over Client: Apply with origin=provider<br/>Advance cursor every cursorAdvanceBatchSize (20) updates<br/>If needsResync === true -> resync() (re-runs init)
  end
```

### Why `init` Is an Action

Loading compacted V2 snapshots from Convex File Storage (`ctx.storage.get(fileId)`) and offloading large diffs via `ctx.storage.store(...)` + `ctx.storage.getUrl(...)` require action capabilities. Performing the Yjs V2 state merge and diff in an action also keeps `pull` queries fast and purely database-backed.

### Initial Sync Offload Paths in `init`

When `component.lib.init` computes the diff for a connecting client:

1. **Zero-copy fast path**: If the client has an empty state vector, there are `0` pending updates, there is exactly `1` snapshot, and `mergedV2.byteLength > inlineThresholdBytes` (default `512 KiB`), `init` returns `update: null`, `updateUrl: <storage URL of snapshot>`, `updateEncoding: "v2"`.
2. **Inline diff path**: Otherwise, `init` computes `diffV1 = diffV2ForClientV1(mergedV2, clientSv)`. If `diffV1.byteLength <= inlineThresholdBytes`, it returns `update: diffV1`, `updateUrl: null`, `updateEncoding: "v1"`.
3. **Offloaded diff path**: If `diffV1` exceeds `inlineThresholdBytes`, `init` computes `diffV2 = Y.diffUpdateV2(mergedV2, clientSv)`, stores it as a temporary blob in component `_storage`, schedules `internal.lib.deleteTempFile` after `TEMP_STORAGE_TTL_MS` (5 minutes), and returns `update: null`, `updateUrl`, `updateEncoding: "v2"`.

The client downloads `updateUrl` with `fetch` and applies it with `Y.applyUpdateV2(doc, bytes, provider)`.

### Reactive Tailing (`pull`) & Cursor Advancement

- After `init`, `ConvexProvider` subscribes to `api.pull({ docId, afterSeq: subscribedAfterSeq, snapshotGeneration })`.
- Whenever any client (or server) pushes an update, Convex reactively re-runs `pull`, which queries `updates` with `by_doc_id_and_seq` where `seq > afterSeq` (capped at `MAX_PULL_BATCH = 200`), merges them via `Y.mergeUpdates`, and returns `{ update, latestSeq, snapshotGeneration, needsResync }`.
- To avoid re-subscribing on every single keystroke while also keeping the query result bounded, `ConvexProvider` advances `subscribedAfterSeq` and re-subscribes once `appliedSeq - subscribedAfterSeq >= cursorAdvanceBatchSize` (default `20`).
- **Compaction-gap & lag detection (`needsResync`)**:
  - If `args.snapshotGeneration !== docMeta.snapshotGeneration` AND (`afterSeq` is undefined, no snapshot exists, or `afterSeq < latestSnapshot.upToSeq`), `pull` returns `needsResync: true`.
  - If `updates.length === MAX_PULL_BATCH` (200) and `lastBatchSeq < docMeta.seq` (meaning the client fell more than 200 updates behind), `pull` also returns `needsResync: true`.
  - On `needsResync: true`, `ConvexProvider` automatically calls `resync()`, which tears down the `pull` subscription, resets `synced` to `false`, and runs a fresh `init` handshake.

### Pure Deletions (`DeleteSet`-Only Updates)

Some CRDT libraries mistakenly check `decoded.structs.length > 0` to detect no-op updates, which silently drops pure deletions. `y-convex` explicitly checks both `decoded.structs.length > 0` **and** non-empty `decoded.ds.clients` (`hasUpdateContent` / `hasUpdateContentV2`) on both client and server.

---

## 3. Adaptive Outbound Encoding & Large Pushes

Convex mutations enforce a 1 MiB value limit. `ConvexProvider.sendUpdate` uses a three-tier adaptive strategy to stay fast for small edits while supporting multi-megabyte updates (such as pasting high-res content or bulk imports):

| Merged Batch Size                                                     | Encoding | Endpoint Used                                                                 | Server Storage Path                                                                                                                                                                                                          |
| --------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `< v2EncodeThresholdBytes` (default **16 KiB**)                       | V1       | `api.push` (mutation)                                                         | Stored directly in `updates` table.                                                                                                                                                                                          |
| `>= 16 KiB` and V2 size `<= maxInlinePushBytes` (default **512 KiB**) | V2       | `api.push({ encoding: "v2" })` (mutation)                                     | Decoded to V1 (`convertUpdateFormatV2ToV1`), checked against `maxUpdateBytes`, stored in `updates`.                                                                                                                          |
| V2 size `> maxInlinePushBytes` (default **512 KiB**)                  | V2       | `api.generateUploadUrl` → `POST` to Convex Storage → `api.pushLarge` (action) | App validates via `beforeUpdate`, stages into component `_storage` in `512 KiB` chunks (`stageUploadChunk`), merges into a new V2 snapshot (`pushLargeFromChunks` → `commitLargeSnapshot`), deletes temp blobs in `finally`. |

> **Why chunked staging between app and component?** Convex isolates app `_storage` from component `_storage`. `exposeApi.generateUploadUrl` uploads to app storage so `beforeUpdate` can inspect the full payload in the app's action context; `exposeApi.pushLarge` then transfers the bytes in 512 KiB chunks into component storage before committing the merged V2 snapshot, staying safely under Convex's 1 MiB function-argument limit even for 16 MiB payloads.

> **Fallback behavior**: If `api.generateUploadUrl` or `api.pushLarge` are not exported, `ConvexProvider` falls back to `api.push` with `encoding: "v2"`.

---

## 4. Single-Flight Compaction

Without compaction, `updates` rows would grow indefinitely and `init` latency would degrade. `y-convex` automatically compacts documents in the background:

1. **Trigger**: In `push`, when `pendingUpdateCount >= compactionThreshold` (default `100`) and no compaction lock is active (`!isCompactionLockActive(compactingSince, now)`), `push` sets `compactingSince = now` and schedules `internal.lib.compactDocument` with `runAfter(0, ...)`. `init` can also request compaction via `internal.lib.requestCompaction` if it observes `updates.length >= threshold`.
2. **Lease Lock (`COMPACTION_LOCK_TTL_MS = 60_000`)**: Prevents concurrent compaction runs on hot documents. If an action crashes before releasing the lock, the lock expires automatically after 60 seconds.
3. **Merge & Store**: `compactDocument` (`internalAction`) reads all current `snapshots` + `updates`, merges them into a single V2 blob (`mergeSnapshotsAndUpdatesToV2`), and writes the new snapshot to component `_storage`.
4. **Atomic Commit (`commitSnapshot`)**:
   - Verifies `docMeta.compactingSince === args.lockTimestamp` (if lost, deletes the newly uploaded blob and aborts safely).
   - Inserts the new `snapshots` row with `generation = snapshotGeneration + 1` and `upToSeq = maxSeq`.
   - Deletes only the specific `replacedUpdateIds` and `replacedSnapshotIds` (plus old snapshot files from `_storage`), leaving any newer updates that arrived _during_ compaction intact!
   - Counts remaining updates; if still `>= compactionThreshold`, immediately schedules another pass; otherwise clears `compactingSince`.
5. **Cleanup on Failure**: If `compactDocument` throws, it deletes any orphan `_storage` file and releases `compactingSince`.

---

## 5. Cross-Tab Sync (`BroadcastChannel`)

Unless `disableBc: true` is passed (or `BroadcastChannel` is unavailable in Node/Edge), `ConvexProvider` opens a channel named `${bcChannelPrefix}:${docId}` (default `y-convex:${docId}`):

- On `connect()`, posts `{ type: "sync-request", stateVector }` so already-open tabs immediately reply with `{ type: "sync", update: diff }` and their local `{ type: "awareness", update }`.
- On every local document or awareness change, broadcasts the update immediately to sibling tabs—providing sub-millisecond cross-tab sync before the Convex round-trip completes.
- Incoming broadcast updates are applied with `origin = provider`, so sibling tabs do not re-push the same update back to Convex.

---

## 6. Transaction Origins & Compatibility

Every remote update applied by `ConvexProvider` (from `init`, `pull`, or `BroadcastChannel`) passes `this` (the `ConvexProvider` instance) as the Yjs transaction origin:

```ts
Y.applyUpdate(this.doc, bytes, this);
```

This guarantees:

- **No echo loops**: `handleDocUpdate` ignores updates where `origin === this`.
- **`Y.UndoManager` isolation**: With `trackedOrigins: new Set([null])` (the default in `useYUndoManager`), local edits are undoable while remote collaborator edits are never placed on the local undo stack.
- **`y-indexeddb` composition**: Local edits cached by `y-indexeddb` before connect are reconciled via state vectors during `init` and pushed once synced.

---

## 7. Default Constants Reference

All internal defaults defined in `src/component/utils.ts`, `src/component/awareness.ts`, `src/client/index.ts`, and `src/provider/index.ts`:

| Constant / Option                   | Default                 | Bounds / Notes                                                                                                     |
| ----------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `DEFAULT_COMPACTION_THRESHOLD`      | `100` updates           | Configurable via `exposeApi` / `YConvex` `compactionThreshold`.                                                    |
| `DEFAULT_MAX_UPDATE_BYTES`          | `512 KiB` (`524_288`)   | Inline V1 limit. For inline V2 in `push`, pre-decode guard is `maxBytes * 2` and decoded V1 must be `<= maxBytes`. |
| `DEFAULT_MAX_LARGE_UPDATE_BYTES`    | `16 MiB` (`16_777_216`) | Configurable via `exposeApi` `maxLargeUpdateBytes`.                                                                |
| `DEFAULT_INLINE_UPDATE_THRESHOLD`   | `512 KiB` (`524_288`)   | Above this byte length, `init` offloads to Convex Storage URL.                                                     |
| `STAGE_CHUNK_BYTES`                 | `512 KiB` (`524_288`)   | Fixed chunk size for staging large uploads/seeds into component `_storage`.                                        |
| `TEMP_STORAGE_TTL_MS`               | `5 min` (`300_000`)     | Auto-deletion delay for temporary offloaded `init` diff blobs.                                                     |
| `COMPACTION_LOCK_TTL_MS`            | `60 s` (`60_000`)       | Stale compaction lock expiration window.                                                                           |
| `MAX_PULL_BATCH`                    | `200` updates           | Maximum rows returned per `pull` query before signaling `needsResync: true`.                                       |
| `DEFAULT_AWARENESS_TTL_MS`          | `30 s` (`30_000`)       | Clamped to `[5_000, 300_000]` ms (`5 s` – `5 min`).                                                                |
| `MAX_AWARENESS_BYTES`               | `64 KiB` (`65_536`)     | Hard cap on a single awareness payload in `pushAwareness`.                                                         |
| `DEFAULT_STORE_DEBOUNCE_MS`         | `2 s` (`2_000`)         | Clamped to `>= 0`.                                                                                                 |
| `DEFAULT_STORE_MAX_WAIT_MS`         | `10 s` (`10_000`)       | Clamped to `>= debounceMs`.                                                                                        |
| `v2EncodeThresholdBytes` (provider) | `16 KiB` (`16_384`)     | Clamped to `>= 0`.                                                                                                 |
| `maxInlinePushBytes` (provider)     | `512 KiB` (`524_288`)   | Clamped to `>= 1_024`.                                                                                             |
| `batchIntervalMs` (provider)        | `50 ms`                 | Clamped to `>= 0` (`0` = immediate flush).                                                                         |
| `awarenessThrottleMs` (provider)    | `150 ms`                | Clamped to `>= 20`.                                                                                                |
| `awarenessHeartbeatMs` (provider)   | `15 s` (`15_000`)       | Clamped to `>= 2_000`.                                                                                             |
| `cursorAdvanceBatchSize` (provider) | `20` updates            | Clamped to `>= 1`.                                                                                                 |
| `maxRetryDelayMs` (provider)        | `10 s` (`10_000`)       | Exponential backoff: `min(500 * 2^attempt, maxRetryDelayMs)` (attempt capped at 10); clamped to `>= 1_000`.        |
