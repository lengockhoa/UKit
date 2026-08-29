# TASK-005 — Release record: changelog, worklog, status, version bump

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §6, Known gaps

> Inherits `PLAN.md` §7 Global Constraints. Not repeated here.

## Goal

Record what shipped in this cycle — including, explicitly, the two omp premises that remain
unverified — and bump the package to 2.2.10 so the release artifacts and their guards stay
consistent.

## Target Files

- `package.json` — `version` 2.2.9 → 2.2.10.
- `CHANGELOG.md` — one new entry at the top for 2.2.10.
- `docs/WORKLOG.md` — one new entry at the top, following the file's own Budget Rules (archive the
  oldest entries to `docs/WORKLOG_ARCHIVE.md` if the budget is exceeded).
- `docs/STATUS.md` — replace the stale "Debug thread — omp runtime errors (2026-08-23)" section's
  *next steps* with this cycle's outcome, and add the two unverified premises under it. Do not
  delete the historical diagnosis; it is still accurate about `hub` and `--yolo`.
- `tests/core/packageVersion.test.js` — the hardcoded `2.2.9` assertion.
- `tests/integration/packageArtifact.test.js` — **only if** the changelog entry pushes
  `unpackedSize` past the current ceiling; see case 3.

## Required content

The changelog entry must name all three root causes as found, not as guessed:

1. `map-impact` was absent from `IMPLEMENT_MODES`, so the completion gate never ran for wide
   implementation work (`execution-ledger.mjs:12` vs `taskRouting.js:414/610`).
2. Reaching `MAX_CONTINUATIONS` stopped the omp loop with a `pi.logger.warn` and nothing else; a new
   user prompt reset the per-request cap, which is why typing `continue` appeared to fix it.
3. The post-compact resume was delivered only to `nextTurn`, and every UKit→omp message was
   `display: false`.

**The honesty requirement, and the reason this is its own task:** the entry must state that
`steer` delivery after a compaction and omp's handling of `display: true` are **unverified** — omp
is not installed in this environment — and that both changes are additive so their worst case is
today's behaviour. Do not write anything that implies the omp side was reproduced or measured. The
"15 minutes" figure is the user's observation, not a measurement, and must be attributed that way.

`docs/STATUS.md` must additionally record the one piece of evidence that would settle RC2 if the
user can supply it: a `.ukit/storage/cache/exec-ledger/*.json` from the stalling project showing
`continuationCount: 6`.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `package.json version is 2.2.10` | `pkg.version === '2.2.10'` | `tests/core/packageVersion.test.js` after updating the literal |
| 2 | edge — frozen history | `historical records are untouched by this cycle` | `ompDocsSync` case 4 stays green: `git diff --diff-filter=MDR <base>^ -- docs/AI_HANDOFF/archive docs/plans docs/_baseline docs/UKIT_CODEV_PRINCIPLES.md` returns no paths. Archiving cycle 8 was an *addition* under `archive/`; a modification or deletion there FAILS | run after this cycle's `handoff: plan` commit exists, so `git log --grep=^handoff: plan -1` resolves to it |
| 3 | edge — boundary / package size | `packed artifact stays under its declared ceiling` | `packMeta.unpackedSize < 5_610_000`. Headroom at plan time is roughly 9 KB (the 2.2.9 measurement was 5,600,792), so a long changelog entry can genuinely cross it. If it does, raise the constant **in the same commit**, put the newly measured byte count in the adjacent comment, and say so in the report — do not trim the changelog to duck the guard | `yarn test:artifact` |
| 4 | edge — adapter claims | `docs do not promise symlinks the adapter never creates` | `ompDocsSync` case 7 stays green: `README.md` has no `.omp/skills` / `.omp/commands`, and the omp row still contains `.claude/skills/` and `no symlink` | unchanged README |
| 5 | regression | `semver shape assertion still holds` | `pkg.version` matches `/^\d+\.\d+\.\d+$/` and starts with `2.` | as case 1 |

## Test Files

- `tests/core/packageVersion.test.js` — cases 1, 5 (case 5 already exists; only the literal in
  case 1 changes).
- `tests/consistency/ompDocsSync.test.js` — cases 2, 4. **Assert-only, do not edit**: these are the
  guards this task must satisfy, not tests it may adjust to fit.
- `tests/integration/packageArtifact.test.js` — case 3. Edit the ceiling constant only if the
  measured size actually exceeds it.

## Verification Commands

```bash
yarn test tests/core/packageVersion.test.js
yarn test tests/consistency/ompDocsSync.test.js
yarn test:artifact
yarn test:release-core
yarn release:verify
```

No lint or typecheck script exists in this project — see `PLAN.md` §5. `yarn release:verify` runs
`test:artifact` + `test:release-core` + `npm pack --dry-run` and is the closest static gate.

