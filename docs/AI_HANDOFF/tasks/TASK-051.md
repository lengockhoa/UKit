# TASK-051 — Lane-C audit: CLI + source core + diagnostics

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-005, §6 lane C
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the CLI entry, all `src/` core modules, index build/query sources, and the hang classifier for hang/idle/silent-block defects — especially subprocess calls without timeouts, unbounded interactive loops, and network probes. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-c-cli.md` — the ONLY file this task writes.
- Audit surface (read-only): `bin/ukit`, `src/cli/**` (index.js, adapters.js, commands/**), `src/core/**` (update.js, runInstallPipeline.js, applyPlan.js, diffPlan.js, uninstall.js, gatewayProbe.js, migrateLegacy.js, repairBrokenHooks.js, runtimePaths.js, detectProjectContext via `src/context/**`, packageManager.js, status.js, report.js, fileOps.js, gatewayResilienceEnv.js, taskProgressGuard.js, executionContracts.js, ensureGitignore.js, metadata.js, paths.js, projectImportant.js, runtimeConfig.js, sensitiveValueScanner.js, skillProfile.js, taskBudgetValidator.js), `src/index/**`, `src/diagnostics/classifyHang.js`, `src/bug/**`, `src/skill/**`, `src/manifest/**`, `src/render/**`, `src/stack/**`.

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-C seed resolved | update.js spawnSync timeouts, promptYesNo EOF behavior, gatewayProbe caller budgets each `confirmed` or `cleared` with proof | seed list in SPEC §1 |
| 2 | edge (enumeration) | every child-process call site classified | spawnSync/execSync/execFileSync/spawn each bounded with tree-kill or recorded `confirmed` | grep-verified call-site list |
| 3 | edge (interactive) | every readline/prompt path terminates | non-TTY + EOF + repeated-invalid-input each verified terminating | code trace or bounded repro |
| 4 | regression (scope) | no unrelated scope creep | perf refactors that aren't freeze/idle/silent-block class recorded as `out-of-scope`, not `confirmed` | SPEC §3 |

## Test Files

- `docs/AI_HANDOFF/audit/lane-c-cli.md` — SPEC §7 row shape minus fix fields.

## Verification Commands

```bash
git status --porcelain    # only the audit file appears
node --check <file.js>    # syntax sanity while auditing (no mutation)
```

## Acceptance Criteria

- [ ] All lane-C modules enumerated; every child-process site bounded-or-confirmed.
- [ ] Interactive paths verified terminating under non-TTY/EOF.
- [ ] Every lane-C seed has a verdict; new findings recorded with same evidence bar.
- [ ] No shipped source modified.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map.
- Produces: `docs/AI_HANDOFF/audit/lane-c-cli.md` — consumed by TASK-053 merge.

---

## Discussion

(chưa có comment)
