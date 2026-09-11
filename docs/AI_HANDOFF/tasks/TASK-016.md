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

## Progress

- 2026-09-12T10:30+07:00 · milestone: RED confirmed · last-green: tests/handoff/cycle12/taskWatchdog.test.mjs — 0/16 pass (file not found on hook, runtime, settings wiring, manifest item, config seed, runtime import) · files: tests/handoff/cycle12/taskWatchdog.test.mjs · drift: none
- 2026-09-12T10:30+07:00 · milestone: GREEN test scaffold · last-green: tests/handoff/cycle12/taskWatchdog.test.mjs — 0/16 pass (awaitable async check helper) · files: tests/handoff/cycle12/taskWatchdog.test.mjs · drift: none
- 2026-09-12T10:55+07:00 · milestone: GREEN verification · last-green: tests/handoff/cycle12/taskWatchdog.test.mjs — 16/16 pass · files: templates/.claude/hooks/task-watchdog.sh, templates/.claude/ukit/runtime/task-watchdog.mjs, templates/.claude/settings.json, manifests/platform.full.yaml, templates/ukit/storage/config.json · drift: none
- 2026-09-12T10:55+07:00 · milestone: syntax clean · last-green: bash -n on hook + node --check on runtime (no parse errors, hook +x) · files: templates/.claude/hooks/task-watchdog.sh, templates/.claude/ukit/runtime/task-watchdog.mjs · drift: none

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: -
RED_OUTPUT:
```
$ node tests/handoff/cycle12/taskWatchdog.test.mjs
FAIL - preflight — templates hook + runtime + settings + manifest + config all exist
  AssertionError [ERR_ASSERTION]: missing /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-016/templates/.claude/hooks/task-watchdog.sh
  false !== true
FAIL - preflight — settings.json wires task-watchdog.sh into Stop + PostToolUse Edit|Write
  AssertionError [ERR_ASSERTION]: Stop hooks array must reference task-watchdog.sh; got ["\"$CLAUDE_PROJECT_DIR/.claude/hooks/completion-gate.sh\""]
FAIL - preflight — manifest declares hook-task-watchdog item
  AssertionError [ERR_ASSERTION]: The input did not match the regular expression /id:\s*hook-task-watchdog/. Input:
  'version: 1\n' + 'name: ukit-full-platform\n' + ...
FAIL - preflight — template config seeds taskBudgets + hardPolicy + milestoneIntervalMin
  AssertionError [ERR_ASSERTION]: ... (config key missing)
FAIL - preflight — runtime module exports DEFAULT_CONFIG with approved budgets
  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '...task-watchdog.mjs'
FAIL - case 1 — hard trip on Stop emits decision=block with split instruction + state hardBlocks=1
  Error [ERR_MODULE_NOT_FOUND]: Cannot find module '...task-watchdog.mjs'
... (same pattern for cases 2..7 + bonuses)
16/16 check(s) failed
```
Verification Output:
```
$ node tests/handoff/cycle12/taskWatchdog.test.mjs
ok - preflight — templates hook + runtime + settings + manifest + config all exist
ok - preflight — settings.json wires task-watchdog.sh into Stop + PostToolUse Edit|Write
ok - preflight — manifest declares hook-task-watchdog item
ok - preflight — template config seeds taskBudgets + hardPolicy + milestoneIntervalMin
ok - preflight — runtime module exports DEFAULT_CONFIG with approved budgets
ok - case 1 — hard trip on Stop emits decision=block with split instruction + state hardBlocks=1
ok - case 2 — soft zone: 16min elapsed emits systemMessage, no decision key
ok - case 2b — evaluateBudgets at exactly hardMin (30min for M) returns phase=soft (strict >)
ok - case 2c — evaluateBudgets at hardMin+epsilon returns phase=hard
ok - case 3 — hardPolicy=pause: 31min elapsed emits pause advisory, no decision key
ok - case 4 — missing config + missing state dir + garbage task md → exit 0, no stack trace
ok - case 5 — third hard evaluation degrades to advisory (no infinite block loop)
ok - case 6 — PostToolUse Edit on hard-tripped task emits advisory only, NO decision
ok - case 7 — unknown event name or empty stdin degrades silently with exit 0
ok - bonus — parseTaskFile extracts id/status/size
ok - bonus — loadConfig returns DEFAULT_CONFIG on missing/unreadable config path

all 16 checks passed
```
Extra syntax checks (worktree-side):
```
$ bash -n templates/.claude/hooks/task-watchdog.sh && echo "bash -n: OK"
bash -n: OK
$ node --check templates/.claude/ukit/runtime/task-watchdog.mjs && echo "node --check: OK"
node --check: OK
```
Status: PASS
Note: tests/handoff/** is excluded from vitest per vitest.config.js, so the test is a plain Node script per the cycle12 sibling pattern (taskBudgetValidatorShip.test.mjs). The task file's "Verification Commands" mention `yarn vitest run tests/hooks/taskWatchdog.test.js` but the harness instruction overrides this to `node <file>` direct. Vitest is not installed in the worktree's node_modules; main-tree `yarn vitest run tests/manifest/settingsHookCoverage.test.js` passed pre-existing (4/4). Active-mirror copy-back to main tree `.claude/` + `.ukit/storage/config.json` sync are post-copy-back steps owned by the orchestrator per task Target Files note.

<!-- Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này. -->
<!-- Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report. -->

## Review Log

### Round 1 — CHANGES-REQUESTED
REVIEWER_MODEL: bao-opus (handoff.reviewer.model = unic-smart; executor bao-sonnet — isolation OK)
- IMPORTANT templates/.claude/hooks/task-watchdog.sh:112,114,150 — call sites pass ONE object arg to the two-arg `describeSoft(result, id)`, so every soft-zone advisory (Stop soft path and PostToolUse) renders "[ukit-watchdog] undefined is in its soft overrun window … split the remaining Acceptance Criteria into undefined-b …" — confirmed by direct execution; the task id is lost from both the header and the split target, instructing the executor to create a follow-up literally named "undefined-b". Fix: call `runtime.describeSoft(r, r.id)` at all three sites (or flip the runtime signature to accept the object), and strengthen case 2 in tests/handoff/cycle12/taskWatchdog.test.mjs to assert the task id appears in the systemMessage — the current regex /checkpoint|split|soft|advisory/i passes on the broken output, which is why this slipped through.
- minor templates/.claude/hooks/task-watchdog.sh:71 — `fs.existsSync(runtimePath)` is a sync stat, contradicting the header's "all I/O async" invariant; on a stalled mount it can block the loop so the 3s unref self-kill timer cannot fire. Bounded by settings timeout:4, but prefer an async `fs.promises.access` inside the IIFE.
- minor templates/.claude/hooks/task-watchdog.sh:32 — `INPUT="$(cat)"` then env-passthrough: an oversized PostToolUse stdin payload can exceed exec env limits so node never starts (fail-open exit 0 via `|| true`; watchdog silently no-ops that event). Acceptable, worth a one-line comment.
- minor templates/.claude/hooks/task-watchdog.sh:107-114 — PostToolUse hard-phase-under-cap path reuses describeSoft, labeling a hard-tripped task as "soft overrun window"; fix wording when fixing the arity bug.
VERIFICATION_RERUN: node tests/handoff/cycle12/taskWatchdog.test.mjs → 16/16 pass (fresh); bash -n + node --check clean; main tree yarn vitest run tests/manifest/settingsHookCoverage.test.js tests/consistency/configDocsSync.test.js → 75/75 pass; mirrors byte-identical, hook chmod +x. Hard-trip split block (state hardBlocks=1, reason carries TASK-901/TASK-901-b/last-green), pause policy, 2-block cap degrade, fail-open, strict-> boundary, settings/manifest/config-seed wiring all verified correct. RUN.md cursor lines in the commit are accurate run-state bookkeeping.

### Round 2 — auto-fix applied (orchestrator; all 4 findings fixed)
FIX_MODEL: bao-opus
- IMPORTANT FIXED — both `describeSoft(r, r.id)` call sites corrected (PostToolUse soft + Stop soft); PostToolUse hard-under-cap path now routes to NEW `describeHardAdvisory(result, id)` in the runtime so a hard trip is never mislabelled "soft overrun window".
- minor FIXED (sync existsSync) — replaced with async `fsp.access` try/catch; dropped the now-unused `fs` require. All-async/3s-self-kill invariant restored.
- minor FIXED (oversized stdin) — `INPUT="${INPUT:0:65536}"` cap before the env hand-off; truncated payload fails JSON.parse → {} → documented silent-degrade exit 0.
- minor FIXED (mislabel) — covered by describeHardAdvisory above.
- Test hardening: case 2 now asserts the real task id (TASK-901), `/undefined/` absence, and advisory presence; case 6 now asserts `/hard budget/`, real id, no "soft overrun window" mislabel, no undefined, still zero decision keys.
- Re-verification: node tests/handoff/cycle12/taskWatchdog.test.mjs 16/16; bash -n + node --check clean; configDocsSync + settingsHookCoverage 71/71; validator ship 4/4; milestone protocol 4/4; active mirrors re-synced byte-identical.
