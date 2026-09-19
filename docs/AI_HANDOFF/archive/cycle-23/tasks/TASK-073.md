# TASK-073 — Lane-C audit: CLI + source core + scripts + src-side async callers

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-005/FR-006, §6 lane C, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit `bin/ukit`, `src/**`, and `scripts/**` for hang/idle/silent-block defects — INCLUDING src-side callers of the converted async exports (`src/core/compact/threshold.js` 13 async functions + `src/core/status.js` + `src/core/memory/retrieval.js` + any importer of the runtime `.mjs` files), spawn/exec timeout coverage, install-pipeline partial-apply recovery (interrupted `ukit install` leaving mixed template generations), the `.claude/ukit/.ukit/backups/` pruner behavior on next install, watch modes / long-running index processes, and uninstall/doctor/repairBrokenHooks paths. Produces `docs/AI_HANDOFF/audit/lane-c-cli.md`. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-c-cli.md` — the ONLY file this task writes.
- Throwaway repro/scratch scripts go under `/tmp` ONLY — never a repo path (no `tests/fixtures/`); `git status` must show only the audit file.
- Audit surface (read-only): `bin/ukit`, `src/cli/**`, `src/core/**`, `src/index/**`, `src/diagnostics/**`, `src/bug/**`, `scripts/**` (SHARED-READ with lane E on all of these).

## Progress

- 2026-09-18 executor: audit complete — `docs/AI_HANDOFF/audit/lane-c-cli.md`. Async-caller census: 0 un-awaited (status.js:146, retrieval.js:384 awaited; mirror internal calls awaited). Spawn census: 0 unbounded (update.js timeouts+kill, buildIndex runGit budget, verify-release/parallel-agents watchdogs hold). Confirmed: C23-C1 double capacity read in runtime compact-threshold.mjs:491-492→478; C23-C2 no overall runCli deadline (low). Cleared: install partial-apply converges, backups pruner engages bounded, doctor/uninstall/repairBrokenHooks clean, no watch long-runners, C22-17/19/20/21 hold.

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: swe-2-medium
- EXECUTOR_SUBAGENT: feature-implementer
- Status: PASS
- Note: 2 confirmed (C23-C1 medium → lane B file; C23-C2 low → lane C), rest cleared/holds; commit 837dee3.

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-C seed resolved | confirmed-with-evidence or cleared-with-proof — incl. partial-install recovery, `.ukit/backups` pruner engagement on next install, bin/ukit entry budgets, doctor/uninstall/repairBrokenHooks spawn budgets, watch/index long-runners | seed list in SPEC §1 |
| 2 | edge (async-census) | every src-side caller of converted async exports classified | each call site in `src/**` of `compact-threshold.mjs`/`src/core/compact/threshold.js` async exports labeled `awaited` / `un-awaited` (bug) / `swallowed` (bug) | caller census |
| 3 | edge (spawn-budget) | every `spawn`/`spawnSync`/`exec`/`execSync`/`execFile*` in shipped src/scripts bounded | each call site labeled `timeout+kill` / `documented outer deadline` / `unbounded` (bug) | grep census |
| 4 | edge (proof) | no unproven confirmation; no `.bak`-sourced evidence | every `confirmed` row carries repro output OR file:line + mechanism from a SHIPPED file; greps exclude `**/.ukit/backups/**`, `**/*.bak` | register rows |
| 5 | regression (scope) | C22 fix surface not re-flagged without new evidence | C22-17 fileOps lock-spin, C22-19 backup pruner, C22-20/21 spawn timeouts — flag only regressions tripped over | archive/cycle-22/BUGS-2.6.4.md |

## Test Files

- `docs/AI_HANDOFF/audit/lane-c-cli.md` — rows follow SPEC §7 entry shape minus fix fields.

## Verification Commands

```bash
git status --porcelain                    # only the audit file appears
node --check bin/ukit src/**/*.js scripts/**/*.mjs 2>/dev/null | head   # parse-check
grep -rn "spawnSync\|execSync\|execFileSync\|spawn(\|exec(" src/ scripts/ bin/ --include='*.js' --include='*.mjs' | grep -v "\.bak"   # spawn census
grep -rn "buildCompact\|readCompact\|resolveCompact\|isHardCapExceeded\|readContextCapacity" src/ --include='*.js'   # async-caller census
```

## Acceptance Criteria

- [ ] Every lane-C seed in SPEC §1 has a verdict with evidence; src-side async-caller census complete; spawn census complete.
- [ ] Install-pipeline partial-apply recovery verdict recorded (converges on reinstall OR confirmed bug).
- [ ] New findings beyond seeds recorded with the same evidence bar.
- [ ] No shipped source modified (`git status` shows only the audit file); no `.bak` evidence.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, §7 row shape, archive/cycle-22/BUGS-2.6.4.md.
- Produces: `docs/AI_HANDOFF/audit/lane-c-cli.md` — consumed by TASK-076 merge.

---

## Discussion

(chưa có comment)

---
