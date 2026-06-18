# TASK-003 — Emit modelTier from route-task.mjs based on selected contract

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3

## Goal

Make `route-task.mjs` emit the model tier of the chosen execution mode. Add a `modelTier` field to
each contract object returned by `buildExecutionContract()` (matching the config tiers), then print a
`modelTier:` line in `printRouteState()`.

## Target Files

- `.claude/ukit/index/route-task.mjs` — two edits:
  1. In `buildExecutionContract()` (the inline contracts map, ~line 1656): add `modelTier` to each of the 7 contract objects — `tiny-fix: 'lite'`; `local-fix`/`local-build`/`shared-edit: 'code'`; `find-cause`/`map-impact`/`review-release: 'smart'`. (Tiers MUST match TASK-001 config assignment.)
  2. In `printRouteState()` (~line 421): after the `summary:` line, print `modelTier: <tier>` when `state.routeSummary?.executionContract?.modelTier` is set. `executionContract` is already carried on `routeSummary` (built at ~line 1335, returned at ~line 1376), so no plumbing change is needed — only read it and print.

Note: this task edits ONLY `route-task.mjs`. It shares no file with TASK-001/TASK-002, so it runs in Wave 1 in parallel with TASK-001.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | integration | route-emits-modelTier | Stdout of `route-task.mjs "fix one-line label typo in src/app.js" --type trivial` matches `/modelTier:\s*(lite\|code\|smart)/` | spawn node child |
| 2 | integration | route-tier-tiny-fix-is-lite | A clear tiny-fix prompt (`"change DEBUG to false in src/config.js"`) emits `modelTier: lite` or `code` (bounded, never smart) | spawn node child |
| 3 | integration | route-tier-debug-is-smart | A clear deep-debug prompt (`"root cause the flaky timeout across the runtime adapters"`) emits `modelTier: smart` | spawn node child |
| 4 | edge | route-no-crash-non-code-lane | `route-task.mjs "summarize the changelog"` exits 0; if no contract selected, the `modelTier:` line may be absent but the process must not throw | spawn node child |

## Test Files

- `tests/handoff/cycle3/route-tier.test.mjs` — NEW file, tests 1-4. Uses `node:child_process` `execFileSync('node', ['.claude/ukit/index/route-task.mjs', ...])` from repo root, inspects stdout/exit code, asserts with `node:assert/strict`, prints `route-tier OK`.

## Verification Commands

```bash
node tests/handoff/cycle3/route-tier.test.mjs
node .claude/ukit/index/route-task.mjs "root cause the flaky timeout across the runtime adapters"
node .claude/ukit/index/route-task.mjs "fix one-line label typo in src/app.js" --type trivial
```

## Acceptance Criteria

- [ ] `buildExecutionContract()` returns a `modelTier` on all 7 contracts matching TASK-001 assignment.
- [ ] `printRouteState()` prints a `modelTier:` line when a contract is selected.
- [ ] Tiny/bounded prompt → tier `lite` or `code` (never `smart`); deep-debug prompt → tier `smart`.
- [ ] Non-code-lane prompt exits 0 without throwing.
- [ ] `route-tier.test.mjs` exits 0 (prints `route-tier OK`).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

### 2026-06-18 · planner · Claude (opus)
`executionContract` is already on `routeSummary` (`buildRouteSummary` sets it at ~line 1335, returned
~line 1376), so emitting the tier is read-only plumbing in `printRouteState` plus a `modelTier` field
on the inline contracts. Tier values MUST stay in sync with TASK-001's config; reviewer should diff
both. Independent of config edits (different file), so Wave 1 parallel with TASK-001 — but logically
the tier *names* are the same vocabulary, so if TASK-001 changes tier names this task must match.

---

(chưa có comment)
