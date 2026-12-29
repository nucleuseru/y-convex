# Provider Reference (`y-convex/provider`)

`ConvexProvider` is a framework-agnostic Yjs provider modeled after `y-websocket`. It extends `ObservableV2` from `lib0/observable` and works with `ConvexClient` (`convex/browser`), `ConvexReactClient` (`convex/react`), and standard Yjs editor bindings.

## Constructor

```ts
import { ConvexProvider } from "y-convex/provider";

const provider = new ConvexProvider(client, api.yconvex, docId, doc, options);
```

- `client`: `ConvexReactClient` or `ConvexClient` (any object matching `ConvexProviderClient`).
- `api`: Object containing `init`, `push`, `pull`, and optionally `pushAwareness`, `pullAwareness`, `removeAwareness`.
- `docId`: String identifier for the document/room.
- `doc`: `Y.Doc` instance.
- `options`: Optional `ConvexProviderOptions`.

## `ConvexProviderOptions`

| Option                     | Type                   | Default            | Description                                                                                                                                                                         |
| -------------------------- | ---------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `connect`                  | `boolean`              | `true`             | Automatically connect on construction.                                                                                                                                              |
| `awareness`                | `boolean \| Awareness` | `true`             | `true` creates & syncs an `Awareness` instance (if awareness endpoints exist); `false` creates a local-only `Awareness` without syncing; passing an `Awareness` instance reuses it. |
| `readOnly`                 | `boolean`              | `false`            | Disable outbound document `push` calls while continuing to receive remote updates.                                                                                                  |
| `awarenessWriteInReadOnly` | `boolean`              | `false`            | Allow pushing local awareness state even when `readOnly: true`.                                                                                                                     |
| `batchIntervalMs`          | `number`               | `50`               | Outbound local update batching window in ms (`0` sends immediately).                                                                                                                |
| `awarenessThrottleMs`      | `number`               | `150`              | Throttle interval (ms) for outbound awareness updates (min `20`).                                                                                                                   |
| `awarenessHeartbeatMs`     | `number`               | `15_000`           | Heartbeat interval (ms) to keep awareness TTL alive (min `2_000`).                                                                                                                  |
| `cursorAdvanceBatchSize`   | `number`               | `20`               | Number of applied updates before advancing the `pull` query's `afterSeq` cursor.                                                                                                    |
| `disableBc`                | `boolean`              | `false`            | Disable same-origin cross-tab `BroadcastChannel` sync.                                                                                                                              |
| `bcChannelPrefix`          | `string`               | `"y-convex"`       | Prefix for the `BroadcastChannel` name (`${prefix}:${docId}`).                                                                                                                      |
| `maxRetryDelayMs`          | `number`               | `10_000`           | Maximum exponential backoff delay (ms) for retrying failed `init`/`push` calls (min `1_000`).                                                                                       |
| `fetch`                    | `typeof fetch`         | `globalThis.fetch` | Custom `fetch` implementation for downloading offloaded snapshots (`updateUrl`).                                                                                                    |

## Properties

| Property     | Type                                            | Description                                                                                               |
| ------------ | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `doc`        | `Y.Doc`                                         | The synchronized `Y.Doc`.                                                                                 |
| `docId`      | `string`                                        | The document/room identifier.                                                                             |
| `awareness`  | `Awareness`                                     | The `y-protocols/awareness` instance.                                                                     |
| `synced`     | `boolean`                                       | `true` once the initial `init` handshake completes and live subscriptions are active.                     |
| `status`     | `"connecting" \| "connected" \| "disconnected"` | Current connection status.                                                                                |
| `whenSynced` | `Promise<void>`                                 | Resolves when `synced` becomes `true`; resets to a fresh pending promise on `disconnect()` or `resync()`. |

## Methods

| Method         | Description                                                                                                                                   |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `connect()`    | Connects `BroadcastChannel`, browser `online`/`offline`/`pagehide`/`pageshow` listeners, runs `init`, and subscribes to `pull` and awareness. |
| `disconnect()` | Tears down subscriptions, timers, `BroadcastChannel`, and listeners; removes local awareness on Convex and clears remote awareness locally.   |
| `resync()`     | Re-runs `init` and re-subscribes to `pull` from the latest sequence cursor.                                                                   |
| `flush()`      | Immediately flushes any queued local updates to Convex (resolves once in-flight pushes complete).                                             |
| `destroy()`    | Detaches `Y.Doc` and `Awareness` listeners, calls `disconnect()`, destroys owned `Awareness`, and cleans up `ObservableV2`.                   |

## Events (`ObservableV2`)

```ts
provider.on("sync", (isSynced: boolean) => { ... });
provider.on("status", ({ status }: { status: ConnectionStatus }) => { ... });
provider.on("connection-error", (error: Error) => { ... });
```

Listen for presence changes directly on `provider.awareness`:

```ts
provider.awareness.on("change", () => {
  console.log(provider.awareness.getStates());
});
```

## Transaction Origin

Remote updates from Convex or `BroadcastChannel` are applied with `provider` as the transaction origin (`Y.applyUpdate(doc, bytes, this)`). This prevents echo loops and works cleanly with `Y.UndoManager` (which defaults to tracking local `null` origin) and `y-indexeddb`.
