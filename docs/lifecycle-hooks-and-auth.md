# Auth & Server Lifecycle Hooks

`y-convex` keeps all authorization, validation, document seeding, and projection logic in your host Convex application via `exposeApi(components.yconvex, options)`. This preserves clean Convex component isolation while giving you a familiar Hocuspocus-style server lifecycle.

---

## 1. Execution Order Across Endpoints

Every exposed endpoint runs hooks in a deterministic order:

```mermaid
flowchart TD
  Req["Client Request"] --> Auth["1. auth(ctx, docId, mode)"]
  Auth --> Guard["2. checkRead or checkWrite(ctx, docId)"]
  Guard --> Branch{"Endpoint Type"}

  Branch -- "init" --> LoadCheck{"Document exists?"}
  LoadCheck -- "No & onLoadDocument set" --> Load["3. onLoadDocument(ctx, { docId, doc }) -> atomic seedIfEmpty"]
  Load --> InitExec["4. component.lib.init"]
  LoadCheck -- "Yes" --> InitExec

  Branch -- "push / pushLarge" --> Before["3. beforeUpdate(ctx, { docId, update, encoding, isLargePush })"]
  Before --> Commit["4. Persist update/snapshot + schedule onStoreDocument"]
  Commit --> Inserted{"inserted === true?"}
  Inserted -- "Yes" --> OnUpd["5. onUpdate(ctx, { docId, update, seq, snapshotGeneration, isLargePush })"]
  Commit -. "After debounceMs (capped by maxWaitMs)" .-> OnStore["6. onStoreDocument({ docId, seq, snapshotGeneration })"]

  Branch -- "restoreVersion" --> Restore["3. component.versions.restoreVersion + schedule onStoreDocument"]
  Restore -. "After debounceMs" .-> OnStore
```

---

## 2. Authorization (`auth`, `checkRead`, `checkWrite`)

### Choosing Between `auth` vs `checkRead` / `checkWrite`

- **`auth(ctx, docId, mode)`** runs first on every endpoint with `mode: "read"` or `mode: "write"`.
- **`checkRead(ctx, docId)`** runs after `auth` on read endpoints (`init`, `pull`, `pullAwareness`, `listVersions`, `getVersionState`).
- **`checkWrite(ctx, docId)`** runs after `auth` on write endpoints (`push`, `generateUploadUrl`, `pushLarge`, `pushAwareness`, `removeAwareness`, `saveVersion`, `restoreVersion`, `deleteVersion`).

You can use `auth` alone, `checkRead`/`checkWrite` alone, or both (for example, `auth` checks authentication and tenant membership while `checkWrite` checks edit role or document lock status).

### Context Types in Auth Callbacks

Notice that Convex endpoints have different context types:

- `pull`, `pullAwareness`, `listVersions` are **queries** (`ctx.db` is available; `ctx.runQuery` is not).
- `push`, `generateUploadUrl`, `pushAwareness`, `removeAwareness`, `deleteVersion` are **mutations** (`ctx.db` is available).
- `init`, `pushLarge`, `saveVersion`, `getVersionState`, `restoreVersion` are **actions** (`ctx.db` is **not** available; use `ctx.runQuery(internal.auth.checkAccess, ...)` instead).

To write an auth helper that works seamlessly across queries, mutations, and actions:

```ts
// convex/yconvex.ts
import { exposeApi } from "y-convex";

import { components, internal } from "./_generated/api";

async function checkAccess(
  ctx: Parameters<NonNullable<Parameters<typeof exposeApi>[1]>["auth"]>[0],
  docId: string,
  mode: "read" | "write",
) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) {
    throw new Error("Unauthenticated");
  }

  // Subdocs default to `${parentDocId}:${subdoc.guid}` — normalize to root doc ID
  const rootDocId = docId.split(":")[0];

  const permission =
    "runQuery" in ctx
      ? await ctx.runQuery(internal.permissions.getForUser, {
          docId: rootDocId,
          userId: identity.subject,
        })
      : await ctx.db
          .query("permissions")
          .withIndex("by_doc_and_user", (q) =>
            q.eq("docId", rootDocId).eq("userId", identity.subject),
          )
          .unique();

  if (!permission) throw new Error("Not found or access denied");
  if (mode === "write" && permission.role === "viewer") {
    throw new Error("Document is read-only for this user");
  }
}

export const { init, push, generateUploadUrl, pushLarge, pull, ...rest } = exposeApi(
  components.yconvex,
  {
    auth: checkAccess,
  },
);
```

### Subdocuments & Authorization

By default, child providers use `${parentDocId}:${subdoc.guid}` as their `docId`. Always parse the root document ID (e.g., `docId.split(":")[0]`, or match your custom `subdocId` delimiter) inside your auth guards so permissions and server read-only locks apply consistently to nested subdocuments.

### Read-Only Viewers & Presence

