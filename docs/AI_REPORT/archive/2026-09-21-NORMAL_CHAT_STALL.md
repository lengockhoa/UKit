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

---

# SWEEP 2 — cross-harness deep audit (Claude Code · omp · Codex)

Second pass over the omp bridge, the Codex adapter, and the runtime files the first
sweep did not fully cover. **Every fix below must land for all three harnesses** —
the runtime is shared (`templates/.claude/ukit/runtime/*`), omp reuses it through
`.omp/hooks/pre/ukit-bridge.js`, and Codex currently has no enforcement transport at
all (see CX-0). Parity gaps are listed as bugs.

## A. omp bridge (`templates/.omp/hooks/pre/ukit-bridge.js`)

| ID | Severity | Bug | Evidence |
|----|----------|-----|----------|
| OMP-1 | HIGH | **Crash-streak breaker deadlocks behind the ledger lock** — same RC-4 class omp-side: `bumpCompletionCrashStreak` always returns 1 on the catch path, so the 3-crash loud release is unreachable; every omp Stop blocks forever once the ledger lock leaks. | `ukit-bridge.js:851-864`; `execution-ledger.mjs:1572-1581`, `:50-52` |
| OMP-2 | HIGH | **Stop-path parity gaps**: (a) no 600ms lock budget like the coordinator; (b) no double-Stop dedupe window → continuation counter can burn 2× per logical stop; (c) **no handoff-cursor lane at all** — a stale non-done RUN.md bounces Claude sessions but is invisible on omp (fail-open divergence on identical repo state); (d) [INFERENCE] nested task-agent `session_stop` events may poison the session-keyed ledger. | `ukit-bridge.js:861-977` vs `stop-coordinator.mjs:171`, `:486-541`, `:596-601` |
| OMP-3 | HIGH | **Receipt double-record + mislabel**: the PostToolUse chain runs `record-execution.mjs` (defaults `harness:'claude-code'` — bridge never sets `UKIT_HARNESS` in `pi.exec` env) AND the bridge calls `recordExecutionReceipt({harness:'omp'})` directly → every tool result journaled twice. One failed test = streak 2 → verification-loop blocker fires after a single failure; vibecode cap hit after 2 real failures. Also `extractExitCode` misses omp `details` shapes → verification evidence never satisfies → Stop bounce to cap. | `ukit-bridge.js:55-56`, `:769-780`, `:541-544`; `record-execution.mjs:37`; `execution-ledger.mjs:406-424`, `:1019-1041`, `:1303-1326` |
| OMP-4 | HIGH | **Edit|Write fail-closed transport + lock contention bricking**: payload staging/probe runs outside any deadline; chain budget can be consumed by ledger-lock waits inside guard scripts → budget-exhausted → fail-closed block on every edit during parallel agents. | `ukit-bridge.js:521-541`, `:730-733` |
| OMP-5 | MEDIUM | **No SessionEnd equivalent**: `session-episode.sh` never runs on omp → episode files never close → RC-3b memory-scan growth is strictly worse on omp. Parity test codifies the gap. | `ukit-bridge.js:20-45`, `:962-971`; `tests/hooks/chainWiringModuleSteps.test.js:133-147` |
| OMP-6 | MEDIUM | **Payload staging deadline is decorative**: `deadlineMs` checked once at t≈0 before any fs work; then `mkdirSync/writeFileSync/renameSync` run deadline-free **on the omp host event loop** — a stalled mount freezes the whole app (not just a child), and `ps` shows no hook process (misroutes field diagnosis). | `hook-payload-store.mjs:71-95`; `ukit-bridge.js:403`, `:526-541` |
| OMP-7 | LOW-MED | **Deferred sweeps starve**: `setTimeout(0)+unref` payload GC + 1/16-sampled ≤128-entry sweeps can't keep up in a long-lived host; hook-errors storm appends 16× faster than sweeps remove. Claude unaffected (short-lived hook processes). | `ukit-bridge.js:496-504`, `:345-410`; `hook-payload-store.mjs:96-160` |
| OMP-8 | LOW | `resolveNodeExecutable` `spawnSync --version` 2s sync probe on the host loop; stale `UKIT_NODE_PATH` bypasses the probe → transport failure on every chain (fail-closed for Edit\|Write). | `ukit-bridge.js:466-494` |
| OMP-9 | INFO | Advisory warnings coalesced to file logger only — skipped fail-closed guards are visible on Claude (`systemMessage`), invisible on omp. | `ukit-bridge.js:592`, `:809-812` |
| OMP-10 | MEDIUM | `before_agent_start` chain = 48s inner budget inline before first token, includes vision-router's full-transcript sweep; omp shows no UI hint and enforces no outer deadline — worst-case "Creating..." of the three harnesses. | `tests/hooks/ompHookBridge.test.js:528-535`; `ukit-bridge.js:33-61` |
| OMP-11 | LOW | `eval: "{{omp.evalApproval}}"` renders from a config key that can silently miss → deny default under `approvalMode: yolo` = hard stop the model can't argue with. | `templates/.omp/config.yml` |

