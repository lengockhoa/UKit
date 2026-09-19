# TASK-007 — Cycle closeout: CHANGELOG + 2.6.6 bump + npm publish + WORKLOG

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-008/FR-009, §12 (gate), §14.8 (patch bump rationale); repo Release Policy (CLAUDE.md top — npm publish is pre-approved, same-cycle, parity required)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the cycle atomically: CHANGELOG entry enumerating DOC-001..006, version `2.6.6` in `package.json` + `.ukit/storage/config.json`, `npm publish` (pre-approved — never ask), `npm view` parity, and a WORKLOG entry. This is required because TASK-006 changes shipped template files — an unpublished fix reaches no user (`ukit update` pulls from npm).

## Target Files

- `CHANGELOG.md` — `## 2.6.6 - 2026-09-19` section listing all six DOC items.
- `package.json` + `.ukit/storage/config.json` (one atomic unit — version fields must bump together) → `2.6.6`.
- `docs/WORKLOG.md` — cycle entry (respect the file's Budget Rules header; archive oldest to `docs/WORKLOG_ARCHIVE.md` only if over the documented limit — rotation is DOC-105, so prefer the minimal compliant append).

## Progress

## Test Cases (REQUIRED — release verification evidence, not new unit tests)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | version chain consistent | `package.json` version == `.ukit/storage/config.json` version == newest `CHANGELOG.md` section heading == `2.6.6`; `releaseTruthfulness.test.js` passes | post-edit files |
| 2 | edge (atomicity) | no bump without publish | publish executes in the same task/turn as the bump — `npm publish` runs immediately after `release:verify`; dry-run first (`npm publish --dry-run`) for pre-verification | live publish |
| 3 | edge (completeness) | CHANGELOG enumerates every DOC id | DOC-001..DOC-006 each appear in the `2.6.6` section body (grep all six ids) | changelog section |
| 4 | edge (parity) | npm registry matches git | `npm view @ngockhoale/ukit version` returns `2.6.6` post-publish; `release:verify --post-publish` green | registry query |
| 5 | regression | full suite green at the gate | `yarn test` + `yarn test:release-core` + `yarn test:artifact` all green BEFORE publish | suite output |

## Test Files

- (none new — verification is release-gate commands; `tests/consistency/releaseTruthfulness.test.js` already enforces the truth chain)

## Verification Commands

```bash
yarn test && yarn test:release-core && yarn test:artifact    # gate — must be green BEFORE bump
grep -n "DOC-00" CHANGELOG.md | head -8                       # all six ids present
node -e "console.log(require('./package.json').version)"      # 2.6.6
node -e "console.log(require('./.ukit/storage/config.json').version || JSON.parse(require('fs').readFileSync('.ukit/storage/config.json','utf8')).version)"  # 2.6.6
npm publish --dry-run                                         # pre-verification
yarn release:verify                                           # pre-publish gate
npm publish                                                   # REAL publish — PRE-APPROVED, never ask
yarn release:verify --post-publish
npm view @ngockhoale/ukit version                             # == 2.6.6
```

(No lint/typecheck script exists in this repo — N/A.)

## Acceptance Criteria

- [ ] `CHANGELOG.md` `## 2.6.6 - 2026-09-19` lists DOC-001..006 with one-line summaries.
- [ ] `package.json` + `.ukit/storage/config.json` = `2.6.6`; `releaseTruthfulness.test.js` green.
- [ ] `npm publish` executed; `npm view @ngockhoale/ukit version` = `2.6.6`; `release:verify --post-publish` green.
- [ ] `docs/WORKLOG.md` records the cycle (per its Budget Rules header).
- [ ] Full suite green before publish; publish happens in the same task (no commit-only "release").
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001, TASK-002, TASK-003, TASK-004, TASK-005, TASK-006 (release ships all cycle work)

## Interfaces

- Consumes: all six task deliverables (green), `CHANGELOG.md` format (per `releaseTruthfulness.test.js` heading pattern `## X.Y.Z - YYYY-MM-DD`), npm registry.
- Produces: published `2.6.6` + WORKLOG entry — consumed by `ukit update` users and cycle archive.

---

## Discussion

(chưa có comment)
