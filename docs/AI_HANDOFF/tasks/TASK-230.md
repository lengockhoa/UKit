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