## B. Codex adapter (`.codex/`, `templates/.codex/`)

**CX-0 — umbrella defect: no enforcement transport.** Codex has no hook system and
UKit installs no `notify`, no exec wrappers, no `config.toml`. The 367-line
`.codex/settings.json` "safe-auto baseline" is read by **zero** consumers (grep:
only existence checks in `doctor.js:139-142`, `status.js:26`, `permissionDoctor.js:34`).
Every gate below silently degrades to prose the model may ignore.

Absent-gate parity bugs (present on Claude+omp, nothing on Codex):

| ID | Missing protection | Claude/omp baseline |
|----|--------------------|---------------------|
| CX-1 | Stop/completion gate + handoff-cursor bounce + crash breaker | `settings.json:143`; `ukit-bridge.js:845-918` |
| CX-2 | block-dangerous — `CANONICAL_DENY` codex column claimed "denied on every host" (`permissionPolicy.js:25-41`) but consumed by nothing; `HOST_ENFORCEMENT.codex='report-only'` | `settings.json:89`; `ukit-bridge.js:141` |
| CX-3 | sensitive-data-guard | `settings.json:69,89` |
| CX-4 | protect-files, stale-spec-guard, pre-edit-backup, handoff-model-guard, context-hardcap-gate, verification-guard, post-edit-verify | `settings.json:79,111` |
| CX-5 | context-window-guard, vision-router, reinject-context, reset-compact-pressure — `codexContext` compact policy (`settings.json:209-233`) exists on paper with no trigger/counter | `settings.json:132,154,165` |
| CX-6 | task-watchdog, record-execution, compress-output, auto-prune-bash, session-episode | `settings.json:111,121,165,176` |
| CX-7 | handoff-resume + verified PROJECT_IMPORTANT injection — codex gets AGENTS.md prose fallback only | `settings.json:165`; `projectImportant.js:427-429` |

Codex-side code bugs:

