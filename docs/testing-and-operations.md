# Testing, Operations & Troubleshooting

This guide explains how to test `y-convex` integrations deterministically with `convex-test` and Vitest, tune limits for production workloads, and diagnose common issues.

---

## 1. Testing with `y-convex/test` and `convex-test`

`y-convex/test` exports `register`, `schema`, and `modules` so you can mount the isolated component inside an in-memory `convex-test` environment without running a live Convex server.

### Registering the Component

```ts
// convex/yconvex.test.ts
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { register as registerYConvex } from "y-convex/test";
import * as Y from "yjs";

import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

describe("collaborative documents", () => {
  it("syncs edits and enforces auth", async () => {
    const t = convexTest(schema, modules);
    registerYConvex(t, "yconvex"); // Name must match app.use(yconvex)

    const writer = t.withIdentity({ subject: "user-1" });
    const doc = new Y.Doc();
    doc.getText("content").insert(0, "Hello test");
    const update = Y.encodeStateAsUpdate(doc).slice().buffer;

    // Unauthenticated write fails
    await expect(t.mutation(api.yconvex.push, { docId: "doc-1", update })).rejects.toThrow();

    // Authenticated write succeeds
    const pushRes = await writer.mutation(api.yconvex.push, { docId: "doc-1", update });
    expect(pushRes.inserted).toBe(true);
    expect(pushRes.seq).toBe(1);

    // Pull returns merged update
    const pullRes = await writer.query(api.yconvex.pull, { docId: "doc-1", afterSeq: 0 });
    const peer = new Y.Doc();
    Y.applyUpdate(peer, new Uint8Array(pullRes.update));
    expect(peer.getText("content").toString()).toBe("Hello test");
  });
});
```

### Testing Scheduled Work (Compaction, Awareness TTL, `onStoreDocument`)

Compaction (`internal.lib.compactDocument`), awareness expiration (`internal.awareness.cleanupClient`), and debounced projections (`internal.lib.executeScheduledStore` → `onStoreDocument`) all use Convex's scheduler. Use Vitest fake timers together with `t.finishInProgressScheduledFunctions()`:

```ts
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
});

it("debounces onStoreDocument and runs after debounceMs", async () => {
  vi.useFakeTimers();
  const t = convexTest(schema, modules);
  registerYConvex(t, "yconvex");

  // Push several rapid edits
  // ...

  // Advance past onStoreDocumentDebounceMs and flush Convex scheduled jobs
  vi.advanceTimersByTime(2_100);
  await t.finishInProgressScheduledFunctions();

  // Assert your projection table was updated once
  const projection = await t.query(api.documents.getDocProjection, { docId: "doc-1" });
  expect(projection?.projectionCount).toBe(1);
});
```

### Testing `pushLarge` in `convex-test`

Because `convex-test` returns synthetic (non-fetchable) URLs from `ctx.storage.generateUploadUrl()`, store the test payload directly into app `_storage` via `t.run(...)` and pass the resulting `storageId` to `api.yconvex.pushLarge`:

```ts
const storageId = await t.run(async (ctx) => {
  return await ctx.storage.store(new Blob([largeV2Bytes.slice().buffer]));
});

const result = await writer.action(api.yconvex.pushLarge, {
  docId: "big-doc",
  storageId,
  encoding: "v2",
});
expect(result.inserted).toBe(true);
```

### Testing `ConvexProvider` Without a Live Server

`ConvexProvider` only depends on the narrow `ConvexProviderClient` interface (`action`, `mutation`, and either `watchQuery` or `onUpdate`). In unit tests (see `src/provider/index.test.ts`), you can pass a lightweight in-memory mock client and custom `fetch` implementation to deterministically test:

- `whenSynced` / `waitForSync(signal)` resolution, reset, and abort/destroy rejection
- `unsyncedChanges` / `hasUnsyncedChanges` counts and retry requeuing
- Adaptive V1 / V2 / `pushLarge` routing thresholds
- Compaction-gap `needsResync` recovery
- Subdocument child provider attachment and cleanup

---

## 2. Production Tuning & Convex Limits

| Workload Pattern                                        | Recommended Settings                                                                                                                      | Why                                                                                                                         |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **High-frequency typing / whiteboard**                  | `batchIntervalMs: 50`–`150`, `compactionThreshold: 100`, `cursorAdvanceBatchSize: 20`                                                     | Reduces Convex mutation count and prevents `pull` query bandwidth from growing unbounded.                                   |
| **Large docs / embedded images / bulk paste**           | Export `generateUploadUrl` + `pushLarge`; set `maxLargeUpdateBytes` (default `16 MiB`) and `inlineThresholdBytes` (default `512 KiB`).    | Keeps inline mutations comfortably under Convex's 1 MiB value limit while offloading large snapshots/diffs to File Storage. |
| **Search indexing / RAG projections**                   | Configure `onStoreDocument` with `onStoreDocumentDebounceMs: 2_000`–`5_000` and `onStoreDocumentMaxWaitMs: 10_000`–`30_000`.              | Prevents hot write contention on app projection tables during active typing while guaranteeing bounded staleness.           |
| **Many concurrent viewers, low presence priority**      | Increase `awarenessThrottleMs: 250`–`500`, `awarenessHeartbeatMs: 25_000`, `awarenessTtlMs: 60_000` — or disable with `awareness: false`. | Cuts presence mutation volume dramatically on read-heavy documents.                                                         |
| **Version diffing / audit trail**                       | Call `yconvex.setDocConfig(ctx, docId, { gcDisabled: true })` and `<YConvexProvider docOptions={{ gc: false }}>`.                         | Preserves Yjs tombstones so `Y.Snapshot` diffs remain accurate (note: increases snapshot size over time).                   |
| **Node.js / background workers using `ConvexProvider`** | Pass `disableBc: true` and `awareness: false` (plus `fetch` if Node < 18).                                                                | Skips browser-only `BroadcastChannel` and presence heartbeats.                                                              |

