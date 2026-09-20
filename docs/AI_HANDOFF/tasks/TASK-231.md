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

## Executor Report

- EXECUTOR_TOOL: Claude Code (Bash/Edit/Write tools, direct execution)
- EXECUTOR_MODEL: claude-sonnet-4-6 (unic-code tier)
- EXECUTOR_SUBAGENT: none — direct execution
- Status: PASS

### RED_OUTPUT (before implementation)

```
 FAIL  tests/cli/memoryCommand.test.js > memory episode > prints nothing-to-record when no ledger exists for the resolved session
Error: Unknown memory subcommand: episode. Run "ukit memory help".
 ❯ Module.runMemory src/cli/commands/memory.js:398:9
 FAIL  tests/cli/memoryCommand.test.js > memory episode > resolves session by --session flag, then UKIT_SESSION_ID, then most-recent ledger
Error: Unknown memory subcommand: episode. Run "ukit memory help".
(same shape for all 6 promote tests: Unknown memory subcommand: promote)
tests/hooks/sessionEpisode.test.js — suite failed to run: HOOK file templates/.claude/hooks/session-episode.sh did not exist (spawnSync ENOENT)
 Test Files  2 failed (2)
      Tests  11 failed | 29 passed (40)
```

### Verification Output

`yarn test tests/cli/memoryCommand.test.js tests/hooks/sessionEpisode.test.js`:

```
 ✓ tests/cli/memoryCommand.test.js (40 tests) 155ms
 ✓ tests/hooks/sessionEpisode.test.js (9 tests) 14159ms
   ✓ session-episode hook gate > exits 0 without invoking ukit when learning.episodes.autoWrite is absent
   ✓ session-episode hook gate > exits 0 without invoking ukit when autoWrite is false
   ✓ session-episode hook gate > exits 0 without invoking ukit when config.json is missing entirely
   ✓ session-episode hook gate > exits 0 on malformed stdin and config without throwing
   ✓ session-episode hook gate > invokes `ukit memory episode` and exports UKIT_SESSION_ID when autoWrite is true
   ✓ session-episode hook gate > still exits 0 when ukit is not on PATH
   ✓ session-episode hook gate > never emits decision JSON
 Test Files  2 passed (2)
      Tests  49 passed (49)
```

`yarn test tests/consistency/templateParity.test.js tests/manifest/settingsHookCoverage.test.js`:

```
 ✓ tests/consistency/templateParity.test.js (2 tests)
 ✓ tests/manifest/settingsHookCoverage.test.js (32 tests)
 Test Files  2 passed (2)
      Tests  34 passed (34)
```

`node bin/ukit memory promote --dry-run` (smoke):

```
[UKit] memory promote (dry-run) — rendered block:
<!-- ukit-learned:start -->
## ukit-learned
<!-- ukit-learned:end -->
[UKit] promoted: 0 records → docs/MEMORY.md (dry-run)   # exit 0
```

`node bin/ukit memory episode --dry-run` (smoke):

```
[UKit] episode: nothing to record   # exit 0
```

- Note: `.claude/` is gitignored in the worktree; canonical hook + settings changes were made in `templates/.claude/` and copied to the untracked `.claude/` mirror (byte-identical, SessionEnd blocks verified equal). Smoke runs exit 0 with empty v2 store (all repo records are `created_by: 'migration'` → correctly excluded from promote). `.ukit/storage/config.json` copied from main repo to satisfy `runMemory`'s runtime-root check for smoke.

---

## Reviewer Verdict

- VERDICT: APPROVED
- REVIEWER_MODEL: claude-opus-4-8 (unic-smart tier)
- EXECUTOR_MODEL: claude-sonnet-4-6 (unic-code tier)
- VERIFICATION_RERUN: PASS — memoryCommand+sessionEpisode 49/49, templateParity+settingsHookCoverage 34/34, both `--dry-run` smokes exit 0; `diff -q` confirms byte-identical `.claude/` ↔ `templates/.claude/` hook + settings mirrors.
- FINDINGS: §7a verified — `created_by !== 'migration'` + `meta.legacyStatus !== 'pending'` filter correct (migrate.js stamps literal `'migration'`), marker block regeneration + EOF-append + outside-`mem:<id>` skip + tmp+rename all match spec; idempotent. §7b verified — resolution order `--session` → `UKIT_SESSION_ID` → most-recent mtime via `listLedgerFiles`; `safeSegment` duplicated correctly vs `execution-ledger.mjs:62`; dedupe on `meta.ledgerKey`; `createdBy:'episode-hook'`, `scope:'session'`, `valid_until` via `episodeTtlDays` (default 90); `memoryV2.enabled === false` skip honored; `addRecord`→`createRecord` field mapping verified against `records.js`. Hook: gated on `learning?.episodes?.autoWrite === true` defensively, bounded stdin read, deadline, PATH probe, always `exit 0`, no decision JSON, exports `UKIT_SESSION_ID` — matches contract. Manifest `hook-session-episode` shape matches existing `hook-*` items. Minor (non-blocking): PATH probe accepts nonzero `ukit --version` exit as "on PATH" — harmless since `episode` is self-gated and exit-0; dedupe keys on `meta.ledgerKey` regardless of record type (unlikely collision). Spec deviation accepted: `project_id == null` records also promote (global records apply to detected project) — reasonable reading of "for the detected project".
- NEXT_STATUS_FOR_INDEX: `done`
