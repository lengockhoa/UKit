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

(chưa thực hiện)

---

## Reviewer Verdict

(chưa review)
