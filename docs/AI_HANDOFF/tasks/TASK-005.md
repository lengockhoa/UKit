# TASK-005 — release 2.7.1: version bump, CHANGELOG, WORKLOG, npm dry-run

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship the C36 changes as version 2.7.1: bump `package.json`, write CHANGELOG + WORKLOG entries, and verify the publish payload with `npm publish --dry-run`. The real `npm publish` is deferred to the release step (R5) per release-policy precedent — approval is permanently granted but execution happens in the release phase, not inside the task wave.

## Target Files

- `package.json` — `"version": "2.7.0"` → `"2.7.1"`.
- `CHANGELOG.md` — new 2.7.1 entry: omp native-tier steering (smol/default/slow pinned; agents rebind; compat aliases; per-key modelRoles merge; modelTiers.ompRole).
- `docs/WORKLOG.md` — C36 entry summarizing the cycle.
- `docs/STATUS.md` — update current-state line if it references version/roles.

## Progress

(executor appends milestones here)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `node -p "require('./package.json').version"` prints `2.7.1` | literal version | bumped package.json |
| 2 | edge | `npm publish --dry-run` exits 0 and tarball contains updated `templates/.omp/config.yml` + `templates/.omp/agents/` | dry-run output clean; inspect `npm pack` listing | post-wave tree |
| 3 | regression | `yarn test` full suite green at final boundary | all suites pass | all prior tasks done |

## Test Files

- N/A — release bookkeeping; verified by commands above.

## Verification Commands

```bash
node -p "require('./package.json').version"
npm publish --dry-run
yarn test
```

## Acceptance Criteria

- [ ] `package.json` = 2.7.1; CHANGELOG + WORKLOG entries written.
- [ ] `npm publish --dry-run` clean (no warnings about missing files in changed paths).
- [ ] Full `yarn test` green.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001, TASK-002, TASK-003, TASK-004 (release ships the completed change set).

## Interfaces

- Consumes: completed diffs from TASK-001..004.
- Produces: `package.json` version 2.7.1; publish-ready tarball (dry-run verified).

---

## Discussion

(chưa có comment)

---
