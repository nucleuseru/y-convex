# Graph Report - y-convex  (2026-12-29)

## Corpus Check
- 83 files · ~40,256 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 5)

## Summary
- 714 nodes · 1093 edges · 64 communities (45 shown, 19 thin omitted)
- Extraction: 92% EXTRACTED · 8% INFERRED · 0% AMBIGUOUS · INFERRED: 83 edges (avg confidence: 0.94)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `5b01cc67`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Packaged Convex Components
- Root TypeScript Config
- lib.ts
- npm-run-all2@^8.0.4
- GitHub Publish Workflow
- Docs, Changelog & Architecture
- Convex TypeScript Config
- Package Build & Dev Scripts
- Example TypeScript Config
- Package Export Map
- @types/react-dom@^19.2.3
- Package Metadata
- steps
- Convex Create Component
- Renovate Configuration
- peerDependenciesMeta
- Convex Project Config
- Vite Build Configuration
- Package Bug Tracker
- Semantic Release Config
- .oxlintrc.json
- provider/index.test.ts
- interface
- documents.ts
- Advanced Component Patterns
- devDependencies
- Hybrid Convex Components
- Local Convex Components
- Convex
- y-convex Agent Instructions
- Generate Convex tests
- .oxfmtrc.json
- repository
- allowBuilds
- fallow.md
- provider/index.ts
- yconvex.ts
- createReactiveBrowserClient
- exposeApi
- convex
- ConvexProvider
- client/index.ts
- `new YConvex(component, options?)`
- App.tsx
- Recipes & Integrations
- server.d.ts
- Methods
- ref_y_convex
- react
- convex/README.md
- docs/README.md
- @types/react@^19.2.14
- @edge-runtime/vm@^5.0.0
- dependencies
- react-dom
- YConvex
- typescript@^5.9.3

## God Nodes (most connected - your core abstractions)
1. `ConvexProvider` - 57 edges
2. `convex` - 28 edges
3. `scripts` - 23 edges
4. `compilerOptions` - 21 edges
5. `toArrayBuffer()` - 17 edges
6. `yjs` - 15 edges
7. `compilerOptions` - 13 edges
8. `compilerOptions` - 13 edges
9. `YConvex` - 13 edges
10. `exposeApi()` - 12 edges

## Surprising Connections (you probably didn't know these)
- `Read-Only Viewers` --references--> `exposeApi()`  [INFERRED]
  docs/features-and-recipes.md → src/client/index.ts
- `Package Entry Points` --references--> `YConvexOptions`  [INFERRED]
  docs/README.md → src/client/index.ts
- `Server-Side Document Reads & Writes (`YConvex`)` --references--> `YConvex`  [INFERRED]
  docs/features-and-recipes.md → src/client/index.ts
- `Package Exports` --references--> `ComponentApi`  [INFERRED]
  .agents/skills/convex-create-component/references/packaged-components.md → src/component/_generated/component.ts
- `Offline Persistence with `y-indexeddb`` --references--> `ConvexProvider`  [INFERRED]
  docs/features-and-recipes.md → src/provider/index.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Y-Convex Sync Loop API Operations** — readme_init, readme_push, readme_pull, readme_useyconvexsync, readme_exposeapi [EXTRACTED 1.00]

## Communities (64 total, 19 thin omitted)

### Community 0 - "Packaged Convex Components"
Cohesion: 0.25
Nodes (7): Build Flow, Checklist, Default Approach, Package Exports, Packaged Convex Components, Testing, When to Choose This

### Community 1 - "Root TypeScript Config"
Cohesion: 0.06
Nodes (31): exclude, extends, include, compilerOptions, allowJs, allowSyntheticDefaultImports, checkJs, composite (+23 more)

### Community 2 - "lib.ts"
Cohesion: 0.07
Nodes (50): cleanupClient, pullAwareness, pushAwareness, removeAwareness, DataModel, Doc, Id, TableNames (+42 more)

### Community 4 - "GitHub Publish Workflow"
Cohesion: 0.08
Nodes (25): GITHUB_TOKEN, jobs, publish, name, on, push, permissions, contents (+17 more)

### Community 5 - "Docs, Changelog & Architecture"
Cohesion: 0.16
Nodes (18): Package Rename (@nucleus48/y-convex to y-convex), Release 0.1.1, Release 1.0.1 (2026-03-11), Convex, y-convex/convex.config, Convex File Storage, CRDT (Conflict-free Replicated Data Type), exposeApi (+10 more)

### Community 6 - "Convex TypeScript Config"
Cohesion: 0.12
Nodes (15): compilerOptions, allowJs, allowSyntheticDefaultImports, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module (+7 more)

### Community 7 - "Package Build & Dev Scripts"
Cohesion: 0.09
Nodes (23): scripts, all, build, build:clean, build:codegen, dev, dev:backend, dev:build (+15 more)

