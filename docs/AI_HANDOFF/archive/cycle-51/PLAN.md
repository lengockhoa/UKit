# PLAN — C51: DOC-201..206 shipped-state verification + stale queue cleanup

## §1 Intent

The C51 Phase 0 sweep queued DOC-201..206 from a stale `docs/STATUS.md` line
("Next queued: DOC-201..206 (P2)" inside the historical C25 entry). Git history
and `docs/AI_HANDOFF/HISTORY.md` row 028 prove all six shipped in cycle-28 —
the same stale-queue defect C50 already fixed once for DOC-101..107.

Success looks like: fresh PASS evidence on current HEAD for every DOC-201..206
acceptance criterion, and the stale pointer removed so the next sweep does not
re-queue shipped work. No re-implementation — the deliverables exist and pass.

## §2 Scope

**In scope** (2 tasks, wave-1 parallel — disjoint Target Files):

- TASK-001 — acceptance-evidence verification for DOC-201..206. No file
  edits; runs the §5 commands and pastes PASS output into the Executor Report.
  Target Files: `docs/AI_HANDOFF/tasks/TASK-001.md` (report only).
- TASK-002 — stale queue cleanup: `docs/STATUS.md` (line ~92 `Next queued`
  clause) + `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` (§9 P2/P3 shipped
  annotations).

CONSTRAINT honored: no two tasks share a Target File. TASK-001 touches only
its own task file; TASK-002 owns both docs edits.

**Out of scope** (Phase 0 sweep recorded): PT-06/PT-09 pilot (external
spending-cap blocker), PT-07/PT-08 lifecycle (deferred), C17 context-runtime
(external UNIC contract blocker), DOC-301..305 (already shipped in C29 per
HISTORY row 029 — annotated as shipped by TASK-002, not re-run).

## §3 Approach

- **Verify, don't rebuild.** Every DOC-201..206 deliverable is on disk and
  covered by an existing test. The honest task is to re-run that evidence on
  current HEAD and record it — not to write duplicate code. Chosen over
  re-implementation because re-implementing shipped, reviewed work would
  regress it.
- **Fix the pointer, keep the history.** The stale line lives inside a
  historical C25 close-out entry. TASK-002 corrects only the `Next queued`
  clause (the entry's shipped-record stays intact) and annotates the roadmap
  table so the table itself stops being a re-queue source. Chosen over
  deleting the entry — history must stay accurate.
- **No new tests.** The acceptance tests already exist and are the evidence;
  adding tests would be padding. Each task's "test" is a command with a
  concrete expected result (exit 0 / grep absent), so it can genuinely fail.

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | DOC-201 route trace selects bounded context docs | `tests/index/taskRouting.test.js` PASS |
| happy | DOC-202 capability matrix all-rows evidence states | `tests/consistency/hostCapabilityMatrix.test.js` PASS |
| happy | DOC-203 contract validator checks green | `tests/consistency/docContracts.test.js` PASS |
| edge (integration) | DOC-204 `ukit doctor --docs` runs, no new user command | `yarn doctor --docs` exit 0 |
| edge (boundary) | DOC-205 bug-doc consolidation keeps index input | `tests/consistency/bugDocs.test.js` PASS + `yarn bug:triage --help` exit 0 |
| edge (invariant) | DOC-206 CTX rules still enforced after split | `tests/consistency/instructionRules.test.js` PASS |
| regression | stale `Next queued: DOC-201..206` claim absent | `grep "Next queued: DOC-201..206" docs/STATUS.md` → no match |

## §5 Verification

```bash
yarn test tests/index/taskRouting.test.js tests/consistency/docRegistry.test.js \
  tests/consistency/hostCapabilityMatrix.test.js tests/consistency/docContracts.test.js \
  tests/consistency/bugDocs.test.js tests/consistency/instructionRules.test.js \
  tests/core/releaseDocs.test.js
yarn doctor --docs
yarn bug:triage --help
grep -n "Next queued: DOC-201..206" docs/STATUS.md   # expect: no match
```

Lint/typecheck: this repo has no standalone lint/typecheck script
(`package.json` scripts checked — `test`, `test:release-core`, `test:artifact`,
`docs:render:check`, etc.); `yarn docs:render:check` is included as the
docs-generation invariant. No lint script exists to add — stated explicitly
per the §5 rule.

## §6 Acceptance

- [ ] Every §5 command exits 0 on current HEAD; output in Executor Report.
- [ ] `grep "Next queued: DOC-201..206" docs/STATUS.md` returns no match.
- [ ] Roadmap §9 P2 + P3 rows carry a shipped marker (cycle + version).
- [ ] No source/runtime file modified; only STATUS.md, roadmap, task files.
- [ ] `git status` clean after the docs commit.

## §7 Global Constraints

- Docs/metadata-only cycle — no version bump, no npm publish, no release.
- Preserve UTF-8/LF and surrounding prose; edit only the stale clause.
- Do not delete roadmap rows or HISTORY entries — annotate, don't erase.
- All edits stay inside the repo; no owner-file (`PROJECT_IMPORTANT.md`) touch.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model
available on this host (C46/C49/C50 precedent). Planner/executor/reviewer all
run on devin/swe-2 under this standing human-approved override.

## Planner Report

PLANNER_MODEL: devin/swe-2
PLAN_REVIEW: Approved by devin/swe-2

## Planner Self-Audit

Checklist: 14/14 pass
Fixed during audit: reframed cycle from "implement DOC-201..206" to
"verify-and-close" after git/HISTORY proved all six shipped in C28 — planning
a re-implementation would have been the defect.
Known gaps: DOC-301..305 verified only via HISTORY row 029 + on-disk artifacts,
not re-run this cycle (out of scope; annotated shipped). If a §5 command fails
on HEAD the corresponding DOC item is a real regression, not a stale-queue
issue — executor must surface it, not waive it.

## Plan Review Log

### Round 1 — 2026-09-23 · devin/swe-2
Status: Approved

COMPLETENESS:
  - none — SPEC has testable FRs (Given/When/Then + commands), edge cases, test matrix, acceptance criteria; PLAN has scope, approach, test plan, verification.
CONSISTENCY:
  - minor (non-blocking): PLAN §5 prose says `yarn docs:render:check` "is included as the docs-generation invariant" but the §5 command block omits it — command block is authoritative; add the command or fix the prose.
CLARITY:
  - none — every criterion is a command + expected exit 0 / grep-absent result.
SCOPE:
  - none — 2 tasks, disjoint Target Files, verify-and-close correctly scoped; out-of-scope items recorded with reasons.
YAGNI:
  - none — explicitly refuses re-implementation of shipped work and new test files.

NOTES: All factual claims verified on HEAD: STATUS.md:92 stale `Next queued: DOC-201..206` line confirmed; HISTORY rows 028/029 confirm C28/C29 shipment; all 7 referenced test files exist; `--docs` flag present at src/cli/commands/doctor.js:36; `bug:triage` + `docs:render:check` scripts exist in package.json. Model-tier guard override noted (human-approved, C46/C49/C50 precedent) — reviewer runs devin/swe-2, same as planner/executor, per gateway binding.
