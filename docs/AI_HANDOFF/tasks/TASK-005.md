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

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: feature-implementer
- RED_OUTPUT: N/A — release task

### Changes

- `package.json` — `"version": "2.7.0"` → `"2.7.1"`.
- `CHANGELOG.md` — added `## 2.7.1 - 2026-09-20` entry covering omp native-tier steering (smol/default/slow pinned in modelRoles, agents rebound to `@smol`/`@default`/`@slow`/`@vision`, lite/code/smart back-compat aliases, per-key modelRoles merge + `addedModelRoleKeys`, `modelTiers.ompRole`).
- `docs/WORKLOG.md` — added C36 entry.
- `docs/STATUS.md` — freshness line bumped to 2026-09-20 (no version/roles references required rewrite).
- `src/core/ompConfigMerge.js` — **bugfix found during verification**: modelRoles regeneration splice ran unconditionally, so an existing `.omp/config.yml` equal to the template was rewritten (interior comments dropped) → `installPipeline` idempotency tests failed (`update=1` on second run). Now the splice is skipped when the merged map is identical (keys+values) to the rendered map; comments preserved, merge output stays byte-stable. No test changes needed — existing idempotency cases still pass.
- `.claude/commands/ukit/handoff-fullstack.md` — synced from template by the worktree `ukit install` run (`@lite`/`@code`/`@smart` → `@smol`/`@default`/`@slow`); kept since it reflects the shipped change.
- Worktree environment: `node ./bin/ukit install --tools=claude,omp` run to materialize gitignored live files (CLAUDE.md/AGENTS.md/.omp/.ukit storage) required by live-state tests; `docs/WORKLOG_ARCHIVE.md` + `.codex/README.md` copied from the main checkout (gitignored, absent in fresh worktree).

### Verification Output

```text
$ node -p "require('./package.json').version"
2.7.1

$ npm publish --dry-run
npm notice name: @ngockhoale/ukit
npm notice version: 2.7.1
npm notice filename: ngockhoale-ukit-2.7.1.tgz
npm notice package size: 2.2 MB
npm notice unpacked size: 7.0 MB
npm notice total files: 504
npm notice Publishing to https://registry.npmjs.org/ with tag latest and public access (dry-run)
+ @ngockhoale/ukit@2.7.1
(tarball listing confirmed templates/.omp/config.yml 6.3kB + all six
templates/.omp/agents/*.md present; no missing-file warnings)

$ yarn test
Test Files  192 passed (192)
Tests  2901 passed | 1 skipped (2901)
Duration  97.71s
```

Supplementary: `node --test tests/handoff/cycle36/omp-native-tiers.test.mjs` → 4/4 pass.

### Status

PASS

### Note

Real `npm publish` deferred to orchestrator R5 per task spec. Worktree test suite needed installed-workspace files materialized first (fresh worktree lacks gitignored artifacts); the `update=1` idempotency failure surfaced a real merge regression fixed in `src/core/ompConfigMerge.js` — reviewers should include that file in scope.

---

## Reviewer Verdict

- VERDICT: approved_minor
- REVIEWER_MODEL: claude-opus-5 (unic-smart — matches `handoff.reviewer.model`)
- EXECUTOR_MODEL: claude-sonnet-4-6 (differs — model-isolation contract satisfied)
- VERIFICATION_RERUN: PASS — `node -p` → `2.7.1`; `npm publish --dry-run` exit 0, 504 files, `templates/.omp/config.yml` (6.3kB) + all six `templates/.omp/agents/*.md` in tarball, no missing-file warnings; `yarn test` → 191/192 files green (single flake below); `node --test tests/handoff/cycle36/omp-native-tiers.test.mjs` → 4/4; `tests/core/ompConfigMerge.test.js` 10/10; `tests/integration/installPipeline.test.js` 138/138.

### FINDINGS

- critical: none.
- important: none.
- minor:
  1. CHANGELOG 2.7.1 entry does not mention the `ompConfigMerge` idempotency bugfix that ships in this release (splice skip when merged≡rendered) — a user-visible install fix found during this task's own verification deserves a changelog line.
  2. `tests/hooks/hookTelemetry.test.js` > "rotation keeps the file bounded, prunes oldest rows, and never sweeps the directory" failed once under full-suite parallel load (`readdirSync` spy called 1×); passes in isolation and the file is untouched by this diff — pre-existing flake, track separately.
  3. Executor's reported suite total (2901 tests) predates the current tree (2937) — cycle growth, not a result discrepancy.

### Notes

- Idempotency fix verified hunk-for-hunk (commit `f52eb540`): regeneration now skipped only when merged map is identical in keys+values to rendered map; extra/overridden user keys still regenerate via `YAML.stringify` — conservative and correct. `preservedModelRoles` narrowed semantics is safe: sole consumer is a `console.log` preserved-count in `runInstallPipeline.js`.
- `.claude/commands/ukit/handoff-fullstack.md` live-file edit is a faithful sync of the template change (`@lite/@code/@smart` → `@smol/@default/@slow`) — kept intentionally, consistent with shipped change.
- Release metadata correct: version 2.7.1, CHANGELOG dated 2026-09-20, WORKLOG C36 entry accurate vs diff, STATUS freshness bumped. Real `npm publish` correctly deferred to R5 — dry-run only, per task spec.

NEXT_STATUS_FOR_INDEX: approved_minor
