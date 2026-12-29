# Architecture & Sync Engine

`y-convex` stores Yjs documents inside an isolated Convex component using an append-only update log paired with periodic V2 snapshot compaction in Convex File Storage.

## Component Schema

Defined in `src/component/schema.ts`:

- **`documents`** (`by_doc_id`): One metadata row per `docId` tracking `seq`, `snapshotGeneration`, optional `snapshotUpToSeq`, `pendingUpdateCount`, optional `compactingSince` lock timestamp, and `updatedAt`.
- **`updates`** (`by_doc_id_and_seq`): Append-only V1 Yjs updates ordered by `(docId, seq)`.
- **`snapshots`** (`by_doc_id`): Compacted V2 Yjs snapshots stored in Convex File Storage (`fileId`), tagged with `generation` and `upToSeq`.
- **`awareness`** (`by_doc_id`, `by_doc_id_and_client_id`): One row per active `(docId, clientId)` containing encoded `y-protocols/awareness` bytes, `updatedAt`, `expiresAt`, and a single reusable `cleanupJobId`.

## Sync Protocol

### 1. Handshake (`init` action)

1. The client encodes its local state vector (`Y.encodeStateVector(doc)`) and calls `init`.
2. The server loads all `snapshots` (from `_storage`) and `updates` (from DB), merging them into a single V2 state (`mergedV2`).
3. If `updates.length >= compactionThreshold`, `init` schedules compaction.
4. The server computes the diff missing by the client:
   - **Fast path**: Fresh client (`isEmptyStateVector`), 0 pending updates, 1 snapshot where `mergedV2` (or `diffV1`) exceeds `inlineThresholdBytes` → returns a signed `updateUrl` (`updateEncoding: "v2"`) directly for the existing snapshot.
   - **Inline path**: V1 diff `<= inlineThresholdBytes` (default 512 KiB) → returns `update` inline (`updateEncoding: "v1"`).
   - **Large diff offload**: V1 diff `> inlineThresholdBytes` → stores a V2-encoded diff in `_storage`, returns `updateUrl`, and schedules `deleteTempFile` after 5 minutes.
5. The client applies the received update with `this` as the transaction origin, computes any local diff missing by `serverStateVector`, queues it for `flush()`, and subscribes to `pull`.

### 2. Incremental Live Sync (`pull` query)

- The client subscribes reactively to `pull({ docId, afterSeq, snapshotGeneration })`.
- Whenever new updates are pushed (`seq > afterSeq`), Convex reactively pushes the merged V1 batch (up to `MAX_PULL_BATCH = 200` rows).
- **Gap detection (`needsResync: true`)**: If the client's `afterSeq > docMeta.seq` (delete-and-recreate), `afterSeq < snapshotUpToSeq` (compaction already pruned updates at or after the client's cursor), or the client fell more than `MAX_PULL_BATCH` updates behind, `pull` returns `needsResync: true`, causing `ConvexProvider` to run `resync()` (`init` + fresh `pull` subscription).
- **Cursor advancement**: After applying `cursorAdvanceBatchSize` (default `20`) updates, `ConvexProvider` advances `afterSeq` to keep the reactive query window small.

### 3. Outbound Updates (`push` mutation)

- Local `Y.Doc` updates (whose `origin !== provider`) are queued and merged via `Y.mergeUpdates` over `batchIntervalMs` (default `50ms`).
- `push` validates size (`<= maxUpdateBytes`, default 512 KiB), ignores empty updates (while preserving `DeleteSet`-only pure deletions via `hasUpdateContent`), appends a row to `updates`, and increments `documents.seq` and `pendingUpdateCount`.
- When `pendingUpdateCount >= compactionThreshold` (default `100`) and no active compaction lock exists (`COMPACTION_LOCK_TTL_MS = 60s`), `push` sets `compactingSince` and schedules `compactDocument`.

### 4. Single-Flight Compaction (`compactDocument` internalAction)

1. Loads all existing `snapshots` and `updates` and merges them into a single V2 snapshot.
2. Stores the new V2 blob in `_storage`.
3. Calls `commitSnapshot` (internalMutation), which verifies the `compactingSince` lock, inserts the new `snapshots` row, deletes replaced `updates` and old `snapshots` rows (deferring storage blob deletion via `deleteTempFile` after `TEMP_STORAGE_TTL_MS` so concurrent in-flight `init` downloads don't 404), bumps `snapshotGeneration` and `snapshotUpToSeq`, and chains another compaction pass if enough new updates arrived concurrently.

### 5. Awareness & Lazy TTL Cleanup (`src/component/awareness.ts`)

- Clients throttle outbound awareness updates (`awarenessThrottleMs = 150ms`) and send periodic heartbeats (`awarenessHeartbeatMs = 15s`).
- `pushAwareness` writes `(docId, clientId)` with `expiresAt = now + ttlMs` (default `30s`, clamped to `5s..5m`) and **reuses** the existing `cleanupJobId` instead of cancelling and rescheduling a job on every cursor move.
- When `cleanupClient` fires, if `existing.expiresAt > now` (client is still active), it reschedules itself once for `existing.expiresAt - now`; otherwise it deletes the expired row.
- `removeAwareness` cancels the pending cleanup job and deletes the row immediately on disconnect or `pagehide`.

## Default Constants

| Constant                          | Default   | Purpose                                                 |
| --------------------------------- | --------- | ------------------------------------------------------- |
| `DEFAULT_COMPACTION_THRESHOLD`    | `100`     | Updates before automatic compaction                     |
| `DEFAULT_MAX_UPDATE_BYTES`        | `512 KiB` | Maximum accepted inline V1 update size                  |
| `DEFAULT_INLINE_UPDATE_THRESHOLD` | `512 KiB` | Threshold above which `init` offloads via storage URL   |
| `TEMP_STORAGE_TTL_MS`             | `5 min`   | Cleanup delay for temporary `init` diff blobs           |
| `COMPACTION_LOCK_TTL_MS`          | `60 s`    | Stale compaction lock expiry                            |
| `MAX_PULL_BATCH`                  | `200`     | Max updates returned in one `pull` before `needsResync` |
| `DEFAULT_AWARENESS_TTL_MS`        | `30 s`    | Default awareness entry TTL (clamped to `5 s..5 min`)   |
| `MAX_AWARENESS_BYTES`             | `64 KiB`  | Maximum accepted awareness payload size                 |
