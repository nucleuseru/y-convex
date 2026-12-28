---
trigger: always_on
description: Use fallow for dead code, duplication, architecture boundaries, complexity hotspots, and changed-code PR audits.
---

## fallow

This project uses `fallow` (configured in `.fallowrc.json`) with a Git pre-commit hook running `fallow audit --staged`.

Rules:
- Prefer the `fallow` MCP server tools (`analyze`, `audit`, `inspect`, `trace`, `guard`, `fix_preview`, `explain`, `security`, `project`) when connected; otherwise run `fallow <cmd> --format json --quiet` (never merge stderr with `2>&1`).
- Before deleting an "unused" export, file, or dependency, trace it (`inspect` / `fallow dead-code --trace <file>:<export>` or `--trace-dependency <name>`).
- Before editing shared modules, check coupling/boundaries with `guard` / `fallow guard <files>`.
- Run `fallow audit --base main` (or `pnpm fallow:audit`) as the end-of-change check; never run `fallow watch`.
- Preview auto-fixes with `fix_preview` / `fallow fix --dry-run` and wait for approval before applying.
- Suppress intentionally kept findings with `// fallow-ignore-next-line <rule-code> -- <reason>` (always include a reason).
- Do not enable telemetry on the user's behalf.
