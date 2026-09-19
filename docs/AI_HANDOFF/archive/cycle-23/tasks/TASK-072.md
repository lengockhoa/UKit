# TASK-072 — Lane-B audit: runtime/index/omp/storage + async-export census + growth bounds

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-005/FR-006/FR-007, §6 lane B, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit all installed runtime `.mjs` modules, index helpers, omp bridge/adapters, and `.ukit/storage/**` growth bounds for hang/idle/silent-block/unbounded-growth defects — INCLUDING the async-export census inside runtime/index/omp (every internal caller of the 18 converted `compact-threshold.mjs` exports + other C21/C22-converted modules verified awaiting), the `buildCompactThresholds` double capacity read, tee-sweep convergence (2,727 live files vs `TEE_MAX_FILES=500`), the `maybeSweepTeeCache` swallow, crash-streak file I/O, hook-chain-runner post-C22-25 consumers, and the never-audited storage dirs (stop-coordinator, task-watchdog, hook-latency, hook-payloads, exec-ledger, memory). Produces `docs/AI_HANDOFF/audit/lane-b-runtime.md`. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-b-runtime.md` — the ONLY file this task writes.
- Throwaway repro/scratch scripts go under `/tmp` ONLY — never a repo path (no `tests/fixtures/`); `git status` must show only the audit file.
- Audit surface (read-only): `.claude/ukit/runtime/*.mjs` (except `hook-input.*` — lane A; SHARED-READ with lane A for `hook-input.*`), `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/**`, `templates/.omp/**` (except `config.yml` — lane D), `.omp/**` (except `config.yml`), `.ukit/storage/**` (except `config.json` — lane D owns defaults; SHARED-READ with lanes D and E).

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-B seed resolved | confirmed-with-evidence or cleared-with-proof — incl. `buildCompactThresholds` double read (:486-509), tee convergence vs 2,727 files, `maybeSweepTeeCache` swallow `:502`, crash-streak file bounds/reset, hook-chain post-C22-25 consumer literals, new storage dirs' bounds | seed list in SPEC §1 |
| 2 | edge (async-census) | every internal caller of converted async exports classified | each call site inside `runtime/*.mjs`, `index/*.mjs`, `.omp/**` labeled `awaited` / `un-awaited` (bug) / `awaited-but-swallowed-to-fallback` (bug); census table in the lane file | 18 compact-threshold exports + any other converted module found |
| 3 | edge (growth) | every `.ukit/storage/**` dir has a documented enforced bound | per dir: bound owner + mechanism + convergence property (deterministic? probabilistic drain time? write-dependent?); a bound that never triggers on the live census is a bug | storage census |
| 4 | edge (proof) | no unproven confirmation; no `.bak`-sourced evidence | every `confirmed` row carries repro output OR file:line + mechanism from a SHIPPED file; greps exclude `**/.ukit/backups/**`, `**/*.bak` | register rows |
| 5 | regression (scope) | C22 fix surface not re-flagged without new evidence | B-03..B-06 overflow fixes, C22-14/18 vision receipts, C22-16 lock-spin, C22-15 runCli deadline — lane A does NOT own systematic re-check (lane E); flag only regressions tripped over | archive/cycle-22/BUGS-2.6.4.md |

## Test Files

- `docs/AI_HANDOFF/audit/lane-b-runtime.md` — rows follow SPEC §7 entry shape minus fix fields.

## Verification Commands

```bash
git status --porcelain                                   # only the audit file appears
node --check .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs   # parse-check (no mutation)
find .ukit/storage -type f | sed 's|/[^/]*$||' | sort | uniq -c | sort -rn | head -20   # storage census
grep -rn "buildCompact\|readCompact\|writeCompact\|syncCompact\|resolveCompact\|isHardCapExceeded\|readContextCapacity" .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs .omp/ --include='*.mjs' --include='*.js'   # async-caller census
```

## Acceptance Criteria

- [ ] Every lane-B seed in SPEC §1 has a verdict with evidence; the async-caller census table covers every converted export × every internal call site.
- [ ] Every `.ukit/storage/**` directory has a bound verdict (enforced / missing / non-converging) with mechanism + convergence property.
- [ ] New findings beyond seeds recorded with the same evidence bar.
- [ ] No shipped source modified (`git status` shows only the audit file); no `.bak` evidence.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, §7 row shape, archive/cycle-22/BUGS-2.6.4.md (fixed-mechanism list).
- Produces: `docs/AI_HANDOFF/audit/lane-b-runtime.md` — consumed by TASK-076 merge.

---

## Discussion

(chưa có comment)

---

## Executor Report
- EXECUTOR_TOOL: claude-code · EXECUTOR_MODEL: swe-2-medium · EXECUTOR_SUBAGENT: feature-implementer
- Status: PASS
- Note: `docs/AI_HANDOFF/audit/lane-b-runtime.md` — 7 confirmed (B1 high: stall-breaker streak erased by dedupe write; B2 double capacity read; B3 sweep swallows ×3; B4 silent deadline/crash exits; B5 archive.json unbounded; B6 permission-audit.log unbounded; B7 unguarded main() on import). Async census: zero un-awaited shipped callers of the 18 exports. Commit: milestone lane-b audit complete.
