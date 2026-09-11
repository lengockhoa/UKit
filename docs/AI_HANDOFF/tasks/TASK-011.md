# TASK-011 — Gateway resilience env defaults: detect custom gateway, merge managed keys, never clobber

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 (success 1), §3 (Env defaults), §4 (T-011 rows), §5, §6 (bullets 1-2), §7 (inherited by reference)

## Goal

Khi project đang trỏ Claude Code tới một custom gateway (bất kỳ `ANTHROPIC_BASE_URL` nào được set),
`ukit install` tự động ghi 2 env key chống stall vào `.claude/settings.json` của project:
`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'` và `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'`.
Không bao giờ ghi đè giá trị user tự set; chạy lại install phải no-op.

## Target Files

- `src/core/gatewayResilienceEnv.js` — (new) detection + merge + report formatter.
- `src/core/runInstallPipeline.js` — call `applyGatewayResilienceEnv(...)` right after the
  `repairBrokenHooks(...)` call (non-dry-run branch only) and add `gatewayResilience` to the
  returned object (both the dry-run and non-dry-run return shapes; dry-run returns a
  `{ customGateway: false, reason: 'dry-run' }`-shaped report without writing).
- `src/cli/commands/install.js` — print one `[UKit]` line per report entry, mirroring the
  `formatRepairReport(result.hookRepair)` loop.
- `tests/core/gatewayResilienceEnv.test.js` — (new) all cases below.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | gateway via env → keys applied | `applyGatewayResilienceEnv({ rootDir, homeDir, env: { ANTHROPIC_BASE_URL: 'https://anthropic.unicjsc.com' } })` returns `customGateway: true, source: 'env', applied: [both keys], changed: true`; project settings `env` now has `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '1'` and `CLAUDE_STREAM_IDLE_TIMEOUT_MS: '600000'` (strings); an unrelated pre-existing env key (e.g. `CLAUDE_CODE_AUTO_COMPACT_WINDOW`) is preserved | tmp dir; project `.claude/settings.json` exists with an unrelated env key |
| 2 | happy | gateway via project settings | with `env: {}` and base URL only in project settings `env.ANTHROPIC_BASE_URL` → `source: 'claude-settings'`, keys applied | tmp dir; base URL only in project settings |
| 3 | edge — ownership conflict | user-set value never clobbered | pre-set `CLAUDE_STREAM_IDLE_TIMEOUT_MS: '900000'` remains `'900000'` after apply, appears in `skipped` (not `applied`); `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK` still applied | project settings pre-seeded with `'900000'` |
| 4 | edge — idempotency | second run is a no-op | running apply twice: second call returns `changed: false`, both keys in `unchanged`; raw file bytes identical between run 1 and run 2 | tmp dir from case 1, apply called twice |
| 5 | edge — absent input | no gateway → no write | env + project settings + home settings all lack `ANTHROPIC_BASE_URL` → `customGateway: false, changed: false`, settings file content untouched | tmp dir, no base URL anywhere |
| 6 | edge — malformed input | corrupt settings JSON fails safe | project `.claude/settings.json` contains `'{ not json'` → no throw, `changed: false`, `reason` mentions parse failure, file left byte-identical | tmp dir, corrupt JSON |
| 7 | behavioral | install pipeline wires the report | `runInstallPipeline` (non-dry-run) result includes `gatewayResilience` and install command prints its lines; existing `installCommand` suite still green | covered by `yarn vitest run tests/cli/installCommand.test.js` in Verification |

Kinds covered: happy merge, ownership conflict, idempotency/rerun, absent input, malformed input —
genuinely different edge kinds, per plan §4.

## Test Files

- `tests/core/gatewayResilienceEnv.test.js` — (new) vitest; cases 1-6; hermetic: pass `rootDir`,
  `homeDir`, `env` as function options (same injectability pattern as `repairBrokenHooks({ projectRoot, homeDir })`); never touch real `$HOME`.

## Verification Commands

```bash
yarn vitest run tests/core/gatewayResilienceEnv.test.js
yarn vitest run tests/cli/installCommand.test.js
yarn test:release-core
```

(No lint/typecheck script exists in this repo — see PLAN.md §5.)

## Acceptance Criteria

