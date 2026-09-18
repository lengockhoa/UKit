# Lane-D audit — wiring / settings / manifest / RUN.md consumers / config defaults

- Task: TASK-063 (cycle C22) · Auditor: claude-code · Date: 2026-09-18
- Surface audited: `.claude/settings.json` + `.claude/settings.local.json`,
  `templates/.claude/settings.json`, `templates/.omp/config.yml` + `.omp/config.yml`,
  `.omp/hooks/pre/ukit-bridge.js` (event map + chain budget, wiring side),
  `manifests/platform.full.yaml` (1795 lines, 141 unique sourceTemplates),
  all `Phase:`/RUN.md readers, `.ukit/storage/config.json` vs `templates/ukit/storage/config.json`
  vs code defaults, `templates/.claude`↔`.claude` + `templates/.omp`↔`.omp` drift.
- Hygiene: greps excluded `**/.ukit/backups/**`, `**/*.bak`; no `.bak`-sourced evidence.
  `git status --porcelain` clean for shipped source — only this file added.

## Findings register

| Finding | Status | Surface | Symptom | Root cause | Evidence |
|---|---|---|---|---|---|
| LD-01 — auto-allow-bash worst-case internal budget (13s) exceeds registered timeout (12s) | confirmed | `.claude/settings.json` `PreToolUse/Bash → auto-allow-bash.sh timeout:12` vs `.claude/hooks/auto-allow-bash.sh:35` (`UKIT_HOOK_STAGE_MS` default 2000) + `:66-68` jq-fallback `node -e` block (deadline 3000, armed at :68) + `:145-147` main block (deadline 8000, `unref()` :147) | silent-kill → orphan node child; mid-eval loss of the auto-allow decision | The jq-fallback parse block at :62-77 runs unconditionally when `jq` is absent — the file's own comment at :61-62 says "jq is absent on stock macOS", so on the supported platform the sequential worst case is 2000+3000+8000 = **13000ms > 12000ms** registered. C21-05's fix raised the timeout but only counted stage+main, missing the pre-block. | settings.json timeout `12`; deadline math `:35`/`:68`/`:147`; template twin identical (byte-parity per lane A). No repro needed — arithmetic on shipped constants. |
| LD-02 — skill-router worst-case internal budget (up to 14s+) exceeds registered timeout (8s) | confirmed | `.claude/settings.json` `PreToolUse Edit\|Write` + `UserPromptSubmit → skill-router.sh timeout:8` vs `.claude/hooks/skill-router.sh:36` (stage 2000) + `:68-71` orchestration pre-block (deadline 3000) + `:109-115` worktree pre-block (3000) + `:150-155` sidechain pre-block (3000) + `:187-188` main block (3000) + `:3104` unbounded `node compact-threshold.mjs prompt` child (lane-B B-11) | silent-kill → orphan; routing hint + compact-pressure bookkeeping dropped mid-pass | Four sequential node blocks each arm their own 3000ms deadline. The orchestration pre-block at :66-68 fires whenever the payload contains `<system-reminder>` — **every real prompt in this harness carries one**, so the common path is already 2000+3000+3000 = 8000 = host timeout (zero margin); a worktree or subagent payload pushes worst case to 11000, all-four to 14000, plus the unbounded threshold child after `NODE` ends at :3095. C21-05 counted only the single main deadline. | block map: `:68` (INTERNAL_ORCHESTRATION node -e), `:109`, `:150` guarded `node -e`, `:173` heredoc main; each armed `setTimeout(..., 3000).unref()` at `:71`/`:115`/`:155`/`:188`; spawn at `:3104` post-block. |
| LD-03 — stale-spec-guard internal budget equals registered timeout (zero margin) | confirmed | `.claude/settings.json` `PreToolUse Edit\|Write → stale-spec-guard.sh timeout:8` vs `.claude/hooks/stale-spec-guard.sh:35` (stage 2000) + `:76-87` worktree pre-check `node -e` (deadline 3000, `exit(1)` at :84 — C21-06 fail-open posture) + `:106` main `node stale-spec-check.mjs` (`UKIT_HOOK_DEADLINE_MS:-3000`) | boundary kill: host SIGKILL lands exactly when the internal deadline fires → degrade path cannot emit | Worst case 2000+3000+3000 = **8000 = registered 8000** — the contract requires timeout to *exceed* internal deadline+stage; at equality the host and the last deadline race and the kill can land before the main block's exit/cleanup. Conditional on a `.worktrees/` payload + slow stage, but the margin must cover worst case (C21-05 fix spec). | `:35` stage; pre-check deadline `:84`; main deadline env `:106`; timeout `8` in both settings files. |
| LD-04 — omp chain child budget (4000ms) is below every staged hook's internal worst case (5000-10000ms) | confirmed | `.claude/ukit/runtime/hook-chain-budget.mjs:26` `child: UKIT_HOOK_CHILD_BUDGET_MS fallback 4000` → consumed at `.claude/ukit/runtime/hook-chain-runner.mjs:102` `deadlineMs: Math.min(childBudgetMs, remainingMs)`; children spawned at `:97-104` with `env: {...process.env, CLAUDE_PROJECT_DIR}` — **no UKIT_HOOK_STAGE_MS/DEADLINE_MS override** | silent-kill (recorded `failureKind:'timeout'`); on the `tool_call` chain the killed script is a FAIL_CLOSED gate → tool call blocked | On omp every `.sh` child still stages stdin (default 2000) + arms node deadline 3000-8000 → internal worst case 5000ms (most gates) to 10000ms (auto-allow/vision/compress/auto-prune/reset) vs a 4000ms child deadline. A slow stdin producer or stalled mount makes the runner kill a legally-running hook mid-evaluation — same class as fixed C21-05, on the omp transport the C21-05 fix never touched. Constants only; defaults apply because the runner passes no override env. | `hook-chain-budget.mjs:24-27` specs; `hook-chain-runner.mjs:74,:97-104`; per-hook stage/deadline table below. Fix file is lane B (`hook-chain-budget.mjs`/`hook-chain-runner.mjs`) or lane A (stage budget on omp) — cross-lane note below. |
| LD-05 — installed `.claude/settings.json` carries 2 env keys absent from template | suspect | `.claude/settings.json:14-16` `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK:'0'` + `CLAUDE_STREAM_IDLE_TIMEOUT_MS:'120000'` vs `templates/.claude/settings.json` (only `{{compact.autoCompactWindow}}`) | drift (benign posture today) | Keys are written by `src/core/gatewayResilienceEnv.js:34-35` (managed gateway posture) — intentional installer behavior, not a stale copy; but template↔installed drift means a fresh `ukit install` that skips the resilience-env path would silently lose the managed posture. Whether install always applies gatewayResilienceEnv is lane-C code; verified only that the source exists and values match. | `diff` output; `src/core/gatewayResilienceEnv.js:34-35` exact values. Classify suspect — installer coverage unverified from lane D. |
| LD-06 — omp bridge has no `completion-gate.sh`; `session_stop` uses a parallel `evaluateCompletion` instead | suspect | `.omp/hooks/pre/ukit-bridge.js:33-61` HOOK_EVENT_MAP (no stop entry) + `:894` `pi.on('session_stop', …runSessionStop)` → `:823` `runSessionStop` calls `evaluateCompletion({state, ledger})` in-process | silent divergence risk: two stop-gate implementations (claude `completion-gate.sh`→`stop-coordinator.mjs` vs bridge-local `evaluateCompletion`) | omp cannot spawn the Stop-shaped hook the same way; the bridge reimplements the gate. If `evaluateCompletion`'s rules drift from `stop-coordinator.mjs` (e.g., SUS-07 crash-streak handling, RUN.md cursor lane), the two harnesses disagree on when a session may stop. No divergence proven — the parallel implementation is documented intent (PLAN.md §3 D4 note at :843) — but it is a second gate to keep in sync, and lane-A SUS-07's fix must land in BOTH places or the crash-block-forever bug persists on omp. | `ukit-bridge.js:33-61,:823-860,:894`; no `completion-gate` string anywhere under `.omp/`. Flag for consolidation with lane-A SUS-07 fix. |
| LD-07 — `.codex` adapter drift: `Only in .codex: README.md`, settings.json differs (no hooks at all) | cleared (by design) | `.codex/settings.json` has no `hooks` key — top-level keys are `profile/version/packageManager/indexCache/...` | — | codex settings is a UKit metadata file, not a hook registration file; `.codex/{agents,skills,ukit}` are symlinks to `.claude/` (verified). Codex harness has no hook surface here — not a missing registration. | `ls -la .codex`; `python3` key dump. |