### Memory Management on the Convex Server

Every time you call `yconvex.getDoc(ctx, docId)`, `yconvex.getVersionDoc(ctx, versionId)`, or `yconvex.mutateDoc(ctx, docId, fn)` in a Convex action, call `doc.destroy()` once you have extracted the values you need so Yjs's internal structures are released immediately.

---

## 3. Troubleshooting & Common Errors

### `"Update size (X bytes) exceeds maximum allowed (Y bytes)"`

- **Cause**: A single merged update exceeded `maxUpdateBytes` (default `512 KiB`) on `push`, or `maxLargeUpdateBytes` (default `16 MiB`) on `pushLarge`.
- **Fix**:
  1. Ensure `generateUploadUrl` and `pushLarge` are exported from `convex/yconvex.ts` and passed to `ConvexProvider` via `api.yconvex`.
  2. If the update is legitimately larger than 16 MiB, raise `maxLargeUpdateBytes` in `exposeApi`.
  3. Avoid storing multi-megabyte binary assets (images/PDFs) directly inside Yjs shared types—upload binaries to Convex File Storage and store only their URL or `storageId` in a `Y.Map`/`Y.XmlElement`.

### `"ConvexProvider requires a fetch implementation to download offloaded snapshots / upload large Yjs updates"`

- **Cause**: Running `ConvexProvider` in an environment where `globalThis.fetch` is undefined.
- **Fix**: Pass `{ fetch: myFetch }` in `ConvexProviderOptions`.

### `"useYConvex must be used within a <YConvexProvider>"` or `"useYText(\"...\") requires a <YConvexProvider> ancestor"`

- **Cause**: Calling `useYConvex()`, `useYDoc()`, `useYText("key")`, `useYMap("key")`, `useYArray("key")`, `useYXmlFragment("key")`, or `useYUndoManager("key")` outside `<YConvexProvider>`.
- **Fix**: Wrap the component tree in `<YConvexProvider api={api.yconvex} docId={docId}>`, or pass a direct Yjs type instance (e.g., `useYText(myDoc.getText("content"))`) instead of a string key.

### Undo/Redo Undoes Other Users' Edits (or Doesn't Capture Local Edits)

- **Cause**: `Y.UndoManager` tracks transactions whose `origin` matches `trackedOrigins`.
- **Fix**:
  - `ConvexProvider` always tags remote updates with `origin = provider`.
  - Keep `trackedOrigins: new Set([null])` (the default of `useYUndoManager`) for standard `doc.transact(...)` / `yText.insert(...)` calls.
  - If your editor binding tags local transactions with a custom origin (e.g. a plugin key), include that origin in `trackedOrigins` (and never include the `ConvexProvider` instance).

### `beforeUpdate` Rejection Causes Repeated Retries

- **Cause**: `ConvexProvider` treats failed `push`/`pushLarge` mutations as retryable errors so offline edits are never dropped, re-queuing the batch with exponential backoff.
- **Fix**: Validate user input client-side before mutating the `Y.Doc`, use `beforeUpdate` as a server-side security boundary, and listen to `provider.on("connection-error", ...)` to surface server rejections to the user.

### `onLoadDocument` Didn't Run

- **Cause**: `onLoadDocument` only executes during `init` when `component.lib.getDocMeta({ docId })` returns `null` (i.e., the document does not yet exist). If `push`, `setDocConfig`, or a prior `init` already created the `documents` row, `onLoadDocument` is intentionally skipped.
- **Fix**: Delete the document via `yconvex.deleteDoc(ctx, docId)` if you want to re-trigger initial seeding during development.

### React `StrictMode` Double-Mount Looks Like a Disconnect

- **Expected behavior**: In React development `StrictMode`, `useYConvexProvider` creates, destroys, and recreates the `ConvexProvider` on mount. `<YConvexProvider>` automatically preserves the auto-created `Y.Doc` across the StrictMode remount, and `whenSynced` intentionally does not reject on `destroy()` so no unhandled rejection warnings occur.

---

## 4. Repository Development & Verification Commands

If you are contributing to `y-convex` itself:

```sh
pnpm install            # Install dependencies and activate .githooks/
pnpm build:codegen      # Regenerate src/component/_generated/ and compile dist/
pnpm verify             # Run format:check, lint (--type-aware), typecheck, and vitest
pnpm build              # Compile TypeScript build output (dist/)
pnpm fallow:audit       # Check dead code, coupling, and architecture rules
pnpm dev                # Run local Convex backend + src watch build + example Vite app
```
