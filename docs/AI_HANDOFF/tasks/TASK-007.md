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
