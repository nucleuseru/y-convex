# y-convex Documentation

**`y-convex`** is a packaged [Convex](https://convex.dev) component and client toolkit for real-time, serverless [Yjs](https://docs.yjs.dev/) document synchronization. It persists, compacts, versions, and synchronizes collaborative Yjs CRDT documents and live awareness presence directly on Convex—without running WebSocket servers or Redis clusters.

## Architecture at a Glance

```mermaid
flowchart LR
  subgraph Client["Client (React / Browser / Node)"]
    Doc["Y.Doc + Awareness"]
    Provider["ConvexProvider (y-convex/provider)"]
    React["<YConvexProvider> & Hooks (y-convex/react)"]
    BC["BroadcastChannel (Same-Origin Tabs)"]
    React --> Provider
    Doc <--> Provider
    Provider <--> BC
  end

  subgraph App["Host Convex App (convex/)"]
    Expose["exposeApi(components.yconvex, hooks)"]
    SDK["new YConvex(components.yconvex)"]
    Proj["onStoreDocument Projection Action/Mutation"]
    AppStorage["App File Storage (Large Push Staging)"]
    Expose <--> AppStorage
  end

  subgraph Component["Isolated y-convex Component"]
    Tables["Tables: documents, updates, snapshots, awareness, versions"]
    CompStorage["Component File Storage (V2 Snapshots & Versions)"]
    Sched["Convex Scheduler (Compaction, Awareness TTL, Debounced Store)"]
    Tables <--> Sched
    CompStorage <--> Sched
  end

  Provider -- "init (action), pull/pullAwareness (queries), push/pushAwareness (mutations), pushLarge (action)" --> Expose
  Expose --> Component
  SDK --> Component
  Sched -- "FunctionHandle" --> Proj
  Proj --> SDK
```

## Documentation Map

| Guide                                                                | What You'll Learn                                                                                                                                                                                                    |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Getting Started](./getting-started.md)                              | Installation, component registration, exposing your API, React & Vanilla JS quick starts, and running the example app.                                                                                               |
| [Architecture & Sync Engine](./architecture.md)                      | Isolated component schema, sync protocol (`init`/`pull`/`push`/`pushLarge`), compaction, adaptive V1/V2 wire encoding, cursor gap detection, and internal constants.                                                 |
| [Backend API Reference (`y-convex`)](./backend-api.md)               | Full reference for `exposeApi(...)` (all 13 endpoints & options) and the `YConvex` server-side SDK class (all 16 methods).                                                                                           |
| [Provider Reference (`y-convex/provider`)](./provider.md)            | Framework-agnostic `ConvexProvider` options, properties, methods, events, `whenSynced` / `waitForSync`, `unsyncedChanges`, batching, retries, and `BroadcastChannel`.                                                |
| [React Reference (`y-convex/react`)](./react.md)                     | `<YConvexProvider>`, `useYConvex`, `useYDoc`, `useYConvexProvider`, `useYConvexAwareness`, `useY`, `useYText`, `useYMap`, `useYArray`, `useYXmlFragment`, and `useYUndoManager`.                                     |
| [Auth & Server Lifecycle Hooks](./lifecycle-hooks-and-auth.md)       | Authorization (`auth`, `checkRead`, `checkWrite`) and Hocuspocus-style hooks (`onLoadDocument`, `beforeUpdate`, `onUpdate`, `onStoreDocument`).                                                                      |
| [Advanced Features & Recipes](./features-and-recipes.md)             | Awareness/presence, subdocuments, version history & `gc: false`, large pushes (> 512 KiB), offline persistence (`y-indexeddb`), editor bindings (Tiptap, ProseMirror, CodeMirror, Monaco, BlockNote), and AI agents. |
| [Testing, Operations & Troubleshooting](./testing-and-operations.md) | Testing with `y-convex/test` + `convex-test` + Vitest, tuning Convex limits, common errors, and troubleshooting checklist.                                                                                           |

## Package Entry Points

`y-convex` publishes five subpath exports (see `package.json`):

| Import Path              | Environment                                | Primary Exports                                                                                                                                                                                                        |
| ------------------------ | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `y-convex/convex.config` | Convex backend (`convex/convex.config.ts`) | Default export: `defineComponent("yconvex")` component definition.                                                                                                                                                     |
| `y-convex`               | Convex backend (`convex/*.ts`)             | `exposeApi`, `YConvex`, `ExposeApiOptions`, `YConvexOptions`, `StoreDocumentPayload`, `StoreDocumentReference`.                                                                                                        |
| `y-convex/provider`      | Browser, Node, Edge, any JS framework      | `ConvexProvider`, `Awareness`, `ConnectionStatus`, `ConvexProviderClient`, `ConvexProviderOptions`, `ConvexProviderEvents`, `YConvexSyncApi`, result types.                                                            |
| `y-convex/react`         | React 18 & 19 apps                         | `<YConvexProvider>`, `useYConvex`, `useYDoc`, `useYConvexProvider`, `useYConvexAwareness`, `useY`, `useYText`, `useYMap`, `useYArray`, `useYXmlFragment`, `useYUndoManager`, plus re-exports from `y-convex/provider`. |
| `y-convex/test`          | Vitest + `convex-test` test suites         | `register`, `schema`, `modules`.                                                                                                                                                                                       |

## Recommended Reading Paths

- **Building a collaborative React app quickly:** [Getting Started](./getting-started.md) → [React Reference](./react.md) → [Auth & Server Lifecycle Hooks](./lifecycle-hooks-and-auth.md).
- **Integrating Tiptap, CodeMirror, Monaco, or Vue/Svelte:** [Getting Started](./getting-started.md) → [Provider Reference](./provider.md) → [Advanced Features & Recipes](./features-and-recipes.md#editor-bindings).
- **Indexing docs for Convex search / AI agents / webhooks:** [Backend API Reference](./backend-api.md) → [Auth & Server Lifecycle Hooks](./lifecycle-hooks-and-auth.md#onstoredocument-debounced-projections).
- **Auditing scalability, storage, and Convex limits:** [Architecture & Sync Engine](./architecture.md) → [Testing, Operations & Troubleshooting](./testing-and-operations.md).