## Registration ↔ shipped-script parity (test 1)

- All 21 shipped `.sh` scripts are registered in `.claude/settings.json` AND
  `templates/.claude/settings.json` (grep parity, both files — 22 command entries
  each; `session-start.md` is a doc, correctly unregistered).
- No registered command points at a nonexistent script; no script is registered
  on the wrong event family (checked each `hook_event_name`/matcher pairing
  against the hook's own payload handling).
- `verification-guard.sh` registered `PreToolUse/Bash timeout:8` (C21-16 holds)
  AND present in omp `HOOK_EVENT_MAP.tool_call.Bash` (:50) + `ADVISORY_SCRIPTS` (:106).
- omp `HOOK_EVENT_MAP` mirrors every settings.json event→script row 1:1 except
  `Stop` (omp uses in-process `evaluateCompletion` — see LD-06) — parity holds.

## Per-hook budget table (stage=UKIT_HOOK_STAGE_MS default 2000; deadline=UKIT_HOOK_DEADLINE_MS default)

| Hook | Host timeout | Sequential internal worst case | Margin |
|---|---|---|---|
| sensitive-data-guard.sh | 8 | 2000+3000=5000 | +3000 ok |
| protect-files.sh | 8 | 5000 | +3000 ok |
| stale-spec-guard.sh | 8 | 2000+3000+3000=**8000** | **0 → LD-03** |
| pre-edit-backup.sh | 8 | 5000 | +3000 ok |
| skill-router.sh | 8 | 2000+3000+3000+3000+3000=**14000** (+unbounded child) | **−6000 → LD-02** |
| handoff-model-guard.sh | 8 | 5000 | +3000 ok |
| context-hardcap-gate.sh | 8 | 5000 | +3000 ok |
| auto-allow-bash.sh | 12 | 2000+3000+8000=**13000** (jq absent = stock macOS) | **−1000 → LD-01** |
| block-dangerous.sh | 8 | 5000 | +3000 ok |
| verification-guard.sh | 8 | 5000 | +3000 ok |
| record-execution.sh | 8 | 5000 | +3000 ok |
| post-edit-verify.sh | 8 | 5000 | +3000 ok |
| task-watchdog.sh | 8 | 5000 | +3000 ok |
| compress-output.sh | 12 | 2000+8000=10000 | +2000 ok |
| vision-router.sh | 12 | 2000+8000=10000 | +2000 ok |
| context-window-guard.sh | 10 | 5000 | +5000 ok |
| completion-gate.sh | 8 | 2000+3000=5000 nominal; coordinator spawn unbounded (lane-A LA-05) | nominal ok; LA-05 |
| reinject-context.sh | 8 | 2000+3000=5000 | +3000 ok |
| project-important.sh | 8 | 5000 | +3000 ok |
| auto-prune-bash.sh | 12 | 8000 (single node block, no staged read) | +4000 ok |
| reset-compact-pressure.sh | 12 | 8000 | +4000 ok |
| handoff-resume.sh | 8 | 5000 | +3000 ok |
| omp chain child (all staged hooks) | 4000 child / 10000-16000 chain | 5000-10000 per script | **−1000..−6000 → LD-04** |

## RUN.md `Phase:` consumer census (test 2 — C21-15 re-verify)

Exactly **4** readers of `docs/AI_HANDOFF/RUN.md`; all treat `done|blocked` as terminal:

| Consumer | Site | Terminal check | Verdict |
|---|---|---|---|
| `.claude/ukit/runtime/stop-coordinator.mjs` | `:447` parse, `:507-509` `!phase \|\| /^done\b/i \|\| /^blocked\b/i → {kind:'none'}` | done+blocked terminal | verified-clean |
| `.claude/hooks/handoff-resume.sh` | `:145` `field('Phase')`, `:148` `!phase \|\| /^(done\|blocked)\b/i → emitOrdinaryResume + exit 0` | done+blocked terminal | verified-clean |
| `.claude/hooks/context-hardcap-gate.sh` | `:133-134` `match(/^Phase:/)` + `/^(done\|blocked)\b/i → return null` | done+blocked terminal | verified-clean |
| `.claude/hooks/context-window-guard.sh` | `:398-399` identical pattern | done+blocked terminal | verified-clean |

Census method: `grep -rln "AI_HANDOFF/RUN\|RUN\.md\|runCursorFile" src .claude/ukit .omp .claude/hooks tests`
→ only the 4 consumers (+ `.omp/RULES.md` doc mention + tests). No 5th `Phase:` reader.
Other "Phase" hits are compact-pressure phases / task-file phases / code comments — not RUN.md
consumers. `handoff-model-guard.sh:140-283` "Phase" refs are handoff-workflow phases in task
files, not RUN.md cursor reads. **C21-15: verified-clean.** Live RUN.md currently `Phase: 3`
(non-terminal) — consumers correctly treat it as in-flight.

## Manifest completeness (test 4 — C21-14 re-verify)

- 141 unique `sourceTemplate` values; all resolve — files under `templates/` exist,
  non-file entries verified as existing directories (`.claude/agents`, `.claude/skills*`,
  `.claude/ukit*`, `docs/AI_HANDOFF`, `ukit/storage/*` — dir-copy items).
- `task-budget-validator.mjs`: manifest item `ukit-index-task-budget-validator-script`
  at `manifests/platform.full.yaml:1556-1564`; file present in BOTH
  `templates/.claude/ukit/index/` and installed `.claude/ukit/index/` → **C21-14 verified-clean.**
- Every `templates/.claude/hooks/*` file has a manifest entry (no NOT-IN-MANIFEST output).
- Every `templates/.claude/ukit/index/*.mjs` has a manifest entry; `runtime/` ships via
  dir-copy item `ukit-runtime-scripts` (:1232) — no gaps found.

## `.ukit/storage/config.json` defaults drift (C21-17 re-verify)

- `diff templates/ukit/storage/config.json .ukit/storage/config.json` → only
  `version: {{ukit.version}}` → `2.6.3` (install render). **Zero defaults drift.**
- `subagents.decisionPolicy.decisions` contains `codex-context-budget` → **C21-17 verified-clean.**
- `compact.tokenThreshold:150000` + `hardCapTokens:500000` + `autoCompactWindowRatio:0.7` →
  derived `autoCompactWindow=350000` matches BOTH `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` in
  installed settings.json AND `compaction.thresholdTokens:350000` in installed `.omp/config.yml`
  (both rendered from `{{compact.autoCompactWindow}}` — single-source retune works as designed).
- `handoff.fullstack.stopGateMaxStalledBlocks:12`, `decisionPolicy` lists, `codexContext` block
  all match template + code expectations (`src/core/runtimeConfig.js:79-131`).

## Template↔installed drift (`diff -rq`)

- `.claude/` and `.omp/` are gitignored installed trees; expected drift = variable renders
  (`{{project.name}}`, `{{compact.autoCompactWindow}}`, `{{ukit.version}}`) — all verified
  renders, not drift.
- Real non-render diffs found: `settings.json` env keys (LD-05, suspect);
  `session-start.md` (lane-A LA-07, not duplicated); `delivery/SKILL.md` = `{{project.*}}`
  render (expected). Everything else is pack-conditional skills (packs disabled → not
  installed, manifest-gated by design) or runtime state (`.claude/ukit/.ukit/`,
  `permission-*.json`, `query-index-cache*`, `scheduled_tasks.lock`, `settings.local.json`,
  `settings.json.ukit-backup`) — all expected/gitignored.
- `.omp/config.yml` vs template: only the `thresholdTokens` render — parity holds.

## R1/R2 wiring-side confirmation

- R2: `handoff-resume.sh` registered SessionStart 8s; stage 2000 + deadline 3000 (armed :90)
  = 5000ms margin OK — wiring is correct; the defect is the sync fs INSIDE the deadline
  (:93,:109 — lane-A confirmed, not re-opened here).
- R1: `context-hardcap-gate.sh` registered PreToolUse 8s; deadline armed :92 before the
  `await import`/`buildCompactThresholds` sites — wiring correct; sync fs inside the window
  is lane-B B-01/B-02 (confirmed there).

## Summary

- **Confirmed: 4** — LD-01 (auto-allow 13s>12s), LD-02 (skill-router ≤14s>8s),
  LD-03 (stale-spec 8s=8s zero margin), LD-04 (omp child budget 4s < all staged hooks' 5-10s).
  LD-01/02/03 are C21-05-fix-incomplete (pre-check/jq-fallback node blocks not counted in the
  budget formula); LD-04 is the same defect class on the omp transport.
- **Suspect: 2** — LD-05 (settings env drift, likely-intentional installer output),
  LD-06 (omp stop-gate parallel implementation — divergence risk, sync with SUS-07 fix).
- **Cleared/verified-clean: 8** — C21-14 manifest, C21-15 all-4-consumers-terminal,
  C21-16 verification-guard registered (both harnesses), C21-17 config drift (zero diff),
  registration parity (22/22 both files), no 5th RUN.md consumer, no missing manifest
  entries, LD-07 codex adapter by-design.

## Cross-lane notes (for TASK-064 merge)

- LD-01/02/03 fix files: `templates/.claude/settings.json` (+ installed render) = **lane D**
  (raise timeouts to cover sequential pre-checks) — OR lane-A `.sh` files (lower/remove
  per-block deadlines so total ≤ registered). Recommend settings fix (matches C21-05's
  chosen posture) + a manifest/settings test asserting `timeout > stage + Σ sequential
  block deadlines`.
- LD-04 fix files: `hook-chain-budget.mjs` / `hook-chain-runner.mjs` (lane B) — raise
  `UKIT_HOOK_CHILD_BUDGET_MS` fallback to ≥ stage+deadline+margin (e.g., 6000-12000) or pass
  tightened `UKIT_HOOK_STAGE_MS`/`UKIT_HOOK_DEADLINE_MS` env to children. Chain `ceiling`
  may also need raising since per-child grows.
- LD-06: if SUS-07 is fixed in `stop-coordinator.mjs`, `evaluateCompletion` in
  `ukit-bridge.js` (lane B file per §6) needs the same streak-breaker or omp keeps the
  crash-block-forever posture.
- LD-05 resolution lives in `src/core/gatewayResilienceEnv.js` install path (lane C) —
  verify the env keys are applied on every `ukit install`, else fold them into the template.
