# TASK-062 — Lane-C audit: CLI + source core + scripts + diagnostics

- Status: `done`
- Size: `M`
- Owner: `claude-code`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-005, §6 lane C, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit `bin/ukit`, all of `src/**`, and `scripts/**` for remaining hang/idle/silent-block defects — every `spawnSync`/`execSync`/`execFileSync` for a timeout, every `readline`/prompt for EOF termination, every loop/retry for an exit bound, and the `.claude/ukit/.ukit/backups/` write path (`src/core/paths.js:11` backupRoot) for unbounded growth. Produces `docs/AI_HANDOFF/audit/lane-c-cli.md`. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-c-cli.md` — the ONLY file this task writes.
- Audit surface (read-only): `bin/ukit`, `src/cli/**`, `src/core/**` (install pipeline incl. backup-write path, update.js — C21-12 fixed, verify-only, uninstall, gatewayProbe, runtimePaths, migrateLegacy, repairBrokenHooks, detectProjectContext/Providers, taskProgressGuard, token/memory/compact modules), `src/index/**` (buildIndex.js git spawn verified `timeout:` present — verify-only), `src/diagnostics/**`, `src/bug/**`, `src/stack/**`, `scripts/**`.

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every spawn/exec/readline/loop call site classified | each has explicit `timeout` (or documented outer deadline that kills the tree) OR is a `confirmed` bug row | grep enumeration of `spawnSync|execSync|execFileSync|spawn|execFile|readline|createInterface|while|retry` across `bin/ukit`, `src/**`, `scripts/**` |
| 2 | edge (boundary) | backup-write growth bound | `.claude/ukit/.ukit/backups/` writer identified (install/update path); prune mechanism present or `confirmed` unbounded-growth row with mechanism | `src/core/paths.js:11` + writer call sites |
| 3 | edge (proof) | no unproven confirmation | every `confirmed` row carries repro output OR file:line + mechanism from a SHIPPED file (exclude `**/*.bak`, `.claude/ukit/.ukit/backups/**` from greps) | register rows |
| 4 | regression (scope) | C21 fixes verified, not re-fixed | update.js timeouts + promptYesNo EOF handling verified present (evidence = file:line), marked `verified-clean`, not counted toward ≥10 | live files vs archive/cycle-21 register |

## Test Files

- `docs/AI_HANDOFF/audit/lane-c-cli.md` — rows follow SPEC §7 entry shape minus fix fields.

## Verification Commands

```bash
git status --porcelain                          # only the audit file appears
node --check bin/ukit                           # parse-check
grep -rn "spawnSync\|execSync\|execFileSync" src/ bin/ukit scripts/ --include='*.js' | grep -v timeout | grep -v '\.bak'
grep -rn "createInterface\|readline" src/ bin/ukit | grep -v '\.bak'
```

## Acceptance Criteria

- [ ] Every subprocess call site in `bin/ukit`/`src/**`/`scripts/**` enumerated with timeout verdict.
- [ ] Every interactive prompt path has an EOF/non-TTY termination verdict.
- [ ] `.claude/ukit/.ukit/backups/` writer identified; bound present-or-confirmed-bug.
- [ ] C21-12/13 verified-clean with evidence; not re-fixed, not counted toward quota.
- [ ] No shipped source modified; no `.bak` evidence in any row.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, archive/cycle-21/BUGS-2.6.2.md (C21-08/12/13 fixed list).
- Produces: `docs/AI_HANDOFF/audit/lane-c-cli.md` — consumed by TASK-064 merge.

---

## Discussion

(chưa có comment)

---