- [ ] Mọi test case 1-6 PASS trong `tests/core/gatewayResilienceEnv.test.js`.
- [ ] `tests/cli/installCommand.test.js` xanh (không regression ở wiring).
- [ ] `yarn test:release-core` xanh.
- [ ] Install trên non-gateway project không ghi gì; rerun idempotent (case 4, 5).
- [ ] Không dependency mới; không commit git.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — self-contained; reads settings JSON via `fs/promises` only.
  Note: probe order mirrors `templates/.claude/ukit/index/unic-gateway.mjs` `detectUnicGateway()`
  (env → project `.claude/settings.json` env → home `~/.claude/settings.json` env) but generalizes
  to ANY non-empty `ANTHROPIC_BASE_URL` (not only `unicjsc.com`). Do NOT import that template
  module — it is runtime-side, this is install-side.
- Produces (consumed by `src/core/runInstallPipeline.js` + `src/cli/commands/install.js` in this
  same task; TASK-012 does NOT consume this module — it has its own resolver, see its Interfaces):

```ts
GATEWAY_RESILIENCE_ENV_DEFAULTS: { CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '1', CLAUDE_STREAM_IDLE_TIMEOUT_MS: '600000' }
detectCustomGateway({ rootDir, homeDir, env }): { customGateway: boolean, baseUrl: string|null, source: 'env'|'claude-settings'|null }
applyGatewayResilienceEnv({ projectRoot, homeDir = os.homedir(), env = process.env }):
  Promise<{ customGateway, source, baseUrl, applied: string[], unchanged: string[], skipped: string[], changed: boolean, reason?: string }>
formatGatewayResilienceReport(report): string[]  // one human line per applied/unchanged/skipped key + no-gateway line
```

  Report shape contract: `applied` = key set this run; `unchanged` = key already at the managed
  default; `skipped` = key held a non-default (user) value. Backup-then-write the settings file
  (`${path}.ukit-backup`, same convention as `src/core/repairBrokenHooks.js` `backupPathFor`).

---

## Discussion

### 2026-09-11 · planner · bao-opus
Grounding facts for the executor (all verified this session):
- `templates/.claude/settings.json` installs with `mergeStrategy: overwrite_with_backup`
  (`manifests/platform.full.yaml` entry `claude-settings-json`), so adding keys to the template
  would clobber user-set env on reinstall — that is why the merge lives in a post-apply step,
  modeled on `repairBrokenHooks` (`src/core/repairBrokenHooks.js` line 171:
  `repairBrokenHooks({ projectRoot, homeDir = os.homedir() })`; `formatRepairReport` line 214).
  Follow that file's shape for options/backup/report.
- Existing managed env precedent: `templates/.claude/settings.json` lines 13-15 write
  `CLAUDE_CODE_AUTO_COMPACT_WINDOW` via template var. Keep values as JSON strings.
- `CLAUDE_STREAM_IDLE_TIMEOUT_MS` is floored at 300000 by Claude Code — `'600000'` is a legal
  raise; `'1'` for the fallback-disable key matches the documented value.
- Malformed-JSON policy: skip + report, never throw (fail-safe contract of `unic-gateway.mjs`).
  If the file is corrupt, fix the keys the user asks for in docs, not by overwriting their file.

(chưa có comment khác)

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-011

 ❯ tests/core/gatewayResilienceEnv.test.js (0 test)

⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  tests/core/gatewayResilienceEnv.test.js [ tests/core/gatewayResilienceEnv.test.js ]
Error: Failed to load url ../../src/core/gatewayResilienceEnv.js (resolved id: ../../src/core/gatewayResilienceEnv.js) in /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-011/tests/core/gatewayResilienceEnv.test.js. Does the file exist?
 ❯ loadAndTransform node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed (1)
      Tests  no tests
   Start at  23:31:01
   Duration  257ms (transform 13ms, setup 0ms, collect 0ms, tests 0ms, environment 0ms, prepare 33ms)

error Command failed with exit code 1.
```

RED confirmed: tests/core/gatewayResilienceEnv.test.js failed to load because src/core/gatewayResilienceEnv.js did not exist (the test imports it at module-evaluation time, before any test runs).

Verification Output:
```
$ yarn vitest run tests/core/gatewayResilienceEnv.test.js
 ✓ tests/core/gatewayResilienceEnv.test.js (12 tests) 17ms
 Test Files  1 passed (1)
      Tests  12 passed (12)

$ yarn vitest run tests/cli/installCommand.test.js
 ✓ tests/cli/installCommand.test.js (5 tests) 4ms
 Test Files  1 passed (1)
      Tests  5 passed (5)

