# Graph Report - y-convex  (2026-12-28)

## Corpus Check
- 77 files · ~35,669 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 5)

## Summary
- 702 nodes · 1007 edges · 57 communities (41 shown, 16 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 14 edges (avg confidence: 0.92)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `9e2bafb1`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- SharedCollectionsPanel.tsx
- Root TypeScript Config
- lib.ts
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
- convex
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
- provider/index.ts
- SharedTextPanel
- @types/react@^19.2.14
- typescript@^5.9.3
- npm-run-all2@^8.0.4
- ConvexProvider
- client/index.ts
- App
- documents.ts
- ServerToolsPanel.tsx
- SubdocsPanel.tsx
- chokidar-cli@^3.0.0
- oxfmt@^0.79.0
- react-dom
- @types/node@^24.12.0

## God Nodes (most connected - your core abstractions)
1. `ConvexProvider` - 40 edges
2. `convex` - 29 edges
3. `scripts` - 23 edges
4. `compilerOptions` - 21 edges
5. `YConvex` - 20 edges
6. `yjs` - 17 edges
7. `compilerOptions` - 13 edges
8. `compilerOptions` - 13 edges
9. `toArrayBuffer()` - 12 edges
10. `react` - 11 edges

## Surprising Connections (you probably didn't know these)
- `Project Meta` --references--> `useYConvexAwareness()`  [INFERRED]
  .agents/rules/meta.md → src/react/index.ts
- `Project Meta` --references--> `YConvex`  [INFERRED]
  .agents/rules/meta.md → src/client/index.ts
- `Package Exports` --references--> `ComponentApi`  [INFERRED]
  .agents/skills/convex-create-component/references/packaged-components.md → src/component/_generated/component.ts
- `Critical Rules` --references--> `ComponentApi`  [INFERRED]
  .agents/skills/convex-create-component/SKILL.md → src/component/_generated/component.ts
- `Project Meta` --references--> `exposeApi()`  [INFERRED]
  .agents/rules/meta.md → src/client/index.ts

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Y-Convex Sync Loop API Operations** — readme_init, readme_push, readme_pull, readme_useyconvexsync, readme_exposeapi [EXTRACTED 1.00]

## Communities (57 total, 16 thin omitted)

### Community 0 - "SharedCollectionsPanel.tsx"
Cohesion: 0.21
Nodes (7): ArrayCard(), MapCard(), readXmlNodes(), SharedCollectionsPanel(), SharedCollectionsPanelProps, XmlFragmentCard(), XmlNodeSummary

### Community 1 - "Root TypeScript Config"
Cohesion: 0.06
Nodes (31): exclude, extends, include, compilerOptions, allowJs, allowSyntheticDefaultImports, checkJs, composite (+23 more)

### Community 2 - "lib.ts"
Cohesion: 0.05
Nodes (68): cleanupClient, pullAwareness, pushAwareness, removeAwareness, components, fullApi, internal, DataModel (+60 more)

### Community 3 - "App.tsx"
Cohesion: 0.29
Nodes (8): COLORS, PRESET_DOCS, EventLogPanelProps, RelativePin, SharedTextPanelProps, CursorRange, ProviderLogEntry, UserPresence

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
Cohesion: 0.29
Nodes (7): react@^19.2.4, peerDependencies, convex@^1.31.7, react@^18.3.1 || ^19.0.0, yjs@*, react, yjs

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

### Community 22 - "convex"
Cohesion: 0.07
Nodes (21): DataModel, Doc, Id, TableNames, ActionCtx, DatabaseReader, DatabaseWriter, MutationCtx (+13 more)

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
Cohesion: 0.15
Nodes (13): devDependencies, convex@^1.32.0, @edge-runtime/vm@^5.0.0, oxlint@^1.94.0, oxlint-tsgolint@^7.0.2008, path-exists-cli@^2.0.0, @types/react-dom@^19.2.3, yjs@^13.6.29 (+5 more)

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
Cohesion: 0.07
Nodes (23): dependencies, lib0@^0.2.121, y-protocols@^1.0.7, lib0, y-protocols, BroadcastMessage, ConnectionStatus, ConvexBrowserLikeClient (+15 more)

### Community 41 - "SharedTextPanel"
Cohesion: 0.29
Nodes (3): applyMinimalTextDiff(), SharedTextPanel(), handleChange()

### Community 47 - "ConvexProvider"
Cohesion: 0.10
Nodes (9): Development Guidelines, Project Meta, ConvexProvider, run(), hasUpdateContent(), subscribeToQuery(), toArrayBuffer(), toError() (+1 more)

### Community 48 - "client/index.ts"
Cohesion: 0.06
Nodes (24): Build Flow, Checklist, Default Approach, Package Exports, Packaged Convex Components, Testing, When to Choose This, Critical Rules (+16 more)

### Community 49 - "App"
Cohesion: 0.40
Nodes (3): App(), EventLogPanel(), convex

### Community 50 - "documents.ts"
Cohesion: 0.06
Nodes (36): base64ToBytes(), bytesToBase64(), cloneDoc, deleteDoc, EXAMPLE_COMPACTION_THRESHOLD, exportState, getDocMeta, getDocSettings (+28 more)

### Community 53 - "ServerToolsPanel.tsx"
Cohesion: 0.33
Nodes (4): api, InspectionResult, ServerToolsPanel(), ServerToolsPanelProps

### Community 54 - "SubdocsPanel.tsx"
Cohesion: 0.20
Nodes (5): app, SubdocEntry, SubdocItem(), SubdocsPanel(), SubdocsPanelProps

## Knowledge Gaps
- **9 isolated node(s):** `config:best-practices`, `Root DOM Element (#root)`, `y-convex/convex.config`, `Y.Doc`, `Package Rename (@nucleus48/y-convex to y-convex)` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 382 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **16 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `convex` connect `convex` to `lib.ts`, `yjs`, `Package Metadata`, `VersionsPanel.tsx`, `devDependencies`, `provider/index.ts`, `client/index.ts`, `App`, `documents.ts`, `ServerToolsPanel.tsx`, `SubdocsPanel.tsx`?**
  _High betweenness centrality (0.186) - this node is a cross-community bridge._
- **What connects `config:best-practices`, `Root DOM Element (#root)`, `y-convex/convex.config` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Root TypeScript Config` be split into smaller, more focused modules?**
  _Cohesion score 0.058823529411764705 - nodes in this community are weakly interconnected._
- **Why does `yjs` connect `yjs` to `SharedCollectionsPanel.tsx`, `lib.ts`, `App.tsx`, `Package Metadata`, `convex`, `VersionsPanel.tsx`, `devDependencies`, `provider/index.ts`, `client/index.ts`, `SubdocsPanel.tsx`?**
  _High betweenness centrality (0.118) - this node is a cross-community bridge._
- **Should `lib.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05473684210526316 - nodes in this community are weakly interconnected._
- **Why does `ConvexProvider` connect `ConvexProvider` to `convex`, `provider/index.ts`?**
  _High betweenness centrality (0.062) - this node is a cross-community bridge._
- **Should `GitHub Publish Workflow` be split into smaller, more focused modules?**
  _Cohesion score 0.07692307692307693 - nodes in this community are weakly interconnected._