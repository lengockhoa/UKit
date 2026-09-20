# TASK-226 — Failure-pattern mining over exec-ledger receipts (SI-103)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §7 (wave 1)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 (FR-003), §8 (ledger schema), §9 (non-goals: no auto-promotion)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the audit gap "no failure-pattern mining": new
`src/diagnostics/failurePatterns.js` scans `exec-ledger/*.json` ledgers,
extracts verification-failure events, groups them into normalized command
signatures, and persists the top patterns to
`.ukit/storage/cache/failure-patterns.json` — an advisory artifact consumed
by `ukit metrics` (TASK-225, lazy import). No memory writes, no promotion —
phase-3 lanes only.

## Target Files

- `src/diagnostics/failurePatterns.js` — NEW: `mineFailurePatterns(projectRoot, {limitLedgers=500, minCount=2})`
- `tests/core/failurePatterns.test.js` — NEW

## Implementation notes

- Same ledger-dir discipline as SPEC §4 (glob `*.json`, exclude
  `gate-crash-counter.json`, `*.journal*`, `*.quarantine*`, bound by mtime).
- Failure event: receipt with `success === false` carrying a `command`
  (verification-ish kinds) — OR ledger-level `verificationFailed === true`
  with `receipts[].command` present.
- Signature: first two whitespace tokens of the command, lowercased;
  collapse path-like/number tokens to `<arg>` (deterministic normalize).
- Group → `{signature, count, sessions: distinct sessionIds, commands:
  ≤3 examples, files: ≤3}`; keep `count >= minCount`, sort desc, cap 10.
- Persist via atomic write (tmp file + rename) to
  `.ukit/storage/cache/failure-patterns.json`; write failure non-fatal —
  return the computed object regardless.
- Return shape per SPEC §5: `{generatedAt, ledgersScanned,
  ledgersWithFailures, patterns[]}`; absent dir → zeroed result, no throw.

## Progress

- 2026-09-20 · milestone: planned · last-green: n/a · files: (none yet) · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | two ledgers failing `yarn test foo` → one pattern | `patterns[0].signature` = `yarn test`, count=2, sessions=2 | fixture ledgers with failed verify receipts |
| 2 | unit | signature normalization | `vitest run a/1.js` and `vitest run b/2.js` merge into one signature | commands differing only in args |
| 3 | edge | empty/missing ledger dir | `{ledgersScanned:0, patterns:[]}`, no throw | empty tmp root |
| 4 | edge | `minCount` filter | count-1 signature excluded | one-off failure + repeated failure |
| 5 | edge | single-session repeated failure | still reported (sessions=1) | one ledger, multiple failures |
| 6 | edge | artifact write failure (dir read-only) | function still returns computed object | mock/stub write path failure |

## Test Files

- `tests/core/failurePatterns.test.js` — tmp fixture ledgers (pattern: `tests/core/diagnostics.test.js`)

## Verification Commands

```bash
yarn test tests/core/failurePatterns.test.js
yarn test tests/core/diagnostics.test.js
yarn test:release-core   # narrowed-selection floor (module has no dedicated tests-map entry)
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `failure-patterns.json` written atomically; write failure non-fatal.
- [ ] Advisory only — zero writes to memory store / MEMORY.md / routing inputs.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — same wave as TASK-225; consumed BY metrics via lazy import, so
  this task need not exist first.

## Interfaces

- Consumes: `exec-ledger/*.json` schema (SPEC §8: `receipts[].command`,
  `success`, `kind`, `sessionId`, `verificationFailed`).
- Produces: `mineFailurePatterns(projectRoot, {limitLedgers?, minCount?})` →
  `{generatedAt, ledgersScanned, ledgersWithFailures, patterns: [{signature,
  count, sessions, commands[], files[]}]}` — the signature TASK-225's metrics
  command lazy-imports (SPEC §6).

---

## Discussion

(chưa có comment)

---

<!--
Executor Report: append below this divider. Header must include
EXECUTOR_TOOL / EXECUTOR_MODEL / EXECUTOR_SUBAGENT / RED_OUTPUT (FR-013).
-->
