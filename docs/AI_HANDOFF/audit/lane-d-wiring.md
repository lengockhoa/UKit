# Lane-D audit — wiring / manifest / settings / omp config / RUN.md consumers / config drift

- Task: TASK-074 · Cycle C23 · Base 2.6.4
- Mode: READ-ONLY. Installed copies read at main repo (`/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.claude|omp|ukit/`), shipped twins under `templates/` (worktree).
- Evidence hygiene: all greps excluded `**/*.bak` and `**/.ukit/backups/**`. No `.bak`-sourced row below.
- Confirmed bugs: **0** · Cleared seeds/checks: **9** · Informational: **2**

## Verdict summary

| # | Seed / check | Verdict |
|---|--------------|---------|
| 1 | LD-05 `.claude/settings.json` env keys absent from template | **cleared** — install-time ownership, not drift |
| 2 | LD-06 `ukit-bridge.js evaluateCompletion` crash-streak parity (C22-05 grant) | **cleared** — breaker present in omp bridge |
| 3 | `stopGateMaxCrashStreaks` parity (template / installed / docs / both transports) | **cleared** — 3 everywhere, both readers agree |
| 4 | `chainExecTimeoutMs`/`ceiling` consumers after C22-25 re-baseline | **cleared** — single source of truth; no stale 4000/16000 literals |
| 5 | RUN.md `Phase:` consumer census (5th-consumer check) | **cleared** — exactly 4 code consumers |
| 6 | Registered-timeout vs internal-deadline budget, all hooks, both settings files | **cleared** — every hook has positive margin; C22-22/23/24 values hold |
| 7 | Duplicate-registration double-decision check | **cleared** — every repeat sits under a distinct matcher |
| 8 | `.ukit/storage/config.json` defaults drift (vs `templates/ukit/storage/config.json`) | **cleared** — only `version` placeholder differs (rendered by design) |
| 9 | Manifest coverage of wiring files | **cleared** — all lane-D artifacts in `manifests/platform.full.yaml` |
| 10 | omp `config.yml` chain budgets / `modelRoles` / adapter drift | **cleared** — identical except rendered `thresholdTokens` placeholder |
| 11 | `.claude/settings.local.json` vs template | **informational** — user-local allowlist growth; `settings.local.json` is the designed user-override file, not a shipped twin (manifest installs preset once, line 1014-1017) |
| 12 | `stop-coordinator.mjs:59` comment "default 3000ms" vs env-only deadline | **informational** — cosmetic comment drift; code guards `Number.isFinite` (:147) and the only shipped caller always passes `:-3000` (completion-gate.sh:81) |

## 1. LD-05 — settings env keys absent from template → CLEARED

