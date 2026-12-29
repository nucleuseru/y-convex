# Getting Started

This guide walks you through installing `y-convex`, mounting the Convex component, exposing your authenticated sync API, and connecting clients in React or vanilla JavaScript/TypeScript.

## Prerequisites

- **Node.js**: `>= 24` (matches `.node-version` and `engines.node`)
- **Convex**: `^1.31.7` (tested with `convex@^1.32.0`)
- **Yjs**: any compatible `yjs` version (tested with `yjs@^13.6.29`)
- **React** _(optional, for `y-convex/react`)_: `^18.3.1 || ^19.0.0`

## 1. Install Dependencies

Install `y-convex` alongside its peer dependencies (`yjs` and `convex`):

```sh
pnpm add y-convex yjs convex
```

> `y-convex` bundles `lib0` and `y-protocols` as direct dependencies, so you do not need to install them separately unless you import them directly in your app.

## 2. Mount the Convex Component

Register `y-convex` in your Convex app's `convex/convex.config.ts`:

```ts
// convex/convex.config.ts
import { defineApp } from "convex/server";
import yconvex from "y-convex/convex.config";

const app = defineApp();
app.use(yconvex);

export default app;
```

This creates an isolated component namespace (`components.yconvex`) with its own tables (`documents`, `updates`, `snapshots`, `awareness`, `versions`) and isolated `_storage`. Your app's tables remain completely untouched.

> You can also mount multiple independent instances under different names using `app.use(yconvex, { name: "whiteboards" })`.

## 3. Expose the Sync API

Component functions are never directly callable from browsers. Create a module in your app's `convex/` directory (for example `convex/yconvex.ts`) that wraps `components.yconvex` using `exposeApi`:

```ts
// convex/yconvex.ts
import { exposeApi } from "y-convex";

import { components, internal } from "./_generated/api";

export const {
  init,
  push,
  generateUploadUrl,
  pushLarge,
  pull,
  pushAwareness,
  pullAwareness,
  removeAwareness,
  saveVersion,
  listVersions,
  getVersionState,
  restoreVersion,
  deleteVersion,
} = exposeApi(components.yconvex, {
  // Require authenticated users for reads and writes
  checkRead: async (ctx, docId) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
  },
  checkWrite: async (ctx, docId) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Forbidden");
  },

  // Optional: lazily seed brand-new documents on first init
  onLoadDocument: async (_ctx, { docId, doc }) => {
    doc.getText("content").insert(0, `Welcome to ${docId}`);
  },

  // Optional: project settled edits into your own searchable Convex table
  onStoreDocument: internal.documents.projectDocument,
  onStoreDocumentDebounceMs: 2_000,
  onStoreDocumentMaxWaitMs: 10_000,
});
```

### Choosing Which Endpoints to Export

You only need to export the endpoints your application uses:

- **Required for document sync**: `init`, `push`, `pull`.
- **Recommended for large updates (> 512 KiB)**: `generateUploadUrl`, `pushLarge`.
- **Optional for live presence/cursors**: `pushAwareness`, `pullAwareness`, `removeAwareness`.
- **Optional for version history**: `saveVersion`, `listVersions`, `getVersionState`, `restoreVersion`, `deleteVersion`.

If you omit awareness or large-push endpoints, `ConvexProvider` automatically adapts (disabling remote awareness sync or falling back to inline `push`).

Run `pnpm convex dev` (or `pnpm convex codegen`) so Convex generates `api.yconvex.*` in `convex/_generated/api.ts`.

## 4. Connect from React (`y-convex/react`)

Ensure your app is wrapped in Convex's `<ConvexProvider>` (from `convex/react`), then mount `<YConvexProvider>` around your collaborative editor:

