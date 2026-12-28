# y-convex

[![npm version](https://img.shields.io/npm/v/y-convex.svg)](https://www.npmjs.com/package/y-convex)
[![License](https://img.shields.io/badge/License-ISC-blue.svg)](https://opensource.org/licenses/ISC)
[![Convex](https://img.shields.io/badge/Convex-Backend-EE714B.svg)](https://convex.dev)
[![Yjs](https://img.shields.io/badge/Yjs-CRDT-blue.svg)](https://docs.yjs.dev/)
[![React](https://img.shields.io/badge/React-18%20%7C%2019-61DAFB.svg)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178C6.svg)](https://www.typescriptlang.org/)

**Full-featured, serverless Yjs provider for Convex.** Persist, synchronize, version, and collaborate on Yjs documents without managing WebSocket servers.

## Features

- **Standard Yjs Provider (`ConvexProvider`)**: Extends `ObservableV2` from `lib0/observable` with `doc`, `awareness`, `synced`, `status`, `connect()`, `disconnect()`, `destroy()`, `flush()`, and `resync()`. Works with `ConvexClient` (vanilla JS, Vue, Svelte, Solid, Node) and `ConvexReactClient`, plus editor bindings like Tiptap, ProseMirror, CodeMirror, Monaco, BlockNote, and Quill.
- **Awareness & Live Presence (`y-protocols/awareness`)**: Per-client `(docId, clientId)` rows with client-side throttling, heartbeat TTL expiration, automatic cleanup on disconnect/`pagehide`, and opt-in toggling (`awareness: false`).
- **Reliable Incremental Sync Engine**:
  - Syncs all Yjs shared types (`Y.Text`, `Y.Map`, `Y.Array`, `Y.XmlFragment`, `Y.RelativePosition`) including pure deletions (`DeleteSet`-only transactions).
  - Cursor-based incremental `pull` (`afterSeq`) with automatic compaction-gap detection (`needsResync`).
  - Serialized single-flight compaction into V2-compressed snapshots in Convex File Storage.
  - Automatic Convex Storage URL offload for large initial syncs (> 512 KiB).
  - Client-side outbound batching and retry with exponential backoff.
  - Proper transaction origin (`provider`) for `Y.UndoManager` and `y-indexeddb` compatibility.
- **Cross-Tab Sync (`BroadcastChannel`)**: Instant same-origin tab synchronization for both document updates and awareness.
- **Subdocuments**: Automatic child provider lifecycle for lazy-loaded nested `Y.Doc` subdocuments.
- **Auth, Authorization & Read-Only Mode**: Plug `auth`, `checkRead`, `checkWrite`, and `onUpdate` hooks into `exposeApi`, plus client-side `readOnly` mode.
- **Version History**: Named document snapshots (`saveVersion`, `listVersions`, `getVersionState`, `restoreVersion`, `deleteVersion`) with optional `gc: false` retention and `Y.Snapshot` encoding.
- **Server-Side Document API (`YConvex`)**: Hydrate `Y.Doc` instances on the Convex backend, push server/AI mutations (`mutateDoc`, `applyUpdate`), export/import V1 or V2 state, clone documents, and delete all document artifacts cleanly.
- **React 18 & 19 Hooks (`y-convex/react`)**: `useYConvexProvider` and `useYConvexAwareness`.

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

### 2. Expose the API with optional auth hooks

```ts
// convex/yconvex.ts
import { exposeApi } from "y-convex";

import { components } from "./_generated/api";

export const {
  init,
  push,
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
});
```

### 3. Connect from React (`y-convex/react`)

```tsx
import { useMemo } from "react";
import { useYConvexAwareness, useYConvexProvider } from "y-convex/react";
import * as Y from "yjs";

import { api } from "../convex/_generated/api";

export function Editor({ docId }: { docId: string }) {
  const doc = useMemo(() => new Y.Doc(), []);
  const { provider, awareness, isSynced, status } = useYConvexProvider(api.yconvex, docId, doc);
  const { peers } = useYConvexAwareness(awareness);

  return <div>{isSynced ? `Synced (${peers.length + 1} online)` : status}</div>;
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

provider.awareness.setLocalStateField("user", {
  name: "Alice",
  color: "#6366f1",
});

provider.on("sync", (isSynced) => {
  console.log("Synced:", isSynced);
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
import { v } from "convex/values";
// convex/documents.ts
import { YConvex } from "y-convex";

import { components } from "./_generated/api";
import { action, mutation } from "./_generated/server";

const yconvex = new YConvex(components.yconvex);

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
- `y-convex/react` — `useYConvexProvider`, `useYConvexAwareness`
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
