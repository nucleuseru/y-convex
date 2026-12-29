# y-convex Example App

Interactive React + Vite + Convex app exercising `y-convex` against a live Convex backend.

## Running Locally

From the repository root:

```sh
pnpm install
pnpm dev
```

Open two browser tabs at the Vite URL (default `http://localhost:5173`) to test live multi-peer sync.

## Features Exercised

- **Document Switching & Provider Controls**: Switch `docId` live, toggle `enabled` (offline simulation), `readOnly`, `awareness`, and `BroadcastChannel`, plus manual `flush` and `resync`.
- **Awareness & Live Cursors**: Editable display name, status, and live textarea cursor tracking across peers.
- **Collaborative `Y.Text`**: Real-time CRDT text editing with instant cross-tab `BroadcastChannel` sync and Convex persistence/compaction.
- **Server-Side `YConvex` & Auth Guard**: Live `getDocMeta`, server-side `checkWrite` read-only lock, server-side `getDoc` + `applyUpdate` append, and `deleteDoc`.
- **Event Log**: Real-time `ObservableV2` log (`status`, `sync`, `connection-error`).
