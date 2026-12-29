# React Reference (`y-convex/react`)

`y-convex/react` provides React 18 & 19 compatible Context providers and hooks built on `useSyncExternalStore` and `ConvexProvider`. It also re-exports `ConvexProvider`, `Awareness`, and all provider types for convenience.

```tsx
import {
  YConvexProvider,
  useYConvex,
  useYDoc,
  useYConvexProvider,
  useYConvexAwareness,
  useY,
  useYText,
  useYMap,
  useYArray,
  useYXmlFragment,
  useYUndoManager,
  // Re-exported from y-convex/provider:
  ConvexProvider,
  Awareness,
} from "y-convex/react";
```

> **Prerequisite**: Every hook/provider in `y-convex/react` calls `useConvex()` from `convex/react`, so your component tree must have a `<ConvexProvider client={convex}>` ancestor from `convex/react`.

---

## 1. `<YConvexProvider>`

Manages a `ConvexProvider` (and optionally an auto-created `Y.Doc`) in React Context for all descendant components.

```tsx
<YConvexProvider
  api={api.yconvex}
  docId="doc-123"
  doc={optionalExternalDoc}
  docOptions={{ gc: true }}
  readOnly={false}
  batchIntervalMs={50}
>
  <MyCollaborativeUI />
</YConvexProvider>
```

### Props (`YConvexProviderProps`)

Extends `UseYConvexProviderOptions` (`Omit<ConvexProviderOptions, "connect"> & { enabled?: boolean }`), plus:

| Prop                 | Type                                     | Default        | Description                                                                                                                                                                                                                                                                                                                        |
| -------------------- | ---------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api`                | `YConvexSyncApi`                         | **required**   | Exposed Convex sync API object (e.g., `api.yconvex`).                                                                                                                                                                                                                                                                              |
| `docId`              | `string`                                 | **required**   | Document ID to synchronize. Changing `docId` cleanly swaps the managed `Y.Doc` and reconnects.                                                                                                                                                                                                                                     |
| `doc`                | `Y.Doc`                                  | auto-created   | Pass your own `Y.Doc` if you manage its lifecycle externally (e.g., sharing with `y-indexeddb`). When omitted, `<YConvexProvider>` creates one per `(docId, gc)` and destroys it on unmount.                                                                                                                                       |
| `docOptions`         | `{ gc?: boolean }`                       | `{ gc: true }` | Options passed to `new Y.Doc({ gc })` when auto-creating a document. Set `{ gc: false }` when editing documents with tombstone-preserving version history.                                                                                                                                                                         |
| `enabled`            | `boolean`                                | `true`         | Toggle synchronization on or off without unmounting children.                                                                                                                                                                                                                                                                      |
| `children`           | `ReactNode`                              | —              | Descendant tree.                                                                                                                                                                                                                                                                                                                   |
| `...providerOptions` | `Omit<ConvexProviderOptions, "connect">` | defaults       | All `ConvexProviderOptions` except `connect` (`readOnly`, `awareness`, `awarenessWriteInReadOnly`, `batchIntervalMs`, `awarenessThrottleMs`, `awarenessHeartbeatMs`, `cursorAdvanceBatchSize`, `disableBc`, `bcChannelPrefix`, `subdocs`, `subdocId`, `maxRetryDelayMs`, `v2EncodeThresholdBytes`, `maxInlinePushBytes`, `fetch`). |

### React 18/19 `StrictMode` Safety

In development `StrictMode`, React synchronously mounts → unmounts → remounts effects. Destroying an auto-created `Y.Doc` synchronously inside cleanup would break the remounted tree. `<YConvexProvider>` defers `ownedDoc.destroy()` by one macrotask (`setTimeout(..., 0)`) and cancels the timer if the same doc remounts immediately—preventing both broken StrictMode renders and memory leaks on real unmounts.

---

## 2. Context Hooks: `useYConvex()` & `useYDoc()`

### `useYConvex(): YConvexContextValue`

Must be called inside `<YConvexProvider>` (throws otherwise). Returns:

```ts
interface YConvexContextValue {
  docId: string;
  doc: Y.Doc;
  provider: ConvexProvider | null;
  awareness: Awareness | null;
  isSynced: boolean;
  status: ConnectionStatus;
  unsyncedChanges: number;
  hasUnsyncedChanges: boolean;
  error: Error | null;
  reconnect: () => Promise<void>;
  flush: () => Promise<void>;
}
```

### `useYDoc(): Y.Doc`

Shorthand for `useYConvex().doc`. Throws if called outside `<YConvexProvider>`.

---

## 3. Low-Level Hook: `useYConvexProvider(api, docId, doc, options?)`

Use directly when you do not want React Context and prefer to manage your own `Y.Doc` (for example, when mounting two independent documents side by side in one component):

```tsx
const doc = useMemo(() => new Y.Doc(), [docId]);
const {
  provider,
  awareness,
  isSynced,
  status,
  unsyncedChanges,
  hasUnsyncedChanges,
  error,
  reconnect,
  flush,
} = useYConvexProvider(api.yconvex, docId, doc, {
  enabled: Boolean(docId),
  readOnly: false,
  batchIntervalMs: 50,
});
```

### Important Implementation Details

- **Stable `api` proxy keying**: Convex's generated `api.*` is a JavaScript `Proxy` that yields new object references on property access. `useYConvexProvider` derives a stable string `apiKey` via `getFunctionName(...)` across all sync endpoints (`init`, `push`, `generateUploadUrl`, `pushLarge`, `pull`, `pushAwareness`, `pullAwareness`, `removeAwareness`), so passing `api.yconvex` inline never triggers reconnect loops.
- **Dependencies that recreate the provider**: `convex`, `apiKey`, `docId`, `doc`, `enabled`, `readOnly`, `disableBc`, `subdocs`, `awareness`. Other tuning options (e.g. `batchIntervalMs`) are read from a ref when the provider is created.

---

## 4. Presence Hook: `useYConvexAwareness<TState>(awareness?)`

Subscribes reactively to a Yjs `Awareness` instance.

```tsx
type Presence = {
  user?: { name: string; color: string };
  cursor?: { anchor: number; head: number } | null;
};

