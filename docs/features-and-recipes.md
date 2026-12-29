# Advanced Features & Recipes

This guide covers real-world patterns for awareness presence, subdocuments, version history, large pushes, offline persistence, rich-text/code editor bindings, and server/AI agent mutations.

---

## 1. Awareness & Live Presence

`y-convex` implements the standard `y-protocols/awareness` protocol on top of Convex's `awareness` table.

### How Presence Works

- Each connected client owns a single row keyed by `(docId, clientId)` (`doc.clientID`).
- Local changes (`awareness.setLocalState(...)` / `setLocalStateField(...)`) are:
  1. Immediately broadcast to same-origin tabs via `BroadcastChannel`.
  2. Throttled by `awarenessThrottleMs` (default `150` ms) before calling `api.pushAwareness`.
- While connected with a non-null local state, `ConvexProvider` sends a heartbeat every `awarenessHeartbeatMs` (default `15_000` ms) to refresh the server-side TTL (`awarenessTtlMs`, default `30_000` ms, clamped to `5_000`–`300_000` ms).
- On every `pushAwareness`, the component cancels any previous `cleanupJobId` and schedules `internal.awareness.cleanupClient` at `expiresAt = now + ttlMs`. If a browser crashes or loses network, its row disappears automatically once the TTL elapses.
- On `disconnect()`, `destroy()`, `setLocalState(null)`, or browser `pagehide`, `ConvexProvider` immediately invokes `api.removeAwareness` so peers disappear with zero TTL wait.
- Remote rows are subscribed reactively via `api.pullAwareness`. When a previously seen remote `clientId` disappears from the query result, `ConvexProvider` removes it from the local `Awareness` instance with `removeAwarenessStates`.

### Cursor & User Presence Recipe (React)

```tsx
import { useEffect } from "react";
import { useYConvexAwareness } from "y-convex/react";

type UserPresence = {
  user: { name: string; color: string };
  cursor?: { index: number; length: number } | null;
};

export function PresenceBar({ userName }: { userName: string }) {
  const { peers, setLocalStateField } = useYConvexAwareness<UserPresence>();

  useEffect(() => {
    setLocalStateField("user", { name: userName, color: "#000000" });
  }, [setLocalStateField, userName]);

  return (
    <div>
      <span>You ({userName})</span>
      {peers.map(({ clientId, state }) => (
        <span key={clientId}>{state.user?.name ?? `Client ${clientId}`}</span>
      ))}
    </div>
  );
}
```

### Disabling Awareness

To eliminate awareness queries/mutations entirely for documents that don't need live cursors:

- **Per client**: Pass `awareness: false` to `ConvexProvider` / `<YConvexProvider>` (a local-only `Awareness` instance is still created so editor bindings never crash).
- **Globally**: Simply do not export `pushAwareness`, `pullAwareness`, or `removeAwareness` from your `convex/yconvex.ts`.

---

## 2. Subdocuments

Yjs lets you embed nested `Y.Doc` instances inside a `Y.Map` or `Y.Array` that load lazily on demand (`subdoc.load()`).

### Automatic Child Provider Lifecycle

When `subdocs: true` (the default):

1. `ConvexProvider` listens to `doc.on("subdocs", { added, removed, loaded })`.
2. Whenever a subdoc is added with `subdoc.shouldLoad === true` or `subdoc.load()` is called, `ConvexProvider` creates a child `ConvexProvider` with:
   - `docId = subdocId(parentDocId, subdoc)` (default: `` `${parentDocId}:${subdoc.guid}` ``)
   - All parent options inherited (`readOnly`, `batchIntervalMs`, `awareness`, `v2EncodeThresholdBytes`, `maxInlinePushBytes`, `fetch`, etc.)
3. The child provider is stored in `parentProvider.subdocs.get(subdoc.guid)` and announced via `parentProvider.on("subdoc-provider", ({ guid, subdoc, provider }) => ...)`.
4. When a subdoc is removed from the parent `Y.Doc` (or the parent disconnects/destroys), its child provider is automatically disconnected/destroyed.

### Example: Creating & Loading a Subdocument

```ts
const pages = doc.getMap<Y.Doc>("pages");

// Create a nested page with a deterministic guid
const pageDoc = new Y.Doc({ guid: "page-intro" });
pages.set("intro", pageDoc);

// Trigger lazy sync with Convex (syncs as `${parentDocId}:page-intro`)
pageDoc.load();

// Wait for the child provider to attach and sync
const childProvider = provider.subdocs.get(pageDoc.guid);
await childProvider?.whenSynced;

pageDoc.getText("body").insert(0, "Nested page content");
```

> **Remember**: Normalize subdoc IDs inside `auth` / `checkRead` / `checkWrite` (e.g., `const rootDocId = docId.split(":")[0]`) so child documents inherit parent permissions.

---

## 3. Version History & Garbage Collection

`y-convex` stores immutable point-in-time document snapshots in the `versions` table + component File Storage.

