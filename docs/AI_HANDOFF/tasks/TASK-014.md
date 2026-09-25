# TASK-014 — recorder-overhead.mjs: guard module-top-level corpus load

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-021
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Corpus fixture load+shape runs at module top level (:87-88) with zero guards — any corrupt/missing `tests/fixtures/observability/corpus.json` crashes EVERY invocation with a raw stack. Wrap in try/catch → `recorder-overhead: cannot load <path> — run 'node scripts/bench/data-foundation.mjs --fixture' first` + `process.exit(1)` (pattern: data-foundation.mjs:543-546).

## Target Files

- `scripts/bench/recorder-overhead.mjs` — wrap corpus `JSON.parse(readFileSync)` + `flatMap` at top level in try/catch → diagnostic + exit 1.

## Progress

- 2026-09-25T19:00:46+0700 · milestone: guard-top-level-corpus-load · last-green: vitest recorderOverhead.test.js 4/4 + recorder.test.js 8/8 (12/12) · files: scripts/bench/recorder-overhead.mjs, tests/scripts/recorderOverhead.test.js, docs/AI_HANDOFF/tasks/TASK-014.md · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | committed fixture intact | script runs past load (exit 0 or normal completion) | repo fixture |
| 2 | edge (corrupt JSON) | fixture with merge-conflict markers | exit 1, stderr has `recorder-overhead: cannot load` | spawnSync with fixture patched/copied — see note |
| 3 | edge (non-array traces) | fixture `{"traces":{}}` → flatMap TypeError | same diagnostic exit 1, no TypeError stack | same |
| 4 | regression | corrupt fixture no longer raw-crashes | structured message + exit 1 | fixture from #2 |

Note: fixture path is pinned inside the script (line 33-34). For tests, either spawn with a cwd/env override if the script supports one, or back up + patch the fixture in-place in a tmp test (restore in afterEach). If no override exists, prefer the backup/patch approach in a serial test.

## Test Files

- `tests/scripts/recorderOverhead.test.js` — (new) cases above.

## Verification Commands

```bash
yarn vitest run tests/scripts/recorderOverhead.test.js tests/core/observability/recorder.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs/CHANGELOG cập nhật nếu user-facing.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: script-level behavior only.

---

## Discussion

(chưa có comment)

---
