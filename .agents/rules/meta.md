---
trigger: always_on
---

# Project Meta

This project is a packaged Convex component (`y-convex`) with an example app. All contributions and operations should adhere to these patterns and conventions:

- **Package Manager**: pnpm
- **Runtime Environment**: Node.js (`>=24`, `.node-version`)
- **Project Layout**:
  - `src/component/` — Convex component (`convex.config.ts`, `schema.ts`, `lib.ts`, `awareness.ts`, `utils.ts`, `_generated/`)
  - `src/shared.ts` — Shared Yjs byte/content helpers used across component, client, and provider
  - `src/client/` — App-facing backend helpers (`exposeApi`, `YConvex`, package root export `.`)
  - `src/provider/` — Framework-agnostic `ConvexProvider` (`ObservableV2`, export `./provider`)
  - `src/react/` — React hooks (`useYConvexProvider`, `useYConvexAwareness`, export `./react`)
  - `src/test.ts` — `convex-test` registration helper (export `./test`)
  - `example/` — Vite + React + Convex example app exercising the packaged component
- **Tooling**: `oxfmt`, `oxlint` (`--type-aware` via `oxlint-tsgolint`), TypeScript (`tsc`), Vitest + `convex-test`, `fallow`, `graphify`

## Development Guidelines

1. **Package Management**: Always use `pnpm` (and `pnpm dlx` instead of `npx`). Avoid `npm`, `npx`, and `yarn`.
2. **Task Execution**: Use root scripts (`pnpm verify`, `pnpm build`, `pnpm build:codegen`, `pnpm lint`, `pnpm format`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm fallow:audit`).
3. **Tooling**: Use root-configured tools (`.oxfmtrc.json`, `.oxlintrc.json`, `.fallowrc.json`, `tsconfig.json`). Do not add ESLint/Prettier configs or weaken root configs to silence errors.
4. **Component Boundaries**: Keep auth, env vars, and HTTP routes in consumer apps; component functions import from `./_generated/server` and declare explicit `args` and `returns` validators.
5. **Generated Files**: Do not hand-edit `src/component/_generated/**`, `example/convex/_generated/**`, or `dist/**`. Regenerate component types with `pnpm build:codegen`.
6. **Verify Before Finishing**: Run `pnpm build && pnpm verify` after code or config changes.
