# Graph Report - y-convex  (2026-12-28)

## Corpus Check
- 78 files · ~43,080 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 5)

## Summary
- 780 nodes · 1173 edges · 62 communities (47 shown, 15 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 25 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `55ea5066`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- SharedCollectionsPanel.tsx
- Root TypeScript Config
- server.ts
- App.tsx
- GitHub Publish Workflow
- Docs, Changelog & Architecture
- Convex TypeScript Config
- Package Build & Dev Scripts
- Example TypeScript Config
- Package Export Map
- yjs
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
- VersionsPanel.tsx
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
- react/index.ts
- SharedTextPanel
- @types/react@^19.2.14
- typescript@^5.9.3
- npm-run-all2@^8.0.4
- ConvexProvider
- client/index.ts
- lib.ts
- documents.ts
- yconvex.ts
- versions.ts
- App.tsx
- SubdocsPanel.tsx
- utils.ts
- toArrayBuffer
- y-protocols
- pull
- @edge-runtime/vm@^5.0.0
- oxlint-tsgolint@^7.0.2008
- path-exists-cli@^2.0.0

## God Nodes (most connected - your core abstractions)
1. `ConvexProvider` - 48 edges
2. `convex` - 30 edges
3. `scripts` - 23 edges
4. `compilerOptions` - 21 edges
5. `YConvex` - 20 edges
6. `yjs` - 18 edges
7. `toArrayBuffer()` - 15 edges
8. `compilerOptions` - 13 edges
9. `compilerOptions` - 13 edges
10. `react` - 12 edges

## Surprising Connections (you probably didn't know these)
- `Critical Rules` --references--> `ComponentApi`  [INFERRED]
  .agents/skills/convex-create-component/SKILL.md → src/component/_generated/component.ts
- `Project Meta` --references--> `YConvex`  [INFERRED]
  .agents/rules/meta.md → src/client/index.ts
- `Package Exports` --references--> `ComponentApi`  [INFERRED]
  .agents/skills/convex-create-component/references/packaged-components.md → src/component/_generated/component.ts
- `Project Meta` --references--> `useYConvexAwareness()`  [INFERRED]
  .agents/rules/meta.md → src/react/index.ts
- `Project Meta` --references--> `exposeApi()`  [INFERRED]
  .agents/rules/meta.md → src/client/index.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Y-Convex Sync Loop API Operations** — readme_init, readme_push, readme_pull, readme_useyconvexsync, readme_exposeapi [EXTRACTED 1.00]

## Communities (62 total, 15 thin omitted)

### Community 0 - "SharedCollectionsPanel.tsx"
Cohesion: 0.21
Nodes (7): ArrayCard(), MapCard(), readXmlNodes(), SharedCollectionsPanel(), SharedCollectionsPanelProps, XmlFragmentCard(), XmlNodeSummary

### Community 1 - "Root TypeScript Config"
Cohesion: 0.06
Nodes (31): exclude, extends, include, compilerOptions, allowJs, allowSyntheticDefaultImports, checkJs, composite (+23 more)

### Community 2 - "server.ts"
Cohesion: 0.12
Nodes (17): cleanupClient, pullAwareness, pushAwareness, removeAwareness, action, ActionCtx, DatabaseReader, DatabaseWriter (+9 more)

### Community 3 - "App.tsx"
Cohesion: 0.39
Nodes (6): EventLogPanelProps, RelativePin, SharedTextPanelProps, CursorRange, ProviderLogEntry, UserPresence

### Community 4 - "GitHub Publish Workflow"
Cohesion: 0.08
Nodes (25): GITHUB_TOKEN, jobs, publish, name, on, push, permissions, contents (+17 more)

### Community 5 - "Docs, Changelog & Architecture"
Cohesion: 0.12
Nodes (23): Package Rename (@nucleus48/y-convex to y-convex), Release 0.1.1, Release 1.0.1 (2026-03-11), /src/main.tsx, Root DOM Element (#root), Convex Codegen, Example App, Convex (+15 more)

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

### Community 10 - "yjs"
Cohesion: 0.25
Nodes (8): react@^19.2.4, yjs@^13.6.29, peerDependencies, convex@^1.31.7, react@^18.3.1 || ^19.0.0, yjs@*, react, yjs

### Community 11 - "Package Metadata"
Cohesion: 0.13
Nodes (14): author, description, engines, node, files, homepage, keywords, license (+6 more)

### Community 12 - "steps"
Cohesion: 0.10
Nodes (20): concurrency, cancel-in-progress, group, jobs, verify, name, on, pull_request (+12 more)

### Community 13 - "Convex Create Component"
Cohesion: 0.12
Nodes (16): Advanced Patterns, Authentication and environment access, Checklist, Choose the Shape, Client-facing API, Component Skeleton, Convex Create Component, Critical Rules (+8 more)

### Community 14 - "Renovate Configuration"
Cohesion: 0.29
Nodes (6): config:best-practices, extends, packageRules, schedule, $schema, timezone

### Community 15 - "peerDependenciesMeta"
Cohesion: 0.67
Nodes (3): peerDependenciesMeta, yjs, optional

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
Cohesion: 0.11
Nodes (13): convex-test@^0.0.41, vitest@^4.0.18, convex-test, vitest, api, components, fullApi, internal (+5 more)

### Community 23 - "interface"
Cohesion: 0.20
Nodes (9): interface, brand_color, default_prompt, display_name, icon_large, icon_small, short_description, policy (+1 more)

### Community 24 - "VersionsPanel.tsx"
Cohesion: 0.25
Nodes (5): buildCompensatingRestoreUpdate(), VersionPreview, VersionsPanel(), handleCrdtRestore(), VersionsPanelProps

### Community 25 - "Advanced Component Patterns"
Cohesion: 0.33
Nodes (5): Advanced Component Patterns, Class-based client wrappers, Deriving validators from schema, Function Handles for callbacks, Static configuration with a globals table

### Community 26 - "devDependencies"
Cohesion: 0.14
Nodes (14): devDependencies, chokidar-cli@^3.0.0, convex@^1.32.0, oxfmt@^0.79.0, oxlint@^1.94.0, react-dom@^19.2.4, @types/node@^24.12.0, @types/react-dom@^19.2.3 (+6 more)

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

### Community 40 - "react/index.ts"
Cohesion: 0.05
Nodes (52): BroadcastMessage, ConnectionStatus, ConvexProviderClient, ConvexProviderEvents, ConvexProviderOptions, ConvexReactLikeClient, ConvexWatch, YConvexAwarenessRow (+44 more)

### Community 41 - "SharedTextPanel"
Cohesion: 0.22
Nodes (3): applyMinimalTextDiff(), SharedTextPanel(), handleChange()

### Community 47 - "ConvexProvider"
Cohesion: 0.08
Nodes (9): Development Guidelines, Project Meta, ConvexProvider, run(), hasUpdateContent(), subscribeToQuery(), toArrayBuffer(), toError() (+1 more)

### Community 48 - "client/index.ts"
Cohesion: 0.06
Nodes (29): Build Flow, Checklist, Default Approach, Package Exports, Packaged Convex Components, Testing, When to Choose This, AnyActionCtx (+21 more)

### Community 49 - "lib.ts"
Cohesion: 0.11
Nodes (22): commitLargeSnapshot, commitSeedSnapshotIfEmpty, commitSnapshot, deleteDoc, deleteTempFile, docMetaPublicValidator, executeScheduledStore, generateUploadUrl (+14 more)

### Community 50 - "documents.ts"
Cohesion: 0.06
Nodes (35): base64ToBytes(), bytesToBase64(), cloneDoc, deleteDoc, exportState, getDocMeta, getDocProjection, getDocSettings (+27 more)

### Community 51 - "yconvex.ts"
Cohesion: 0.12
Nodes (16): EXAMPLE_COMPACTION_THRESHOLD, components, internal, deleteVersion, generateUploadUrl, getVersionState, init, listVersions (+8 more)

### Community 52 - "versions.ts"
Cohesion: 0.14
Nodes (15): DataModel, Doc, Id, TableNames, LoadedDocStateV2, encodingValidator, storeDocumentOptionsValidator, UpdateEncoding (+7 more)

### Community 53 - "App.tsx"
Cohesion: 0.15
Nodes (12): api, App(), PRESET_DOCS, TabId, WorkspaceContent(), WorkspaceContentProps, EventLogPanel(), InspectionResult (+4 more)

### Community 54 - "SubdocsPanel.tsx"
Cohesion: 0.22
Nodes (4): app, SubdocEntry, SubdocItem(), SubdocsPanelProps

### Community 55 - "utils.ts"
Cohesion: 0.15
Nodes (15): init, COMPACTION_LOCK_TTL_MS, DEFAULT_COMPACTION_THRESHOLD, DEFAULT_INLINE_UPDATE_THRESHOLD, DEFAULT_MAX_LARGE_UPDATE_BYTES, DEFAULT_MAX_UPDATE_BYTES, DEFAULT_STORE_DEBOUNCE_MS, DEFAULT_STORE_MAX_WAIT_MS (+7 more)

### Community 56 - "toArrayBuffer"
Cohesion: 0.26
Nodes (12): cloneDoc, commitLargeUpdateBytes(), compactDocument, getDocState, loadDocStateV2(), pushLarge, pushLargeFromChunks, seedLargeIfEmptyFromChunks (+4 more)

### Community 57 - "y-protocols"
Cohesion: 0.40
Nodes (5): dependencies, lib0@^0.2.121, y-protocols@^1.0.7, lib0, y-protocols

### Community 58 - "pull"
Cohesion: 1.00
Nodes (3): pull, getEmptyUpdateV1(), mergeUpdatesV1()

## Knowledge Gaps
- **9 isolated node(s):** `config:best-practices`, `Root DOM Element (#root)`, `y-convex/convex.config`, `Y.Doc`, `Package Rename (@nucleus48/y-convex to y-convex)` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 412 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **15 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `convex` connect `documents.ts` to `server.ts`, `yjs`, `Package Metadata`, `provider/index.test.ts`, `VersionsPanel.tsx`, `devDependencies`, `react/index.ts`, `client/index.ts`, `lib.ts`, `yconvex.ts`, `versions.ts`, `App.tsx`, `SubdocsPanel.tsx`?**
  _High betweenness centrality (0.182) - this node is a cross-community bridge._
- **What connects `config:best-practices`, `Root DOM Element (#root)`, `y-convex/convex.config` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Root TypeScript Config` be split into smaller, more focused modules?**
  _Cohesion score 0.058823529411764705 - nodes in this community are weakly interconnected._
- **Why does `yjs` connect `yjs` to `SharedCollectionsPanel.tsx`, `App.tsx`, `Package Metadata`, `provider/index.test.ts`, `VersionsPanel.tsx`, `react/index.ts`, `client/index.ts`, `lib.ts`, `yconvex.ts`, `versions.ts`, `SubdocsPanel.tsx`, `utils.ts`?**
  _High betweenness centrality (0.143) - this node is a cross-community bridge._
- **Should `server.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.12280701754385964 - nodes in this community are weakly interconnected._
- **Why does `ConvexProvider` connect `ConvexProvider` to `provider/index.test.ts`, `react/index.ts`?**
  _High betweenness centrality (0.072) - this node is a cross-community bridge._
- **Should `GitHub Publish Workflow` be split into smaller, more focused modules?**
  _Cohesion score 0.07692307692307693 - nodes in this community are weakly interconnected._