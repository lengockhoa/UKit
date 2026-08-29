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