// Inside <YConvexProvider> — omits the argument to auto-read context.awareness
const { states, peers, localState, setLocalState, setLocalStateField } =
  useYConvexAwareness<Presence>();

// Or outside <YConvexProvider> — pass an explicit Awareness instance
const presence = useYConvexAwareness<Presence>(provider?.awareness);
```

### Return Value (`UseYConvexAwarenessResult<TState>`)

| Field                | Type                                                         | Description                                                                                             |
| -------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `states`             | `Map<number, TState>`                                        | Snapshot of all awareness states (local + remote) keyed by `clientId`.                                  |
| `peers`              | `Array<{ clientId: number; state: TState }>`                 | Remote clients only (excludes `awareness.clientID`).                                                    |
| `localState`         | `TState \| null`                                             | Current local client's state (`states.get(awareness.clientID) ?? null`).                                |
| `setLocalState`      | `(state: TState \| null) => void`                            | Replaces the entire local awareness object (pass `null` to go invisible and trigger `removeAwareness`). |
| `setLocalStateField` | `<K extends keyof TState>(key: K, value: TState[K]) => void` | Updates a single field on the local awareness state without clobbering other fields.                    |

---

## 5. Reactive Shared-Type Hooks (`useSyncExternalStore`)

All shared-type hooks subscribe deeply via `sharedType.observeDeep` and use `useSyncExternalStore` with snapshot caching and shallow equality (`shallowEqual`) to avoid unnecessary re-renders and satisfy React 18/19 tearing guarantees.

### Dual-Mode Target Resolution

`useYText`, `useYMap`, `useYArray`, and `useYXmlFragment` accept **either**:

1. A **root key string** (e.g., `useYText("content")`) — resolved from the nearest `<YConvexProvider>`'s `doc` (throws if no `<YConvexProvider>` ancestor exists), **or**
2. A **direct Yjs shared-type instance** (e.g., `useYText(nestedYText)` or `useYMap(subdoc.getMap("meta"))`) — works anywhere, even for nested types or subdocuments outside `<YConvexProvider>`.

---

### `useY(sharedType, selector?)`

Generic escape hatch for any Yjs shared type (or custom projection via `selector`):

```tsx
const wordCount = useY(doc.getText("content"), (yText) => {
  const s = yText.toString().trim();
  return s ? s.split(/\s+/).length : 0;
});
```

- When `selector` is omitted, returns `sharedType.toJSON()`.
- Reuses the cached snapshot reference if neither the shared type version nor the shallow-compared selector result changed—even when an inline arrow function is passed for `selector`.

---

### `useYText(target)`

```tsx
const { text, yText } = useYText("content");
// or: useYText(myYText)
```

| Field   | Type     | Description                                                                                  |
| ------- | -------- | -------------------------------------------------------------------------------------------- |
| `text`  | `string` | Reactive `yText.toString()`.                                                                 |
| `yText` | `Y.Text` | Underlying `Y.Text` for `insert`, `delete`, `format`, `applyDelta`, or binding to an editor. |

---

### `useYMap<T>(target)`

```tsx
const { data, yMap, set, delete: del } = useYMap<string>("settings");
// set("theme", "mono");
// del("theme");
```

| Field    | Type                              | Description                                     |
| -------- | --------------------------------- | ----------------------------------------------- |
| `data`   | `Record<string, T>`               | Plain-object snapshot of top-level keys/values. |
| `yMap`   | `Y.Map<T>`                        | Underlying `Y.Map<T>`.                          |
| `set`    | `(key: string, value: T) => void` | Memoized `yMap.set(key, value)`.                |
| `delete` | `(key: string) => void`           | Memoized `yMap.delete(key)`.                    |

---

### `useYArray<T>(target)`

```tsx
const { items, yArray, push, insert, delete: del } = useYArray<string>("tasks");
// push(["Ship docs"]);
// insert(0, ["Write outline"]);
// del(0); // defaults length = 1
```

| Field    | Type                                       | Description                                   |
| -------- | ------------------------------------------ | --------------------------------------------- |
| `items`  | `T[]`                                      | Reactive `yArray.toArray()`.                  |
| `yArray` | `Y.Array<T>`                               | Underlying `Y.Array<T>`.                      |
| `push`   | `(items: T[]) => void`                     | Memoized `yArray.push(items)`.                |
| `insert` | `(index: number, items: T[]) => void`      | Memoized `yArray.insert(index, items)`.       |
| `delete` | `(index: number, length?: number) => void` | Memoized `yArray.delete(index, length ?? 1)`. |

---

### `useYXmlFragment(target)`

```tsx
const { json, yXmlFragment } = useYXmlFragment("prosemirror");
```

| Field          | Type            | Description                                                                   |
| -------------- | --------------- | ----------------------------------------------------------------------------- |
| `json`         | `string`        | Reactive XML serialization (`yXmlFragment.toJSON()`).                         |
| `yXmlFragment` | `Y.XmlFragment` | Underlying `Y.XmlFragment` (typically passed to ProseMirror/Tiptap bindings). |

---

## 6. Undo / Redo Hook: `useYUndoManager(scope, options?)`

Manages a `Y.UndoManager` scoped to one or more shared types or `<YConvexProvider>` root keys.

```tsx
// Single root key (inside <YConvexProvider>)
const { canUndo, canRedo, undo, redo, stopCapturing, clear, undoManager } =
  useYUndoManager("content");

