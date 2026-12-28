# y-convex v2 Example Testbench

Interactive React browser application exercising every `y-convex` v2 feature against a live Convex backend.

## Running Locally

From the repository root:

```sh
pnpm install
pnpm dev
```

Open two browser tabs at the Vite URL (default `http://localhost:5173`) to test live multi-peer sync.

## Features Exercised

- **Document Switching & Provider Controls**: Switch `docId` live, toggle `enabled` (offline simulation), `readOnly`, `awareness`, `BroadcastChannel`, `subdocs`, plus manual `Flush` and `Resync`.
- **Awareness & Live Cursors**: Editable name, status, color, and live textarea cursor/selection tracking across peers.
- **All Yjs Shared Types**: `Y.Text` (minimal diffing, `Y.UndoManager` local-only undo/redo, DeleteSet-only pure deletion, 30-edit compaction stress test, `Y.RelativePosition` anchored bookmarks), `Y.Map`, `Y.Array`, and `Y.XmlFragment` / `Y.XmlElement` / `Y.XmlText`.
- **Subdocuments**: Create nested `Y.Doc` pages, lazy-load child `ConvexProvider` instances, edit independently, and clean up on removal.
- **Version History**: Save named snapshots, preview hydrated state (V2 + `Y.Snapshot` sizes), CRDT compensating restore, direct server snapshot replace, and delete.
- **Server-Side `YConvex` & `exposeApi` Hooks**: Live `getDocMeta` + `onUpdate` telemetry, server-side `checkWrite` read-only lock, `gcDisabled` config toggle, server `mutateDoc` (AI edit), V1 vs V2 size inspection, export/import Base64, `cloneDoc`, and `deleteDoc`.
- **Event Stream**: Real-time `ObservableV2` log (`status`, `sync`, `awareness`, `subdoc-provider`, `connection-error`).
