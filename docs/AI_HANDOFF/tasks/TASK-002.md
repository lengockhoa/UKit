# TASK-002 — OMP-3/F-2: omp receipt dedupe + UKIT_HARNESS + extractExitCode

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §S2
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

omp journals every tool result twice (PostToolUse chain `record-execution.mjs`
with default `harness:'claude-code'` + direct `recordExecutionReceipt({harness:'omp'})`),
so one failed test mints streak 2 and verification evidence never satisfies.
Set `UKIT_HARNESS=omp`, keep exactly one recording path, and harden
`extractExitCode` for omp `details` shapes.

## Target Files
- `templates/.omp/hooks/pre/ukit-bridge.js` — env for `pi.exec` children (~:55-56),
  direct receipt call (~:769-780)
- `templates/.claude/ukit/runtime/execution-ledger.mjs` — `extractExitCode`
  (:406-424) omp `details` shapes (reviewer correction: function lives here,
  not in the bridge)
## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | one tool result → exactly one ledger receipt with harness 'omp' | receipt count 1, harness correct | simulated PostToolUse event |
| 2 | edge | extractExitCode reads omp `details` shapes (nonzero exit) | returns the real exit code | omp-shaped details payload |
| 3 | regression | single failed test → verification streak 1 not 2; evidence satisfies | RED before fix, GREEN after | failing-test receipt |

## Test Files

- `tests/hooks/ompHookBridge.test.js` — extend existing file

## Verification Commands

```bash
yarn test tests/hooks/ompHookBridge.test.js
node --check templates/.omp/hooks/pre/ukit-bridge.js
yarn test tests/hooks/
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `recordExecutionReceipt({harness, exitCode, ...})` from execution-ledger.mjs (unchanged signature)
- Produces: `UKIT_HARNESS=omp` env var consumed by `record-execution.mjs` (:37 default)

---

## Discussion

(chưa có comment)

---
