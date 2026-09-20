# TASK-002 — modelTiers.ompRole schema in all 3 config sources + mirror test

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-003; §7; §11 row 8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Record the UKit-tier → omp-native-role binding in `orchestration.modelTiers` as an `ompRole` field, kept in sync across the runtime defaults, the shipped template config, and this repo's live config; extend the existing mirror test to pin the new field.

## Target Files

- `src/core/runtimeConfig.js` — `orchestration.modelTiers` defaults: add `ompRole` to each entry → `lite: {…, ompRole: 'smol'}`, `code: {…, ompRole: 'default'}`, `smart: {…, ompRole: 'slow'}`, `vision: {…, ompRole: 'vision'}`. Extend vision `note`? No — keep note text; add a short comment that `ompRole` is the `.omp/config.yml` modelRoles key this tier binds.
- `templates/ukit/storage/config.json` — same `ompRole` additions (must stay byte-consistent with runtimeConfig defaults for the mirror test).
- `.ukit/storage/config.json` — live file: add identical `ompRole` fields (equivalent of what `ukit update` produces).
- `tests/handoff/cycle4/config-orchestration.test.mjs` — extend test 4: assert `modelTiers.lite.ompRole === 'smol'`, `code → 'default'`, `smart → 'slow'`, `vision → 'vision'`; existing deep-equal mirror between runtimeConfig defaults and template config continues to cover drift automatically.

## Progress

(executor appends milestones here)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `modelTiers.<tier>.ompRole` equals smol/default/slow/vision per tier in BOTH runtimeConfig defaults and template config | 8 assertions pass | `config-orchestration.test.mjs` loads both sources |
| 2 | edge | mirror deep-equal stays green (no drift between defaults and template after adding field) | existing mirror assertion passes | both sources edited identically |
| 3 | regression | before edit, new `ompRole` assertions are RED; after, GREEN | RED→GREEN evidence in report | un-edited configs |

## Test Files

- `tests/handoff/cycle4/config-orchestration.test.mjs` — extended.

## Verification Commands

```bash
yarn test tests/handoff/cycle4/config-orchestration.test.mjs tests/core/runtimeConfig.test.js
yarn test   # wave-boundary regression net
```

## Acceptance Criteria

- [ ] `ompRole` present in all 3 sources with values lite→smol, code→default, smart→slow, vision→vision.
- [ ] Mirror test green; no validation errors from `validateConfig` on live config (`node -e` smoke or test suite).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `orchestration.modelTiers.<tier>.ompRole: "smol"|"default"|"slow"|"vision"` — the canonical tier→omp-role map TASK-004 documents and future routing code may read.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: Claude Code (claude.ai code harness)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none (direct execution)
- Status: PASS

### RED_OUTPUT (before implementation)

```
$ node tests/handoff/cycle4/config-orchestration.test.mjs
AssertionError [ERR_ASSERTION]: [template] modelTiers.lite.ompRole must be "smol"
+ actual - expected
+ undefined
- 'smol'
    at file:///.../tests/handoff/cycle4/config-orchestration.test.mjs:94:12
Node.js v22.22.1
EXIT:1
```

### GREEN

```
$ node tests/handoff/cycle4/config-orchestration.test.mjs
config-orchestration OK
EXIT:0
```

### Verification Output

```
$ yarn vitest run tests/handoff/cycle4/config-orchestration.test.mjs tests/core/runtimeConfig.test.js
✓ tests/core/runtimeConfig.test.js (36 tests) 27ms
 Test Files  1 passed (1)
      Tests  36 passed (36)
```
(vitest excludes `**/tests/handoff/**` per vitest.config.js, so the .mjs ran only via `node` — shown above as GREEN.)

```
$ yarn vitest run tests/core/compactRuntimeParity.test.js tests/core/runtimeConfigCompactDefault.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js
✓ runtimeConfigMergeSafety (6) ✓ runtimeConfigCompactDefault (7) ✓ compactRuntimeParity (5) ✓ runtimeConfigVersion (5)
 Test Files  4 passed (4) | Tests  23 passed (23)
```

```
$ yarn test   # full suite — 26 files / 45 tests FAILED, all environmental
 Test Files  26 failed | 166 passed (192)
      Tests  45 failed | 2773 passed | 4 skipped (2822)
```
Every failure is a missing gitignored/untracked live file absent in a fresh worktree (CLAUDE.md, AGENTS.md, .omp/config.yml, .ukit/*, docs/WORKLOG_ARCHIVE.md, .codex/README.md) — e.g. `ENOENT: .../task-002/CLAUDE.md`, `'.omp/config.yml missing (gitignored)'`, `archive file missing`. Zero failures mention ompRole/modelTiers/orchestration/runtimeConfig (grep on full log: 0 matches). Same failure set reproduced identically across two full-suite runs.

### Note

- `.ukit/storage/config.json` is gitignored and absent in the worktree. For test execution I copied the main repo's live config into the worktree and applied the identical ompRole additions (lite→smol, code→default, smart→slow, vision→vision) so tests 4b/8/11 could run; the file is untracked and was NOT committed. Orchestrator must resync the real live `.ukit/storage/config.json` in the main checkout (equivalent of `ukit update` output).
- Changed files committed on branch `handoff/task-002` (commit f26b974f): `src/core/runtimeConfig.js`, `templates/ukit/storage/config.json`, `tests/handoff/cycle4/config-orchestration.test.mjs`.
- `validateConfig` accepts the new field (runtimeConfig tests all green; no schema rejection).


---

## Reviewer Verdict

- VERDICT: approved
- REVIEWER_MODEL: claude-opus-5 (unic-smart — matches `handoff.reviewer.model`)
- EXECUTOR_MODEL: claude-sonnet-4-6 (differs — model-isolation contract satisfied)
- VERIFICATION_RERUN: PASS — `node tests/handoff/cycle4/config-orchestration.test.mjs` → `config-orchestration OK`; `yarn vitest run tests/core/runtimeConfig.test.js` → 36/36 green; full `yarn test` in main checkout → 192 files / 2937 tests, 0 failures (executor's 45 worktree ENOENT failures were worktree-environmental, confirmed absent here).

### FINDINGS

- critical: none.
- important: none.
- minor:
  1. `ompRole` is currently write-only metadata — no source consumer reads it yet. Matches task intent (canonical map for TASK-004 docs + future routing); not a defect.
  2. Executor's worktree full-suite failures (missing gitignored live files) do not reproduce in main checkout; live `.ukit/storage/config.json` resync confirmed — all 4 tiers carry correct ompRole values (lite→smol, code→default, smart→slow, vision→vision).

### Notes

- Diff verified: `src/core/runtimeConfig.js` adds `ompRole` to all 4 tiers with the required binding comment; vision `note`/`fallbackModel`/`capabilityTier` untouched; template `config.json` byte-consistent (mirror deep-equal green); Test 4b adds 8 assertions (4 tiers × 2 sources). Values cross-checked against `.omp/config.yml` `modelRoles:` keys — smol/default/slow/vision are the real omp-native role names.
- `validateConfig` accepts the new field (runtimeConfig suite green; additive key, no schema rejection).

NEXT_STATUS_FOR_INDEX: approved
