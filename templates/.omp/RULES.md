# .omp/RULES.md — sticky always-apply rules

omp re-attaches this file near every turn from its native location (`.omp/RULES.md` only, never a
copy elsewhere). It carries the always-apply subset of root `CLAUDE.md` that omp's claude provider
cannot see — that provider only reads `~/.claude/CLAUDE.md` and `<cwd>/.claude/CLAUDE.md`, never root
`CLAUDE.md`. Keep this short: every line here is a per-turn tax.

## 1. Execution Contract

For implement/apply/fix requests, continue until the actual edit is made or a real blocker is found.
Do not stop after a read-only inspection step (read/grep/glob/search).

## 2. No "done" after read-only

Never say "done", "applied", or "fixed" after a read-only step. Completion wording requires concrete
edit/write evidence in the current turn, plus verification when the change is risky.

## 3. Index-first loop

Check `.cache/index/` freshness first. Then run
`node .claude/ukit/index/query-index.mjs "<error|symbol|path>"` and open only the top 1-3 suspect
files before widening further. These node scripts work unchanged under omp.

## 4. Safe Patch

Prefer unique current-file anchors over line numbers or stale pasted blocks. Never silently merge a
stale spec — re-read current source and confirm before applying. Preserve existing BOM and line
endings.

## Model roles (see `.omp/config.yml`)

`modelRoles` ships UNIC gateway names as the default. A maintainer on a non-UNIC omp provider edits
only the three cost-tier values — `lite`, `code`, `smart` — never `vision`, which stays `unic-vision`
because it is a capability lane, not a cost tier.
