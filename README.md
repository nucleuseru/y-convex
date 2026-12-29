# y-convex

[![npm version](https://img.shields.io/npm/v/y-convex.svg)](https://www.npmjs.com/package/y-convex)
[![License](https://img.shields.io/badge/License-ISC-blue.svg)](https://opensource.org/licenses/ISC)
[![Convex](https://img.shields.io/badge/Convex-Backend-EE714B.svg)](https://convex.dev)
[![Yjs](https://img.shields.io/badge/Yjs-CRDT-blue.svg)](https://docs.yjs.dev/)
[![React](https://img.shields.io/badge/React-18%20%7C%2019-61DAFB.svg)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178C6.svg)](https://www.typescriptlang.org/)

**Serverless `y-websocket`-style Yjs provider for Convex.** Persist and synchronize Yjs documents and awareness in real time without managing WebSocket servers.

## Features

- **Standard Yjs Provider (`ConvexProvider`)**: Extends `ObservableV2` from `lib0/observable` with `doc`, `awareness`, `synced`, `status`, `whenSynced`, `connect()`, `disconnect()`, `destroy()`, `flush()`, and `resync()`. Works with `ConvexClient` (vanilla JS, Vue, Svelte, Solid, Node) and `ConvexReactClient`, plus editor bindings like Tiptap, ProseMirror, CodeMirror, Monaco, BlockNote, and Quill.
- **Awareness & Presence (`y-protocols/awareness`)**: Per-client `(docId, clientId)` rows with client-side throttling, heartbeat TTL expiration, lazy self-rescheduling server cleanup, automatic removal on disconnect/`pagehide`, and opt-out (`awareness: false`).
- **Incremental Sync & Compaction**:
  - Syncs all Yjs shared types (`Y.Text`, `Y.Map`, `Y.Array`, `Y.XmlFragment`, `Y.RelativePosition`) including pure deletions (`DeleteSet`-only transactions).
  - Cursor-based incremental `pull` (`afterSeq`) with automatic compaction-gap detection (`needsResync`).
  - Serialized single-flight compaction into V2 snapshots in Convex File Storage, with automatic storage URL offload for large initial syncs.
  - Client-side outbound batching and retry with exponential backoff.
  - Proper transaction origin (`provider`) for `Y.UndoManager` and `y-indexeddb` compatibility.
- **Cross-Tab Sync (`BroadcastChannel`)**: Instant same-origin tab synchronization for document updates and awareness (`disableBc: true` to opt out).
- **Auth Guards (`exposeApi`)**: Plug `auth`, `checkRead`, `checkWrite`, and `checkAwarenessWrite` into `exposeApi`, plus client-side `readOnly` and `awarenessWriteInReadOnly` modes.
- **Minimal Server Helper (`YConvex`)**: Hydrate `Y.Doc` instances on the Convex backend (`getDoc`, `getDocState`, `getDocMeta`), push server updates (`applyUpdate`), and clean up all document artifacts (`deleteDoc`).
- **Thin React Hooks (`y-convex/react`)**: `useYConvexProvider` and `useYConvexAwareness`.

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

### 2. Expose the API with auth guards

```ts
// convex/yconvex.ts
import { exposeApi } from "y-convex";

import { components } from "./_generated/api";

export const { init, push, pull, pushAwareness, pullAwareness, removeAwareness } = exposeApi(
  components.yconvex,
  {
    checkRead: async (ctx, docId) => {
      const identity = await ctx.auth.getUserIdentity();
      if (!identity) throw new Error("Unauthorized");
    },
    checkWrite: async (ctx, docId) => {
      const identity = await ctx.auth.getUserIdentity();
      if (!identity) throw new Error("Forbidden");
    },
  },
);
```

### 3. Connect from Vanilla JS / Editor Bindings (`y-convex/provider`)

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
```

### 4. Connect from React (`y-convex/react`)

```tsx
import { useEffect, useMemo } from "react";
import { useYConvexAwareness, useYConvexProvider } from "y-convex/react";
import * as Y from "yjs";

import { api } from "../convex/_generated/api";

export function Editor({ docId }: { docId: string }) {
  const doc = useMemo(() => new Y.Doc(), [docId]);
  useEffect(() => () => doc.destroy(), [doc]);

  const { awareness, isSynced, status } = useYConvexProvider(api.yconvex, docId, doc);
  const { peers } = useYConvexAwareness(awareness);

  return (
    <div>
      {isSynced ? "Synced" : status} · {peers.length + 1} online
    </div>
  );
}
```

### 5. Offline Persistence (`y-indexeddb`)

Because `ConvexProvider` applies remote updates with `provider` as the transaction origin and negotiates state-vector diffs on reconnect, it composes directly with `y-indexeddb`:

```ts
import { ConvexProvider } from "y-convex/provider";
import { IndexeddbPersistence } from "y-indexeddb";

const persistence = new IndexeddbPersistence(docId, doc);
const provider = new ConvexProvider(client, api.yconvex, docId, doc);
```

### 6. Server-Side Document Access (`YConvex`)

```ts
// convex/documents.ts
import { v } from "convex/values";
import { YConvex } from "y-convex";

import { components } from "./_generated/api";
import { action, mutation } from "./_generated/server";

const yconvex = new YConvex(components.yconvex);

export const getPlainText = action({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    const doc = await yconvex.getDoc(ctx, args.docId);
    const text = doc.getText("content").toString();
    doc.destroy();
    return text;
  },
});

export const removeDocument = mutation({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    return await yconvex.deleteDoc(ctx, args.docId);
  },
});
```

## Documentation

See [docs/README.md](./docs/README.md) for the full architecture, API reference, recipes, and testing guides.

## Exports

- `y-convex` — `exposeApi`, `YConvex`, and TypeScript types
- `y-convex/provider` — Framework-agnostic `ConvexProvider` and `Awareness`
- `y-convex/react` — `useYConvexProvider` and `useYConvexAwareness`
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
