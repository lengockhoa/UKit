# TASK-016 — wall-clock watchdog hook: soft advisory, hard auto-split-and-continue

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 (P0 override), §3 (Watchdog), §4, §5, §7

## Goal

Measure wall-clock per in-flight handoff task and act at the approved budgets: soft overrun → visible
"checkpoint milestone now + split remainder" advisory; hard overrun → the P0-approved auto-split policy
(default `hardPolicy: "split"`): emit a VISIBLE split instruction (new `TASK-0xx-b` carrying unresolved
Acceptance Criteria + the last green milestone), keep the cycle running; `pause` stays selectable in
config. Everything fails open and stays inside the 4s hook-chain budget.

## Target Files

Committed truth:

- `templates/.claude/hooks/task-watchdog.sh` — (new) hook script, handoff-resume.sh skeleton: reads stdin JSON, `CLAUDE_PROJECT_DIR` fallback `$PWD`, embedded `node <<'NODE'` heredoc, `HOOK_DEADLINE_MS` 3s `setTimeout(...).unref()` self-kill, ALL I/O async, ALWAYS exit 0. Dispatch on `hook_event_name`: `Stop` → evaluate and map hard-trip to `{ decision: 'block', reason }` JSON; `PostToolUse` → NEVER emit `decision` (that would block the edit), advisory `systemMessage` only. Imports the runtime module via `pathToFileURL` like handoff-resume.sh does.
- `templates/.claude/ukit/runtime/task-watchdog.mjs` — (new) self-contained runtime module (no imports from `src/`, no sibling imports beyond `node:` builtins — `token-utils.mjs` is NOT required; use plain try/catch reads). Exports:
  - `DEFAULT_CONFIG = { taskBudgets: { S: { softMin: 8, hardMin: 15 }, M: { softMin: 15, hardMin: 30 }, L: { softMin: 25, hardMin: 45 }, hardPolicy: 'split' }, milestoneIntervalMin: 5 }`
  - `parseTaskFile(markdown)` → `{ id, status, size, lastProgressIso }` (`- Size:` line, `## Progress` newest ISO timestamp; minimal documented twin of TASK-015's parser — do not import it).
  - `evaluateBudgets({ tasks, state, now, config })` → per in_progress task `{ id, phase: 'ok'|'soft'|'hard', elapsedMin, lastGreenMin }`; elapsed = `now − state[id].firstSeen` (progress does NOT reset the clock); `hardBlocks[id]` counter read from state.
  - `loadConfig(configPath)` → deep-merge of `.ukit/storage/config.json` `handoff` over `DEFAULT_CONFIG`; any read/parse error → `DEFAULT_CONFIG` (fail-open; existing installs lack the new keys until rerun install).
  - `readState`/`writeState` on `.ukit/storage/cache/task-watchdog/state.json` — `{ firstSeen: { [taskId]: epochMs }, hardBlocks: { [taskId]: number } }`; any error → treat as empty, never throw.
- `templates/.claude/settings.json` — add the watchdog to `hooks.Stop` array (second entry) and to the `hooks.PostToolUse` `Edit|Write` matcher array (third entry), both `\"$CLAUDE_PROJECT_DIR/.claude/hooks/task-watchdog.sh\"`, `timeout: 4`.
- `manifests/platform.full.yaml` — new item next to `hook-handoff-resume`: `id: hook-task-watchdog`, `type: hook`, `sourceTemplate: .claude/hooks/task-watchdog.sh`, `targetPath: .claude/hooks/task-watchdog.sh`, `mergeStrategy: overwrite_with_backup`, `enabledByDefault: true`, `packs: [core]` (settingsHookCoverage fails without it).
- `templates/ukit/storage/config.json` — inside the existing `handoff` key add exactly: `"taskBudgets": { "S": { "softMin": 8, "hardMin": 15 }, "M": { "softMin": 15, "hardMin": 30 }, "L": { "softMin": 25, "hardMin": 45 }, "hardPolicy": "split" }, "milestoneIntervalMin": 5`.

Active mirrors (gitignored; hook + runtime + settings copies are made in the MAIN tree so live
behavior and active-reading suites pass; they never travel from worktrees):

- `.claude/hooks/task-watchdog.sh`, `.claude/ukit/runtime/task-watchdog.mjs`, `.claude/settings.json` — byte-identical copies.
- `.ukit/storage/config.json` — UNTRACKED, main tree only, CANNOT be edited from a worktree. Post-copy-back step (orchestrator or executor run in the main tree), exact command:
  `node -e "const fs=require('fs');const p='.ukit/storage/config.json';const c=JSON.parse(fs.readFileSync(p,'utf8'));c.handoff.taskBudgets={S:{softMin:8,hardMin:15},M:{softMin:15,hardMin:30},L:{softMin:25,hardMin:45},hardPolicy:'split'};c.handoff.milestoneIntervalMin=5;fs.writeFileSync(p,JSON.stringify(c,null,1)+'\n')"`

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | integration happy | hard trip on Stop → visible split instruction | sandbox project (`mkdtemp`, template hook + runtime copied in — handoffResumeHook pattern): task md `TASK-901.md` (neutral fixture id) with `- Status: in_progress`, size M, state `firstSeen = now − 31min`; spawn hook with Stop stdin JSON → exit 0, stdout parses as JSON with `decision === 'block'`, `reason` contains the task id, the literal `TASK-901-b`, and a last-green reference; state file records `hardBlocks['TASK-901'] === 1` | config.json in sandbox with `hardPolicy: 'split'` |
| 2 | edge boundary | soft zone advises, never blocks; hardMin itself trips nothing | elapsed 16min (M) → `systemMessage` present, NO `decision` key, exit 0; pure `evaluateBudgets` at elapsed exactly 30min → phase `soft`, not `hard` (strictly-beyond fails) | same sandbox, state firstSeen moved |
| 3 | edge policy | `hardPolicy: 'pause'` never blocks | elapsed 31min + pause config → stdout has visible pause `systemMessage`, no `decision` key | sandbox config edited |
| 4 | edge fail-open | missing config, missing state dir, garbage task md | no config.json, unwritable state path, task md `'junk'` → exit 0, stdout empty or harmless advisory, no stack trace on stderr exit path | degenerate sandbox |
| 5 | edge loop-cap | third hard evaluation degrades to advisory | state pre-seeded `hardBlocks['TASK-901'] === 2`, elapsed 31min → `systemMessage` advisory, NO `decision` (no infinite block loop) | state fixture |
| 6 | contract guard | PostToolUse must never block an edit | same hard-tripped task, event `PostToolUse` with `tool_name: Edit` → stdout contains NO `decision` key, advisory only | sandbox from case 1 |
| 7 | wiring smoke | unknown/missing event degrades silently | stdin `{}` or non-Stop/PostToolUse event → exit 0, empty stdout, state untouched | minimal sandbox |

## Test Files

- `tests/hooks/taskWatchdog.test.js` — (new) all 7 cases; `spawnSync('bash', [hookPath])` with stdin JSON in a `mkdtemp` sandbox, copying the hook from `templates/.claude/hooks/` and the runtime from `templates/.claude/ukit/runtime/` exactly like `tests/hooks/handoffResumeHook.test.js` — reads committed templates only, so it is worktree-safe.

## Verification Commands

```bash
yarn vitest run tests/hooks/taskWatchdog.test.js
```

Main tree, after copy-back AND after the `.ukit/storage/config.json` sync command above (both read
gitignored active paths; ENOENT inside worktrees is environmental — C11 learning):

```bash
yarn vitest run tests/manifest/settingsHookCoverage.test.js tests/consistency/configDocsSync.test.js
```

No lint/typecheck script exists in this repo (PLAN §5) — nothing to add.

## Acceptance Criteria

- [ ] All 7 test cases pass via the command above (RED first — no `task-watchdog.sh` exists today).
- [ ] Hook + runtime module byte-identical between `templates/` and active `.claude/` copies; hook is chmod +x.
- [ ] Settings wiring present in BOTH copies and the manifest item exists — `settingsHookCoverage` green in main tree.
- [ ] Config seed carries the approved budgets verbatim (S 8/15, M 15/30, L 25/45, `milestoneIntervalMin: 5`, `hardPolicy: 'split'`); main-tree `.ukit/storage/config.json` synced post-copy-back and `configDocsSync` green in main tree.
- [ ] Watchdog never imports `execution-ledger.mjs` and never writes outside `.ukit/storage/cache/task-watchdog/`; completion-gate behavior untouched (`tests/hooks/executionLedgerCli.test.js` still passes in the full-suite gate).
- [ ] Every output path exits 0; no output path can block a PostToolUse edit.
- [ ] CHANGELOG/version: N/A this cycle (PLAN §2).
- [ ] Reviewer verdict appended; reviewer model differs from EXECUTOR_MODEL.

## Dependencies

- (none)

## Interfaces

- Consumes: the `## Progress` entry format and `- Size: S|M|L` header field from the task template (TASK-015, by convention — TASK-015's task file specifies the format; parser re-implemented locally because shipped runtime twins cannot import `src/`). Config keys `handoff.taskBudgets` / `handoff.milestoneIntervalMin` / `handoff.taskBudgets.hardPolicy` seeded by this same task.
- Produces: hook contract — Stop stdin JSON in, JSON stdout out (`decision`/`reason` only on Stop + hard trip under split policy; `systemMessage` advisories otherwise), always exit 0; state contract — `.ukit/storage/cache/task-watchdog/state.json` `{ firstSeen, hardBlocks }`. No other module in this cycle imports the runtime module.

---

## Discussion

### 2026-09-12 · planner · bao-opus
Grounded corrections recorded in PLAN §3 apply here. (1) The C12 brief suggested generating defaults
in `src/core/runtimeConfig.js` — verified false for this repo: `buildDefaultRuntimeConfig()` has no
`handoff` key; the handoff section is seeded by `templates/ukit/storage/config.json` and merged via
`mergeObjects`. So defaults live in the seed + identical fail-open constants in the module, and
`runtimeConfig.js` stays untouched (zero blast radius on `executionContractSync`). (2) Per-task
`started_at` does NOT go into `execution-ledger.mjs` — that ledger is session-keyed turn evidence; a
task-keyed wall-clock state has the wrong shape for it, and keeping it out avoids touching the 963-line
stop gate. (3) "Auto-split and continue" is implemented as Stop-hook `decision: 'block'` with the split
instruction as reason: blocking the orchestrator's stop IS the continue mechanism the same way the
completion gate forces continuations; the executor/orchestrator performs the actual cut next turn
following the instruction. The 2-per-task block cap is the loop guard; after it the hook degrades to
advisory — an honest failure of enforcement is better than a wedged pipeline. (4) The hard clock does
not reset on Progress appends on purpose: trickling entries every 4 minutes must not buy an unlimited
task; the newest Progress timestamp is used only to name the last green milestone in messages.

(chưa có comment khác)

---

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. -->
<!-- Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report. -->
