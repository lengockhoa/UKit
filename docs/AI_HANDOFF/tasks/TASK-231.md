# TASK-231 — `memory promote` (MEMORY.md lane) + `memory episode` + SessionEnd hook

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §7 (FR-205)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Promotion lanes step 2+3: `ukit memory promote` renders approved
`project_rule`/`procedure` records into a marker-bounded `## ukit-learned`
block in `docs/MEMORY.md`; `ukit memory episode` writes a session episode
record from the latest exec-ledger, invocable by a gated SessionEnd hook.

## Target Files

- `src/cli/commands/memory.js` — `promote` (`--dry-run`) and `episode` (`--dry-run`) subcommands + usage lines.
- `.claude/hooks/session-episode.sh` — NEW: gated `ukit memory episode` runner, always exit 0.
- `templates/.claude/hooks/session-episode.sh` — identical copy.
- `.claude/settings.json` — `SessionEnd` hook entry.
- `templates/.claude/settings.json` — identical SessionEnd entry.
- `manifests/platform.full.yaml` — `hook-session-episode` item (same shape as existing `hook-*` entries; `settingsHookCoverage` test fails without it).
- `docs/MEMORY.md` — runtime-managed `<!-- ukit-learned:start/end -->` block (created/appended by promote; planner does NOT pre-edit).

## Progress

(planner: executor appends milestone entries per `handoff.milestoneIntervalMin`)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | promote inserts block | approved records → `## ukit-learned` block with markers + `<!-- mem:<id> -->` bullets appended at EOF | MEMORY.md fixture w/o markers |
| 2 | unit | promote regenerates inside markers | stale block content replaced; prose outside markers untouched | fixture w/ markers + prose |
| 3 | edge | promote idempotent | run twice → identical file bytes | post-run fixture |
| 4 | edge | missing MEMORY.md | creates file containing only the block | empty tmp project |
| 5 | unit | episode writes record | ledger fixture → `episode` record, `scope:'session'`, `meta.ledgerKey`, `valid_until` set | ledger + records.json fixtures |
| 6 | edge | episode dedupe | same ledgerKey record exists → `episode: already recorded`, no new record | seeded records.json |
| 7 | edge | memoryV2 disabled / no ledger | prints skip/no-op message, exit 0 | config + empty fixtures |
| 8 | unit | hook gate | `learning.episodes.autoWrite` absent/false → hook exits 0 without invoking ukit | config fixture |
| 9 | unit | promote excludes migrated records | record with `created_by === 'migration'` (the value `migrate.js` writes) is NOT promoted even when `status === 'active'` | seeded records.json w/ migrated record |
| 10 | unit | episode session resolution | `--session <id>` picks that ledger; `UKIT_SESSION_ID` env next; else most-recent ledger file | 2 ledger fixtures, distinct identities |
| 11 | regression | mirror parity suites | `tests/consistency/templateParity.test.js` + `tests/manifest/settingsHookCoverage.test.js` green with new hook/settings/manifest | repo state |

## Test Files

- `tests/cli/memoryCommand.test.js` — extend with cases 1-7, 9-10.
- `tests/hooks/sessionEpisode.test.js` — case 8 + always-exit-0 + `UKIT_SESSION_ID` export.
- `tests/consistency/templateParity.test.js`, `tests/manifest/settingsHookCoverage.test.js` — existing; case 11 regression.

## Verification Commands

```bash
yarn test tests/cli/memoryCommand.test.js tests/hooks/sessionEpisode.test.js
yarn test tests/consistency/templateParity.test.js tests/manifest/settingsHookCoverage.test.js
node bin/ukit memory promote --dry-run   # smoke
node bin/ukit memory episode --dry-run   # smoke
```

## Acceptance Criteria

- [ ] All §Test Cases PASS; existing memoryCommand tests stay green.
- [ ] promote touches only the marker block; records already present via `mem:<id>` outside the block are skipped.
- [ ] promote filter excludes `created_by === 'migration'` (literal value written by `migrate.js`) per SPEC §7a — a migrated `active`/`legacyStatus:'approved'` record must NOT be promoted.
- [ ] `memory episode` resolves session by `--session <id>` → `UKIT_SESSION_ID` env → most-recent ledger file; hook exports `UKIT_SESSION_ID` from stdin `session_id`.
- [ ] `manifests/platform.full.yaml` gains `hook-session-episode`; parity suites (`templateParity`, `settingsHookCoverage`) pass.
- [ ] episode writes via `addRecord` (storeV2) only; honors `memoryV2.enabled`.
- [ ] Hook: identical copies, always exit 0, no decision JSON, gated on `learning?.episodes?.autoWrite === true` read defensively (namespace may not exist yet — see TASK-232).
- [ ] settings.json SessionEnd blocks identical in `.claude/` and `templates/.claude/`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-230 (serializes `src/cli/commands/memory.js` edits — land `learn` first)

## Interfaces

- Consumes: `addRecord(projectRoot, recordInput)` + `loadRecords`/`queryRecords` from `src/core/memory/storeV2.js`; exec-ledger file shape (SPEC §9 C31); v2 record schema (SPEC §9 C31).
- Produces: `ukit memory promote [--dry-run]`, `ukit memory episode [--dry-run]`; `docs/MEMORY.md` managed block contract (`<!-- ukit-learned:start -->` … `<!-- ukit-learned:end -->`); SessionEnd hook contract (exit 0 always).

---

## Discussion

(chưa có comment)

---