### Community 8 - "Example TypeScript Config"
Cohesion: 0.13
Nodes (14): compilerOptions, allowSyntheticDefaultImports, forceConsistentCasingInFileNames, isolatedModules, jsx, lib, module, moduleResolution (+6 more)

### Community 9 - "Package Export Map"
Cohesion: 0.08
Nodes (25): @convex-dev/component-source, default, @convex-dev/component-source, default, types, types, exports, ./convex.config (+17 more)

### Community 11 - "Package Metadata"
Cohesion: 0.13
Nodes (14): author, description, engines, node, files, homepage, keywords, license (+6 more)

### Community 12 - "steps"
Cohesion: 0.10
Nodes (20): concurrency, cancel-in-progress, group, jobs, verify, name, on, pull_request (+12 more)

### Community 13 - "Convex Create Component"
Cohesion: 0.12
Nodes (15): Advanced Patterns, Authentication and environment access, Checklist, Choose the Shape, Client-facing API, Component Skeleton, Convex Create Component, Default Approach (+7 more)

### Community 14 - "Renovate Configuration"
Cohesion: 0.29
Nodes (6): config:best-practices, extends, packageRules, schedule, $schema, timezone

### Community 15 - "peerDependenciesMeta"
Cohesion: 0.40
Nodes (5): peerDependenciesMeta, react, yjs, optional, optional

### Community 16 - "Convex Project Config"
Cohesion: 0.40
Nodes (4): codegen, legacyComponentApi, functions, $schema

### Community 17 - "Vite Build Configuration"
Cohesion: 0.40
Nodes (4): vite@^7.3.1, @vitejs/plugin-react@^5.1.4, vite, @vitejs/plugin-react

### Community 18 - "Package Bug Tracker"
Cohesion: 0.67
Nodes (3): bugs, email, url

### Community 20 - "Semantic Release Config"
Cohesion: 0.67
Nodes (3): release, branches, plugins

### Community 21 - ".oxlintrc.json"
Cohesion: 0.13
Nodes (14): categories, correctness, suspicious, env, builtin, ignorePatterns, overrides, plugins (+6 more)

### Community 22 - "provider/index.test.ts"
Cohesion: 0.09
Nodes (20): convex-test@^0.0.41, vitest@^4.0.18, convex-test, vitest, yjs, components, api, components (+12 more)

### Community 23 - "interface"
Cohesion: 0.20
Nodes (9): interface, brand_color, default_prompt, display_name, icon_large, icon_small, short_description, policy (+1 more)

### Community 24 - "documents.ts"
Cohesion: 0.16
Nodes (14): deleteDoc, getDocMeta, getDocSettings, getDocSettingsInternal, serverAppendText, setServerReadOnly, yconvex, action (+6 more)

### Community 25 - "Advanced Component Patterns"
Cohesion: 0.33
Nodes (5): Advanced Component Patterns, Class-based client wrappers, Deriving validators from schema, Function Handles for callbacks, Static configuration with a globals table

### Community 26 - "devDependencies"
Cohesion: 0.13
Nodes (15): devDependencies, chokidar-cli@^3.0.0, convex@^1.32.0, oxfmt@^0.79.0, oxlint@^1.94.0, oxlint-tsgolint@^7.0.2008, path-exists-cli@^2.0.0, @types/node@^24.12.0 (+7 more)

### Community 27 - "Hybrid Convex Components"
Cohesion: 0.33
Nodes (5): Checklist, Default Advice, Hybrid Convex Components, Risks, What This Means

### Community 28 - "Local Convex Components"
Cohesion: 0.33
Nodes (5): Checklist, Default Layout, Local Convex Components, When to Choose This, Workflow Notes

### Community 29 - "Convex"
Cohesion: 0.33
Nodes (5): Bundled skills, Convex, How to route, Rules, Why reach for Convex

### Community 30 - "y-convex Agent Instructions"
Cohesion: 0.50
Nodes (3): Non-Negotiables, Rules, y-convex Agent Instructions

### Community 33 - "Generate Convex tests"
Cohesion: 0.50
Nodes (3): Generate Convex tests, Rules, Workflow

### Community 35 - ".oxfmtrc.json"
Cohesion: 0.50
Nodes (3): ignorePatterns, $schema, sortImports

### Community 36 - "repository"
Cohesion: 0.67
Nodes (3): repository, type, url

### Community 40 - "provider/index.ts"
Cohesion: 0.09
Nodes (34): 5. Connect from React, Constructor, Options (`UseYConvexProviderOptions`), Architecture at a Glance, Documentation Map, Package Entry Points, y-convex Documentation, y-protocols (+26 more)

### Community 41 - "yconvex.ts"
Cohesion: 0.20
Nodes (10): EXAMPLE_COMPACTION_THRESHOLD, api, components, internal, init, pull, pullAwareness, push (+2 more)

### Community 44 - "exposeApi"
Cohesion: 0.33
Nodes (6): Development Guidelines, Project Meta, assertAwarenessWrite(), assertRead(), assertWrite(), exposeApi()

