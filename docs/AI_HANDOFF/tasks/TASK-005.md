# TASK-005 — Wire module steps into settings + bridge (both hosts)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-002, §FR-008, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Single owner of all contested wiring: swap `sensitive-data-guard.sh`, `block-dangerous.sh`,
`record-execution.sh` → `.mjs` in every settings.json chain arg and omp bridge list —
same positions, same `:N`, same order — plus fail-closed/advisory registry updates.

## Target Files

- `templates/.claude/settings.json` — arg swaps in 4 groups (PreToolUse Read|Grep|Glob,
  Bash; PostToolUse all 3 groups; UserPromptSubmit)
- `.claude/settings.json` — same swaps; DO NOT touch its extra env vars
- `templates/.omp/hooks/pre/ukit-bridge.js` — HOOK_EVENT_MAP swaps +
  FAIL_CLOSED_SCRIPTS += `.mjs` names + ADVISORY_SCRIPTS += `record-execution.mjs`
- `.omp/hooks/pre/ukit-bridge.js` — byte-identical mirror
- `tests/hooks/chainWiringModuleSteps.test.js` — NEW parity test
- `tests/hooks/chainTimeoutSuffixes.test.js` — REQUIRED: extend `SCRIPT_ARG_RE` to
  match `.mjs[:N]` args (sole writer; must land in the same commit as the arg swap so
  the W3 wave boundary stays green — TASK-006 consumes it read-only)
- (do NOT touch `tests/hooks/hookChainBudget.test.js` — TASK-006 sole owner;
  do NOT touch `hook-chain-runner.mjs` — TASK-001 sole owner)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | every swapped arg keeps position + `:N` (guard.mjs:8, block.mjs:8, record.mjs:8) | settings diff = basename-only | rendered template + installed settings |
| 2 | regression | `--emit-verdict` end-to-end: secret payload through real PreToolUse Bash chain → deny verdict identical to pre-swap | byte-parity verdict | real settings chain, sk- fixture |
| 3 | edge | `.mjs` step killed mid-chain before remaining fail-closed `.mjs` → exit 2 + stderr names skipped gate | fail-closed posture intact | injected slow step |
| 4 | unit | bridge lists mirror settings 1:1 for the three hooks | HOOK_EVENT_MAP parity | static analysis |
| 5 | regression | `ompHookBridge.test.js` + full chain suites stay green | no regression | — |
| 6 | unit | `SCRIPT_ARG_RE` accepts `.mjs:N` args and still rejects suffix-less args (both `.sh` and `.mjs`) | `chainTimeoutSuffixes.test.js` green post-swap | updated regex fixture |

## Test Files

- `tests/hooks/chainWiringModuleSteps.test.js` (new)
- `tests/hooks/hookChainConsolidation.test.js`, `chainTimeoutSuffixes.test.js`,
  `ompHookBridge.test.js`, `chainSessionEnd.test.js` (existing — green)

## Verification Commands

```bash
yarn test tests/hooks/chainWiringModuleSteps.test.js tests/hooks/hookChainConsolidation.test.js \
  tests/hooks/chainTimeoutSuffixes.test.js tests/hooks/ompHookBridge.test.js \
  tests/hooks/chainSessionEnd.test.js tests/hooks/blockDangerous.test.js \
  tests/hooks/sensitiveDataGuard.test.js
yarn test   # full suite — wave boundary
```

## Acceptance Criteria

- [ ] All Test Cases PASS (RED first — `.mjs` args currently absent).
- [ ] `chainTimeoutSuffixes.test.js` `SCRIPT_ARG_RE` extended to `.mjs[:N]` in this task
  (sole writer — required, not optional; TASK-006 reuses it read-only).
- [ ] Runner `FAIL_CLOSED_SCRIPTS` already covers `.mjs` names (TASK-001) — verify.
- [ ] `.claude/` + `.omp/` mirrors byte-identical to templates.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001, TASK-002, TASK-003, TASK-004 (all must be `done`)

## Interfaces

- Consumes: `record-execution.mjs`, `sensitive-data-guard.mjs`, `block-dangerous.mjs`
  (TASK-002/003/004); runner module-step support (TASK-001).
- Produces: final settings.json + bridge shape consumed by TASK-006's guard test
  (group step lists, `:N` values, outer timeouts — unchanged except basenames).

## Executor Report

- EXECUTOR_TOOL: claude-code (Bash/Edit/Write tools)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- Status: PASS

### RED_OUTPUT (pre-swap, chainWiringModuleSteps.test.js)

```
 FAIL  settings.json .mjs arg swaps (template + installed)
   installed PreToolUse/Read|Grep|Glob: expected [ [ 'sensitive-data-guard.sh', 8 ] ]
     to deeply equal [ [ 'sensitive-data-guard.mjs', 8 ] ]
 FAIL  registries cover the .mjs names
   FAIL_CLOSED missing sensitive-data-guard.mjs: expected false to be true
 FAIL  bridge HOOK_EVENT_MAP mirrors settings 1:1
   expected [ 'sensitive-data-guard.sh' ] to deeply equal settings .mjs list
 Test Files  1 failed | 1 passed (2)   Tests  3 failed | 11 passed (14)
```

### Verification Output

```
yarn test tests/hooks/chainWiringModuleSteps.test.js tests/hooks/hookChainConsolidation.test.js \
  tests/hooks/chainTimeoutSuffixes.test.js tests/hooks/ompHookBridge.test.js \
  tests/hooks/chainSessionEnd.test.js tests/hooks/blockDangerous.test.js \
  tests/hooks/sensitiveDataGuard.test.js
 → Test Files 7 passed (7) | Tests 215 passed (215)

yarn test (full suite)
 → Test Files 7 failed | 202 passed (209) | Tests 11 failed | 3141 passed (3152)
   10 of 11 failures are PRE-EXISTING on main (verified via `git stash` rerun):
   configDocsSync (Release Policy mirror absent on main), contextDocsParity,
   docContracts, docRegistry, instructionRender ×3, liveStateDocs ×2
   (WORKLOG_ARCHIVE.md missing on main). 1 failure was caused by this task —
   installPipeline BUG-C21-16 expected `block-dangerous.sh` in the Bash chain —
   fixed in the same commit (indexOf('block-dangerous.mjs')); now green (140/140).
```

### Note

- `.claude/settings.json` + `.omp/hooks/pre/ukit-bridge.js` mirrors updated on
  disk (byte-identical to templates; verified by test + `diff -q`) — they are
  gitignored, so the commit carries only tracked files (per worktree rule).
- Runner `FAIL_CLOSED_SCRIPTS` already covers both `.mjs` gate names (TASK-001)
  — verified, no runner edits.
- Bridge semantic checks updated alongside the spec'd registry adds:
  `TIMEOUT_STAYS_CLOSED` += `block-dangerous.mjs`; payload-stays-closed check
  covers `block-dangerous.mjs` — required for identical verdicts post-swap.
- `chainWiringModuleSteps.test.js` parity case: pre-swap `.sh` chain vs
  post-swap `.mjs` chain on a sk- secret payload → identical exit 2, stdout,
  stderr bytes via real `--emit-verdict` runner.
- Commit: fe90aac8 on handoff/task-005 (worktree only; never pushed).

## Reviewer Verdicts
- opus-r1: APPROVED-WITH-MINOR — all swaps correct, suffixes preserved, never-fail-open holds; findings: (5) bridge comments still say 'only block-dangerous.sh stays closed' — cosmetic; (6) test title 'killed block-dangerous.sh' stubs .mjs — stale name.
- REVIEWER_MODEL: claude-opus-4-6 (unic-smart)
