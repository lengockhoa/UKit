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

---

## Executor Report

- EXECUTOR_TOOL: Claude Code
- EXECUTOR_MODEL: claude-opus-4-5 (unic main-session)
- EXECUTOR_SUBAGENT: feature-implementer
- Status: PASS

### RED_OUTPUT (key evidence excerpts)

```
# BUG-LC-01 — src/core/update.js: all three spawnSync calls lack `timeout`
line 26:  spawnSync('npm', ['root','-g'], { encoding:'utf8' })            ← no timeout
line 53:  spawnSync(execPath, [binPath,'install'], { stdio:'inherit' })   ← no timeout
line 67:  spawnSync('npm', ['install','-g',pkg], { stdio:'inherit' })     ← no timeout

# BUG-LC-02 — readline/promises question() never settles on EOF (node v22.22.1 repro)
PassThrough + input.end()        → "HANG: question never resolved after EOF" (3s probe)
write('garbage\n'); end()        → q1 resolves "garbage"; q2 throws
  Error [ERR_USE_AFTER_CLOSE]: readline was closed
    at [kQuestion] (node:internal/readline/interface:400:13)
```

### Verification Output (full)

```
$ git status --porcelain
?? docs/AI_HANDOFF/audit/lane-c-cli.md
?? docs/AI_HANDOFF/tasks/TASK-051.md   (this appendix)

$ node --check bin/ukit src/cli/index.js src/cli/commands/install.js \
    src/cli/commands/update.js src/core/update.js src/core/gatewayProbe.js \
    src/core/fileOps.js src/index/buildIndex.js src/diagnostics/classifyHang.js
OK bin/ukit
OK src/cli/index.js
OK src/cli/commands/install.js
OK src/cli/commands/update.js
OK src/core/update.js
OK src/core/gatewayProbe.js
OK src/core/fileOps.js
OK src/index/buildIndex.js
OK src/diagnostics/classifyHang.js

$ child-process enumeration (grep, src/ + bin/): 4 sites total
  3 unbounded (update.js) → BUG-LC-01 confirmed
  1 bounded   (buildIndex.js:2040, timeout=Math.ceil(budgetMs) + budget>0 guard)
  readline sites: 1 (install.js promptYesNo) → EOF hang + ERR_USE_AFTER_CLOSE crash confirmed
  gatewayProbe: both probes AbortController-bounded (30s) → cleared
  withFileLock: LOCK_MAX_WAIT_MS=5000 fail-open + stale reclaim → cleared
  provision-worktree.mjs spawnSync ×2 no timeout → suspect, reassigned lane B
```

### Note

2 confirmed bugs (BUG-LC-01 unbounded npm/install spawns; BUG-LC-02 readline EOF hang+crash, live repro). 1 suspect reassigned to lane B (`provision-worktree.mjs`). All other lane-C seeds cleared or verified-clean (C19 budget timeouts intact). No shipped source modified — read-only honoured.
