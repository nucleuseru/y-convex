# React Reference (`y-convex/react`)

`y-convex/react` provides two thin hooks (compatible with React 18 and React 19) that bind `ConvexProvider` and `Awareness` to Convex's `useConvex()` client.

It also re-exports `ConvexProvider`, `Awareness`, and all TypeScript types from `y-convex/provider`.

## `useYConvexProvider(api, docId, doc, options?)`

Creates and manages a `ConvexProvider` lifecycle for a `Y.Doc`.

```tsx
import { useMemo } from "react";
import { useYConvexProvider } from "y-convex/react";
import * as Y from "yjs";

import { api } from "../convex/_generated/api";

export function MyEditor({ docId }: { docId: string }) {
  const doc = useMemo(() => new Y.Doc(), [docId]);

  const { provider, awareness, isSynced, status, error, reconnect, flush } = useYConvexProvider(
    api.yconvex,
    docId,
    doc,
    {
      enabled: true,
      readOnly: false,
      awareness: true,
      disableBc: false,
    },
  );

  // Pass `doc` and `provider` / `awareness` to Tiptap, ProseMirror, CodeMirror, etc.
  return <div>{isSynced ? "Synced" : status}</div>;
}
```

### Options (`UseYConvexProviderOptions`)

Accepts all `ConvexProviderOptions` (except `connect`), plus:

- `enabled?: boolean` (default `true`): When `false`, disconnects/destroys the provider without connecting.

### Return Value (`UseYConvexProviderResult`)

| Field       | Type                     | Description                                                      |
| ----------- | ------------------------ | ---------------------------------------------------------------- |
| `provider`  | `ConvexProvider \| null` | Active `ConvexProvider` instance (`null` when `enabled: false`). |
| `awareness` | `Awareness \| null`      | `provider.awareness` shorthand.                                  |
| `isSynced`  | `boolean`                | Reactive mirror of `provider.synced`.                            |
| `status`    | `ConnectionStatus`       | Reactive mirror of `provider.status`.                            |
| `error`     | `Error \| null`          | Most recent `connection-error` (cleared when synced).            |
| `reconnect` | `() => Promise<void>`    | Clears `error` and calls `provider.resync()`.                    |
| `flush`     | `() => Promise<void>`    | Calls `provider.flush()`.                                        |

---

## `useYConvexAwareness<TState>(awareness)`

Subscribes to a `y-protocols/awareness` `Awareness` instance and returns reactive peer/local state helpers.

```tsx
import { useYConvexAwareness } from "y-convex/react";

interface Presence extends Record<string, unknown> {
  name: string;
  color: string;
}

function PresenceBar({ awareness }: { awareness: Awareness | null }) {
  const { peers, localState, setLocalState, setLocalStateField } =
    useYConvexAwareness<Presence>(awareness);

  return (
    <div>
      {localState && <span>You: {localState.name}</span>}
      {peers.map(({ clientId, state }) => (
        <span key={clientId}>{state.name}</span>
      ))}
    </div>
  );
}
```

### Return Value (`UseYConvexAwarenessResult<TState>`)

| Field                | Type                                         | Description                                          |
| -------------------- | -------------------------------------------- | ---------------------------------------------------- |
| `states`             | `Map<number, TState>`                        | All awareness states keyed by `clientId`.            |
| `peers`              | `Array<{ clientId: number; state: TState }>` | Remote peers (excludes the local `clientID`).        |
| `localState`         | `TState \| null`                             | Current local client awareness state.                |
| `setLocalState`      | `(state: TState \| null) => void`            | Replaces the local awareness state.                  |
| `setLocalStateField` | `(key, value) => void`                       | Updates a single field on the local awareness state. |