### Enabling Tombstone Retention (`gc: false`)

By default, Yjs garbage-collects deleted characters (`gc: true`) to keep documents compact. If you want to compute character-level diffs between versions using `Y.createDocFromSnapshot(doc, Y.decodeSnapshot(version.yjsSnapshot))`, disable GC for that document:

1. Server-side: call `await yconvex.setDocConfig(ctx, docId, { gcDisabled: true })`.
2. Client-side: instantiate `new Y.Doc({ gc: false })` (or `<YConvexProvider docOptions={{ gc: false }} ...>`).

`init` returns `gcDisabled` from the server so clients can inspect whether GC is disabled for a document.

### Saving, Listing, and Inspecting Versions

```ts
// Save a named version
const v1 = await convex.action(api.yconvex.saveVersion, {
  docId: "spec-1",
  name: "v1.0 Draft",
  description: "Initial technical review",
  createdBy: "ada",
});

// List versions (newest first, default limit 50, max 200)
const versions = await convex.query(api.yconvex.listVersions, {
  docId: "spec-1",
  limit: 20,
});

// Fetch full state to preview a historical version without altering live doc
const state = await convex.action(api.yconvex.getVersionState, {
  docId: "spec-1",
  versionId: v1.versionId,
  format: "v2",
});
if (state) {
  const previewDoc = new Y.Doc();
  Y.applyUpdateV2(previewDoc, new Uint8Array(state.state));
  console.log(previewDoc.getText("content").toString());
  previewDoc.destroy();
}
```

### Restoring a Version: Two Modes

Because Yjs CRDTs merge histories monotonically, simply applying an old snapshot onto a live `Y.Doc` does _not_ revert newer edits. `restoreVersion` therefore supports two distinct strategies:

#### Mode A: CRDT Compensating Update (Recommended for Live Collaboration)

Compute a forward CRDT transaction that transforms the current live document into the target version's content, then pass it as `compensatingUpdate`:

```ts
const version = await convex.action(api.yconvex.getVersionState, {
  docId,
  versionId,
  format: "v1",
});
if (!version) throw new Error("Version not found");

const targetDoc = new Y.Doc();
Y.applyUpdate(targetDoc, new Uint8Array(version.state));

// Compute compensating diff on a clone of the current doc
const workDoc = new Y.Doc();
Y.applyUpdate(workDoc, Y.encodeStateAsUpdate(liveDoc));
const beforeSv = Y.encodeStateVector(workDoc);

workDoc.transact(() => {
  const currentText = workDoc.getText("content");
  currentText.delete(0, currentText.length);
  currentText.insert(0, targetDoc.getText("content").toString());
});

const compensatingUpdate = Y.encodeStateAsUpdate(workDoc, beforeSv);
targetDoc.destroy();
workDoc.destroy();

await convex.action(api.yconvex.restoreVersion, {
  docId,
  versionId,
  compensatingUpdate: compensatingUpdate.slice().buffer,
});
```

All connected clients immediately receive the revert in-place over `pull`, and users can even undo the restore if needed.

#### Mode B: Hard Snapshot Replacement (Omit `compensatingUpdate`)

```ts
await convex.action(api.yconvex.restoreVersion, { docId, versionId });
```

Replaces the server's `snapshots` and deletes `updates`, bumping `snapshotGeneration`. New clients receive the restored version cleanly. Connected clients with newer local state in memory will trigger `needsResync`, which merges server state with their local `Y.Doc` (CRDT semantics); for a full hard reset on live clients, recreate the `Y.Doc` instance (e.g., remount `<YConvexProvider key={resetNonce} ... />`).

---

## 4. Large Outbound Updates & Adaptive V2 Encoding

No extra client code is needed—just export `generateUploadUrl` and `pushLarge` from `exposeApi`:

```ts
// convex/yconvex.ts
export const { init, push, generateUploadUrl, pushLarge, pull } = exposeApi(components.yconvex, {
  maxUpdateBytes: 512 * 1024, // 512 KiB inline limit
  maxLargeUpdateBytes: 16 * 1024 * 1024, // 16 MiB storage-backed limit
});
```

When a client pastes or imports a large payload:

1. `< 16 KiB` → sent inline as V1 via `push`.
2. `16 KiB`–`512 KiB` (after V2 compression) → sent inline as V2 via `push({ encoding: "v2" })`.
3. `> 512 KiB` (after V2 compression) → `ConvexProvider` calls `generateUploadUrl`, `POST`s the V2 bytes with `Content-Type: application/octet-stream`, extracts `{ storageId }`, and calls `pushLarge`.

### Tuning Thresholds

```ts
const provider = new ConvexProvider(client, api.yconvex, docId, doc, {
  v2EncodeThresholdBytes: 16 * 1024, // default 16 KiB
  maxInlinePushBytes: 512 * 1024, // default 512 KiB
  fetch: customFetch, // optional for Node/Edge environments
});
```

---

