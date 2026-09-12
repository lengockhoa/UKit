# TASK-021 — Release record 2.3.19: version bump, CHANGELOG, WORKLOG, STATUS

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (Cycle C14)

## Goal

Record the C14 bug-fix cycle as release 2.3.19 following the repo's established Docs-Sync
convention (same footprint as 2.3.16/2.3.17/2.3.18 release records): bump `package.json`
2.3.18 → 2.3.19, update the version-pin test, add the CHANGELOG entry naming the completion-gate
silent-recovery-stop fix (TASK-020), and refresh WORKLOG + STATUS. This is a release record, not
an enhancement.

## Target Files

- `package.json` + `tests/core/packageVersion.test.js` — version bump 2.3.18 → 2.3.19 and the
  matching pin-test expectation (one version unit; the test fails unless both change together).
- `CHANGELOG.md` — new `## 2.3.19 - 2026-09-12` entry ABOVE the 2.3.18 entry naming the fix.
- `docs/STATUS.md` + `docs/WORKLOG.md` — C14 cycle record: the completion-gate fix shipped,
  verification evidence, next candidates (one docs-record unit).

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format is fixed so
`src/core/taskProgressGuard.js` can audit it:

  - <ISO-8601 local timestamp> · milestone: <name> · last-green: <what passed> · files: <comma-separated paths> · drift: none|<one line why>
-->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | version pin test at 2.3.19 | `tests/core/packageVersion.test.js` expects `2.3.19` and passes; `package.json` `version` is `2.3.19` | edited package.json + test (RED first: pin test fails against 2.3.18) |
| 2 | edge (format) | semver shape preserved | `pkg.version` matches `^\d+\.\d+\.\d+$` and starts with `2.` (existing second test unchanged and green) | edited package.json |
| 3 | edge (order) | CHANGELOG entry ordering | `## 2.3.19 - 2026-09-12` heading appears ABOVE `## 2.3.18 - 2026-09-12` and names the completion-gate fix | grep check |
| 4 | regression (gate) | full release gate green | `yarn release:verify` exit 0 with the 2.3.19 bump (run in the MAIN tree after copy-back) | post-merge state |

## Test Files

- `tests/core/packageVersion.test.js` — update the pinned version expectation (existing file, no
  new test file).

## Verification Commands

```bash
yarn vitest run tests/core/packageVersion.test.js
yarn release:verify
```

Lint/typecheck: N/A — `package.json` defines no lint or typecheck script (verified). The
wave-boundary full `yarn test` (RULES.md regression net) covers the suite.

## Acceptance Criteria

- [ ] `package.json` version is `2.3.19`; `tests/core/packageVersion.test.js` green.
- [ ] CHANGELOG `## 2.3.19 - 2026-09-12` entry sits directly above the 2.3.18 entry and describes
      the fix with file references, bug-focused (what was wrong — the gate released an unfinished
      recovery stop silently so the session idled until the user typed "tiếp"; what changed — the
      reentrant stop is blocked again with the reason, bounded by the continuation cap and the
      verification-loop blocker).
- [ ] `docs/WORKLOG.md` has a C14 cycle record; `docs/STATUS.md` active-work block reflects C14
      shipped (2.3.19) and clears the C14 debug thread.
- [ ] `yarn release:verify` exit 0 (main tree, after copy-back).
- [ ] Artifact size ceilings in `tests/integration/packageArtifact.test.js` NOT raised (the fix
      deletes ~17 lines and adds ~5 comment lines; packed headroom is ample).
- [ ] No other changes — no threshold edits, no template changes, no reformatting of touched files.

## Dependencies

- TASK-020

## Interfaces

- Consumes: TASK-020's fixed completion gate
  (`templates/.claude/ukit/runtime/execution-ledger.mjs` merged to the cycle branch); the
  CHANGELOG text names its behavior.
- Produces: release 2.3.19 (`package.json` `version` = `2.3.19`) — the version consumers
  (`tests/core/packageVersion.test.js`, release tooling, CHANGELOG) key off this value.

---

## Discussion

### 2026-09-12 · planner · bao-opus
Scope guard: this task exists because a fix task (TASK-020) exists in C14 (Docs-Sync convention) —
it records, it does not create. Keep the CHANGELOG entry bug-focused (what was wrong, what file,
one paragraph); no feature language. Do not touch `tests/integration/packageArtifact.test.js`
ceilings — the fix removes more lines than it adds. `yarn release:verify` is the C12-established
closing gate. If TASK-020 is `blocked`/`changes_requested`, this task stays `ready` but MUST NOT
ship a version bump for unfixed code.

---
<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