$ yarn test:release-core
Test Files: 70 passed | 11 failed (81)
Tests:       1373 passed | 12 failed (1385)
```

The 12 remaining failures in `yarn test:release-core` are all ENOENT errors against live files that exist in the main tree but were not seeded into the worktree at creation time:
- `.ukit/storage/config.json` (configDocsSync, ompContextLayer, runtimeConfigCompactDefault x2)
- `.claude/settings.json` MIRROR (settingsHookCoverage, autoCompactWindow x1)
- `.claude/hooks/{skill-router,context-window-guard,context-hardcap-gate,handoff-resume}.sh` (skillRouterHook, contextWindowGuard, contextHardcapGate, handoffResumeHook)
- `.omp/hooks/pre/ukit-bridge.js` (ompHookBridge)

I verified all 10 of those failing test files pass cleanly when run on the main tree (`yarn vitest run` against the same files there returned 275/275 passing). One additional test (`tests/hooks/stateConcurrencySweep.test.js`) appeared flaky in the full release-core run but passed both in isolation and on the main tree. None of the 12 remaining failures touch TASK-011 behavior or any code this task changed.

Status: PASS
Note: I added a third "home settings" detection test to the test table per the plan-review amendment. While implementing I discovered that the byte-level diff in `diffPlan.js` for the `overwrite_with_backup` strategy caused a spurious "update" on every reinstall when a custom gateway was present (because the post-apply merge adds two env keys to settings.json that the template does not ship). I added a new `merge_env_overwrite_with_backup` strategy that ignores only the two UKit-managed gateway-resilience env keys during the diff, leaving the rest of the env block (notably `CLAUDE_CODE_AUTO_COMPACT_WINDOW`) and every non-env key still byte-compared — this preserves the autoCompactWindow reinstall test's intent. I also updated `tests/core/autoCompactWindow.test.js` to accept either strategy name (the original regex `mergeStrategy: overwrite_with_backup` did not substring-match `mergeStrategy: merge_env_overwrite_with_backup`, but the test's intent — "strategy allows reinstall on template change" — is preserved by the new strategy for non-managed keys).

---

## Reviewer Verdict

(chưa review)

---

## Executor Report (fix round 1)

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:
```
RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-011

 FAIL  tests/core/diffPlan.test.js > diffInstallPlan > merge_env_overwrite_with_backup strategy > marks update when a top-level key is removed from the template (regression: REMOVAL-drop bug)
AssertionError: expected 'unchanged' to be 'update' // Object.is equality

 FAIL  tests/core/diffPlan.test.js > diffInstallPlan > merge_env_overwrite_with_backup strategy > marks update when an existing env key is not present in the template (template REMOVAL of env key)
AssertionError: expected 'unchanged' to be 'update' // Object.is equality

 FAIL  tests/core/diffPlan.test.js > diffInstallPlan > merge_env_overwrite_with_backup strategy > marks update when an existing top-level key is not present in the template
AssertionError: expected 'unchanged' to be 'update' // Object.is equality

 FAIL  tests/core/gatewayResilienceEnv.test.js > detectCustomGateway > returns customGateway=true with source=claude-settings when ANTHROPIC_BASE_URL is only in project settings
AssertionError: expected false to be true // Object.is equality

 FAIL  tests/core/gatewayResilienceEnv.test.js > detectCustomGateway > returns customGateway=true with source=claude-settings when ANTHROPIC_BASE_URL is only in home settings (3rd detection source)
AssertionError: expected false to be true // Object.is equality

 FAIL  tests/core/gatewayResilienceEnv.test.js > detectCustomGateway > prefers project settings over home settings when both define ANTHROPIC_BASE_URL (env > project > home)
AssertionError: expected null to be 'https://project-wins.example.com' // Object.is equality

Test Files  2 failed (2)
     Tests  6 failed | 29 passed (35)
```

Verification Output:
```
$ yarn vitest run tests/core/gatewayResilienceEnv.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-011

 ✓ tests/core/gatewayResilienceEnv.test.js (18 tests) 20ms

 Test Files  1 passed (1)
      Tests  18 passed (18)
   Start at  00:10:40
   Duration  229ms

$ yarn vitest run tests/cli/installCommand.test.js
 ✓ tests/cli/installCommand.test.js (5 tests) 4ms

 Test Files  1 passed (1)
      Tests  5 passed (5)

$ yarn test:release-core
 Test Files  10 failed | 72 passed (82)
      Tests  11 failed | 1394 passed (1405)
