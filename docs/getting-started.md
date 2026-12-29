# Getting Started

This guide walks through installing `y-convex`, registering the Convex component, exposing your sync endpoints, and connecting a Yjs client.

## 1. Install Dependencies

```sh
pnpm add y-convex yjs convex
```

## 2. Register the Convex Component

Register `y-convex` in your Convex app's `convex/convex.config.ts`:

```ts
// convex/convex.config.ts
import { defineApp } from "convex/server";
import yconvex from "y-convex/convex.config";

const app = defineApp();
app.use(yconvex);

export default app;
```

## 3. Expose the Sync API

Call `exposeApi` in a Convex module (for example `convex/yconvex.ts`) and attach your authorization checks:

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

- **Required for document sync**: `init`, `push`, `pull`.
- **Optional for awareness/presence**: `pushAwareness`, `pullAwareness`, `removeAwareness`. If omitted, `ConvexProvider` automatically runs awareness locally without calling Convex.

## 4. Connect from Vanilla JS / Editor Bindings

`ConvexProvider` works with `ConvexClient` (vanilla JS, Vue, Svelte, Solid, Node) or `ConvexReactClient`:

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

provider.on("status", ({ status }) => {
  console.log("Connection status:", status);
});
```

## 5. Connect from React

Ensure your app is wrapped in Convex's `<ConvexProvider>` (from `convex/react`), then use `useYConvexProvider` and `useYConvexAwareness`:

```tsx
import { useEffect, useMemo } from "react";
import { useYConvexAwareness, useYConvexProvider } from "y-convex/react";
import * as Y from "yjs";

import { api } from "../convex/_generated/api";

export function Editor({ docId }: { docId: string }) {
  const doc = useMemo(() => new Y.Doc(), [docId]);
  useEffect(() => () => doc.destroy(), [doc]);

  const { awareness, isSynced, status, error, reconnect, flush } = useYConvexProvider(
    api.yconvex,
    docId,
    doc,
  );
  const { peers } = useYConvexAwareness<{ name: string }>(awareness);

  return (
    <div>
      <div>
        {isSynced ? "Synced" : status} · {peers.length + 1} online
      </div>
      {error && <div>Error: {error.message}</div>}
      <button onClick={() => void flush()}>Flush</button>
      <button onClick={() => void reconnect()}>Resync</button>
    </div>
  );
}
```

## 6. Running the Example App

The repository includes a Vite + React + Convex example in `example/`:

```sh
pnpm install
pnpm dev
```

Open two browser tabs at the Vite URL (`http://localhost:5173`) to test live multi-peer sync, awareness cursors, BroadcastChannel sync, and server-side document operations.
