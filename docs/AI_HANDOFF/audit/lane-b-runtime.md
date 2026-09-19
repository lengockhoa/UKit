# Lane-B audit — runtime/index/omp/storage + async-export census + growth bounds

Auditor: TASK-072 executor · Date: 2026-09-19 · Base: 2.6.4 (`f1e5a51`)
Scope per SPEC §6 lane B: `.claude/ukit/runtime/*.mjs` (excl. `hook-input.*` — SHARED-READ with lane A), `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/**`, `.omp/**` (excl. `config.yml`), `.ukit/storage/**` (excl. `config.json` — SHARED-READ with lanes D/E).
All greps excluded `**/.ukit/backups/**` and `**/*.bak`. Installed `.claude/ukit/` + `.ukit/storage/` read at the main repo (gitignored, absent from worktree); shipped `templates/.claude/` twin spot-checked identical (tee sweep block, chain budget block byte-matched).

## Live storage census (main repo, 2026-09-19)

| Path | Files | Bound owner + mechanism | Convergence | Verdict |
|---|---|---|---|---|
| `.ukit/storage/cache/tee/` | 2,417 | `output-compression.mjs:387-390` TEE_MAX_FILES=500, TEE_MAX_AGE_MS=7d, `maybeSweepTeeCache` sampled 1/16 per `persistRawOutput` write, ≤128 stats + ≤64 removals/sweep | **Write-dependent + probabilistic.** Expected drain: backlog ~1,917 ÷ 64/sweep ≈ 30 sweeps ≈ ~480 writes at 1/16. Idle sessions never drain — the code comment at :423-424 ("the 7d age cutoff drains the rest even without new writes") is FALSE: no sweep ever runs without a write (LB-04). | bound exists, write-dependent, swallow at :502 (LB-03) |
| `.ukit/storage/backups/<date>/files/` | 1,017 over 11 date-dirs | `pre-edit-backup.mjs:32-46` `pruneOldBackups` on EVERY `backupIfNeeded` write — deletes date-dirs older than `backupRetentionDays` (30d). Cross-day: scans ALL date dirs each write | Deterministic on writes; all 11 live dirs (09-08…09-18) are inside the 30d window — census is expected, not a leak | holds |
| `.ukit/storage/cache/exec-ledger/` | 30 | `execution-ledger.mjs:126-132` LEDGER_MAX_FILES=200, 30d age, 24h min-age for count-cap eviction; sampled 1/16 per locked write at :1189 | Write-dependent, probabilistic; bounded per sweep | bound exists; swallow at :1189 (LB-03) |
| `.ukit/storage/cache/hook-latency/` | 31 | `hook-telemetry.mjs:124-128` TELEMETRY_MAX_FILES=200, 14d age; sampled 1/16 per append at :214 | Write-dependent, probabilistic | bound exists; swallow at :214 (LB-03) |
| `.ukit/storage/cache/hook-payloads/` | 0 | `hook-payload-store.mjs:27-28` SWEEP_MAX_AGE_MS=1h, ≤128 entries/sweep; caller `ukit-bridge.js:490-498` `schedulePayloadSweep` deferred + `payloadReference.cleanup()` at :533 | Time-bound (no count cap — fine: files self-delete on chain return) | holds |
| `.ukit/storage/cache/stop-coordinator/` | 1 (`state.json`) | single JSON mutated under `withAsyncLock` — BUT see LB-01: the dedupe write clobbers the `handoff` slot | file bounded; mechanism broken (LB-01) | bound ok, breaker broken |
| `.ukit/storage/cache/task-watchdog/` | 1 (`state.json`) | `task-watchdog.mjs` `mutateWatchdogState` locked read-modify-write of one file | deterministic | holds |
| `.ukit/storage/cache/vision/` | 37 (3 session dirs) | `extract-image.mjs:48,54` MARKER_MAX_AGE_MS=24h, ANALYZED_RECEIPT_MAX_AGE_MS=30d, TTL sweep at :522-540 runs per extractor invocation | Invocation-dependent, TTL'd | holds |
| `.ukit/storage/memory/` | `projects/` 0, `sessions/` 0, `user.json` 1 | `memory/projects/<id>.json` bounded by `hygiene.js` maxSessionsKept=20 + archiveAfterDays=30. `memory/sessions/` has NO writer in shipped code (readers only: `store.js:105,114`, `skill-router.sh:968`, `reinject-context.mjs:939`) — dormant legacy dir. **`<id>.archive.json` is append-only, uncapped (LB-05)** | projects json: deterministic cap; archive: none | LB-05 confirmed |
| `.ukit/storage/cache/*.json` (8 files) | — | prompt-cache:20 entries, compact-history:50, output-history:25, route-audit:40 (`skill-router.sh:2553`), compact-pressure sessions:`PRESSURE_SESSIONS_MAX` (`compact-threshold.mjs:818`), context-capacity/context-guard-state single-record | deterministic | holds |
| `.claude/ukit/*.json` top-level | — | route/query/resolve/verify/triage caches entry-capped via `cache-utils.mjs` maxEntries=6 | deterministic | holds |
| `.claude/ukit/permission-audit.log` | 4,060 B | **append-only JSONL (`auto-allow-bash.sh:192`, `auto-prune-bash.sh:70`); no rotation anywhere** (`reset-auto-permissions.mjs:30` only deletes on reset) | never converges; low churn | LB-06 confirmed (low) |
| `.claude/ukit/.ukit/backups/` | 239 `.bak` + install.json | `applyPlan.js:52-79` `pruneOldBackups` (keep ≤100 newest, ≤30d, scanLimit=5000) inside `runInstallPipeline.js:317` only | Install-dependent — converges to ≤100 on next install; first sweep bounded; count WILL drop (all live files are `.bak`, matched by the pruner's extension filter) | holds (write/install-dependent, documented) |
| `.claude/ukit/query-index-cache.json.lock` | 1 | `token-utils.mjs` `withFileLock` — stale reclaim at 10s only for provably dead pid, fail-open run-unlocked after 5s maxWait | deterministic | holds |

## Async-export caller census (FR-007, SPEC §1 top-priority class)

Method: enumerated all `export async function` in lane-B runtime modules (52 symbols across 18 modules incl. the 18 converted `compact-threshold.mjs` exports) + 21 `index/*` async exports, then scanned every call site in `.claude/ukit/runtime`, `.claude/ukit/index{,/lib}`, `.omp/hooks` for un-awaited calls.

### compact-threshold.mjs — all 18 exports × lane-B call sites

| Export | Call sites in lane-B scope | Verdict |
|---|---|---|
| `readContextCapacityRecord` | internal only (`resolveCompactCapacity:478`, `buildCompactThresholds:492`) | awaited — but double-read (LB-02) |
| `resolveCompactCapacity` | `buildCompactThresholds:493` | awaited |
| `buildCompactThresholds` | hook `.claude/hooks/context-hardcap-gate.sh:228` (lane A surface, verified) `await mod.buildCompactThresholds` | awaited |
| `isHardCapExceeded` | no shipped caller (export-only + tests) | n/a |
| `resetCompactPressureState` | `reinject-context.mjs:111` | awaited (nested inside awaited `writeCompactPressureState`) |
| `detectLatestCompactBoundaryAt` | internal (`syncCompactPressureStateWithTranscript`) | awaited |
| `syncCompactPressureStateWithTranscript` | `context-hardcap-gate.sh:216`, `compact-threshold.mjs:1362` (runCli) | awaited both |
| `resolveCompactPhase` | internal | awaited |
| `buildCompactPressureState` | `context-hardcap-gate.sh:214,223`; internal :525,:1234,:1247 | awaited |
| `registerPromptPressure` | mutator arrow `compact-threshold.mjs:1262` | returned promise awaited at `mutateCompactPressureState:1234` (`await mutator(current)`) — awaited |
| `registerOutputPressure` | mutator arrow `:1270` | awaited (same) |
| `registerThresholdCompactPlan` | mutator arrow `:1278` | awaited (same) |
| `buildThresholdCompactPlan` | `reinject-context.mjs:127` | awaited |
| `readCompactPressureState` | `reinject-context.mjs:102`; `runCli:1363` | awaited |
| `writeCompactPressureState` | `reinject-context.mjs:111`; `context-hardcap-gate.sh:220`; `runCli:1369` | awaited |
| `updateCompactPressureFromPrompt` | `runCli:1377` | awaited |
| `updateCompactPressureFromOutput` | `output-compression.mjs:1355,1453` | awaited; callers' own error path → see LB-07 |
| `writeThresholdCompactPlan` | `reinject-context.mjs:184` | awaited |

**Zero un-awaited callers of the 18 converted exports in shipped runtime/index/omp/hooks code.** The C22-01 observed bricking (Promise-as-value → `undefined` threshold) is not present at any shipped call site.

### Other async exports (other converted modules)

| Export (module) | Call site | Verdict |
|---|---|---|
| `evaluateCompletion` (`execution-ledger.mjs:1331`) | `ukit-bridge.js:879` | **SYNC** export — correctly not awaited; `evaluation.continue` reads a real object |
| `readRouteState` / `readExecutionLedger` (async) | `ukit-bridge.js:875-876` | awaited |
| `recordExecutionReceipt` / `incrementContinuation` / `markNotified` (async) | `ukit-bridge.js:753,929-930` | awaited |
| `createPayloadReference` / `probePayloadIntegrity` / `maybeSweepStalePayloads` | `ukit-bridge.js:495,517,536` | sync exports, correct |
| `evaluateStopWatchdog` (`task-watchdog.mjs`) | `stop-coordinator.mjs:613` | awaited after `await import` (module has NO module-bottom main — clean) |
| `evaluateHandoffCursor`, `evaluateCompletionPolicy`, `runStopCoordinator` | internal `stop-coordinator.mjs` | awaited |
| `ensureFirstSeen` / `bumpHardBlocks` (async, no internal await) | `task-watchdog.mjs:410,448` inside `mutateWatchdogState` updater | un-awaited BUT bodies contain zero awaits — mutation applies synchronously before first suspension; updater itself awaited at :194. Benign; flag style only |
| `withAsyncLock` (`async-lock.mjs`) | `execution-ledger.mjs`, `task-watchdog.mjs`, `stop-coordinator.mjs` | awaited |
| `withFileLock` / `readJson` / `writeJson` (`token-utils.mjs`) | `cache-utils.mjs`, `compact-threshold.mjs:1230,1237,1244,1251` | awaited |
| `getIndexArtifactGeneratedAt` (`index-core.mjs:4318`) | `query-index.mjs:133`, `resolve-context.mjs:92`, `route-task.mjs:407,1007`, `triage.mjs:83`, `verify-context.mjs:117` | all inside `return`/`await`ed async expressions or `await countRouteIo(budget, promise)` (`route-task.mjs:318-321` returns the promise — awaited by caller) — awaited |
| `readRecentCacheEntry` (`cache-utils.mjs:36`) | `route-task.mjs:1474,1486` | inside `await Promise.all([...])` — awaited |
| `runHookProcess` (`hook-process.mjs`), `appendTelemetryRow` (`hook-telemetry.mjs`) | `hook-chain-runner.mjs` | awaited |
| `inspectProjectImportant`, `scanTranscriptTail`, `analyzeTextFile`, `writeTextWithProfile`, `readRuntimeSafePatchConfig`, `pathExists` | `index/*.mjs` (`safe-patch.mjs`, `pre-edit-backup.mjs`, `post-edit-verify.mjs`, `stale-spec-check.mjs`, `anchor-search.mjs`) | awaited at call sites |

### Async boundary — extra findings

- **LB-09 (latent, medium): unguarded `main()` at module bottom** — `output-compression.mjs` last lines `main().catch(...)`, `reinject-context.mjs` same — both run on ANY `import()`. Repro: `node -e "import('.../output-compression.mjs')"` with empty stdin → `main()` runs, reads stdin, calls `process.exit(0)` (silent — kills the importer process). Currently dormant only because no shipped `.mjs` imports these modules (tests do import `output-compression.mjs`; suite stays green only because stdin EOFs and vitest workers survive the exit path). Contrast `execution-ledger.mjs:1724` / `compact-threshold.mjs:1409` / `stop-coordinator.mjs` which all guard with `isDirectRun()`/`invokedPath`. Mechanism: missing direct-run guard → silent exit-0 of any future importer (silent-skip class) + stdin read + possible `process.exit` inside another process's deadline.
- **LB-08 (confirmed, medium): silent deadline-expiry exits** — `output-compression.mjs:24` and `reinject-context.mjs:27` `setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()` emit NOTHING on expiry. A stalled `.ukit` read inside either hook → process exits 0 with zero output — indistinguishable from a clean no-op pass (§8 "abandons configured work due to error/timeout" requires a `systemMessage`). Same defect C22 fixed on the 3 gated hooks; these two advisory hooks were missed. Companion: `output-compression.mjs` crash path `main().catch` (:1491) writes stderr-only + `exitCode=1`; `compress-output.sh:69` `exit $?` propagates a silent non-zero with no stdout (LA-08 mechanism — the runtime side is lane B).
- **LB-10 (holds): `runCli` deadline** — `compact-threshold.mjs:1318-1330` arms BEFORE `loadRuntimeConfig`, announces on stdout, exits 0; `.catch(() => process.exit(0))` at :1410. Fires correctly.

## Seed verdicts

| Seed | Verdict | Evidence |
|---|---|---|
| **LB-01** Handoff stall breaker dead — dedupe clobbers `handoff` slot | **CONFIRMED (high)** | `stop-coordinator.mjs:565` `alreadyCoordinatedThisStop` writes `JSON.stringify({ lastStop: ... })` — replaces the whole file, dropping the `handoff` slot written by `bumpHandoffStallCount` (:468). Order in `runStopCoordinator` (:593 dedupe → :620 cursor eval) means every Stop invocation erases the streak → `count` is always 1 → `streak > maxStalledBlocks` (:513) is unreachable → a wedged RUN.md blocks every Stop forever (FR-004 violation). REPRO: `/tmp/repro-stall.mjs` — 15 coordinator invocations against a stuck cursor, `handoff.count` printed 1 every pass; live `.ukit/storage/cache/stop-coordinator/state.json` contains only `lastStop`, never `handoff`. Fix spec: spread `current` in the dedupe write (`{ ...current, lastStop: ... }`) exactly as `bumpHandoffStallCount` already does. |
| `buildCompactThresholds` double capacity read | **CONFIRMED (medium)** | `compact-threshold.mjs:492` `await readContextCapacityRecord(config?.projectRoot)` then `:493` `await resolveCompactCapacity(config)` → re-reads the same file at `:478→:462`. Two serial `.ukit`-volume `fs.readFile`s on the hardcap hot path per gate pass (and per `isHardCapExceeded` at :518). Chosen default §14: pass the record through / memoize, preserving `negotiated=null` semantics. |
| `maybeSweepTeeCache` swallow `:502` | **CONFIRMED (medium)** — plus two same-class siblings | `output-compression.mjs:502` `.catch(() => {})`; `execution-ledger.mjs:1189` `catch { /* advisory */ }`; `hook-telemetry.mjs:214` `catch { /* advisory */ }`. A persistent sweep error (EACCES/ENOSPC on `.ukit`) = permanent silent non-convergence with no announce, no telemetry — the exact swallow-all class C22 fixed in reset-compact-pressure/auto-prune-bash (which emit `emitDegrade`). Live backlog 2,417 files makes a silent failure observable, not theoretical. Fix shape: rate-limited `systemMessage` degrade (one per N failures), matching C22 posture. |
| Tee-sweep convergence vs live 2,727→2,417 files | **CLEARED-with-caveat (low doc defect)** | Mechanism converges monotonically: `overflow = eligibleNames.length - maxFiles` counts the FULL readdir (C22-10 fix verified at :419-445), removes ≤64 oldest-of-scanned per sweep. BUT bound is write-dependent AND the comment at :423-424 falsely claims the 7d age cutoff "drains the rest even without new writes" — no code path sweeps without a write. FR-006 requires stating the write-dependency; the comment states the opposite. Record as low-severity doc/convergence-honesty defect; mechanism itself sound. |
| Crash-streak file I/O (C22-05) | **CLEARED — holds** | Shell `completion-gate.sh:89-111`: byte-append bounded (file deleted when `streak > max` at :97-104 and on clean run at :111); `wc -c` of a wedged/garbage file still returns a count (content never parsed — can't wedge); omp `ukit-bridge.js:832-906` identical posture, shared file, resets at :906. Loud release + remediation text both transports. Max possible size = maxStreak+1 bytes. |
| `hook-chain-runner` post-C22-25 consumers | **CLEARED — holds** | `hook-chain-budget.mjs:32-33` literals re-baselined 12000/52000; sole consumers are `ukit-bridge.js:334,528` (`resolveChainExecTimeoutMs(scripts.length)` — margin via CHAIN_EXEC_MARGIN_MS:39,96-97). No stray 4000/16000 literals in `.omp`, runner, or config.yml. Killed-child `failureKind:'timeout'`/`'budget-exhausted'` records translate at `ukit-bridge.js:227-294` into user-visible `reason`/`warning` strings incl. the fail-open trade-off disclosure (:284). |
| Never-audited dirs (stop-coordinator, task-watchdog, hook-latency, hook-payloads, exec-ledger, memory) | Mixed | Bounds table above: all bounded EXCEPT `memory/projects/*.archive.json` (LB-05) and `permission-audit.log` (LB-06). `memory/sessions/` is a dormant dir with readers but zero shipped writers. |
| **LB-05** `.archive.json` append-only | **CONFIRMED (low)** | `src/core/memory/store.js:210-218` `appendSessionArchive` reads then rewrites `[...sessions, ...archived]` with no cap/prune/TTL — grows on every hygiene run that archives a session. Lane C owns `src/core/**` for the fix; surface recorded here for the register. |
| **LB-06** `permission-audit.log` unbounded append | **CONFIRMED (low)** | `auto-allow-bash.sh:192` + `auto-prune-bash.sh:70` `appendFile`; no truncation/rotation in shipped code (`reset-auto-permissions.mjs` deletes the whole file only on explicit reset). Live 4KB — low churn but no bound exists (FR-006). |
| C22 suspects re-trial (lane-B-owned portions) | See rows | LD-06 parity: **verified** — `ukit-bridge.js:827-906` carries the crash-streak breaker (bump→cap→release→reset) matching the shell grant. LA-06 dormancy: **holds** — zero shipped importers/invokers of `hook-input.mjs` outside tests. LA-08 mechanism: the runtime half confirmed as LB-08. |
| Post-C22 regression surface in lane-B files | **holds** | `withFileLock` stat-error path checks maxWait + backoff sleeps (`token-utils.mjs:176-188`); `execution-ledger.mjs` `realpathSync` basename-gated (:1715-1719); new `await fsp.*` sites in `stop-coordinator.mjs`/`task-watchdog.mjs` sit inside `withAsyncLock` `lockBudgetMs` slices and the armed `HOOK_DEADLINE_MS` (:158-160); `compact-threshold runCli` deadline verified armed-first. |
| `.claude/ukit/.ukit/` nested dir | convention, not flagged | growth bounded by install-time pruner (see census row). |

## Register candidates (SPEC §7 shape)

### BUG-C23-B1 · handoff stall-breaker streak erased every Stop — wedged RUN.md blocks forever
- Status: confirmed · Severity: high · Lane: B · Source: new
- Surface: `.claude/ukit/runtime/stop-coordinator.mjs:565` (+ mirror `templates/...`)
- Symptom: silent-block / unbounded block loop
- Root cause: `alreadyCoordinatedThisStop` overwrites `state.json` with `{ lastStop }` only, dropping the `handoff` slot; dedupe runs before the cursor evaluator each invocation → `bumpHandoffStallCount` always reads `prev = {}` → count stays 1 → `streak > maxStalledBlocks` unreachable → the FR-004 liveness breaker can never fire.
- Evidence: repro `/tmp/repro-stall.mjs` — 15 invocations, `handoff.count` = 1 every pass; live `state.json` lacks `handoff` after any real stop.
- Fix spec: `JSON.stringify({ ...current, lastStop: { key: sessionKey, ts: now } })` (preserve existing slots); regression test asserting count increments across coordinator invocations and releases at cap.

### BUG-C23-B2 · `buildCompactThresholds` double capacity read on hardcap hot path
- Status: confirmed · Severity: medium · Lane: B · Source: new (SPEC §1 seed)
- Surface: `compact-threshold.mjs:492-493` → `:478` → `:462`
- Symptom: hang exposure (second serial stalled-mount window per gate pass)
- Root cause: `resolveCompactCapacity` re-reads the capacity record `buildCompactThresholds` already fetched.
- Fix spec per §14: thread the record through (optional param on `resolveCompactCapacity`, or memoize) preserving `negotiated=null` when no record; callers unchanged.

### BUG-C23-B3 · sweep failures swallowed silently — tee/exec-ledger/hook-latency non-convergence invisible
- Status: confirmed · Severity: medium · Lane: B · Source: new (SPEC §1 seed + two siblings)
- Surface: `output-compression.mjs:502`; `execution-ledger.mjs:1189`; `hook-telemetry.mjs:214`
- Symptom: silent-skip → unbounded-growth under persistent sweep error
- Root cause: bare `catch(() => {})`/`catch { /* advisory */ }` with no emit/telemetry — permanent failure is indistinguishable from "no sweep needed".
- Fix spec: rate-limited §8 `systemMessage` degrade on repeated sweep failure (same posture as `emitDegrade` in auto-prune-bash).

### BUG-C23-B4 · silent deadline-expiry / silent crash exits on advisory hooks
- Status: confirmed · Severity: medium · Lane: B (shell side lane A for `compress-output.sh:69`)
- Surface: `output-compression.mjs:24` (deadline), `:1491` (stderr-only crash → exit 1); `reinject-context.mjs:27` (deadline)
- Symptom: silent-skip — stalled `.ukit` read or runtime crash yields exit 0/1 with no stdout
- Root cause: `process.exit(0)`/`exitCode=1` without a §8 `systemMessage`; C22 covered only the 3 gated hooks.
- Fix spec: emit advisory `systemMessage` before deadline exit and in `main().catch` (stdout JSON, redacted).

### BUG-C23-B5 · `memory/projects/<id>.archive.json` append-only, unbounded
- Status: confirmed · Severity: low · Lane: C (file ownership) — reported from lane-B census
- Surface: `src/core/memory/store.js:210-218`
- Symptom: unbounded-growth
- Root cause: archive rewritten as `[...sessions, ...archived]` with no cap; only writer-side bound is on the live sessions list, not the archive.
- Fix spec: cap archived sessions (count or age) at write time.

### BUG-C23-B6 · `permission-audit.log` append-only, unbounded
- Status: confirmed · Severity: low · Lane: A (hook files) — reported from lane-B census
- Surface: `.claude/hooks/auto-allow-bash.sh:192`, `.claude/hooks/auto-prune-bash.sh:70`
- Symptom: unbounded-growth
- Fix spec: prune lines older than TTL during the existing `auto-prune-bash` pass (it already computes `cutoff`).

### BUG-C23-B7 · unguarded `main()` runs on `import()` — silent exit-0 kills importers
- Status: confirmed (latent — no shipped importer yet) · Severity: medium · Lane: B
- Surface: `output-compression.mjs` module bottom; `reinject-context.mjs` module bottom
- Symptom: silent-skip / potential hang (stdin `for await`) inside any future importer
- Evidence: `node -e "import('<abs>/output-compression.mjs')" </dev/null` executes `main()` → `process.exit(0)`; no `isDirectRun()` guard unlike sibling modules.
- Fix spec: wrap in the same invoked-path guard used by `compact-threshold.mjs:1408-1412`.

## Non-findings (explicitly checked, clean)
- `withAsyncLock`/`withFileLock` wait loops: stale-reclaim requires provably dead pid; maxWait fail-open present in all three lock impls (`async-lock.mjs`, `token-utils.mjs`, `skill-router.sh` inline). C22-16 spin fix holds.
- `task-watchdog.sh` coordinator spawn: unref'd SIGKILL timer at HOOK_DEADLINE_MS (:153-156); missing coordinator fails open with no output — matches §8 silent row (no-op pass).
- `hook-input.mjs:106` `realpathSync` module-bottom: dormant — zero shipped importers (SHARED-READ note for lane A).
- `.omp/hooks/pre/ukit-bridge.js` `spawnSync` at :462 carries `timeout:2000`; `pi.exec` at :525 uses `chainExecTimeoutMs`.
- `skill-router.sh` compact CLI spawn bounded by the CLI's own armed deadline (C22-15 verified firing logic).

## Executor report
- EXECUTOR_TOOL: claude-code · EXECUTOR_MODEL: swe-2-medium · EXECUTOR_SUBAGENT: feature-implementer
- Status: PASS · Note: 7 confirmed findings (B1 high; B2-B4 medium; B5-B7 low/latent-medium); all lane-B seeds resolved with shipped-file evidence; zero un-awaited async-export callers in shipped code.