```tsx
import {
  YConvexProvider,
  useYConvex,
  useYConvexAwareness,
  useYText,
  useYUndoManager,
} from "y-convex/react";

import { api } from "../convex/_generated/api";

export function CollaborativePage({ docId }: { docId: string }) {
  return (
    <YConvexProvider api={api.yconvex} docId={docId}>
      <Editor />
    </YConvexProvider>
  );
}

function Editor() {
  const { isSynced, status, hasUnsyncedChanges, unsyncedChanges, error } = useYConvex();
  const { peers, setLocalStateField } = useYConvexAwareness<{
    user?: { name: string; color: string };
  }>();
  const { text, yText } = useYText("content");
  const { canUndo, undo, canRedo, redo } = useYUndoManager("content");

  return (
    <div>
      <header>
        <span>Status: {isSynced ? "Synced" : status}</span>
        <span>{hasUnsyncedChanges ? `Saving (${unsyncedChanges})...` : "All changes saved"}</span>
        <span>Online: {peers.length + 1}</span>
        {error && <span>Error: {error.message}</span>}
      </header>

      <div>
        <button onClick={undo} disabled={!canUndo}>
          Undo
        </button>
        <button onClick={redo} disabled={!canRedo}>
          Redo
        </button>
        <button onClick={() => setLocalStateField("user", { name: "Ada", color: "#000000" })}>
          Announce Presence
        </button>
      </div>

      <textarea
        value={text}
        onChange={(e) => {
          yText.doc?.transact(() => {
            yText.delete(0, yText.length);
            yText.insert(0, e.target.value);
          });
        }}
      />
    </div>
  );
}
```

### What `<YConvexProvider>` Handles Automatically

- Auto-creates a `Y.Doc` per `docId` (unless you pass an external `doc` prop).
- Survives React 18/19 `StrictMode` double-invocation without destroying the active `Y.Doc`.
- Keys its internal effect on stable Convex function names rather than Convex's Proxy `api` object identity.
- Cleans up subscriptions, `BroadcastChannel`, awareness presence, and child subdoc providers on unmount.

## 5. Connect from Vanilla JS / Vue / Svelte / Node (`y-convex/provider`)

`ConvexProvider` works with both `ConvexClient` (from `convex/browser`) and `ConvexReactClient` (from `convex/react`):

```ts
import { ConvexClient } from "convex/browser";
import { ConvexProvider } from "y-convex/provider";
import * as Y from "yjs";

import { api } from "./convex/_generated/api";

const client = new ConvexClient(import.meta.env.VITE_CONVEX_URL);
const doc = new Y.Doc();

const provider = new ConvexProvider(client, api.yconvex, "my-doc-id", doc, {
  batchIntervalMs: 50,
  awareness: true,
});

// Wait for initial hydration + state-vector reconciliation
await provider.whenSynced;

// Track unsaved local changes
provider.on("unsyncedChanges", ({ count, hasUnsyncedChanges }) => {
  console.log(hasUnsyncedChanges ? `Pending: ${count}` : "Saved");
});

// Update document normally with Yjs APIs
doc.getText("content").insert(0, "Hello from Convex!");

// Flush before tearing down (optional)
await provider.flush();
provider.destroy();
```

## 6. Server-Side Access (`YConvex`)

Use the `YConvex` helper class inside your own Convex queries, mutations, and actions to inspect, mutate, clone, export, import, version, or delete documents:

```ts
// convex/documents.ts
import { v } from "convex/values";
import { YConvex } from "y-convex";

import { components } from "./_generated/api";
import { action, internalAction, mutation } from "./_generated/server";

const yconvex = new YConvex(components.yconvex);

export const projectDocument = internalAction({
  args: { docId: v.string(), seq: v.number(), snapshotGeneration: v.number() },
  handler: async (ctx, args) => {
    const doc = await yconvex.getDoc(ctx, args.docId);
    const plainText = doc.getText("content").toString();
    doc.destroy();
    // Persist plainText to your app's searchable table...
  },
});

export const appendNote = action({
  args: { docId: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    const res = await yconvex.mutateDoc(ctx, args.docId, (doc) => {
      const yText = doc.getText("content");
      yText.insert(yText.length, `\n${args.text}`);
    });
    res.doc.destroy();
    return { seq: res.seq, inserted: res.inserted };
  },
});

export const removeDocument = mutation({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    return await yconvex.deleteDoc(ctx, args.docId);
  },
});
```

## 7. Running the Example App in This Repository

The repository ships a complete Vite + React + Convex example in `example/` exercising every feature (shared types, undo/redo, live presence, subdocuments, version history, large pushes, `onLoadDocument`, `beforeUpdate`, `onUpdate`, `onStoreDocument`, server mutations, export/import, clone, and delete):

```sh
pnpm install
pnpm build:codegen
pnpm verify
pnpm dev
```

`pnpm dev` starts the Convex backend (`convex dev --typecheck-components`), watches and rebuilds `src/` on changes, and serves the Vite app from `example/`.