| ID | Severity | Bug | Evidence |
|----|----------|-----|----------|
| CX-8 | HIGH | **`route-task.mjs` writes shared `skill-router-state.json` UNLOCKED + NON-ATOMIC** (bare `fs.writeFile`, no tmp+rename, no lock) — races the locked/atomic Claude+omp writers on the same file; torn read → `parses as {}` → premature Stop release (the exact class skill-router.sh:219-223 guards against). Also unlocked RMW on `route-audit.json`. **Affects all three harnesses** (codex writer, claude/omp victims). | `route-task.mjs:993-995`, `:3858-3861`, `:3820-3847` |
| CX-9 | MEDIUM | Route-state ownership asymmetry: codex helper invocations never pass `--session-id` → codex can never own/persist state when a Claude session wrote last; codex-written ownerless state is freely clobbered. Step budgets/escalation/rescue silently never engage for codex. | `route-task.mjs:806-810`, `:3444-3457`; `settings.json:52` |
| CX-10 | MEDIUM | `requiredBeforeCompletion` renders `yarn lint`/`yarn typecheck` — **scripts that don't exist** in package.json → permanently failing verification contract (retry-stall). `verify-context.mjs:186-191` existence-checks correctly; the static template disagrees. | `templates/.codex/settings.json:360-366`; `package.json:47-64` |
| CX-11 | LOW | Prose inside a command array: `whenMissingOrStale[1]` = literal `'fallback: node …'` — non-executable verbatim. | `templates/.codex/settings.json:19-22` |
| CX-12 | LOW | `extract-image --detect` full-transcript `readFileSync` inside an 800ms `spawnSync` window → silent vision miss on slow volume (claude gets 7.5s). | `route-task.mjs:108-115`; `extract-image.mjs:380-383`, `:655-662` |
| CX-13 | LOW | Unimplementable lanes shipped to codex: `sidecar-parallel` subagents, `claude-sonnet-5` default model — dead-end instructions. | `settings.json:203-208`, `:137-151`, `:172` |
| CX-14 | LOW | `settings.local.json` `execution.allowExtra` is dead schema — zero consumers; user edits silently no-op. | `templates/adapter-presets/codex/settings.local.json` |

Template↔installed drift: **none** (byte-equal modulo `{{runtime.packageManager}}`).

## C. Shared runtime — new bugs (Claude + omp; codex unwired)

| ID | Severity | Bug | Evidence |
|----|----------|-----|----------|
| F-1 | MEDIUM | **Unbounded evidence bank**: `bankedWrites`/`bankedVerifications` never evicted (anti-replay), unioned per re-key, full JSON re-serialized per receipt → ledger file and per-event latency grow without bound in one long request. | `execution-ledger.mjs:531-596`, `:736-742` |
| F-2 | HIGH | = OMP-3 (omp double-records receipts; single failed test mints the verification-loop blocker). | — |
| F-3 | HIGH | **Unwritable crash counter blocks forever**: `handleEvaluateCrash` falls back to unconditional `decision:block` when the counter write fails — count lost, `MAX_GATE_CRASHES=3` release unreachable → infinite Stop-bounce, the exact class the counter exists to break. | `execution-ledger.mjs:1646-1655` |
| F-4 | MEDIUM | **Journal-full drops continuation increments**: at `MAX_JOURNAL_RECORDS=128` every continuation event is rejected; drain requires the very lock that's unavailable → `MAX_CONTINUATIONS=6` fires several bounces late; `markNotified` losses make the final-notice loop repeatable. | `execution-ledger.mjs:875-880`, `:1245-1249`, `:1706-1710` |
| F-5 | HIGH | **Lock-policy divergence → lost updates**: `withFileLock` FAILS OPEN after 5s and runs the RMW **unlocked** ("losing an update beats freezing a hook") while `async-lock` never runs unlocked — two writers on compact-pressure/output-history mutate concurrently, last-writer-wins; hard-cap gate "forgets" resets → phantom full-context → Edit/Write blocked. | `token-utils.mjs:122-124`, `:206-208` vs `async-lock.mjs:314-318`; callers `compact-threshold.mjs:1233-1257`, `reinject-context.mjs:151,203`, `output-compression.mjs:1267` |
| F-5b | MEDIUM | **`withFileLock` stale reclaim races a fresh acquirer**: `fs.stat` → decide stale → bare `fs.rm(lockPath)` with no owner re-validation and no claim/quarantine — a delayed observer deletes a successor's live lock (async-lock solves this with claim+quarantine). | `token-utils.mjs:161-175` vs `async-lock.mjs:134-194` |
| F-6 | LOW | `execution-ledger.mjs` `--record` stdin `JSON.parse` without salvage → truncated payload exits 1, receipt lost (fallback path only). | `execution-ledger.mjs:1712-1719` |
| F-7 | MEDIUM | `reinject-context.mjs` prompt-cache early-return skips `writeThresholdCompactPlan` + `recordCompaction` → second identical compaction leaves the hard-cap gate reading a stale/absent plan. | `reinject-context.mjs:167-172` vs `:204-252` |
| F-8 | MEDIUM | **omp SessionStart carries no `session_id`** → `reset-compact-pressure.sh` unknown-caller branch `rm`s the WHOLE `compact-pressure.json`, zeroing every sibling session's records. | `ukit-bridge.js:821-827`, `:185-191`; `reset-compact-pressure.sh` node block |
| F-9 | LOW | `completion-gate-crash.streak` byte-append file: no sweep covers it; grows 1 byte/Stop forever if the loud-release `rm` fails. | `completion-gate.sh:105-130`; `ukit-bridge.js:846-868` |
| F-10 | HIGH | = OMP-2c (omp Stop has no handoff-cursor lane/breaker; Codex has no Stop gating at all — a mid-flight RUN.md run can be abandoned with only prose protection). | — |
| F-11 | LOW | `writeJsonAtomic` tmp-on-dest `rename` throws `EXDEV` across mount boundaries → pressure/receipt updates silently lost inside the lock. | `token-utils.mjs:63-72`; `execution-ledger.mjs:290-297` |
| F-12 | INFO | = CX-0 (codex zero-hook gap; needs owner decision: document honestly or build a transport). | — |
| F-13 | LOW | `resume-intents/` dir has no GC — expired never-consumed intent files accumulate forever. | `execution-ledger.mjs:252-260`, `:363`, `:1223` |
| F-15 | MEDIUM | **Verifier-classification mismatch**: user-approved broad suite (`vitest run` when plan says `yarn test`) records `scope='broad'`; `evidenceSatisfied` demands `targetedVerificationSucceeded` whenever routedCommands exist and ignores `explicitBroadRequested` → Stop keeps bouncing after a passing, explicitly-approved full suite. | `execution-ledger.mjs:427-434`, `:560-565`, `:1443-1449`; `verification-guard.sh:144-176` |