If a user has read-only permission on the server:

1. Pass `readOnly: true` to `<YConvexProvider>` or `ConvexProvider` on the client so edits are not sent.
2. Note that `pushAwareness` and `removeAwareness` are guarded by `checkWrite`. If you want read-only viewers to still publish presence/cursors (`awarenessWriteInReadOnly: true`), either:
   - Keep `checkWrite` permissive for authenticated viewers and enforce edit restrictions in `beforeUpdate` (plus `saveVersion`/`restoreVersion`/`deleteVersion`), **or**
   - Wrap `pushAwareness`/`removeAwareness` in custom mutations in your app that call `checkRead` instead of `checkWrite`.

---

## 3. `onLoadDocument` (Atomic Lazy Seeding)

```ts
onLoadDocument: async (ctx, { docId, doc }) => {
  const template = await ctx.runQuery(internal.templates.getForDoc, { docId });
  if (!template) return;

  doc.getText("content").insert(0, template.body);
  doc.getMap("meta").set("title", template.title);
};
```

### How It Works

1. During `init` (after `assertRead`), `exposeApi` calls `component.lib.getDocMeta({ docId })`.
2. If the document **already exists**, `onLoadDocument` is skipped completely.
3. If the document **does not exist**, `exposeApi` constructs a temporary `Y.Doc`, runs `await onLoadDocument(ctx, { docId, doc })`, encodes `seedV1 = Y.encodeStateAsUpdate(seedDoc)`, and destroys `seedDoc` in a `finally` block.
4. If the seed contains content (`hasUpdateContentV1`):
   - **Inline seed (`<= maxUpdateBytes`)**: calls `component.lib.seedIfEmpty`.
   - **Large seed (`> maxUpdateBytes`, up to `maxLargeUpdateBytes`)**: converts to V2, stages 512 KiB chunks into component `_storage`, and calls `component.lib.seedLargeIfEmptyFromChunks` → `commitSeedSnapshotIfEmpty`.
5. **Race-condition proof**: Both `seedIfEmpty` and `commitSeedSnapshotIfEmpty` check for an existing `documents` row inside a single serialized Convex mutation. If 10 clients open a brand-new `docId` at the exact same millisecond, only the first mutation inserts the seed; the remaining 9 see `seeded: false` (cleaning up any uploaded seed snapshot file) and return the already-seeded document from `init`.
6. **No spurious write hooks**: Seeding intentionally does **not** invoke `onUpdate` or schedule `onStoreDocument`.

---

## 4. `beforeUpdate` (Pre-Commit Validation)

Runs before persisting updates in **both** `push` (`isLargePush: false`) and `pushLarge` (`isLargePush: true`).

```ts
beforeUpdate: async (ctx, { docId, update, encoding, isLargePush }) => {
  // Example 1: Reject oversized payloads per document plan
  if (update.byteLength > 2 * 1024 * 1024) {
    throw new Error("Update exceeds 2 MiB plan limit");
  }

  // Example 2: Inspect inserted text (handling both V1 and V2 wire encoding)
  const decoded = encoding === "v2" ? Y.decodeUpdateV2(update) : Y.decodeUpdate(update);
  for (const struct of decoded.structs) {
    if ("content" in struct && struct.content && "str" in struct.content) {
      if (typeof struct.content.str === "string" && struct.content.str.includes("FORBIDDEN_WORD")) {
        throw new Error("Content violates policy");
      }
    }
  }
};
```

### Important Notes

- Always check `encoding` (`"v1"` vs `"v2"`) before decoding `update`! Use `Y.decodeUpdate(update)` for `"v1"` and `Y.decodeUpdateV2(update)` for `"v2"`.
- For `push`, `ctx` is a `MutationCtx`. For `pushLarge`, `ctx` is an `ActionCtx`. Check `isLargePush` (or `"runQuery" in ctx`) if you need to read app tables inside `beforeUpdate`.
- **Client retry behavior**: When `beforeUpdate` throws, the client's `ConvexProvider` emits `"connection-error"` and keeps the rejected update in `pendingUpdates` with exponential backoff (because Convex cannot distinguish transient errors from validation errors at the transport layer). If your UI surfaces validation rejections to users, you can listen to `"connection-error"` or validate locally before mutating the `Y.Doc`.

---

## 5. `onUpdate` (Post-Commit Hook)

Invoked immediately after a non-empty update is persisted (`result.inserted === true`) in `push` or `pushLarge`.

```ts
onUpdate: async (ctx, { docId, update, seq, snapshotGeneration, isLargePush }) => {
  const rootDocId = docId.split(":")[0];
  if ("runMutation" in ctx) {
    // pushLarge (ActionCtx)
    await ctx.runMutation(internal.audit.recordEdit, {
      docId: rootDocId,
      seq,
      bytes: update.byteLength,
      isLargePush,
    });
  } else {
    // push (MutationCtx) — runs inside the same atomic transaction as push!
    await ctx.db.insert("editAuditLog", {
      docId: rootDocId,
      seq,
      bytes: update.byteLength,
      isLargePush,
      at: Date.now(),
    });
  }
};
```