## Acceptance Criteria

- [ ] All 5 cases in §Test Cases PASS.
- [ ] `CHANGELOG.md` 2.2.10 entry names all three root causes with their file references.
- [ ] The changelog and `docs/STATUS.md` both state that the two omp-side premises are unverified,
      and neither claims the stall was reproduced locally.
- [ ] `docs/STATUS.md` records the `continuationCount: 6` ledger as the evidence that would confirm
      RC2.
- [ ] `docs/WORKLOG.md` is within its own Budget Rules after the new entry.
- [ ] No file under `docs/AI_HANDOFF/archive/`, `docs/plans/`, `docs/_baseline/` was modified,
      deleted or renamed.
- [ ] `yarn release:verify` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-004 — the changelog cannot accurately describe behaviour that has not landed. TASK-004 is the
  last code change in the cycle (and transitively depends on TASK-001 and TASK-002), so waiting on
  it covers all three.

## Interfaces

- Consumes: the shipped behaviour of TASK-001 (`finalNotice`, `map-impact` gating), TASK-002
  (`steer` + `nextTurn` post-compact delivery) and TASK-004 (single `display: true` stop notice).
  Read each task's executor report for the wording actually shipped rather than restating this
  plan — where they differ, the code is right and the plan is stale.
- Produces: (none)

---

## Discussion

### 2026-08-29 · planner · claude-opus-5

This task exists as its own gate for one reason: the temptation to write "fixed the omp silent
stall" is very strong, and it would be false. What this cycle can prove is that the *completion
gate* and the *bridge* now behave correctly given the events they are handed. What it cannot prove,
from this machine, is that omp emits those events at the moments assumed, or that it renders
`display: true`. Those two premises were already flagged as unverified in cycle 8
(`archive/cycle-8/TASK-004.md:70-77`) and were never resolved.

If the changelog papers over that, the next person to debug this loses the single most useful piece
of context, exactly as happened between cycle 8 and now.

→ @executor: case 3's headroom is genuinely tight — about 9 KB. Measure before assuming, and if you
have to raise the ceiling, raise it by the measured amount with the number written into the comment.
Trimming real content to stay under an arbitrary constant is the wrong direction.

---

## Executor Report

EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer

### RED_OUTPUT (case 1, before `package.json` was bumped)

`yarn test tests/core/packageVersion.test.js`, after the test literal was edited to assert
`'2.2.10'` but before `package.json`'s `version` field was touched:

```
 ❯ tests/core/packageVersion.test.js (2 tests | 1 failed) 4ms
   × package.json version > version is 2.2.10 3ms
     → expected '2.2.9' to be '2.2.10' // Object.is equality

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  tests/core/packageVersion.test.js > package.json version > version is 2.2.10
AssertionError: expected '2.2.9' to be '2.2.10' // Object.is equality

Expected: "2.2.10"
Received: "2.2.9"

 Test Files  1 failed (1)
      Tests  1 failed | 1 passed (2)
```

RED confirmed for the correct reason — the semver-shape assertion (case 5) passed immediately
(expected: it does not depend on the literal value and this task does not change it). Case 3
(package-size boundary, `tests/integration/packageArtifact.test.js`) was run baseline-green before
any packaged-file edits, then went RED for the expected reason (`expected 5610753 to be less than
5610000`) once the CHANGELOG entry alone pushed `unpackedSize` past the ceiling — exactly the
"headroom is genuinely tight" warning in this task's Discussion. Cases 2 and 4
(`tests/consistency/ompDocsSync.test.js`) were run baseline-green before any doc edits and stayed
green throughout, since this task's changes are additive (new top CHANGELOG entry, new WORKLOG
entry, STATUS.md prose replacement) and touch none of the frozen paths those cases guard
(`docs/AI_HANDOFF/archive/`, `docs/plans/`, `docs/_baseline/`, `docs/UKIT_CODEV_PRINCIPLES.md`).

### Implementation

- `package.json` — `version` `2.2.9` → `2.2.10`.
- `tests/core/packageVersion.test.js` — case-1 literal updated to `2.2.10`.
- `CHANGELOG.md` — new `2.2.10` top entry naming all three root causes with file references
  (`execution-ledger.mjs:12` vs `taskRouting.js:414/610`; `MAX_CONTINUATIONS`/`pi.logger.warn`;
  `nextTurn`-only + `display:false`), stating the two omp premises (`steer` post-compaction,
  `display:true`) as unverified/additive/worst-case-unchanged, and attributing "15 minutes" to the
  user's observation, not a measurement.