// Multiple root keys
const history = useYUndoManager(["content", "settings", "list"], {
  captureTimeout: 500,
});

// Direct Yjs type instance(s) (works anywhere)
const textHistory = useYUndoManager(yText);
```

### Arguments

- **`scope`**: `string | string[] | YAbstractType | YAbstractType[]`
  - String keys require a `<YConvexProvider>` ancestor.
  - **Safe against `doc.get()` ordering**: In raw Yjs, constructing `UndoManager` on `doc.get("content")` _before_ `doc.getText("content")` is called creates a placeholder `AbstractType` that gets replaced later, silently breaking undo. `useYUndoManager` automatically attaches a `doc.on("beforeTransaction")` listener that calls `undoManager.addToScope(concrete)` whenever a string key materializes into a concrete `Y.Text`/`Y.Map`/`Y.Array`/`Y.XmlFragment`.
- **`options?: UseYUndoManagerOptions`**:
  - `captureTimeout?: number` — ms window for merging consecutive edits into one undo step (defaults to Yjs's `500` ms).
  - `trackedOrigins?: Set<unknown>` — transaction origins captured by the undo stack. **Defaults to `new Set([null])`** so local user edits (`origin === null`) are undoable while remote edits from `ConvexProvider` (`origin === provider`) are excluded.

> **Custom local origins**: If your editor binding tags local transactions with a custom origin (e.g., `"local-editor"` or an editor plugin instance), pass `trackedOrigins: new Set([null, myOrigin])`—memoized via `useMemo` so the `UndoManager` is not recreated on every render.

### Return Value (`UseYUndoManagerResult`)

| Field           | Type                    | Description                                                                                   |
| --------------- | ----------------------- | --------------------------------------------------------------------------------------------- |
| `undoManager`   | `Y.UndoManager \| null` | Active `Y.UndoManager` instance (`null` before initial effect or if scope is empty).          |
| `canUndo`       | `boolean`               | Reactive `undoManager.canUndo()`.                                                             |
| `canRedo`       | `boolean`               | Reactive `undoManager.canRedo()`.                                                             |
| `undo`          | `() => void`            | Performs one undo step.                                                                       |
| `redo`          | `() => void`            | Performs one redo step.                                                                       |
| `stopCapturing` | `() => void`            | Forces the next edit to start a new undo stack item instead of merging into the previous one. |
| `clear`         | `() => void`            | Clears both undo and redo stacks.                                                             |
