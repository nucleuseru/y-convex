# y-convex

[![npm version](https://img.shields.io/npm/v/y-convex.svg)](https://www.npmjs.com/package/y-convex)
[![License](https://img.shields.io/badge/License-ISC-blue.svg)](https://opensource.org/licenses/ISC)
[![Convex](https://img.shields.io/badge/Convex-Backend-EE714B.svg)](https://convex.dev)
[![Yjs](https://img.shields.io/badge/Yjs-CRDT-blue.svg)](https://docs.yjs.dev/)
[![React](https://img.shields.io/badge/React-18%20%7C%2019-61DAFB.svg)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178C6.svg)](https://www.typescriptlang.org/)

**Full-featured, serverless Yjs provider for Convex.** Persist, synchronize, version, and collaborate on Yjs documents without managing WebSocket servers.

## Features

- **Standard Yjs Provider (`ConvexProvider`)**: Extends `ObservableV2` from `lib0/observable` with `doc` (`document`), `awareness`, `synced` (`isSynced`), `status`, `whenSynced`, `waitForSync(signal?)`, `unsyncedChanges`, `hasUnsyncedChanges`, `"unsyncedChanges"` event, `connect()`, `disconnect()`, `destroy()`, `flush()`, and `resync()`. Works with `ConvexClient` (vanilla JS, Vue, Svelte, Solid, Node) and `ConvexReactClient`, plus editor bindings like Tiptap, ProseMirror, CodeMirror, Monaco, BlockNote, and Quill.
- **Awareness & Live Presence (`y-protocols/awareness`)**: Per-client `(docId, clientId)` rows with client-side throttling, heartbeat TTL expiration, automatic cleanup on disconnect/`pagehide`, and opt-in toggling (`awareness: false`).
- **Reliable Incremental Sync Engine**:
  - Syncs all Yjs shared types (`Y.Text`, `Y.Map`, `Y.Array`, `Y.XmlFragment`, `Y.RelativePosition`) including pure deletions (`DeleteSet`-only transactions).
  - Cursor-based incremental `pull` (`afterSeq`) with automatic compaction-gap detection (`needsResync`).
  - Serialized single-flight compaction into V2-compressed snapshots in Convex File Storage.
  - Adaptive outbound V2 encoding (inline V1 < 16 KiB, inline V2 16–512 KiB) + automatic Convex Storage upload (`generateUploadUrl` + `pushLarge`) for oversized pushes (> 512 KiB, up to 16 MiB default) and Convex Storage URL offload for large initial syncs.
  - Client-side outbound batching and retry with exponential backoff.
  - Proper transaction origin (`provider`) for `Y.UndoManager` and `y-indexeddb` compatibility.
- **Cross-Tab Sync (`BroadcastChannel`)**: Instant same-origin tab synchronization for both document updates and awareness.
- **Subdocuments**: Automatic child provider lifecycle for lazy-loaded nested `Y.Doc` subdocuments.
- **Auth & Hocuspocus-Style Lifecycle Hooks**: Plug `auth`, `checkRead`, `checkWrite`, `onLoadDocument` (atomic lazy seeding), `beforeUpdate` (pre-commit validation), `onUpdate`, and debounced `onStoreDocument` (with `maxWaitMs` for Convex table projections) into `exposeApi`, plus client-side `readOnly` mode.
- **Version History**: Named document snapshots (`saveVersion`, `listVersions`, `getVersionState`, `restoreVersion`, `deleteVersion`) with optional `gc: false` retention and `Y.Snapshot` encoding.
- **Server-Side Document API (`YConvex`)**: Hydrate `Y.Doc` instances on the Convex backend, push server/AI mutations (`mutateDoc`, `applyUpdate`), export/import V1 or V2 state, clone documents, and delete all document artifacts cleanly.
- **React 18 & 19 Context & Hooks (`y-convex/react`)**: `<YConvexProvider>`, `useYConvex`, `useYDoc`, `useYConvexProvider`, `useYConvexAwareness`, `useY`, `useYText`, `useYMap`, `useYArray`, `useYXmlFragment`, and `useYUndoManager`.

## Installation

```sh
pnpm add y-convex yjs convex
```

## Quick Start

### 1. Register the Convex component

```ts
// convex/convex.config.ts
import { defineApp } from "convex/server";
import yconvex from "y-convex/convex.config";

const app = defineApp();
app.use(yconvex);

export default app;
```

### 2. Expose the API with auth and lifecycle hooks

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
  checkRead: async (ctx, docId) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Unauthorized");
  },
  checkWrite: async (ctx, docId) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("Forbidden");
  },
  onLoadDocument: async (_ctx, { docId, doc }) => {
    doc.getText("content").insert(0, `Welcome to ${docId}`);
  },
  beforeUpdate: async (_ctx, { update }) => {
    if (update.byteLength > 2 * 1024 * 1024) {
      throw new Error("Update too large");
    }
  },
  onStoreDocument: internal.documents.projectDocument,
  onStoreDocumentDebounceMs: 2_000,
  onStoreDocumentMaxWaitMs: 10_000,
});
```

### 3. Connect from React (`y-convex/react`)

Using `<YConvexProvider>` and reactive shared-type hooks:

```tsx
import {
  YConvexProvider,
  useYConvex,
  useYConvexAwareness,
  useYText,
  useYUndoManager,
} from "y-convex/react";

import { api } from "../convex/_generated/api";

export function EditorPage({ docId }: { docId: string }) {
  return (
    <YConvexProvider api={api.yconvex} docId={docId}>
      <Editor />
    </YConvexProvider>
  );
}

function Editor() {
  const { isSynced, status, hasUnsyncedChanges, unsyncedChanges } = useYConvex();
  const { peers } = useYConvexAwareness();
  const { text, yText } = useYText("content");
  const { canUndo, undo, canRedo, redo } = useYUndoManager("content");

  return (
    <div>
      <div>
        {isSynced ? "Synced" : status} ·{" "}
        {hasUnsyncedChanges ? `Saving (${unsyncedChanges})…` : "All saved"} · {peers.length + 1}{" "}
        online
      </div>
      <button onClick={undo} disabled={!canUndo}>
        Undo
      </button>
      <button onClick={redo} disabled={!canRedo}>
        Redo
      </button>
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

### 4. Connect from Vanilla JS / Vue / Svelte / Editor Bindings (`y-convex/provider`)

```ts
import { ConvexClient } from "convex/browser";
import { ConvexProvider } from "y-convex/provider";
import * as Y from "yjs";

import { api } from "./convex/_generated/api";

const client = new ConvexClient(import.meta.env.VITE_CONVEX_URL);
const doc = new Y.Doc();

const provider = new ConvexProvider(client, api.yconvex, "my-doc", doc, {
  batchIntervalMs: 50,
  awareness: true,
});

await provider.whenSynced;

provider.on("unsyncedChanges", ({ count, hasUnsyncedChanges }) => {
  console.log(hasUnsyncedChanges ? `Saving ${count} change(s)...` : "All changes saved");
});
```

### 5. Offline Persistence (`y-indexeddb`)

Because `ConvexProvider` applies remote updates with `provider` as the transaction origin and negotiates state-vector diffs on reconnect, it composes directly with `y-indexeddb`:

```ts
import { ConvexProvider } from "y-convex/provider";
import { IndexeddbPersistence } from "y-indexeddb";

const persistence = new IndexeddbPersistence(docId, doc);
const provider = new ConvexProvider(client, api.yconvex, docId, doc);
```

### 6. Server-Side Document Operations (`YConvex`)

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
    // Write `plainText` to your searchable Convex table...
  },
});

export const appendSummary = action({
  args: { docId: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    await yconvex.mutateDoc(ctx, args.docId, (doc) => {
      const yText = doc.getText("content");
      yText.insert(yText.length, `\n${args.text}`);
    });
  },
});

export const removeDocument = mutation({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    return await yconvex.deleteDoc(ctx, args.docId);
  },
});
```

## Exports

- `y-convex` — `exposeApi`, `YConvex` server class, and TypeScript types
- `y-convex/provider` — Framework-agnostic `ConvexProvider` and `Awareness`
- `y-convex/react` — `<YConvexProvider>`, `useYConvex`, `useYDoc`, `useYConvexProvider`, `useYConvexAwareness`, `useY`, `useYText`, `useYMap`, `useYArray`, `useYXmlFragment`, `useYUndoManager`
- `y-convex/convex.config` — Convex component definition
- `y-convex/test` — `convex-test` registration helper (`register`, `schema`, `modules`)

## Developing

```sh
pnpm install
pnpm build:codegen
pnpm verify
pnpm dev
```

## License

ISC
