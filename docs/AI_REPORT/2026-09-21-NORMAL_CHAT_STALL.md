# AI_REPORT — Normal chat stalls at "Creating..." with queued messages

Date: 2026-09-21 · Cycle: research-only (no code changes) · Base: main
Scope: why a plain chat (no commands) can sit on "Creating..." after tool calls while user
messages queue. Evidence: `templates/.claude/**`, `.claude/settings.json`, installed runtime
telemetry under `.ukit/storage/cache/hook-latency/`.

## TL;DR

The spinner covers **two** distinct windows, and UKit can stall both:

1. **Before/around every tool call and prompt**, Claude Code runs UKit's synchronous hook
   chains. While they run, no API request is in flight — the UI shows "Creating..." and
   typed messages queue. Registered outer timeouts are huge (PreToolUse Bash **65s**,
   Edit|Write **73s**, UserPromptSubmit **60s**, PostToolUse Bash **30s**), so a wedged or
   merely slow chain looks exactly like the reported screenshot.
2. **At Stop**, `completion-gate.sh → stop-coordinator.mjs` can emit `decision:block`,
   forcing extra model turns. The turn never yields → spinner persists, input queues.
   Three independent block lanes exist (handoff cursor, completion evidence, watchdog),
   plus a fail-closed infra-failure lane.

In recent healthy sessions the whole pipeline costs 300–600ms per prompt
(`.ukit/storage/cache/hook-latency/*.jsonl`: zero timeout/error rows). The reported stall
is therefore **episodic** — a wedge, lock wait, oversized transcript, or stalled external
volume — not steady-state.

## Root causes (ranked)

### RC-1 — Stop-block loops keep the turn alive (strongest "never finishes" producer)

| # | Mechanism | Evidence | Bound |
|---|-----------|----------|-------|
| RC-1a | **Handoff-cursor gate**: every Stop is blocked with the cursor's `Next:` while `docs/AI_HANDOFF/RUN.md` `Phase:` ∉ {done, blocked}. A stale/mid-flight RUN.md in the project (e.g. left by a crashed run) bounces *every* session's stops, including normal chats. `handoff-resume.sh` also injects a resume block at SessionStart. | `stop-coordinator.mjs:486-541` (phase check :506-509, block :520-531); `handoff-resume.sh:150-197` | breaker `stopGateMaxStalledBlocks`=12 — **but see RC-4: the breaker can freeze** |
| RC-1b | **Completion-gate continuation bounce**: while the routed `executionMode` ∈ IMPLEMENT_MODES and evidence is missing, every Stop returns `continue:true` → `decision:block`. Route state **carries forward** on no-route prompts, so a side question after an implement task inherits write+verify evidence debt and gets bounced for a conversational answer. | `execution-ledger.mjs:1369-1570`, `:1697-1701`; IMPLEMENT_MODES `:53-60`; carry-forward `skill-router.sh:2940-2944`; informational carve-out only exempts `mode==='informational'` `:1399-1414` | `MAX_CONTINUATIONS=6` (:23); vibecode `VIBECODE_NO_PROGRESS_CAP=20` (:43,:1535-1554). **No `stop_hook_active` check anywhere** — Claude Code's native reentrancy flag is never honored |
| RC-1c | **Watchdog hard-split**: one `decision:block` per task up to `HARD_BLOCK_CAP=2`; `firstSeen` clock does not reset on progress, so a long task re-trips after each split. | `task-watchdog.mjs:42-47`, `:455-471`, `:305-310` | 2 blocks/task, then advisory |
| RC-1d | **Fail-closed infra block**: coordinator non-zero exit (crash, forced kill at deadline+1500ms, stalled fs on the external volume) → `decision:block` on *every* Stop until 3 consecutive crashes, then loud release. | `completion-gate.sh:96-127`; `stop-coordinator.mjs:107-160` | 4 blocked stops max, each a full turn |

### RC-2 — Hook-chain runner event-loop pinning (strongest per-tool-call latency)

