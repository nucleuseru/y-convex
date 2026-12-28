# y-convex Agent Instructions

Packaged Convex component (`y-convex`) providing serverless, real-time Yjs document synchronization on Convex, with an example app in `example/`.

## Rules

Read and follow the workspace rules in `.agents/rules/`:

- `.agents/rules/meta.md` — Stack, project layout, tooling, and verification
- `.agents/rules/fallow.md` — Dead-code, coupling, and PR audit workflow
- `.agents/rules/graphify.md` — Knowledge graph queries and updates

## Non-Negotiables

- Use `pnpm` / `pnpm dlx` (not `npm`, `npx`, `yarn`).
- Verify changes with `pnpm verify` (`format:check`, `lint`, `typecheck`, `test`) and `pnpm build`.
- Git hooks live in `.githooks/` (activated via `pnpm install` / `pnpm hooks:install`). Do not bypass with `--no-verify`.
- Do not hand-edit generated files: `src/component/_generated/**`, `example/convex/_generated/**`, `dist/**`.
