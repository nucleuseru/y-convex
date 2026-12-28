# Graph Report - y-convex  (2026-12-28)

## Corpus Check
- 59 files · ~12,673 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 5)

## Summary
- 460 nodes · 530 edges · 45 communities (32 shown, 13 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 9 edges (avg confidence: 0.93)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `980ce78f`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Example Convex Backend
- Root TypeScript Config
- Component API & Client
- Example React App
- GitHub Publish Workflow
- Docs, Changelog & Architecture
- Convex TypeScript Config
- Package Build & Dev Scripts
- Example TypeScript Config
- Package Export Map
- chokidar-cli@^3.0.0
- Package Metadata
- steps
- Convex Create Component
- Renovate Configuration
- peerDependenciesMeta
- Convex Project Config
- Vite Build Configuration
- Package Bug Tracker
- Vitest Test Config
- Semantic Release Config
- .oxlintrc.json
- lib.test.ts
- interface
- Packaged Convex Components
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
- @edge-runtime/vm@^5.0.0
- oxfmt@^0.79.0
- oxlint-tsgolint@^7.0.2008
- react-dom
- @types/react@^19.2.14
- typescript@^5.9.3

## God Nodes (most connected - your core abstractions)
1. `scripts` - 23 edges
2. `convex` - 21 edges
3. `compilerOptions` - 21 edges
4. `compilerOptions` - 13 edges
5. `compilerOptions` - 13 edges
6. `y-convex` - 10 edges
7. `exports` - 8 edges
8. `interface` - 7 edges
9. `App()` - 7 edges
10. `yjs` - 7 edges

## Surprising Connections (you probably didn't know these)
- `Project Meta` --references--> `exposeApi()`  [INFERRED]
  .agents/rules/meta.md → src/client/index.ts
- `Package Exports` --references--> `ComponentApi`  [INFERRED]
  .agents/skills/convex-create-component/references/packaged-components.md → src/component/_generated/component.ts
- `Critical Rules` --references--> `ComponentApi`  [INFERRED]
  .agents/skills/convex-create-component/SKILL.md → src/component/_generated/component.ts
- `Project Meta` --references--> `useYConvexSync()`  [INFERRED]
  .agents/rules/meta.md → src/react/index.ts
- `Example App` --semantically_similar_to--> `Example Project`  [INFERRED] [semantically similar]
  example/README.md → README.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Y-Convex Sync Loop API Operations** — readme_init, readme_push, readme_pull, readme_useyconvexsync, readme_exposeapi [EXTRACTED 1.00]

## Communities (45 total, 13 thin omitted)

### Community 0 - "Example Convex Backend"
Cohesion: 0.05
Nodes (28): app, api, components, internal, DataModel, Doc, Id, TableNames (+20 more)

### Community 1 - "Root TypeScript Config"
Cohesion: 0.06
Nodes (31): exclude, extends, include, compilerOptions, allowJs, allowSyntheticDefaultImports, checkJs, composite (+23 more)

### Community 2 - "Component API & Client"
Cohesion: 0.10
Nodes (27): Package Exports, Critical Rules, exposeApi(), components, fullApi, internal, ComponentApi, action (+19 more)

### Community 3 - "Example React App"
Cohesion: 0.16
Nodes (9): App(), DocStatus(), SharedArray(), SharedCounter(), SharedMap(), SharedText(), convex, react@^19.2.4 (+1 more)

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
Cohesion: 0.10
Nodes (21): @convex-dev/component-source, default, @convex-dev/component-source, default, types, types, exports, ./convex.config (+13 more)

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

### Community 22 - "lib.test.ts"
Cohesion: 0.12
Nodes (14): Development Guidelines, Project Meta, yjs@^13.6.29, peerDependencies, convex@^1.31.7, react@^18.3.1 || ^19.0.0, yjs@*, convex-test (+6 more)

### Community 23 - "interface"
Cohesion: 0.20
Nodes (9): interface, brand_color, default_prompt, display_name, icon_large, icon_small, short_description, policy (+1 more)

### Community 24 - "Packaged Convex Components"
Cohesion: 0.29
Nodes (6): Build Flow, Checklist, Default Approach, Packaged Convex Components, Testing, When to Choose This

### Community 25 - "Advanced Component Patterns"
Cohesion: 0.33
Nodes (5): Advanced Component Patterns, Class-based client wrappers, Deriving validators from schema, Function Handles for callbacks, Static configuration with a globals table

### Community 26 - "devDependencies"
Cohesion: 0.15
Nodes (13): devDependencies, convex@^1.32.0, convex-test@^0.0.41, npm-run-all2@^8.0.4, oxlint@^1.94.0, path-exists-cli@^2.0.0, @types/node@^24.12.0, @types/react-dom@^19.2.3 (+5 more)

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

## Knowledge Gaps
- **9 isolated node(s):** `config:best-practices`, `Root DOM Element (#root)`, `y-convex/convex.config`, `Y.Doc`, `Package Rename (@nucleus48/y-convex to y-convex)` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 282 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **13 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `convex` connect `Example Convex Backend` to `Component API & Client`, `Example React App`, `Package Metadata`, `lib.test.ts`, `devDependencies`?**
  _High betweenness centrality (0.148) - this node is a cross-community bridge._
- **What connects `config:best-practices`, `Root DOM Element (#root)`, `y-convex/convex.config` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Example Convex Backend` be split into smaller, more focused modules?**
  _Cohesion score 0.054878048780487805 - nodes in this community are weakly interconnected._
- **Why does `scripts` connect `Package Build & Dev Scripts` to `Package Metadata`?**
  _High betweenness centrality (0.048) - this node is a cross-community bridge._
- **Should `Root TypeScript Config` be split into smaller, more focused modules?**
  _Cohesion score 0.058823529411764705 - nodes in this community are weakly interconnected._
- **Should `Component API & Client` be split into smaller, more focused modules?**
  _Cohesion score 0.1028225806451613 - nodes in this community are weakly interconnected._
- **Should `GitHub Publish Workflow` be split into smaller, more focused modules?**
  _Cohesion score 0.07692307692307693 - nodes in this community are weakly interconnected._