## D. Cross-harness fix priority (all fixes must cover claude + omp + codex)

1. **CX-8** — route-task writeJson → tmp+rename + `withFileLock`; route-audit merge under
   the owner-token lock. One change protects all three harnesses.
2. **OMP-3/F-2** — set `UKIT_HARNESS=omp` in the bridge `pi.exec` env AND drop one of the
   two recording paths; harden `extractExitCode` for omp `details` shapes.
3. **OMP-1/F-3/F-4 + RC-4** — breaker-freeze family: count lock-busy as a crash toward the
   streak; release loud when counter/journal writes fail; reclaim stale locks within the
   caller's remaining budget.
4. **F-5/F-5b** — pick ONE lock policy for pressure files (fail-closed + journal, like the
   ledger); port claim+quarantine reclaim into `withFileLock`.
5. **F-15** — pass `explicitBroadRequested` into `evidenceSatisfied` or mint a receipt flag.
6. **F-10/OMP-2** — port the handoff-cursor lane + dedupe window into `runSessionStop`;
   decide the codex story (CX-0/CX-1).
7. **OMP-6** — real deadline or async staging in `createPayloadReference`.
8. **F-8** — thread `sessionId` into omp SessionStart payloads.
9. **CX-10** — render `requiredBeforeCompletion` from detected package.json scripts.
10. Hardening: F-1 bank cap (~4096 keys), F-13 resume-intent sweep, OMP-5 SessionEnd
    wiring, OMP-9 surface warnings, CX-9 session-id ownership, F-6/F-7/F-9/F-11.

## E. Sweep-2 verification status

Read-only; all file:line verified against `templates/` and installed runtime. `[INFERENCE]`
items (OMP-2b/d host emission counts, OMP-11 render behavior) need one live omp trace to
confirm. Cleared-after-check: the two lock implementations cannot deadlock each other
(identical protocol, no nested pairs); `hook-field-salvage` boundary logic is sound;
`hook-payload-store` staging is atomic/O(1); F-14 traced through — not a bug.
