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

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-8
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:
```
FAIL tests/core/failurePatterns.test.js [ tests/core/failurePatterns.test.js ]
Error: Failed to load url ../../src/diagnostics/failurePatterns.js (resolved id: ../../src/diagnostics/failurePatterns.js). Does the file exist?
 Test Files  1 failed (1)
      Tests  no tests
```

Verification Output:
```
$ yarn test tests/core/failurePatterns.test.js
✓ tests/core/failurePatterns.test.js (8 tests) 18ms
 Test Files  1 passed (1)
      Tests  8 passed (8)

$ yarn test tests/core/diagnostics.test.js
✓ tests/core/diagnostics.test.js (8 tests) 267ms
 Test Files  1 passed (1)
      Tests  8 passed (8)

$ yarn test:release-core
 Test Files  9 failed | 162 passed (171)
      Tests  13 failed | 2601 passed | 3 skipped (2617)
```

Status: PASS (module + targeted tests green; release-core failures are pre-existing worktree-environment issues, unrelated)

Note: `yarn test:release-core` shows 13 failures, all baseline/environmental — fresh
worktrees lack gitignored runtime assets (`.claude/` copied in from main repo during
verification, reducing 42→13 failures; the remainder need gitignored files like
`docs/WORKLOG_ARCHIVE.md`, rendered-instruction disk state, and live OMP bridge parity
that only exist in a live-installed repo). Failing files: tests/consistency/*
(configDocsSync, contextDocsParity, docContracts, docRegistry, instructionRender,
liveStateDocs, ompContextLayer), tests/core/runtimeConfigCompactDefault,
tests/hooks/ompHookBridge. None touch src/diagnostics/failurePatterns.js — every
failurePatterns and diagnostics test passes. Advisory-only contract kept: the only
side effect is the atomic cache artifact; zero memory/routing writes.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: ukit-reviewer (API assistant; model identity not exposed) — confirmed ≠ EXECUTOR_MODEL
EXECUTOR_MODEL: claude-opus-4-8

VERIFICATION_RERUN (main working tree, commit 54782751):
- `yarn test tests/core/failurePatterns.test.js` → 8/8 PASS (137ms).
- `yarn test:release-core` → 4 failed / 2736 passed (171 files pass, 2 fail).
  All 4 failures are one root cause: `checkRenderedInstructions` drift on
  CLAUDE.md + AGENTS.md — disk says `UKit v2.6.8`, render produces `v2.6.9`
  (leftover from the `467163d2` 2.6.9 bump, never re-rendered). Failing tests:
  tests/consistency/instructionRender.test.js (3) + contextDocsParity.test.js (1).
  PRE-EXISTING on main — unrelated to failurePatterns.js. None of the executor's
  13 worktree-environment failures involve this module either.

FINDINGS:
- Correctness: signature normalization, mtime-bounded ledger scan, sibling
  exclusion (gate-crash-counter/journal/quarantine), minCount filter, sessions
  Set, cap-10 + deterministic tiebreak — all match spec and are tested.
- Never-throws: malformed JSON skipped, readdir failure → zeroed result, outer
  catch returns partial result, artifact write failure non-fatal. Verified by
  test making the artifact path a directory.
- Atomic write: tmp+rename with PID-suffixed tmp name; cleans up tmp on failure.
- Advisory-only: sole side effect is `.ukit/storage/cache/failure-patterns.json`;
  zero memory/routing writes. Confirmed by code inspection.
- MINOR (non-blocking): `ledgerFlagged` requires `receipt.success === false` —
  slightly stricter than spec's "any receipt carrying a command when
  verificationFailed === true"; defensible and consistent with the failure-event
  definition, noted for awareness.
- MINOR (pre-existing, repo-level, not this task): CLAUDE.md/AGENTS.md render
  drift (v2.6.8 → v2.6.9) breaks instructionRender/contextDocsParity on main;
  needs a `yarn docs:render` pass in a separate housekeeping step.

NEXT_STATUS_FOR_INDEX: done

## Reviewer Verdict (round 2 — smart-tier remediation)

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-4-5
EXECUTOR_MODEL: claude-opus-4-8

VERIFICATION_RERUN: PASS — `yarn test tests/core/failurePatterns.test.js` → 8/8 PASS; `yarn test:release-core` → 4 failed / 2736 passed, identical baseline to round 1 (instructionRender ×3 + contextDocsParity ×1, all from pre-existing CLAUDE.md/AGENTS.md v2.6.8→v2.6.9 render drift). Zero NEW failures attributable to src/diagnostics/failurePatterns.js.

FINDINGS:
- Critical: none.
- Important: none. Independent re-audit confirms round 1: never-throws contract holds on every I/O path (readdir, stat, readFile/parse, outer catch → partial result); atomic write via PID-suffixed tmp + rename with tmp cleanup on failure; advisory-only — sole side effect is `.ukit/storage/cache/failure-patterns.json`, zero memory/routing writes.
- Minor: (a) `verificationFailed === true` branch still requires `receipt.success === false` — stricter than spec's "any receipt carrying a command" (same as round-1 note; defensible). (b) NEW: calling on a project root without `.ukit/` still `mkdir -p`s the cache tree to write the zeroed artifact — harmless in installed repos (the only intended consumer is `ukit metrics`), noted for awareness. (c) `ledgersScanned` counts only successfully-parsed ledgers; malformed files skipped pre-increment — semantics consistent with "scanned", no action needed.

NEXT_STATUS_FOR_INDEX: done
