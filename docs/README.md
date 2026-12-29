# y-convex Documentation

**`y-convex`** is a packaged [Convex](https://convex.dev) component and `y-websocket`-style provider for real-time, serverless [Yjs](https://docs.yjs.dev/) document synchronization and awareness presence—without managing WebSocket servers or Redis clusters.

## Architecture at a Glance

```mermaid
flowchart LR
  subgraph Client["Client (React / Browser / Node)"]
    Doc["Y.Doc + Awareness"]
    Provider["ConvexProvider (y-convex/provider)"]
    React["useYConvexProvider / useYConvexAwareness (y-convex/react)"]
    BC["BroadcastChannel (Same-Origin Tabs)"]
    React --> Provider
    Doc <--> Provider
    Provider <--> BC
  end

  subgraph App["Host Convex App (convex/)"]
    Expose["exposeApi(components.yconvex, options)"]
    SDK["new YConvex(components.yconvex)"]
  end

  subgraph Component["Isolated y-convex Component"]
    Tables["Tables: documents, updates, snapshots, awareness"]
    CompStorage["Component File Storage (V2 Snapshots & Temp Diffs)"]
    Sched["Convex Scheduler (Compaction & Lazy Awareness TTL)"]
    Tables <--> Sched
    CompStorage <--> Sched
  end

  Provider -- "init (action), pull/pullAwareness (queries), push/pushAwareness/removeAwareness (mutations)" --> Expose
  Expose --> Component
  SDK --> Component
```

## Documentation Map

| Guide                                                                | What You'll Learn                                                                                                                                                       |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Getting Started](./getting-started.md)                              | Installation, component registration, exposing your API, Vanilla JS & React quick starts, and running the example app.                                                  |
| [Architecture & Sync Engine](./architecture.md)                      | Isolated component schema, sync protocol (`init`/`pull`/`push`), compaction, storage URL offload, awareness TTL, and internal constants.                                |
| [Backend API Reference (`y-convex`)](./backend-api.md)               | Full reference for `exposeApi(...)` (endpoints, options, auth guards) and the `YConvex` server-side helper class.                                                       |
| [Provider Reference (`y-convex/provider`)](./provider.md)            | Framework-agnostic `ConvexProvider` options, properties, methods, events, batching, retries, and `BroadcastChannel`.                                                    |
| [React Reference (`y-convex/react`)](./react.md)                     | `useYConvexProvider` and `useYConvexAwareness` hooks.                                                                                                                   |
| [Recipes & Integrations](./features-and-recipes.md)                  | Awareness/presence, offline persistence (`y-indexeddb`), `Y.UndoManager`, editor bindings (Tiptap, ProseMirror, CodeMirror, Monaco, BlockNote), and server-side access. |
| [Testing, Operations & Troubleshooting](./testing-and-operations.md) | Testing with `y-convex/test` + `convex-test` + Vitest, Convex limits, and troubleshooting checklist.                                                                    |

## Package Entry Points

`y-convex` publishes five subpath exports (see `package.json`):

| Import Path              | Environment                                | Primary Exports                                                                                                                                             |
| ------------------------ | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `y-convex/convex.config` | Convex backend (`convex/convex.config.ts`) | Default export: `defineComponent("yconvex")` component definition.                                                                                          |
| `y-convex`               | Convex backend (`convex/*.ts`)             | `exposeApi`, `YConvex`, `ExposeApiOptions`, `YConvexOptions`.                                                                                               |
| `y-convex/provider`      | Browser, Node, Edge, any JS framework      | `ConvexProvider`, `Awareness`, `ConnectionStatus`, `ConvexProviderClient`, `ConvexProviderOptions`, `ConvexProviderEvents`, `YConvexSyncApi`, result types. |
| `y-convex/react`         | React 18 & 19 apps                         | `useYConvexProvider`, `useYConvexAwareness`, plus re-exports from `y-convex/provider`.                                                                      |
| `y-convex/test`          | Vitest + `convex-test` test suites         | `register`, `schema`, `modules`.                                                                                                                            |