## 5. Offline Persistence (`y-indexeddb`)

`ConvexProvider` composes directly with `y-indexeddb` for instant cold loads and full offline editing across browser restarts:

```ts
import { ConvexClient } from "convex/browser";
import { ConvexProvider } from "y-convex/provider";
import { IndexeddbPersistence } from "y-indexeddb";
import * as Y from "yjs";

import { api } from "./convex/_generated/api";

const doc = new Y.Doc();
const persistence = new IndexeddbPersistence(docId, doc);
const provider = new ConvexProvider(client, api.yconvex, docId, doc);

await persistence.whenSynced; // Instant local hydration from IndexedDB
await provider.whenSynced; // Reconciles local offline edits with Convex via state vectors
```

In React, pass the `Y.Doc` managed alongside `IndexeddbPersistence` into `<YConvexProvider doc={doc} ...>`:

```tsx
const doc = useMemo(() => new Y.Doc(), [docId]);

useEffect(() => {
  const idb = new IndexeddbPersistence(docId, doc);
  return () => {
    void idb.destroy();
    doc.destroy();
  };
}, [docId, doc]);

return (
  <YConvexProvider api={api.yconvex} docId={docId} doc={doc}>
    <Editor />
  </YConvexProvider>
);
```

---

## 6. Editor Bindings

Because `ConvexProvider` exposes standard `.doc` (`.document`), `.awareness`, `.synced` (`.isSynced`), and `ObservableV2` events, it plugs directly into every major Yjs editor binding.

### Tiptap (`@tiptap/extension-collaboration` + `@tiptap/extension-collaboration-cursor`)

```tsx
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCursor from "@tiptap/extension-collaboration-cursor";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useYConvex } from "y-convex/react";

export function TiptapEditor({ user }: { user: { name: string; color: string } }) {
  const { doc, provider } = useYConvex();

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ history: false }),
        Collaboration.configure({ document: doc }),
        ...(provider ? [CollaborationCursor.configure({ provider, user })] : []),
      ],
    },
    [doc, provider],
  );

  return <EditorContent editor={editor} />;
}
```

### CodeMirror 6 (`y-codemirror.next`)

```ts
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { yCollab } from "y-codemirror.next";
import * as Y from "yjs";

const yText = doc.getText("codemirror");
const undoManager = new Y.UndoManager(yText, { trackedOrigins: new Set([null]) });

const state = EditorState.create({
  doc: yText.toString(),
  extensions: [yCollab(yText, provider.awareness, { undoManager })],
});
const view = new EditorView({ state, parent: container });
```

### Monaco (`y-monaco`)

```ts
import { MonacoBinding } from "y-monaco";

const yText = doc.getText("monaco");
const binding = new MonacoBinding(yText, editor.getModel()!, new Set([editor]), provider.awareness);
```

### ProseMirror (`y-prosemirror`)

```ts
import { ySyncPlugin, yCursorPlugin, yUndoPlugin } from "y-prosemirror";

const yXmlFragment = doc.getXmlFragment("prosemirror");
const plugins = [ySyncPlugin(yXmlFragment), yCursorPlugin(provider.awareness), yUndoPlugin()];
```

### BlockNote (`@blocknote/react`)

```tsx
import { useCreateBlockNote } from "@blocknote/react";
import { useYConvex } from "y-convex/react";

export function CollaborativeBlockNote({ user }: { user: { name: string; color: string } }) {
  const { doc, provider } = useYConvex();
  const editor = useCreateBlockNote(
    provider
      ? {
          collaboration: {
            provider,
            fragment: doc.getXmlFragment("document-store"),
            user,
          },
        }
      : {},
    [doc, provider],
  );
  // Render <BlockNoteView editor={editor} />
}
```

---

## 7. AI Agents & Server-Side Edits

Because `YConvex.mutateDoc` computes minimal CRDT diffs against the latest server state, AI agents, background jobs, and webhooks can edit documents concurrently with live human collaborators without overwriting anyone's typing:

```ts
// convex/ai.ts
import { v } from "convex/values";
import { YConvex } from "y-convex";

import { components } from "./_generated/api";
import { action } from "./_generated/server";

const yconvex = new YConvex(components.yconvex);

export const appendAiSummary = action({
  args: { docId: v.string() },
  handler: async (ctx, args) => {
    // 1. Read current content
    const readDoc = await yconvex.getDoc(ctx, args.docId);
    const sourceText = readDoc.getText("content").toString();
    readDoc.destroy();

    // 2. Call your LLM (outside any mutation lock)
    const summary = `Summary (${sourceText.length} chars): ...`;

    // 3. Apply minimal CRDT diff — merges cleanly with concurrent user edits
    const { doc, seq } = await yconvex.mutateDoc(ctx, args.docId, (doc) => {
      const yText = doc.getText("content");
      yText.insert(yText.length, `\n\n${summary}`);
    });
    doc.destroy();

    return { seq };
  },
});
```