- Installed `.claude/settings.json` env: `CLAUDE_CODE_AUTO_COMPACT_WINDOW=350000`, `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK=0`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS=120000`.
- Template env: only `CLAUDE_CODE_AUTO_COMPACT_WINDOW={{compact.autoCompactWindow}}` (rendered at install).
- Mechanism: `src/core/gatewayResilienceEnv.js:34-35` owns the two gateway keys; `applyGatewayResilienceEnv` is wired into `src/core/runInstallPipeline.js:16` and writes them ONLY when an `ANTHROPIC_BASE_URL` is detected (gateway posture), never clobbering user values and migrating only UKit-written legacy defaults (`GATEWAY_RESILIENCE_ENV_LEGACY_DEFAULTS` :43-44). `src/core/diffPlan.js:81` documents the ownership split.
- Verdict: template absence is the designed ownership boundary — install renders them on gateway hosts, non-gateway installs correctly get no gateway env. No silent-block exposure: an install that drops the keys would also have been non-gateway. NOT a bug.

## 2. LD-06 — omp bridge crash-streak parity → CLEARED

- `.omp/hooks/pre/ukit-bridge.js:827-905` implements the same breaker as `completion-gate.sh`: shared byte-append streak file `.ukit/storage/cache/completion-gate-crash.streak` (:831), `bumpCompletionCrashStreak` (:833-842), `resetCompletionCrashStreak` (:844-848), `readStopGateMaxCrashStreaks` reading `handoff.fullstack.stopGateMaxCrashStreaks` from `.ukit/storage/config.json` with fallback 3 (:850-861). On `streak > max` it releases with a loud `sendContext(...,'nextTurn',{display:true})` naming the gate-down state + `ukit install` remediation (:883-895); clean evaluation resets the streak (:901).
- Verified: `config.json:276` carries `stopGateMaxCrashStreaks:3` under `handoff.fullstack` — the exact path the bridge reads. Shell reader (completion-gate.sh:94, sed on the raw file) tolerates the same key anywhere. Template twin `templates/.omp/hooks/pre/ukit-bridge.js` carries identical code.

## 3. `stopGateMaxCrashStreaks` parity → CLEARED

- `templates/ukit/storage/config.json:276` = 3 · `.ukit/storage/config.json:276` = 3 · both files carry identical doc strings at :584 · `docs/STATUS.md:17` matches default 3 · both transports read the same config path and share the same streak file (cross-transport consecutive counting preserved, per C22-05 spec).

## 4. `chainExecTimeoutMs` / ceiling consumers post-C22-25 → CLEARED

- Single source: `.claude/ukit/runtime/hook-chain-budget.mjs` — `UKIT_HOOK_CHILD_BUDGET_MS` fallback **12000** (:32), `UKIT_HOOK_CHAIN_CEILING_MS` fallback **52000** (:33), `CHAIN_EXEC_MARGIN_MS` 4000 (:39), `MAX_CHAIN_BUDGET_MS` derived not hardcoded (:43-46). `resolveChainExecTimeoutMs = min(MAX+margin, budget+margin)` (:94-99) — always strictly larger than the runner's own budget.
- Consumers: `.omp/hooks/pre/ukit-bridge.js:31` imports `resolveChainExecTimeoutMs` (aliased :334, used :528) — no independent formula. `hook-chain-runner.mjs` uses the same module.
- Stale-literal grep for `4000|16000` across `.claude/ .omp/ templates/ src/` (excl. `.bak`, `tests/`): only comments explaining the re-baseline (:25, :28) and the margin constant. No live stale literal.

## 5. RUN.md `Phase:` consumer census → CLEARED (exactly 4)

| Consumer | Role |
|---|---|
| `.claude/hooks/handoff-resume.sh:93` | reads RUN.md cursor; renders `Phase:` into resume output (:164) |
| `.claude/hooks/context-window-guard.sh:398` | `Phase:` regex; mid-flight guard (:426); `done`/`blocked` terminal |
| `.claude/hooks/context-hardcap-gate.sh:142` | `Phase:` regex; unfinished run allows the call (:354); :137 documents both terminal phases |
| `.claude/ukit/runtime/stop-coordinator.mjs:16,529-533` | Stop gate: non-terminal `Phase:` refuses stop; `Phase: blocked` terminal |

No 5th shipped consumer: `grep -rn "Phase:" .claude/hooks .claude/ukit/runtime .claude/ukit/index src/ .omp/` returns only the four files above (`.omp/` hits are agent `.md` docs, not code; `reinject-context.mjs`/`retrieval.js` `phase` keys are compact-pressure phases, unrelated).

## 6. Registered timeout vs internal deadline — arithmetic (both settings files identical)

| Hook (matcher) | Registered | Internal worst case | Margin |
|---|---|---|---|
| auto-allow-bash.sh (Bash) | **15s** | stage 2000 + jq-fallback 3000 (:68) + main 8000 (:147) = 13000 | +2000 |
| skill-router.sh (Edit\|Write, UserPromptSubmit) | **20s** | stage 2000 + 4×3000 blocks (:71/:115/:155/:188) + 4000 child = 18000 | +2000 |
| stale-spec-guard.sh (Edit\|Write) | **11s** | stage 2000 + pre-check 3000 (:85) + main 3000 (:107) = 8000 | +3000 |
| vision-router.sh (UserPromptSubmit) | **12s** | 8000 (:80-81) | +4000 |
| compress-output.sh (PostToolUse Bash) | **12s** | 8000 (:69) | +4000 |
| auto-prune-bash.sh, reset-compact-pressure.sh (SessionStart) | **12s** | 8000 (:19/:31) | +4000 |
| context-window-guard.sh (UserPromptSubmit) | **10s** | 3000 (:83-90; scanAbort at deadline-250ms) | +7000 |
| All remaining 8s hooks (sensitive-data-guard, protect-files, pre-edit-backup, handoff-model-guard, context-hardcap-gate, block-dangerous, verification-guard, record-execution, post-edit-verify, task-watchdog, completion-gate→stop-coordinator, reinject-context, project-important, handoff-resume) | **8s** | 3000 each (defaults verified per-file) | +5000 |

C22-22/23/24 fixes (commit `1db6673`) verified still in place on BOTH settings files — no new block added since that re-breaks margin. `stop-coordinator.mjs` honours the passed env deadline (:147-160, guarded `Number.isFinite`, env-only by design :80-81) and the wrapper always passes `:-3000`.

## 7. Duplicate registrations → CLEARED

`PreToolUse` repeats (sensitive-data-guard on `Read|Grep|Glob` + `Bash`; handoff-model-guard + context-hardcap-gate on `Edit|Write` + `Bash`) and `PostToolUse` record-execution ×3 are all under **distinct matchers** — each fires at most once per tool call; no double-decision path. Sequential worst-case per matcher: `Edit|Write` Σ registered 63s (six 8-20s hooks, each individually bounded — a latency ceiling, not a deadlock; every block self-kills well before its host timeout).

## 8. `.ukit/storage/config.json` defaults drift → CLEARED

Full recursive diff installed vs `templates/ukit/storage/config.json`: only `version` (`2.6.4` vs `{{ukit.version}}` — rendered placeholder). No key added, removed, or re-defaulted.

## 9. Manifest coverage → CLEARED

`manifests/platform.full.yaml`: `.claude/settings.json` (:991-994), `settings.local.json` preset (:1014-1017), `.omp/config.yml` (:1615-1616), `.ukit/storage/config.json` (:60-61), `opencode.json` (:1784-1787), `.codex/settings*.json` (:1758-1773). :1554 notes `tests/manifest/settingsHookCoverage.test.js` asserting hook coverage — lane-D test surface intact.

## 10. omp `config.yml` + adapter drift → CLEARED

`diff .omp/config.yml templates/.omp/config.yml` → single line: `thresholdTokens: 350000` vs `{{compact.autoCompactWindow}}` (rendered at install; 350000 = 70% of 500000 hardCapTokens, comment :94-97). `modelRoles` (lite/code/smart/vision → unic-*) identical. `opencode.json` vs `templates/adapter-presets/opencode/opencode.template.json`: only `{{runtime.packageManager}}` → `yarn` render diff. No chainExecTimeout/timeout keys in `config.yml` — omp chain budgets live exclusively in `hook-chain-budget.mjs` env knobs (row 4).

## Regression posture (test-case 5)

C22-22/23/24 timeouts (15/20/11) hold in both settings files; C22-25 chain budget (12000/52000) holds with single-source consumers; C22-05 crash-streak key + breaker hold in both transports. No C22 wiring fix regressed; nothing re-flagged.

## Unverified / out-of-scope notes

- Sequential per-matcher latency ceiling (row 7) is documented, bounded, and non-blocking-by-design; flag only if user-visible stall reports implicate the 63s `Edit|Write` worst case.
- `settings.local.json` local allowlist growth is user-owned by design (row 11).