> **Atomicity note**: During inline `push`, `onUpdate` runs in the same Convex mutation transaction as `component.lib.push`. If `onUpdate` throws during `push`, the entire mutation rolls back. During `pushLarge`, `onUpdate` runs in the action _after_ `commitLargeSnapshot` has already committed.

---

## 6. `onStoreDocument` (Debounced Projections)

Writing a full plain-text/JSON projection to a searchable Convex table on every keystroke is expensive and causes write contention. `onStoreDocument` solves this inside the component using Convex's scheduler with both a **trailing debounce** and a **maximum wait cap**.

### How Scheduling Math Works

Every write (`push`, `pushLarge`, or `restoreVersion`) calls `scheduleStoreIfConfigured`:

1. Cancels any existing `docMeta.storeJobId`.
2. Records `firstPendingAt = docMeta.storeFirstPendingAt ?? now`.
3. Computes:
   - `elapsed = now - firstPendingAt`
   - `remainingMaxWait = Math.max(0, maxWaitMs - elapsed)`
   - `delay = Math.min(debounceMs, remainingMaxWait)`
4. Schedules `internal.lib.executeScheduledStore` after `delay` ms and stores `{ storeJobId, storeFirstPendingAt }`.
5. When `executeScheduledStore` fires, it atomically clears `storeJobId` & `storeFirstPendingAt` and schedules your app's `FunctionHandle` (`onStoreDocument`) with `runAfter(0, handle, { docId, seq, snapshotGeneration })`.
6. If `deleteDoc(docId)` is called before the timer fires, `storeJobId` is cancelled automatically.

This guarantees:

- **Burst edits coalesce**: 50 keystrokes in 1 second produce **1** projection call after `debounceMs` (default `2_000` ms) of inactivity.
- **Continuous typing never starves**: Even if users type non-stop for minutes, a projection runs at least once every `maxWaitMs` (default `10_000` ms).

### Complete Projection Example (Full-Text Search Table)

```ts
// convex/schema.ts
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  docSearchIndex: defineTable({
    docId: v.string(),
    plainText: v.string(),
    wordCount: v.number(),
    seq: v.number(),
    updatedAt: v.number(),
  })
    .index("by_doc_id", ["docId"])
    .searchIndex("search_text", { searchField: "plainText" }),
});
```

```ts
// convex/documents.ts
import { v } from "convex/values";
import { YConvex } from "y-convex";

import { components, internal } from "./_generated/api";
import { internalAction, internalMutation } from "./_generated/server";

const yconvex = new YConvex(components.yconvex);

export const upsertProjection = internalMutation({
  args: {
    docId: v.string(),
    plainText: v.string(),
    wordCount: v.number(),
    seq: v.number(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("docSearchIndex")
      .withIndex("by_doc_id", (q) => q.eq("docId", args.docId))
      .unique();
    const now = Date.now();
    if (existing) {
      await ctx.db.patch(existing._id, {
        plainText: args.plainText,
        wordCount: args.wordCount,
        seq: args.seq,
        updatedAt: now,
      });
    } else {
      await ctx.db.insert("docSearchIndex", { ...args, updatedAt: now });
    }
  },
});

export const projectDocument = internalAction({
  args: {
    docId: v.string(),
    seq: v.number(),
    snapshotGeneration: v.number(),
  },
  handler: async (ctx, args) => {
    const doc = await yconvex.getDoc(ctx, args.docId);
    const plainText = doc.getText("content").toString();
    doc.destroy();

    const trimmed = plainText.trim();
    const wordCount = trimmed ? trimmed.split(/\s+/).length : 0;

    await ctx.runMutation(internal.documents.upsertProjection, {
      docId: args.docId,
      plainText,
      wordCount,
      seq: args.seq,
    });
  },
});
```

```ts
// convex/yconvex.ts
import { exposeApi } from "y-convex";

import { components, internal } from "./_generated/api";

export const { init, push, generateUploadUrl, pushLarge, pull, ...rest } = exposeApi(
  components.yconvex,
  {
    onStoreDocument: internal.documents.projectDocument,
    onStoreDocumentDebounceMs: 2_000,
    onStoreDocumentMaxWaitMs: 10_000,
  },
);
```

> **Tip**: Because `exposeApi` uses Convex's `createFunctionHandle`, `onStoreDocument` accepts any `internalAction`, `internalMutation`, `action`, or `mutation` whose `args` match `StoreDocumentPayload` (`{ docId: string, seq: number, snapshotGeneration: number }`). Use an `internalAction` whenever you need to call `yconvex.getDoc(ctx, args.docId)` (since `getDoc` reads File Storage snapshots).
