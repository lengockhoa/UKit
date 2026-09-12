# TASK-019 — Release record 2.3.18: version bump, CHANGELOG, WORKLOG, STATUS

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2/§3 (Cycle C13)

## Goal

Record the C13 bug-sweep cycle as release 2.3.18 following the repo's established Docs-Sync
convention (same footprint as 2.3.16/2.3.17 release records): bump package.json 2.3.17 → 2.3.18,
update the version-pin test, add the CHANGELOG entry naming the two bug fixes (TASK-017 validator
false `missing-field`/miscount, TASK-018 guard multi-section Progress), and refresh WORKLOG + STATUS.
Run the release gate. This is a release record, not an enhancement.

## Target Files

- `package.json` + `tests/core/packageVersion.test.js` — version bump 2.3.17 → 2.3.18 and the matching pin-test expectation (one version unit; the test fails unless both change together)
- `CHANGELOG.md` — new `## 2.3.18 - 2026-09-12` entry ABOVE the 2.3.17 entry naming both fixes
- `docs/STATUS.md` + `docs/WORKLOG.md` — C13 cycle record: two bug fixes shipped, verification evidence, next candidates (one docs-record unit)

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
| 1 | happy | version pin test at 2.3.18 | `tests/core/packageVersion.test.js` expects `2.3.18` and passes; `package.json` `version` is `2.3.18` | edited package.json + test |
| 2 | edge (format) | semver shape preserved | `pkg.version` matches `^\d+\.\d+\.\d+$` and starts with `2.` (existing second test unchanged and green) | edited package.json |
| 3 | edge (order) | CHANGELOG entry ordering | `## 2.3.18 - 2026-09-12` heading appears ABOVE `## 2.3.17 - 2026-09-12` and names both fixes (TASK-017 validator heading/count fix, TASK-018 Progress multi-section fix) | grep check |
| 4 | regression (gate) | full release gate green | `yarn release:verify` exit 0 with the 2.3.18 bump (run in the MAIN tree after copy-back) | post-merge state |

## Test Files

- `tests/core/packageVersion.test.js` — update the pinned version expectation (existing file, no new test file).

## Verification Commands

```bash
yarn vitest run tests/core/packageVersion.test.js
yarn release:verify
```

## Acceptance Criteria

- [ ] `package.json` version is `2.3.18`; `tests/core/packageVersion.test.js` green.
- [ ] CHANGELOG `## 2.3.18 - 2026-09-12` entry sits directly above the 2.3.17 entry and describes
  both bug fixes with file references.
- [ ] `docs/WORKLOG.md` has a C13 cycle record; `docs/STATUS.md` active-work block reflects C13
  shipped (2.3.18) and cleared debug threads.
- [ ] `yarn release:verify` exit 0 (main tree, after copy-back).
- [ ] Artifact size ceilings in `tests/integration/packageArtifact.test.js` NOT raised (fixes add
  ~20 lines; packed headroom ≈15k bytes, unpacked ≈26k bytes).
- [ ] No other changes — no threshold edits, no template changes, no reformatting of touched files.

## Dependencies

- TASK-017
- TASK-018

## Interfaces

- Consumes: TASK-017's fixed validator (`src/core/taskBudgetValidator.js` +
  `templates/.claude/ukit/index/task-budget-validator.mjs`) and TASK-018's fixed guard
  (`src/core/taskProgressGuard.js`) — both merged to the cycle branch; CHANGELOG text names their
  bugs.
- Produces: release 2.3.18 (`package.json` `version` = `2.3.18`) — the version consumers
  (`tests/core/packageVersion.test.js`, release tooling, CHANGELOG) key off this value.

---

## Discussion

### 2026-09-12 · planner · bao-opus
Scope guard: this task exists because ≥1 fix task exists in C13 (Docs-Sync convention, instruction
§7) — it records, it does not create. Keep the CHANGELOG entry bug-focused (what was wrong, what
file, one line each); no feature language. Do not touch
`tests/integration/packageArtifact.test.js` ceilings — verified headroom is sufficient for ~20
added lines. `yarn release:verify` is the C12-established closing gate (release-record convention,
not a new command).

Validator gate note (2026-09-12, planner): current validator verdict on THIS file is
`needs_breakdown` with a single `missing-field: required section '## Test Cases' is missing or empty`
— dismissed: same root cause as TASK-017's Bug (a) (section exists under the template-mandated
heading `## Test Cases (REQUIRED — TDD)`); fix ships in TASK-017, not here. No other reasons fired.

→ @executor: the two fix tasks land first; if either is `blocked`/`changes_requested`, this task
stays `ready` but MUST NOT ship a version bump for unfixed code. CHANGELOG wording suggestion:
"task-budget validator: accept the template's `## Test Cases (REQUIRED — TDD)` heading (false
missing-field on every conformant task file) and count only top-level Target Files bullets;
taskProgressGuard: evaluate Progress entries across all `## Progress` sections (false
stale-milestone when the newest entry lives in an appended section)".

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