- `docs/WORKLOG.md` — new top entry summarizing the cycle (RC1/RC2/RC3, the honesty requirement,
  the package-size guard bump); then an **archive pass**, since the file was already over its own
  Budget Rules (55 entries / 1061 lines vs. the template's max 30 entries / ~600 lines) even before
  this task's new entry pushed it further over. Archived the 25 oldest entries (everything from
  "2026-07-26 — Surface context-pressure warning…" back to "2026-05-06 — Safe Patch Protocol
  research captured") into a newly created `docs/WORKLOG_ARCHIVE.md`, leaving `docs/WORKLOG.md` at
  30 entries / 587 lines, with a fresh compaction marker as the last line. Note:
  `docs/WORKLOG_ARCHIVE.md` is itself listed in `.gitignore` (`.gitignore:63`), so it will not show
  up in `git status`/`git diff` — this matches the file's existing template contract
  (`templates/docs/WORKLOG.md`'s own Budget Rules say to archive there) and is not an omission.
  Also found and removed one pre-existing stale artifact while archiving: the file's *old* trailing
  marker line claimed "Entries before 2026-05-05 archived to docs/WORKLOG_ARCHIVE.md", but that
  archive file never actually existed in this repo (confirmed via `find`/`git log`) — dropped that
  dangling line rather than propagate a false claim into the new archive.
- `docs/STATUS.md` — replaced the stale "Debug thread — omp runtime errors (2026-08-23)" section's
  `**Next**` paragraph (which was about the unrelated `hub`/gateway-race symptom-1 investigation)
  with this cycle's outcome: the three root causes and fixes, the two unverified premises stated
  explicitly (not reproduced/measured), and the `continuationCount: 6` ledger evidence that would
  settle RC2 if the user can supply it. The original symptom-1 "Next" ask was preserved verbatim
  underneath, relabeled to make clear it belongs to the older, unrelated thread. No historical
  diagnosis text (`hub`, `--yolo`) was deleted or altered.
- `tests/integration/packageArtifact.test.js` — case 3's `unpackedSize` ceiling raised
  `5,610,000` → `5,612,000` (measured `5,610,753` after the CHANGELOG entry landed, 753 bytes over
  the old ceiling; raised with a small margin, not trimmed to duck it), with the measured byte count
  recorded in the adjacent comment per this task's own Discussion instruction.

### Verification Output

`yarn test tests/core/packageVersion.test.js`:
```
 ✓ tests/core/packageVersion.test.js (2 tests) 1ms

 Test Files  1 passed (1)
      Tests  2 passed (2)
```

`yarn test tests/consistency/ompDocsSync.test.js`:
```
 ✓ tests/consistency/ompDocsSync.test.js (9 tests) 253ms

 Test Files  1 passed (1)
      Tests  9 passed (9)
```

`yarn test:artifact` (after raising the ceiling):
```
 ✓ tests/integration/packageArtifact.test.js (7 tests) 8263ms
   ✓ release artifact smoke > keeps the packed artifact lean enough for fast one-command installs while preserving the built-in canvas font lane 756ms
   ✓ release artifact smoke > includes every file from package.json publish directories in npm pack output 779ms
   ✓ release artifact smoke > ships readable regular files and executable entrypoints in the packed artifact metadata 755ms
   ✓ release artifact smoke > can install a project from the packed artifact and run the shipped index/router helpers 1679ms
   ✓ release artifact smoke > supports the default packed install path with codex adapter intact 1319ms
   ✓ release artifact smoke > installs and routes the hidden DuraOne lane from the packed artifact on nested monorepo layouts 1671ms
   ✓ release artifact smoke > installs the omp adapter from the packed artifact 1303ms

 Test Files  1 passed (1)
      Tests  7 passed (7)
```

`yarn test:release-core`:
```
 Test Files  71 passed (71)
      Tests  1116 passed (1116)
   Duration  48.82s
```

`yarn release:verify`:
```
[release:verify] Artifact smoke  → Test Files 1 passed (1), Tests 7 passed (7)
[release:verify] Core test suite → Test Files 71 passed (71), Tests 1116 passed (1116)
[release:verify] Local package dry-run → npm pack --dry-run --json succeeded
[release:verify] All release checks passed.
```

Status: PASS

Note: This is a fresh `git worktree` checkout, so gitignored "installed runtime" mirrors that a
prior `ukit install` populates in the main checkout (`.ukit/storage/config.json`,
`.claude/settings.json`, `.claude/hooks/context-hardcap-gate.sh`,
`.claude/hooks/context-window-guard.sh`) were absent, and `node_modules` did not exist either
(dependencies not reinstalled in the worktree) — the same environment gap TASK-002 and TASK-004's
executor reports already documented. Copied the four gitignored config/hook files from the main
checkout (confirmed `git status` unaffected, since they're gitignored) and symlinked
`node_modules` from the main checkout (`package.json`/`yarn.lock` verified present, no source or
dependency files modified by either step) before running `yarn test:release-core` /
`yarn release:verify`; both then ran clean with 0 unrelated failures. No other issues.

---
