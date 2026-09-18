# TASK-061 — Lane-B audit: runtime modules + index helpers + storage growth + R1 surface

- Status: `in_progress`
- Size: `L`
- Owner: `claude-code`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-005/FR-006, §6 lane B, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit installed runtime `.mjs` modules, index helpers, omp bridge files, and all `.ukit/storage/**` growth surfaces for remaining hang/idle/silent-block/unbounded-growth defects — INCLUDING the R1 residual surface (`compact-threshold.mjs:465` sync capacity read inside the hardcap deadline; `execution-ledger.mjs:1685` module-bottom `realpathSync`) and the tee-sweep convergence question (3,383 live files vs `TEE_MAX_FILES=500`). Produces `docs/AI_HANDOFF/audit/lane-b-runtime.md`. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-b-runtime.md` — the ONLY file this task writes.
- Audit surface (read-only): `.claude/ukit/runtime/*.mjs` (20 files — incl. `compact-threshold.mjs` SHARED-READ with lane D for caller enumeration; `hook-input.*` primarily lane A's, shared-read), `.claude/ukit/index/*.mjs` (20 files), `templates/.claude/ukit/**`, `templates/.omp/**`, `.omp/hooks/**`, `.ukit/storage/**` behavior (tee/, backups/ date-dirs, exec-ledger/, hook-latency/, hook-payloads/, vision/, task-watchdog/, stop-coordinator/, memory/sessions/, `*.json` history files), `.claude/ukit/.ukit/backups/` (growth only — the DIRECTORY is a verified convention, never flagged).

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-B seed resolved | each seed is `confirmed` or `cleared` with evidence: R1 presence re-verified (file:line live), tee sweep convergence (probability × removals/pass vs 3,383 backlog → expected drain), `.ukit/storage/backups/` cross-day prune gap (945 live files), `.claude/ukit/.ukit/backups/` 239 `.bak` files no pruner, vision SUS-04/05/06, module-bottom sync side effects via `await import`, `.mjs` awaits without deadline | seed list in SPEC §1 |
| 2 | edge (convergence) | bound actually reached | for every shipped bound (tee, ledgers, latency, payloads, vision): mechanism name, trigger condition, per-pass work cap, and whether the bound holds when writes STOP (idle session) | bound code paths + live dir counts |
| 3 | edge (proof) | no unproven confirmation; no `.bak`-sourced evidence | every `confirmed` row carries repro output OR file:line + mechanism from a SHIPPED file; greps exclude `**/.ukit/backups/**`, `**/*.bak` | register rows |
| 4 | regression (scope) | C21 bounds respected | C21-07/08/09/10/11 bounds verified present in installed mirror — not re-fixed; only NEW gaps (convergence, uncovered dirs) reported | archive/cycle-21 register + live files |

## Test Files

- `docs/AI_HANDOFF/audit/lane-b-runtime.md` — rows follow SPEC §7 entry shape minus fix fields.

## Verification Commands

```bash
git status --porcelain                          # only the audit file appears
node --check .claude/ukit/runtime/*.mjs         # parse-check while auditing (no mutation)
find .ukit/storage -type f | awk -F/ '{print $4}' | sort | uniq -c   # live growth census
find .claude/ukit/.ukit/backups -type f | wc -l                      # .bak census
```

## Acceptance Criteria

- [ ] All 20 runtime `.mjs` + 20 index `.mjs` enumerated; every `spawnSync`/`execFileSync`/`readFileSync`-family call site classified (timeout present or missing; inside/outside a deadline window).
- [ ] Every lane-B seed in SPEC §1 has a verdict with evidence (R1 presence, tee convergence math, both backups dirs, vision items, token-utils busy-spin).
- [ ] Caller enumeration for `buildCompactThresholds`/`resolveCompactCapacity` started (consumed by R1 fix in TASK-066).
- [ ] No shipped source modified; no `.bak`/backups-dir evidence in any row.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, archive/cycle-21/BUGS-2.6.2.md (SUS-04/05/06 + C21-07..11 fixed-bound list).
- Produces: `docs/AI_HANDOFF/audit/lane-b-runtime.md` — consumed by TASK-064 merge; `buildCompactThresholds` caller list consumed by TASK-066.

---

## Discussion

(chưa có comment)

---