### Community 46 - "convex"
Cohesion: 0.25
Nodes (5): DataModel, Doc, Id, TableNames, convex

### Community 47 - "ConvexProvider"
Cohesion: 0.08
Nodes (23): 1. Handshake (`init` action), 2. Incremental Live Sync (`pull` query), 3. Outbound Updates (`push` mutation), 4. Single-Flight Compaction (`compactDocument` internalAction), 5. Awareness & Lazy TTL Cleanup (`src/component/awareness.ts`), Sync Protocol, `ConvexProviderOptions`, Events (`ObservableV2`) (+15 more)

### Community 48 - "client/index.ts"
Cohesion: 0.17
Nodes (11): Critical Rules, AnyActionCtx, AnyAuthCtx, AnyMutationCtx, AnyQueryCtx, encodingValidator, RunActionCtx, RunMutationCtx (+3 more)

### Community 49 - "`new YConvex(component, options?)`"
Cohesion: 0.29
Nodes (6): Backend API Reference (`y-convex`), `exposeApi(component, options?)`, `ExposeApiOptions`, `new YConvex(component, options?)`, Returned Endpoints, ExposeApiOptions

### Community 50 - "App.tsx"
Cohesion: 0.18
Nodes (10): App(), EditorWorkspace(), EditorWorkspaceProps, PRESET_DOCS, EventLogPanel(), EventLogPanelProps, convex, CursorRange (+2 more)

### Community 51 - "Recipes & Integrations"
Cohesion: 0.22
Nodes (9): CodeMirror 6 (`y-codemirror.next`), Disabling Awareness, Editor Bindings (Tiptap / ProseMirror / CodeMirror / Monaco / BlockNote), Local-Only Undo/Redo (`Y.UndoManager`), Offline Persistence with `y-indexeddb`, Read-Only Viewers, Recipes & Integrations, Server-Side Document Reads & Writes (`YConvex`) (+1 more)

### Community 52 - "server.d.ts"
Cohesion: 0.29
Nodes (5): ActionCtx, DatabaseReader, DatabaseWriter, MutationCtx, QueryCtx

### Community 53 - "Methods"
Cohesion: 0.33
Nodes (6): `applyUpdate(ctx, docId, update: Uint8Array)`, `deleteDoc(ctx, docId)`, `getDoc(ctx, docId): Promise<Y.Doc>`, `getDocMeta(ctx, docId)`, `getDocState(ctx, docId, options?: { format?: "v1" | "v2" })`, Methods

### Community 55 - "react"
Cohesion: 0.33
Nodes (6): react@^19.2.4, peerDependencies, convex@^1.31.7, react@^18.3.1 || ^19.0.0, yjs@^13.5.0, react

### Community 57 - "docs/README.md"
Cohesion: 0.08
Nodes (18): Architecture & Sync Engine, Component Schema, Default Constants, 1. Install Dependencies, 2. Register the Convex Component, 3. Expose the Sync API, 4. Connect from Vanilla JS / Editor Bindings, 6. Running the Example App (+10 more)

### Community 60 - "dependencies"
Cohesion: 0.50
Nodes (4): dependencies, lib0@^0.2.121, y-protocols@^1.0.7, lib0

## Knowledge Gaps
- **9 isolated node(s):** `config:best-practices`, `Root DOM Element (#root)`, `y-convex/convex.config`, `Y.Doc`, `Package Rename (@nucleus48/y-convex to y-convex)` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 365 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **19 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `convex` connect `convex` to `lib.ts`, `Package Metadata`, `provider/index.test.ts`, `documents.ts`, `devDependencies`, `provider/index.ts`, `yconvex.ts`, `client/index.ts`, `App.tsx`, `server.d.ts`, `ref_y_convex`, `react`?**
  _High betweenness centrality (0.165) - this node is a cross-community bridge._
- **Are the 14 inferred relationships involving `ConvexProvider` (e.g. with `Project Meta` and `2. Incremental Live Sync (`pull` query)`) actually correct?**
  _`ConvexProvider` has 14 INFERRED edges - model-reasoned connections that need verification._
- **What connects `config:best-practices`, `Root DOM Element (#root)`, `y-convex/convex.config` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Root TypeScript Config` be split into smaller, more focused modules?**
  _Cohesion score 0.058823529411764705 - nodes in this community are weakly interconnected._
- **Why does `ConvexProvider` connect `ConvexProvider` to `provider/index.test.ts`, `provider/index.ts`, `exposeApi`, `Recipes & Integrations`, `docs/README.md`?**
  _High betweenness centrality (0.120) - this node is a cross-community bridge._
- **Should `lib.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06753246753246753 - nodes in this community are weakly interconnected._
- **Why does `yjs` connect `provider/index.test.ts` to `lib.ts`, `Package Metadata`, `documents.ts`, `devDependencies`, `provider/index.ts`, `client/index.ts`, `App.tsx`, `react`?**
  _High betweenness centrality (0.083) - this node is a cross-community bridge._