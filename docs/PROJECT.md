# @ukit/cli — Project Context

## Stack

- Runtime: Node v20.18.1 | OS: darwin | PM: yarn
- Frontend: false | Backend API: false | PostgreSQL: false
- Provider: UNIC — supports OpenAI-compatible and Anthropic-compatible APIs

## Architecture

UKit is a CLI tool that installs and manages `.claude` platform assets (skills, commands, hooks, agents, docs) into target projects. It reads a YAML manifest, resolves template variables, renders templates, and applies file operations (write, skip, append, symlink). The pipeline: load manifest → detect stack + providers → build variables → render templates → diff/apply plan.

## Key Modules

- `src/manifest/`   — load + validate YAML manifest, select items by pack/stack
- `src/core/`       — file ops, path config, install pipeline, diff, metadata
- `src/render/`     — template variable rendering (Mustache-style `{{var}}`)
- `src/stack/`      — detect stack flags from project files (package.json, etc.)
- `src/context/`    — detect providers (UNIC, OpenAI, etc.)
- `src/cli/`        — CLI entry point, commands (install, diff, doctor, uninstall, version)
- `templates/`      — all asset templates installed into target projects
- `manifests/`      — platform manifests (platform.full.yaml)

## Data Flow

`ukit install` → load manifest (manifests/platform.full.yaml) → detectStack + detectProviders → buildVariables → select enabled items → renderTemplate for each → buildPlan (diff current vs target) → applyPlan (write/skip/link files)

## Business Rules & Domain Constraints

- `mergeStrategy: skip` — never overwrite if target already exists (user-owned files)
- `mergeStrategy: overwrite_with_backup` — overwrite but keep `.bak` copy
- `mergeStrategy: append` — append to existing file, never replace
- Items only install if their `packs` matches detected packs AND `enabledByDefault: true`
- `requires` dependencies must be installed before dependents

## Known Dangerous Areas

- `src/core/applyPlan.js` — writes/links files to disk; test carefully before modifying
- `src/core/migrateLegacy.js` — migration logic for older installs; fragile by nature
- Template rendering: missing variables render as empty string silently — check variable lists

## Delivery Profile

- Primary workflow: Claude Code
- Change policy: smallest correct change with clear verification

## Session Start Routine

1. Read `docs/MEMORY.md` — architecture decisions, active constraints, known bugs
2. Read `docs/CODE_MAP.md` if it exists — structural navigation index
3. Scan recent `docs/WORKLOG.md` entries if continuing prior work
4. Verify understanding against source before acting — **docs orient, source is truth**