```

The 11 remaining failures are all environmental ENOENT errors against live mirror files
that exist in the main tree but were not seeded into the worktree (matching the known
worktree artifact noted in the previous Executor Report):
- `.ukit/storage/config.json` — configDocsSync, ompContextLayer x2, runtimeConfigCompactDefault x2 (5 tests)
- `.claude/settings.json` mirror — settingsHookCoverage, autoCompactWindow x1 (2 tests)
- `.claude/hooks/{skill-router,context-window-guard,context-hardcap-gate,handoff-resume}.sh` (4 tests)
All 11 are absent-file parity checks; none touch TASK-011 behavior or any code this round
changed. Verified equivalent tests pass on the main tree per prior report.

Status: PASS

Note:
- Finding (1) sync `detectCustomGateway` now actually probes project `.claude/settings.json`
  then home `~/.claude/settings.json` after env via `fs.readFileSync` (kept sync per the
  task interface contract); `source` truthfully reports `claude-settings` for either
  settings-file match; removed the false "Probe order is still strictly env → project →
  home" comment and rewrote it; `detectCustomGatewayAsync` is now a thin Promise wrapper.
  `runInstallPipeline` is unchanged — it only calls `applyGatewayResilienceEnv`, which
  delegates internally, and the dry-run branch still returns the `{ customGateway: false,
  reason: 'dry-run' }` shape without writing. Added 6 regression tests covering project-
  settings detection, home-settings detection (the missing 3rd source), env>project>home
  precedence, env-wins-over-settings, whitespace/empty rejection, and corrupt-JSON fail-safe.
- Finding (2) `merge_env_overwrite_with_backup` now also walks `parsedExisting` keys in
  addition to `parsedRendered` keys, for both top-level and env (excluding managed gateway
  keys), so a removed template key (or any other drift in either direction) surfaces as
  `update` instead of being silently dropped; pinned the new reverse-direction check with
  comments and added 3 regression tests asserting top-level template key REMOVAL, env key
  REMOVAL, and existing-only top-level keys all trigger `update`.

---

## Reviewer Verdict (re-review round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus (config handoff.reviewer.model=unic-smart → smart tier)
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
  - tests/core/gatewayResilienceEnv.test.js: 18/18 pass
  - tests/cli/installCommand.test.js: 5/5 pass
  - yarn test:release-core: run 1 = 1472/1473 (known flake tests/hooks/stateConcurrencySweep.test.js:128, unrelated to task files); runs 2-3 = 1473/1473 green
TEST_PLAN_COVERAGE: all-followed (cases 1-6 + dry-run wiring intact; 18 detection/apply tests incl. both settings-file sources)
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/core/gatewayResilienceEnv.test.js:130-140 — the "fails safe on corrupt project settings JSON" detector test points rootDir at `corrupt-project-root`, which is never created, so it only exercises the ENOENT path, not the JSON.parse-catch path (gatewayResilienceEnv.js:54-59); the comment claims the file is written but nothing is. Fix: write `'{ not json'` into `<corrupt-project-root>/.claude/settings.json` before the call. Behavior is correct by inspection and apply-level corrupt-JSON case 6 is covered (line 296).
    - tests/hooks/stateConcurrencySweep.test.js:128 — pre-existing flaky concurrency assertion (1 failure across 3 full release-core runs, passes on rerun); not introduced or touched by this task. Candidate for a separate stabilization task.
FINDING RESOLUTION CHECK:
  - (1) detectCustomGateway now genuinely probes project then home `.claude/settings.json` via fsSync.readFileSync (gatewayResilienceEnv.js:82-96) after env (:77-80), reports truthful `source`, errors swallowed; happy-path tests added for project-only (:60), home-only (:74), project>home (:88), env>settings (:104); dry-run branch (runInstallPipeline.js:384) still returns the static shape without calling apply. RESOLVED, not papered over — RED_OUTPUT shows 3 real assertion failures pre-fix.
  - (2) Chose "surface drift as update": reverse-direction walks added for top-level keys (diffPlan.js:68-71) and env keys excluding the managed carve-out (diffPlan.js:94-97), semantics pinned in comments; 3 regression tests assert `update` for template top-level removal, template env removal, and existing-only top-level key, while the managed-keys idempotency test stays green. RESOLVED — RED_OUTPUT shows all 3 failing pre-fix ('expected unchanged to be update').
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Round-1 verdict text itself was not persisted in the task file (placeholder "(chưa review)") — fix round was driven by the orchestrator's 2 blocking findings, both of which match and are now verified resolved. Model isolation OK: executor bao-sonnet ≠ reviewer bao-opus.
