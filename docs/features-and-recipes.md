# Recipes & Integrations

## Offline Persistence with `y-indexeddb`

`ConvexProvider` applies remote updates with `this` as the transaction origin and negotiates state-vector diffs on connect, so it composes directly with `y-indexeddb`:

```ts
import { ConvexProvider } from "y-convex/provider";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";

const doc = new Y.Doc();
const persistence = new IndexeddbPersistence(docId, doc);
const provider = new ConvexProvider(client, api.yconvex, docId, doc);
```

Edits made while offline are persisted in IndexedDB and automatically diffed & pushed to Convex when the browser comes back online.

## Local-Only Undo/Redo (`Y.UndoManager`)

Because remote updates use `provider` as their transaction origin, `Y.UndoManager` automatically excludes remote peer edits:

```ts
const yText = doc.getText("content");
const undoManager = new Y.UndoManager(yText);

// Local edits (origin === null) are tracked; remote edits (origin === provider) are ignored.
undoManager.undo();
undoManager.redo();
```

## Editor Bindings (Tiptap / ProseMirror / CodeMirror / Monaco / BlockNote)

`ConvexProvider` exposes `.doc` and `.awareness` matching `y-websocket`, so standard Yjs editor bindings work directly:

### Tiptap

```ts
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCursor from "@tiptap/extension-collaboration-cursor";
import { useEditor } from "@tiptap/react";

const editor = useEditor({
  extensions: [
    Collaboration.configure({ document: doc }),
    CollaborationCursor.configure({
      provider,
      user: { name: "Alice", color: "#3b82f6" },
    }),
  ],
});
```

### CodeMirror 6 (`y-codemirror.next`)

```ts
import { yCollab } from "y-codemirror.next";

const extension = yCollab(doc.getText("codemirror"), provider.awareness);
```

## Disabling Awareness

- **Server-wide**: Don't export `pushAwareness`, `pullAwareness`, or `removeAwareness` from `exposeApi`. `ConvexProvider` detects their absence and skips awareness sync.
- **Per-client**: Pass `awareness: false` to `ConvexProvider` or `useYConvexProvider`. A local-only `Awareness` instance is still created so editor bindings never crash.

## Read-Only Viewers

Combine server-side enforcement (`checkWrite` in `exposeApi`, plus optional `checkAwarenessWrite` if read-only viewers should broadcast presence) with client-side `readOnly: true`:

```ts
const provider = new ConvexProvider(client, api.yconvex, docId, doc, {
  readOnly: true,
  awarenessWriteInReadOnly: false, // set true if read-only viewers should still broadcast presence
});
```

## Server-Side Document Reads & Writes (`YConvex`)

Use `YConvex` in Convex actions or mutations to inspect or update documents from backend jobs, webhooks, or AI agents:

```ts
import { v } from "convex/values";
import { YConvex } from "y-convex";
import * as Y from "yjs";

import { components } from "./_generated/api";
import { action } from "./_generated/server";

const yconvex = new YConvex(components.yconvex);

export const appendNote = action({
  args: { docId: v.string(), note: v.string() },
  handler: async (ctx, args) => {
    const doc = await yconvex.getDoc(ctx, args.docId);
    const beforeSv = Y.encodeStateVector(doc);
    doc.getText("content").insert(doc.getText("content").length, `\n${args.note}`);
    const diff = Y.encodeStateAsUpdate(doc, beforeSv);
    doc.destroy();

    return await yconvex.applyUpdate(ctx, args.docId, diff);
  },
});
```
