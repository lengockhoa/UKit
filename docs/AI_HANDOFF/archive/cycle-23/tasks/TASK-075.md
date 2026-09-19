# TASK-075 — Lane-E audit (RESIDUAL): 25 C22 fixes re-verified + 6 suspects re-tried + async/sync census + lockout matrix

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-011, §6 lane E, §7 Source lineage, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Re-verify all 25 `BUG-C22-*` fixes still hold on the 2.6.4 tree (`holds`/`regressed`/`incomplete` per row, with evidence, in BOTH template + installed copies + regression-test presence); re-try the 6 C22 suspects (LA-05, LA-06, LA-07, LA-08, LD-05, LD-06) under the unchanged proof bar; run the full async-export/sync-caller census across EVERY boundary (18 `compact-threshold.mjs` exports + 13 `src/core/compact/threshold.js` + any other module converted in C21/C22 — hooks `.sh` node blocks, runtime `.mjs`, omp bridge, `src/**`, `scripts/**`); and enumerate the gate-lockout matrix (every blocking gate × its own source files × escape valve presence/announcement). Produces `docs/AI_HANDOFF/audit/lane-e-residual.md`. Audit-only — lane E has no wave-3 fix task; confirmed NEW defects reassign to lanes A–D at TASK-076.

## Target Files

- `docs/AI_HANDOFF/audit/lane-e-residual.md` — the ONLY file this task writes.
- Throwaway repro/scratch scripts go under `/tmp` ONLY — never a repo path (no `tests/fixtures/`); `git status` must show only the audit file.
- Audit surface (read-only, SHARED-READ with all lanes): `archive/cycle-22/BUGS-2.6.4.md` (the 25 rows + 6 suspects), ALL shipped source across lanes A–D, `tests/**` (regression-test presence check — do not modify).

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | all 25 C22 rows verdicted | each row: `holds` (mechanism still fixed + regression test in suite passing) or `regressed`/`incomplete` (new evidence → feeds register as `C22-regression` row) | archive/cycle-22/BUGS-2.6.4.md |
| 2 | edge (suspects) | 6 C22 suspects re-tried | each: `confirmed` (NEW evidence meeting proof bar → register feed) or `still-suspect` (recorded with attempt evidence) or `cleared` | LA-05..08, LD-05..06 |
| 3 | edge (async-census) | every caller of every converted async export classified | census table: call site → `awaited` / `un-awaited` / `awaited-but-swallowed`; covers `.sh` node blocks + `.mjs` + omp + `src/` + `scripts/`; un-awaited = register feed | 18+13 converted exports |
| 4 | edge (lockout) | gate × own-source × escape-valve matrix complete | each blocking gate row: does editing its own source while it blocks have an announced escape valve (env kill-switch / `ukit install` repair / reset hook)? missing valve = register feed | blocking-gate list |
| 5 | regression (proof) | no unproven confirmation; verdicts evidence-backed | every `regressed`/`confirmed` row carries repro output OR file:line + mechanism from a SHIPPED file; greps exclude `**/.ukit/backups/**`, `**/*.bak`; `holds` rows cite the verifying evidence | register feeds |

## Test Files

- `docs/AI_HANDOFF/audit/lane-e-residual.md` — verdict table + census + matrix + suspect re-trials; register-feed rows follow SPEC §7 shape minus fix fields.

## Verification Commands

```bash
git status --porcelain                     # only the audit file appears
yarn test tests/liveness tests/hooks tests/handoff tests/consistency   # C22 regression tests still pass (run subset; full suite is TASK-081's)
grep -c "Status: verified" docs/AI_HANDOFF/archive/cycle-22/BUGS-2.6.4.md   # expect 25 rows to re-verify
grep -rn "buildCompact\|readCompact\|writeCompact\|syncCompact\|resolveCompact\|isHardCapExceeded\|readContextCapacity\|buildThresholdCompactPlan\|writeThresholdCompactPlan\|resetCompactPressure\|registerPromptPressure\|registerOutputPressure\|registerThresholdCompactPlan\|updateCompactPressure\|detectLatestCompactBoundary" .claude/hooks/*.sh .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs .omp/ src/ scripts/ --include='*.sh' --include='*.mjs' --include='*.js' | grep -v "\.bak\|export \|import {\|tests/"   # async-caller census
```

## Acceptance Criteria

- [ ] All 25 C22 rows have `holds`/`regressed`/`incomplete` verdicts with evidence (both copies checked + regression-test presence).
- [ ] All 6 C22 suspects have re-trial outcomes with evidence.
- [ ] Async-caller census table covers every converted export × every shipped call site — zero unexplained gaps.
- [ ] Gate-lockout matrix covers every blocking gate × its own source files.
- [ ] No shipped source modified (`git status` shows only the audit file); no `.bak` evidence.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `archive/cycle-22/BUGS-2.6.4.md` (25 rows + suspect table), SPEC §1 seeds, §7 row shape, all shipped source.
- Produces: `docs/AI_HANDOFF/audit/lane-e-residual.md` — per-C22-row verdicts + register-feed rows (Source: `C22-regression <id>` / `C22-suspect <id>` / `new`) consumed by TASK-076 merge. Lane E produces NO fix code — confirmed rows reassign to lanes A–D.

---

## Discussion

### Executor Report — TASK-075
- EXECUTOR_TOOL: claude-code · EXECUTOR_MODEL: swe-2-medium · EXECUTOR_SUBAGENT: feature-implementer
- Status: PASS
- Note: 25/25 C22 rows `holds` (installed + template parity + all named regression tests present/passing). Suspects: LA-05→confirmed (A06), LA-08→confirmed (A01), LA-06/LA-07/LD-05/LD-06 cleared/verified. Async census double-checked incl. live execution — zero un-awaited callers confirmed. Lockout matrix complete; compound completion-gate lockout (LB-01) flagged. New confirmed: BUG-C23-E1 (route-audit fail-open merge drops entries; failing test repro). One test failed in subset: stateConcurrencySweep (= E-01 evidence, not a C22 regression).

---
