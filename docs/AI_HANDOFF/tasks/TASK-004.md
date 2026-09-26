# TASK-004 — Crash capture: bounded `crashes/` dir + signal handlers

- Status: `ready`
- Size: `S`
- Wave: `1`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR04, §7, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

`emit/crash.js` registers process handlers (uncaughtException,
unhandledRejection, SIGINT, SIGTERM) that write a bounded
`crashes/crash-<boot>-<seq>.json` crash record — best-effort, never throws,
FIFO cap 10. `readCrashReports(root)` returns parsed crashes + coverage for
projection/health surfaces.

## Target Files

- `src/core/observability/emit/crash.js` — NEW: `registerCrashCapture({root,writerId,bootId,now?}) → {ok:true,dispose}|{ok:false,reason}`; `readCrashReports(root) → {ok:true,crashes:[],coverage:{files,parsed,corrupt,expired}}|{ok:false,reason}`; dir creation, FIFO prune, atomic temp-rename write.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | injected uncaught error → one valid crash JSON in crashes/ | file parses; `semantic_name:'telemetry.crashed'`, codes/digest payload, no raw paths/args | `capture._onError(new Error('x'))` direct call |
| 2 | edge-boundary | 12 crash writes | only 10 newest files kept, FIFO | 12 sequential captures |
| 3 | edge-permission | unwritable root | `{ok:false,reason:'io_*'}`; handler installed but silent; process never crashes from capture | chmod-0 tmp root |
| 4 | unit | readCrashReports on 2 valid + 1 corrupt file | crashes=2, coverage.corrupt=1 | forged dir |
| 5 | edge-empty | missing crashes/ dir | `{ok:true,crashes:[],coverage zero}` | absent dir |
| 6 | unit | dispose() removes handlers | process.listenerCount restored | register→dispose |

## Test Files

- `tests/core/observability/crash.test.js` — NEW.

## Verification Commands

```bash
npx vitest run tests/core/observability/crash.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; suite green.
- [ ] Handler never swallows the original signal semantics (re-emit/exit path preserved or documented delegate).
- [ ] Crash payload passes sanitizeObserved-shaped allowlist (codes/digest only — no stack strings with paths).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `SEMANTIC_REGISTRY['telemetry.crashed']` (TASK-001 adds the name; this task hard-codes the literal string — no import dependency), `ioReason` from `segments/internal.js`.
- Produces: `registerCrashCapture`, `readCrashReports` — consumed by TASK-005 lifecycle (registers at start) and TASK-011/016 (projection + doctor surfacing).

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Payload must NOT contain raw stack strings (paths leak) — store `error_kind`, hashed digest of normalized frames, exit_code. If `telemetry.crashed` isn't in the registry yet (TASK-001 lands later), the literal still validates once TASK-001 lands; keep emission through the same allowlist shape to be safe either way.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
