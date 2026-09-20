# TASK-230 — `ukit memory learn`: failure signatures → pending candidates

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §6 (FR-204)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Promotion lane step 1: turn mined failure patterns into pending
pattern-candidate records for human `ukit memory approve` — dry-run by
default, `--apply` writes.

## Target Files

- `src/learning/patternProposals.js` — NEW dir+module: `proposeFromPatterns`.
- `src/cli/commands/memory.js` — `learn` subcommand (`--apply`, `--min`, `--project`), usage lines.
- `.ukit/storage/cache/failure-patterns.json` — consumed runtime artifact (no code).

## Progress

(planner: executor appends milestone entries per `handoff.milestoneIntervalMin`)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | eligible pattern → candidate | `count≥3,sessions≥2` signature → `status:'proposed'` entry with templated text | failure-patterns.json fixture |
| 2 | unit | below threshold | `count=2` or `sessions=1` → `skipped` | fixture |
| 3 | edge | duplicate dedupe | existing pending record w/ same normalized text or `meta.signature` → `duplicate`, no write | v2 records fixture |
| 4 | edge | missing artifact + mining fails | no artifact, no ledgers → `eligible:0`, `proposed:[]`, no throw | empty tmp project |
| 5 | unit | `memory learn` dry-run | prints table, writes nothing to records.json | CLI invocation |
| 6 | unit | `memory learn --apply` | pending derived_fact records with `meta.legacyStatus='pending'` + `meta.signature` created | records.json after run |
| 7 | edge | `--apply` idempotent | second run → all `duplicate`, records.json unchanged | post-apply state |

## Test Files

- `tests/core/patternProposals.test.js` — cases 1-4.
- `tests/cli/memoryCommand.test.js` — extend with cases 5-7.

## Verification Commands

```bash
yarn test tests/core/patternProposals.test.js tests/cli/memoryCommand.test.js
node bin/ukit memory learn   # smoke on repo's live .ukit/storage
```

## Acceptance Criteria

- [ ] All §Test Cases PASS; existing memoryCommand tests stay green.
- [ ] Default is dry-run; only `--apply` writes, via `proposePatternCandidate`.
- [ ] Candidates remain `pending` — no auto-approval, no MEMORY.md writes.
- [ ] Text template per SPEC §6a; signature stored in `meta.signature`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `.ukit/storage/cache/failure-patterns.json` (C31 schema, SPEC §9 C31);
  `proposePatternCandidate(projectRoot, projectId, {text, category})` from `src/core/memory/store.js`.
- Produces: `proposeFromPatterns(projectRoot, projectId, {minCount?, dryRun?})` →
  `{generatedAt, patternsScanned, eligible, proposed:[{signature,text,status}], dryRun}`;
  `ukit memory learn [--apply] [--min n] [--project id]` CLI surface.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: Claude Code (API)
- EXECUTOR_MODEL: claude-sonnet-4-6 (via ukit code tier)
- EXECUTOR_SUBAGENT: none (direct execution)
- Status: PASS

### RED_OUTPUT

```
 FAIL  tests/cli/memoryCommand.test.js > memory learn dry-run …
Error: Unknown memory subcommand: learn. Run "ukit memory help".
 FAIL  tests/cli/memoryCommand.test.js > memory learn --apply …
Error: Unknown memory subcommand: learn.
 FAIL  tests/cli/memoryCommand.test.js > memory learn --apply idempotent …
Error: Unknown memory subcommand: learn.
 FAIL  tests/core/patternProposals.test.js
Error: Failed to load url ../../src/learning/patternProposals.js … Does the file exist?
 Test Files  2 failed (2) | Tests  3 failed | 26 passed (29)
```

### Verification Output

```
$ vitest run tests/core/patternProposals.test.js tests/cli/memoryCommand.test.js
 ✓ tests/cli/memoryCommand.test.js (29 tests) 123ms
 ✓ tests/core/patternProposals.test.js (4 tests)
 Test Files  2 passed (2)
      Tests  33 passed (33)
```

```
$ node bin/ukit memory learn        # dry-run on seeded runtime
[UKit] memory learn (dry-run) — 2 pattern(s) scanned, 1 eligible.
  [proposed] yarn test — Verification pattern "yarn test" failed 5× across 3 sessions — check src/cli/commands/memory.js before retrying.
  [skipped] yarn lint — Verification pattern "yarn lint" failed 2× across 2 sessions — check the affected files before retrying.
[UKit] Run `ukit memory learn --apply` to write pending candidates.

$ node bin/ukit memory learn --apply
  [proposed] yarn test — …
  [skipped] yarn lint — …
[UKit] memory learn: proposed 1, duplicate 0, skipped 1 for project @ngockhoale/ukit.

$ node bin/ukit memory learn --apply   # idempotent
  [duplicate] yarn test — …
  [skipped] yarn lint — …
[UKit] memory learn: proposed 0, duplicate 1, skipped 1 for project @ngockhoale/ukit.
```

### Note

- Worktree lacks node_modules → vitest invoked from repo root with
  `--root .worktrees/task-230`; `yarn test` equivalent. Smoke run used a
  seeded `.ukit/storage` (config + failure-patterns.json copied from main
  repo), removed after verification; never committed.
- `proposePatternCandidate` (v1 + v2 lanes) now accepts optional
  `candidate.signature` → stored in `meta.signature` and participates in
  pending dedupe alongside normalized text.
- Candidates stay `pending` (`meta.legacyStatus='pending'`, category
  `failure-pattern`); no MEMORY.md writes; dry-run is default.

---

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: claude-opus-4-5 (≠ executor claude-sonnet-4-6)
- EXECUTOR_MODEL: claude-sonnet-4-6 (via ukit code tier)
- VERIFICATION_RERUN: PASS — `yarn test tests/core/patternProposals.test.js tests/cli/memoryCommand.test.js` → 44/44 green (count grew vs executor's 33 because TASK-231's promote/episode tests now share memoryCommand.test.js; all pass, no regression). `node bin/ukit memory learn` smoke → 0 patterns scanned, 0 eligible, graceful empty-artifact degrade, no writes.
- FINDINGS: Spec-conformant: template matches §6a verbatim; eligibility count≥minCount && sessions≥2; dedupe vs pending candidates + active records via normalized text AND meta.signature; never-throws contract honored (artifact absent → lazy re-mine → empty); dry-run default, `--apply` writes via proposePatternCandidate; candidates stay `pending` (meta.legacyStatus). store.js signature dedupe + meta.signature write-through verified in both v1/v2 lanes. CLI: `--min` validation, `--project` reuse, unknown-flag rejection, help lines — all per §6b. Minor (non-blocking): (1) signature dedupe suppresses re-proposal even after a prior candidate was rejected/archived — re-surfacing a persistent failure then requires `memory propose` manually; spec ambiguity "existing pending records w/ same signature" is read more broadly here but is safe/conservative; (2) per-signature write failure marks entry `skipped` but only the last error survives into `result.error` — acceptable for a single-error contract.
- NEXT_STATUS_FOR_INDEX: `done`
