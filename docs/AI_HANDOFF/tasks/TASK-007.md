# TASK-007 — block-dangerous: bounded async realpath under hook deadline (C79-09)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-009
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`canonicalPath` calls `realpathSync.native`/`lstatSync` inside the "deadline-bounded" fail-closed scan — a stalled mount pins the event loop so the chain-runner's `Promise.race` deadline timer can never fire and the gate FREEZES instead of refusing. Convert canonicalization to async libuv calls raced against the deadline; stall → lexical fallback keeps the verdict fail-closed.

## Target Files

- `.claude/hooks/block-dangerous.mjs` + `template_project/.claude/hooks/block-dangerous.mjs` — BOTH twins, identical edits: `canonicalPath` (:136-165) → async; `realpathSync.native`/`lstatSync` → `fsp.realpath`/`fsp.lstat` each raced via `Promise.race` against remaining `deadlineMs` (ctx-provided; module budget default when absent); timeout/error → existing lexical/empty fallback (`''` = fail-closed downstream). `evaluate`/`runHook` (:188+) await it — thread `ctx.deadlineMs`/`ctx.signal` (runModuleStep already passes both).

## Progress

- 2026-09-25T15:54:16.605Z · milestone: async deadline-raced canonicalization GREEN · last-green: vitest tests/hooks/blockDangerousModule.test.js + blockDangerous.test.js — 147/147 pass · files: template_project/.claude/hooks/block-dangerous.mjs, tests/hooks/blockDangerousModule.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | rm -rf inside projectRoot on live fs | same verdict as today (allow/ask per rules) | normal tmp projectRoot |
| 2 | regression | realpath never resolves (stalled mount sim) | evaluate returns within deadline; verdict = fail-closed (unsafe/generic/dangerous per input), NOT a hang | mock/stub fsp.realpath pending-forever or injected deadlineMs≈50 |
| 3 | edge (ENOENT) | target path does not exist | lexical fallback path canonicalized correctly (existing while-loop semantics preserved, async) | nonexistent nested path |
| 4 | edge (deadline exhausted before canonicalize) | evaluate called with ~0 remaining ms | returns TIMEOUT_REFUSAL-equivalent/fail-closed promptly | deadlineMs: 1, slow fs stub |

## Test Files

- `tests/hooks/blockDangerousModule.test.js` — all cases (file exists).
- `tests/hooks/blockDangerous.test.js` — rerun for verdict parity (file exists).

## Verification Commands

```bash
yarn vitest run tests/hooks/blockDangerousModule.test.js tests/hooks/blockDangerous.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] No sync `realpathSync`/`lstatSync` remains inside the verdict scan.
- [ ] Stalled fs → verdict emitted before deadline (fail-closed), never a freeze.
- [ ] Mirror twins byte-identical after edit.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `ctx.deadlineMs`/`ctx.signal` already passed by `hook-chain-runner.mjs` `runModuleStep` (:166-192); `TIMEOUT_REFUSAL`/`emitDecision` unchanged.
- Produces: `runHook(ctx)`/`evaluate` return shape unchanged; `canonicalPath` becomes `async (p, env, deadlineMs) => string` (empty string on unresolvable — same as today).

---

## Discussion

(chưa có comment)

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec007-2
SUMMARY: canonicalPath converted to async libuv probes (fsp.realpath/fsp.lstat) each raced via Promise.race against the remaining ctx deadline; a stalled fs degrades to the lexical ancestor walk / "" (fail-closed) instead of pinning the event loop so the gate can never freeze. evaluate is now async, takes deadlineMs+signal (signal checked -> TIMEOUT_REFUSAL), and shares one deadlineAt budget across all canonicalPath calls; runHook threads ctx.deadlineMs/ctx.signal, main() awaits evaluate with HOOK_DEADLINE_MS.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases implemented in describe deadline-bounded canonicalization (TASK-007): happy live-fs allow; stalled realpath -> bounded fail-closed, not a freeze; ENOENT lexical-fallback parity incl. .sh byte-parity; deadlineMs=1 + all probes stalled -> prompt fail-closed.
FILES_CHANGED:
  - template_project/.claude/hooks/block-dangerous.mjs: realpathSync.native/lstatSync -> timedFs(fsp.realpath/fsp.lstat) raced on remaining deadline; canonicalPath/evaluate async; signal+deadline threading; isDirectRun realpathSync kept (CLI detection, outside verdict scan)
  - .claude/hooks/block-dangerous.mjs: byte-mirrored (gitignored installed twin — verified diff-identical)
  - tests/hooks/blockDangerousModule.test.js: fsStallGate vi.mock on node:fs/promises + 4 new tests; runModule deadlineMs param
TESTS_ADDED:
  - tests/hooks/blockDangerousModule.test.js: safe cleanup target on a live fs keeps its allow verdict; stalled realpath (dead mount) -> fail-closed verdict before the deadline, never a freeze; nonexistent target keeps the lexical ancestor-walk fallback (realpath -m parity); exhausted deadline with every fs probe stalled -> prompt fail-closed, no pass, no hang
VERIFICATION:
  red: ../../node_modules/.bin/vitest run tests/hooks/blockDangerousModule.test.js — 2 failed | 115 passed (pre-implementation: stall tests failed expected +0 not to be +0 — sync realpathSync ignored the fsp stall and allowed the safe-target command with code 0)
  green: ../../node_modules/.bin/vitest run tests/hooks/blockDangerousModule.test.js tests/hooks/blockDangerous.test.js — 147 passed (0 failed); stalled-realpath test resolved in ~501ms vs 500ms deadline (raced, no freeze)
  output_excerpt: |
    blockDangerousModule.test.js (117 tests) 5975ms — all pass incl. stalled-realpath 502ms
    blockDangerous.test.js (30 tests) 8825ms — all pass
    Test Files  2 passed (2); Tests 147 passed (147)
ISSUES: yarn vitest unusable in worktree (no local node_modules) — used sanctioned ../../node_modules/.bin/vitest; verdict-parity corpus unchanged, .sh thin wrapper untouched.
HANDOFF_TO_REVIEWER: yes — STATUS DONE with fresh PASS output; INDEX.md status left for orchestrator per worktree constraints.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/hooks/blockDangerousModule.test.js tests/hooks/blockDangerous.test.js
  result: 147 pass / 0 fail (2 files; stalled-realpath case resolved ~502ms vs 500ms deadline)
TEST_PLAN_COVERAGE: all-followed — 4/4 cases implemented (happy live-fs allow; stalled realpath fail-closed; ENOENT lexical-fallback incl. .sh byte-parity; deadlineMs=1 all-probes-stalled prompt fail-closed)
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
NOTES: Twins verified byte-identical via cmp (.claude twin is gitignored, diff on template only). No realpathSync/lstatSync remains in the verdict scan — only in isDirectRun CLI detection (outside scan, spec-permitted). fsp probes raced via timedFs against shared deadlineAt; stall degrades to lexical walk then '' => BLOCKED fail-closed. Executor==reviewer on single-model host per PLAN.md human-approved override.

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