In-proc `.mjs` chain steps (`record-execution`, `block-dangerous`, `sensitive-data-guard`)
run under `Promise.race` (`hook-chain-runner.mjs:166-219`). On timeout the race resolves and
the verdict is emitted — **but the abandoned promise keeps live, ref'd libuv requests**
(module import parked on a stalled mount, fs read on the external volume). The runner only
sets `process.exitCode` on emit paths (`:565-635`), never `process.exit` — so a pinned event
loop holds the process open after stdout is written, and the host waits out the **full
registered timeout (30–73s) per tool call**. Matches "stalls right after Bash greps".
`.sh` children don't have this hole: `hook-process.mjs:258-273` destroys owned streams at
hard-settle.

### RC-3 — Per-prompt/per-call latency amplifiers (episodic wedges)

| # | Path | Cost | Evidence |
|---|------|------|----------|
| RC-3a | `vision-router.sh` on UNIC gateway spawns `extract-image.mjs --session <transcript>` **every prompt**; `readLines()` = `readFileSync` + per-line JSON parse of the **entire transcript**. Only per-turn cost that grows with session length. | up to 7.5s SIGKILL ceiling per prompt | `vision-router.sh:139-148` (early-exit only on positive `unicMode===false`), `:308-355`; `extract-image.mjs:380-386`, `:635-636` |
| RC-3b | `skill-router.sh` in-process memory recall reads **all** `.ukit/storage/memory/{projects,sessions}/*.json` — no entry cap on the hook path (route-task.mjs caps at 16; the hook doesn't). | grows with episode count | `skill-router.sh:936-982`; contrast `route-task.mjs:257` |
| RC-3c | `skill-router.sh` `buildContextRecommendation` → dynamic import of `index-core.mjs` (~4400 lines) → `resolveContext` with **no deadline**; the 3s self-watchdog is `setTimeout().unref()` — a *sync* stall (stalled mount, `spawnSync` in `index-core.mjs:3829-3837`) cannot be preempted. | unbounded if event loop parks | `skill-router.sh:815-857`, watchdog `:179-196` (BUG-C21-04 comment) |
| RC-3d | Serialized per-child staging tax: every `.sh` child pays up to `UKIT_HOOK_STAGE_MS=2000ms` staging watchdog + node boot; the 6-child Bash chain pays it serially. On a slow external volume this is tens of seconds per Bash call. | ~2s × N children | `hook-input.sh:44-92`; `hook-chain-runner.mjs:57-84`, `:244-330`; `hook-process.mjs` adds TERM 500ms + settle 2000ms per child |
| RC-3e | Sync-fs telemetry on every hook row (`appendFileSync`, rotation full-file read, dir sweep) — on `/Volumes/KHOA_EXTENAL` (external drive, can sleep) each write can stall seconds. | seconds when volume sleeps | `hook-telemetry.mjs:234`, `:108`, `:158`; runner `:352-393` |
| RC-3f | `compress-output.sh` stages up to **32MiB** per Bash call, then `output-compression.mjs` does up to 3 locked state writes (`withFileLock` max wait 5s each) inside a 12s child budget → can be killed mid-chain → fail-closed handling. | up to ~15s lock waits | `compress-output.sh:21`; `output-compression.mjs:1393-1529`; `token-utils.mjs:74-75` |
| RC-3g | Orphaned node grandchildren (documented: 200+ accumulated pre-watchdog, `skill-router.sh:179-184`) can hold state locks; later routers hit a **literal CPU busy-spin** `while (Date.now() < until)` for 300ms, or `withFileLock` 5s waits. | 0.3–5s tail latency | `skill-router.sh:2610-2647`; `token-utils.mjs:74-78` |

### RC-4 — Breaker-freeze: stale locks disable the liveness breakers

`async-lock.mjs` `LOCK_STALE_MS=10000` (:35) exceeds every caller budget
(`LOCK_MAX_SLICE_MS=1200` :38; coordinator `LOCK_BUDGET_MS=600` `stop-coordinator.mjs:171`).
A leaked lock (holder SIGKILLed mid-critical-section — e.g. `task-watchdog.sh:167-171` kills
its coordinator child at 2750ms) yields `busy` for ~10s. During that window:

- `bumpHandoffStallCount` returns `null` on lock busy (`stop-coordinator.mjs:474-487`) and
  the release branch requires `streak !== null` (:513) → **the 12-block stalled-cursor
  breaker never advances → RC-1a becomes an unbounded bounce loop.** Strongest single
  candidate for a truly indefinite stall.
- PID-reuse residual: `isPidAlive` (`async-lock.mjs:100-108`) treats a recycled pid as alive
  → stale lock permanently unreclaimable by the pid probe; every waiter burns its full
  budget forever.

### RC-5 — Context injection inflates the next API request

UserPromptSubmit chain output is injected into prompt context: router hints
(`skill-router.sh:3131-3134`), pressure directives (`compact-threshold.mjs:1401-1411`),
vision hints, and `context-window-guard` multi-line directives at ≥0.8 cap
(`context-window-guard.sh:437-452`). Large injection → slower/failed next request →
"Creating..." persists. Secondary contributor, not a hang.

## Cleared hypotheses (checked, not the cause)

- **Unbounded stdin read / `cat` drain**: none remain — all staging is 2s-watchdog bounded
  (`hook-input.sh:44-92`, `hook-chain-runner.mjs:57-84`).
- **Synchronous network call in prompt path**: none — `unic-gateway.mjs:120-176` reads only
  env + local files; `route-task.mjs` is not invoked by Claude hooks at all.
- **Storage growth**: all bounded (output-history 25, retriever-lanes 256KiB, hook-latency
  512KiB/session + 200-file cap, tee 500 files/7d, route-audit 40). Exception: memory
  episode *file count* is uncapped → RC-3b.
- **Double Stop emission** from legacy `task-watchdog.sh` Stop registration: dedupe window
  makes exactly one evaluator act (`stop-coordinator.mjs:596-601`); but the losing delegate
  kill can orphan the state lock → feeds RC-4.
- **a3052fb2 (route-audit lock fix)**: closes its hang class. Residuals: non-EEXIST mkdir
  errors still run the merge **unlocked** (`skill-router.sh:2490` — lost-update race, data
  loss not stall); exit-fold gives up silently vs a live foreign holder (:2632 — bounded).

## Field diagnosis (affected machine)

1. While the spinner runs: `ps aux | grep -E 'hook-chain-runner|skill-router|stop-coordinator'`
   — live hook processes ⇒ hook-window stall (RC-2/RC-3); none ⇒ Stop-bounce or API stall.
2. `cat docs/AI_HANDOFF/RUN.md` in the target project — `Phase:` not `done`/`blocked` ⇒ RC-1a active.
3. `grep -l '"outcome":"timeout"' .ukit/storage/cache/hook-latency/*.jsonl` — which child wedges.
4. `pgrep -f 'node.*skill-router' ` orphans; stat active transcript size (RC-3a);
   `echo $ANTHROPIC_BASE_URL` (gateway ⇒ RC-3a active).
5. Check `.ukit/storage/cache/completion-gate-crash.streak` — nonzero ⇒ RC-1d.

## Fix directions (not applied — research cycle)

- **F-RC-4**: reclaim stale locks *within* caller budget (probe `LOCK_STALE_MS` against the
  waiter's remaining budget, or drop stale threshold below 600ms for the stop lane); make
  `bumpHandoffStallCount` fail-open toward incrementing so the breaker always advances.
- **F-RC-2**: `process.exit` (or `unref` abandoned work / `AbortController` on fs) on the
  runner's emit paths so a verdict written means the process can die.
- **F-RC-1b**: honor `stop_hook_active`; exempt conversational/no-route turns from
  implement-mode evidence debt (extend the informational carve-out).
- **F-RC-3a**: freshness gate — skip the transcript sweep when mtime/size unchanged since
  last receipt; or move vision detection off the prompt path.
- **F-RC-3b**: cap `listMemoryItems` on the hook path (mtime-sorted top-K).
- **F-RC-3c**: pass a real deadline into `resolveContext`; move the import off the hot path.
- **F-RC-3d/e**: shrink registered outer timeouts (65–73s → ~20s) and/or run advisory
  children concurrently; make telemetry writes async/batched.

## Verification status

Read-only investigation; findings are file:line-verified against `templates/` and the
installed `.claude/` runtime. Telemetry claim verified by grep over
`.ukit/storage/cache/hook-latency/` (zero timeout/error rows; UPS chains 300–573ms).
