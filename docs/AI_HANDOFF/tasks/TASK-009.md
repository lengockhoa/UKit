# TASK-009 — Release 2.4.0: version, truthful CHANGELOG, packaging hygiene, dry-run publish (roadmap PT-10 reframed + PT-11 via Phase 4)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (PT-10 reframed), §3

## Goal

Cut release 2.4.0: bump the version, write a truthful CHANGELOG entry (additive discipline wording + offline instruments; savings explicitly unverified), and verify packaging hygiene — the tarball ships the new wording and none of the offline instruments (which live under unpublished `tests/`). The real `npm publish` is performed by the orchestrator at R5; this task runs `--dry-run` only.

## Target Files

- `package.json` — `version` → `2.4.0` (sole owner of this file in the cycle)
- `CHANGELOG.md` — new `## 2.4.0 - <date>` entry at top, matching the existing entry format
- `tests/consistency/release240Truthfulness.test.js` — (new) automated checks for tests 1, 3, 4 below

## Progress

<!-- Append milestone entries per the fixed format; see template comment. -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | version + changelog entry consistent | `package.json` version `2.4.0`; CHANGELOG has `## 2.4.0 - 2026-09-13` (or same-day date) mentioning delivery/feature-implementer wording, reviewer rubric, offline instruments | pre-state: 2.3.24 |
| 2 | happy | existing packaging suite green | `yarn test:artifact` passes unchanged | existing suite |
| 3 | edge (tarball hygiene) | dry-run file list clean | `npm publish --dry-run --json` file list contains NO path starting `tests/` and NO fake-host/benchmark run artifacts; DOES contain `templates/.claude/skills/delivery/SKILL.md` and `templates/.claude/agents/feature-implementer.md` | instruments exist from TASK-006/007/008 |
| 4 | edge (docs truthfulness) | no invented savings | CHANGELOG 2.4.0 section contains `Savings are unverified` and matches no `/-?\d+(\.\d+)?%\s*(token|LOC|cost)/i` claim attributable to this change set | grep-based check |
| 5 | regression | release checks pass | `yarn release:verify` exit 0 | existing script |

## Test Files

- `tests/consistency/release240Truthfulness.test.js` — (new) tests 1, 3, 4 as automated checks (parse package.json/CHANGELOG; run `npm publish --dry-run --json` into a temp npm cache and assert the file list).

## Verification Commands

```bash
yarn vitest run tests/consistency/release240Truthfulness.test.js
yarn test:artifact
yarn release:verify
npm publish --dry-run
```

No lint/typecheck script exists in this repo (see PLAN §5) — N/A.

## Acceptance Criteria

- [ ] Version bumped to 2.4.0; no other package.json field changed.
- [ ] CHANGELOG entry follows the existing format, describes: ladder + carve-out wording (delivery, feature-implementer Claude+omp), reviewer rubric, offline protocol/fixtures/drivers under `tests/` (not shipped), deferred pilot (PT-06/PT-09) and runtime lifecycle (PT-07/PT-08) with reasons. Includes the sentence `Savings are unverified until a paid benchmark pilot runs; no token/LOC reduction is claimed for this release.`
- [ ] `npm publish --dry-run` output reviewed: no `tests/`, no `.ukit/`, no benchmark artifacts; size delta explained in the Discussion thread.
- [ ] Real publish NOT executed by the implementer — orchestrator runs it at R5 per repo Release Policy; this task only dry-runs.
- [ ] `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md` exists (planner-authored) and is referenced from the CHANGELOG entry as the pilot queue.
- [ ] PT-11 (independent review) satisfied: this task goes through Phase 4 reviewer with a model different from the executor.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-003 (delivery wording must be final before the release note + tarball capture it)
- TASK-004 (feature-implementer wording, same reason)

## Interfaces

- Consumes: final wording from TASK-003/TASK-004; packaging invariants from `tests/integration/packageArtifact.test.js`; prior-art record from `docs/plans/ponytail-evidence.md` (TASK-001) confirming no `scripts/` additions this cycle.
- Produces: released version 2.4.0 metadata; registry parity is then verified post-publish by `yarn release:verify --post-publish` at the orchestrator's R5 boundary.

---

## Discussion

### 2026-09-13 · planner · bao-opus
PT-10 reframed per owner decision: original PT-10 guarded a "confirmed candidate" after PT-09 GO; with the pilot deferred there is nothing confirmed to ship — so this task is packaging hygiene + a truthful release record only. PT-11 is satisfied by this pipeline's Phase 4 (reviewer ≠ executor, real re-verification) rather than a separate task. If `npm publish --dry-run` shows anything unexpected (e.g. tests leaking into `files`), STOP and report — do not "fix" packaging in this task beyond what the truthfulness test asserts.
