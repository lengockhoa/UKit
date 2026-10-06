# SPEC — C95 resource/perf bug sweep: 5 verified bugs behind "UKit feels slow and heavy"

<!-- Written by handoff-planner (claude-opus-5-5) 2026-10-06. Evidence was measured on this
repo's live runtime state (.ukit/storage/**, ~/.claude/projects transcripts). Edit
`template_project/**` as the source of truth; the installed `.claude/**` / `.omp/**`
twins are gitignored and must be copied byte-identically (`cp` then `cmp`). -->

## 1. Problem and context

The user reports that UKit "has become slow and heavy on resources lately". Every Claude
Code / Codex / omp tool call runs a UKit hook chain (`node .claude/ukit/runtime/hook-chain-runner.mjs
--emit-verdict - <scripts>`; omp reaches the same runner via
`template_project/.omp/hooks/pre/ukit-bridge.js:581`). Five defects were measured on this repo:

| Bug | Where | Evidence (measured 2026-10-06) |
|-----|-------|-------------------------------|
| BUG-1 tee-cache sweep scan window | `template_project/.claude/ukit/runtime/output-compression.mjs:481-488` (`sweepTeeCache`), mirror `src/core/output/index.js:407-414` | `.ukit/storage/cache/tee`: 502 files, **374 older than the 7-day cutoff**, lowest readdir index of any expired file = 127. The scan only `stat`s `eligibleNames[0..127]`, so expired files past the head are never age-pruned, and the count cap (`overflow = 502-500 = 2`) evicts the oldest **of the first 128** — files newer than the 374 expired ones. |
| BUG-2 telemetry / ledger / payload / omp sweep scan window | `hook-telemetry.mjs:249-256` (`sweepTelemetryDir`), `execution-ledger.mjs:182-189` (`sweepExecLedgerDir`), `hook-payload-store.mjs:208-215` + `:260-267` (`sweepStalePayloadsAsync` / `sweepStalePayloads`), `template_project/.omp/hooks/pre/ukit-bridge.js:472-479` (`sweepHookErrorsDir`) | Same `for (name of eligibleNames) { if (scanned >= maxEntries) break; ... }` loop. `.ukit/storage/cache/hook-latency`: 201 files / 28 MB, **45 files older than the 14-day cutoff** (oldest 2026-09-17, 524 KB), lowest expired index 136 → never reachable. exec-ledger (200 files, 2.9 MB) is latent: nothing is past 30 d yet, but the same window applies. |
| BUG-3 duplicate telemetry spawns in chained `.sh` hooks | `template_project/.claude/ukit/runtime/hook-telemetry.sh:23` (`UKIT_TEL_ARMED=1` unconditional), `hook-input.sh:327-333`, `hook-chain-runner.mjs:292-299, 353-367` | A shim probe of the PreToolUse `Edit|Write` chain counted **12 node spawns, 6 of them `hook-telemetry.mjs --finish`**, plus 12 `sleep` and 6 `mktemp` processes. Each `--finish` costs ~20 ms of node start-up. The runner already measures every step (`childStartedAt`) but only records `.mjs` steps, so every `.sh` step pays a second node process to report the same number. Example: `handoff-model-guard.sh` 15 ms internal vs 42 ms inside the chain. |
| BUG-4 decision-plane circuit breaker not enforced across processes | `template_project/.claude/ukit/index/unic-decision.mjs:724-910` (`requestBatch`), `template_project/.claude/ukit/index/route-task.mjs:1719-1792` (`runRouteDecisionShadow`) | `decisionPlane.circuitBreaker {failureThreshold:3, cooldownMs:30000}` is configured but **unic-decision.mjs never reads it**. The only breaker (`src/decision/client.js:249-275`) is in-memory, and the hook path runs every request in a fresh detached process (`skill-router.sh:463-487` → `route-task.mjs --decision-shadow` → `spawnSync(node unic-decision.mjs)`), so it can never open. `.ukit/storage/decisions.tsv` (14,913 rows, 3.6 MB since 2026-09-27) holds **4,820 `auth-rejected`** route fallbacks (245/1260/2080/1390 per day on 09-27/28/29/10-04), 620 `deadline-exceeded` (each held a process up to the ~3–5 s deadline), 20 `gateway-error`. This violates `docs/pstack/UNIC_DECISION_SPEC.md:274` ("While open, owners immediately use fallback … rather than repeatedly waiting"). |
| BUG-5 transcript-boundary probe TTL defeats its own purpose | `template_project/.claude/ukit/runtime/compact-threshold.mjs:551-660` (`detectLatestCompactBoundaryAt`, `syncCompactPressureStateWithTranscript`), caller `template_project/.claude/hooks/context-hardcap-gate.sh:235-245` | `TRANSCRIPT_BOUNDARY_PROBE_TTL_MS = 2_000` claims "a burst of mutations incurs one scan", but real gated PreToolUse gaps from hook-latency data: **only 313 / 5,890 (5.3 %) are under 2 s** (p50 gap 10.9 s). So ~95 % of Edit/Write/Bash calls re-read and re-split a **4 MB** transcript tail (6–10 ms warm; transcripts reach 84 MB here) **and** take the pressure lock to rewrite `compact-pressure.json` (72–112 KB). Gate cost 100–109 ms without transcript vs 111–127 ms with an 84 MB one. |

Why now: these are the per-tool-call and per-prompt costs the user perceives, plus unbounded
disk growth past documented retention windows.

## 2. Goals

- G1 (BUG-1, BUG-2): every bounded sweep reaches any eligible file within a bounded number of sampled sweeps, regardless of readdir order; expired files are removed; the count cap never evicts a file while an older eligible file exists in the same scanned window, and over successive sweeps the scan window covers the whole directory.
- G2 (BUG-3): a `.sh` step run by `hook-chain-runner.mjs` spawns **zero** `hook-telemetry.mjs --finish` processes, zero telemetry `mktemp` and zero watchdog `sleep`; the runner writes exactly one hook-latency row per `.sh` step (same row shape as `.mjs` steps). Direct (non-chain) hook invocations keep today's behaviour exactly.
- G3 (BUG-4): after `failureThreshold` consecutive transport-class failures, subsequent `requestBatch` calls in **any process** return `{status:'unavailable', fallbackCode:'circuit-open'}` with zero network calls until `cooldownMs` elapses; then exactly one half-open probe is let through. The route shadow skips the `unic-decision.mjs` CLI spawn while the circuit is open.
- G4 (BUG-5): when the transcript size is unchanged since the last probe, the probe does zero reads and the gate does not rewrite `compact-pressure.json`; when it grew, only the appended bytes (capped at `tailBytes`) are scanned; a new `compact_boundary` is still detected on the very next call after it is appended.

## 3. Non-goals

- No change to retention windows, count caps, sampling probabilities or protected names (`.journal`, `.quarantine`, `gate-crash-counter.json`, 24 h ledger count-cap floor).
- No change to `decisions.tsv` growth/rotation (write-only O(1) append; recorded as out-of-scope in PLAN §2).
- No change to skill-router.sh (the detached shadow spawn stays; only its child gets cheaper), to `src/decision/client.js` (in-memory breaker stays as-is), or to `src/core/compact/threshold.js` (it has no transcript probe).
- No new config keys; BUG-4 reads the existing `decisionPlane.circuitBreaker`.
- No version bump, CHANGELOG release entry, publish or commit (orchestrator owns P3+/ship).

## 4. User journeys

- Developer works in Claude Code for days: tee cache and hook-latency stop accumulating files past their 7 d / 14 d windows; recent tee files are no longer evicted ahead of old ones.
- Developer edits files rapidly: each Edit/Write/Bash chain spawns ~6 fewer node processes (Edit chain) and the hard-cap gate stops re-reading 4 MB and rewriting 112 KB per call.
- Developer whose UNIC key is rejected (401/403) or whose gateway is down: after 3 failures, prompts stop paying a detached `unic-decision.mjs` spawn + network wait; every 30 s one probe checks recovery; on recovery the circuit closes automatically.
- Unhappy paths: corrupt/missing circuit file → circuit treated closed; unreadable telemetry dir → hook verdict unchanged; transcript truncated/rotated → full tail rescan; directory deleted mid-sweep → sweep returns without throwing.

## 5. Functional requirements

- FR-001 (BUG-1) Tee sweep scan window rotates.
  - Given `sweepTeeCache(dir, {now, maxAgeMs, maxFiles, maxEntries, maxRemovals, random})` and `eligibleNames.length = L`.
  - When `L > maxEntries`.
  - Then the sweep stats exactly `min(maxEntries, L)` names taken as a contiguous circular window starting at `start = Math.floor(random() * L)` (clamped to `[0, L-1]`; non-finite `random()` → 0): `eligibleNames[(start + i) % L]`. When `L <= maxEntries` every name is scanned (start irrelevant). Age-expired entries in the window are removed oldest-first; count-cap overflow evicts the oldest entries **within the window**; `maxRemovals` still bounds removals. Return shape stays `{ sampled: true, scanned, removed }`.
  - `random` defaults to `Math.random`; `maybeSweepTeeCache` forwards `random` to the sweep as well as using it for sampling (pass-through via `...options` is NOT enough because `maybeSweepTeeCache` destructures `random` — it must pass it explicitly).
  - Error cases: missing dir → `{sampled:true, scanned:0, removed:0}` (unchanged); a name that races away → skipped; `random()` returning ≥1 or NaN → clamped, never throws.
  - Mirror: `src/core/output/index.js` `sweepTeeCache` / `maybeSweepTeeCache` implement the identical contract.
- FR-002 (BUG-2) Same rotating-window contract for `sweepTelemetryDir`, `sweepExecLedgerDir`, `sweepStalePayloadsAsync`, `sweepStalePayloads`, `sweepHookErrorsDir`, with the same injectable `random` option forwarded by their `maybe*` wrappers (`maybeSweepTelemetryDir`, `maybeSweepExecLedgerDir`, `maybeSweepStalePayloadsAsync`, `maybeSweepStalePayloads`, and the omp bridge's sampled caller at `ukit-bridge.js:515`, which keeps calling `sweepHookErrorsDir(dir)` with the default `random`). Every existing protection is preserved byte-for-byte in behaviour: exec-ledger receipt-protected names and the 24 h `LEDGER_COUNT_CAP_MIN_AGE_MS` floor; payload-store 1 h age rule; telemetry 14 d / 200 files; omp hook-errors caps.
- FR-003 (BUG-3) Runner-owned telemetry for chained `.sh` steps.
  - Given `hook-chain-runner.mjs` runs a chain (both `--emit-verdict` and chain-marker modes).
  - When it spawns any step.
  - Then `stepEnv` carries `UKIT_HOOK_TELEMETRY_BY_RUNNER: '1'` in **both** modes (independent of `chainMarker`; `UKIT_HOOK_CHAIN_RUNNER` semantics unchanged), and after each step the runner calls `recordHookTiming({projectRoot, sessionId, event, tool, toolUseId, hook: scriptName, elapsedMs, outcome: failureKind})` for `.sh` steps exactly as it already does for `.mjs` steps (one row per step, `hook` = basename incl. `.sh`).
  - `hook-telemetry.sh`: when `UKIT_HOOK_TELEMETRY_BY_RUNNER = 1`, it sets `UKIT_TEL_ARMED=0` (all consumers test `= "1"`), and `ukit_hook_telemetry_arm` / `ukit_hook_telemetry_finish` return 0 immediately without `mktemp`, `node` or `sleep`.
  - Error cases: unset/empty/other marker value → today's direct behaviour (armed, one `--finish` row); telemetry write failure in the runner never changes the verdict, stdout or exit code (recordHookTiming is already advisory).
- FR-004 (BUG-4) Persisted decision circuit breaker.
  - State file `<projectRoot>/.ukit/storage/cache/decision-circuit.json`: `{ "schemaVersion": 1, "consecutiveFailures": <int ≥0>, "openedAt": <epoch ms|null>, "lastFallbackCode": <string|null>, "updatedAt": <epoch ms> }`.
  - New exports in `unic-decision.mjs`: `readDecisionCircuit(projectRoot, { config = null, now = () => Date.now() } = {}) → { state: 'closed'|'open'|'half-open', consecutiveFailures, openedAt, lastFallbackCode }` and `isDecisionCircuitOpen(projectRoot, opts) → boolean` (true only for `state === 'open'`).
  - `requestBatch`: only when `projectRoot` is a non-empty string (otherwise no breaker — existing callers/tests without a root keep today's behaviour). After the existing local validation (disabled / no-transport / empty / invalid / blocked-sensitive / endpoint-unconfigured all return first, unchanged, and never touch the breaker) and **before** the network loop: `open` → return `outcome('unavailable', { batchId, checkpoint, fallbackCode: 'circuit-open', circuitCause: lastFallbackCode })` with zero transport calls; `half-open` → claim the probe by persisting `openedAt = now()` (so concurrent processes see `open`), then proceed.
  - After the loop: success (a parsed response returned) → persist `consecutiveFailures: 0, openedAt: null`. Final outcome status `timeout` or `unavailable` (fallbackCode `deadline-exceeded`, `transport-error`, `auth-rejected`, `gateway-error`) → `consecutiveFailures += 1`, `lastFallbackCode = fallbackCode`; when it reaches `failureThreshold`, `openedAt = now()`; a failed half-open probe re-opens with a fresh `openedAt`. `unsupported` / `invalid` outcomes (`endpoint-rejected`, `malformed-response`) neither increment nor reset.
  - Config: `failureThreshold` and `cooldownMs` from `config.decisionPlane.circuitBreaker`, falling back to `{failureThreshold: 3, cooldownMs: 30000}`; non-finite or < 1 values fall back to the defaults.
  - Persistence is best-effort and atomic (write `<file>.<pid>.tmp` then `rename`); any read/parse/write error → treat as closed / skip the write, never throw.
  - `runHealthProbe` bypasses the breaker and does not modify the state file.
  - `route-task.mjs` `runRouteDecisionShadow`: before `spawnImpl`, if `isDecisionCircuitOpen(rootDir, {config, now})` (loaded via lazy `import('./unic-decision.mjs')` inside a try/catch → any failure means "closed") is true, set `result = { status: 'unavailable', fallbackCode: 'circuit-open' }` and skip the spawn; the rest of the receipt path is unchanged. Half-open does not skip (the CLI claims the probe).
- FR-005 (BUG-5) Incremental transcript-boundary probe.
  - Probe record (in `transcriptBoundaryProbe`) gains `scannedSize` (byte offset of the end of the last complete line already scanned) — `{ path, checkedAt, boundaryAt, scannedSize }`. `normalizeTranscriptProbe` keeps records without `scannedSize` valid (treated as `scannedSize: null` → full tail scan on next call).
  - New export `scanCompactBoundary(transcriptPath, { tailBytes = BOUNDARY_TAIL_BYTES, fromOffset = 0 } = {}) → Promise<{ boundaryAt, scannedSize, size }>` reads `[max(fromOffset, size - tailBytes), size)`, drops a leading partial line only when the read starts mid-line (byte before the start is not `\n`), and reports `scannedSize` = offset just past the last `\n` read. The existing `detectLatestCompactBoundaryAt(transcriptPath, { tailBytes })` keeps its signature and number return (delegates with `fromOffset: 0`) so current callers/tests are unaffected.
  - `syncCompactPressureStateWithTranscript(rawState, config, transcriptPath, { now, probeTtlMs, persistDeltaBytes = 256 * 1024 })`:
    - same path and `stat.size === previousProbe.scannedSize` (or within TTL as today) → reuse `boundaryAt`, no read, `probed: false`;
    - same path and `stat.size > scannedSize` → scan only `[max(scannedSize, size - tailBytes), size)`; the new `boundaryAt` = newest boundary found in the delta, else the previous `boundaryAt`;
    - path changed, no previous probe, or `stat.size < scannedSize` (truncation/rotation) → full tail scan (today's behaviour);
    - `probed: true` (caller persists) only when the path changed, `boundaryAt` changed, there was no previous `scannedSize`, or `scannedSize - persistedScannedSize ≥ persistDeltaBytes`; otherwise `probed: false` and the returned in-memory state still carries the updated probe.
  - Reset semantics (`reset: true` when `boundaryAt > lastCompactBoundaryAt`) are unchanged.
  - Error cases: stat/open/read failure → `boundaryAt` from previous probe if same path, else 0; never throws; a partial trailing line (no `\n`) is not counted as scanned (`scannedSize` stops at the last `\n`) so it is rescanned once complete.

## 6. Fullstack scope

### Backend
- `template_project/.claude/ukit/runtime/output-compression.mjs`, `src/core/output/index.js` (FR-001)
- `template_project/.claude/ukit/runtime/hook-telemetry.mjs`, `execution-ledger.mjs`, `hook-payload-store.mjs`, `template_project/.omp/hooks/pre/ukit-bridge.js` (FR-002)
- `template_project/.claude/ukit/runtime/hook-telemetry.sh`, `hook-chain-runner.mjs` (FR-003)
- `template_project/.claude/ukit/index/unic-decision.mjs`, `template_project/.claude/ukit/index/route-task.mjs` (FR-004)
- `template_project/.claude/ukit/runtime/compact-threshold.mjs` (FR-005)
### Database / schema / migrations
N/A — no database. New JSON state file `.ukit/storage/cache/decision-circuit.json` (FR-004) is created lazily; absence = closed.
### API contract
N/A — no network API changes; internal JS exports listed in §8.
### Frontend UI and state
N/A — CLI/hook runtime only, no UI.
### Integration
- Claude Code: settings.json chains run through `hook-chain-runner.mjs --emit-verdict` → FR-003 applies.
- omp: `ukit-bridge.js` uses the runner (chain-marker mode) → FR-003 applies; FR-002 covers its hook-errors sweep.
- Codex: hooks that invoke `.sh` scripts directly never see `UKIT_HOOK_TELEMETRY_BY_RUNNER` → unchanged direct telemetry.
### Security and permissions
- No permission/verdict path changes. FR-003 must not alter any step's stdout, exit code or permission decision. FR-004 never sends more requests than today (strictly fewer).
### Performance
- FR-003: PreToolUse Edit chain node spawns 12 → 6 (6 fewer `--finish`), 0 telemetry `sleep`/`mktemp`.
- FR-005: unchanged-size probe = 1 `stat`, 0 reads, 0 pressure-file writes.
- FR-004: while open, `requestBatch` makes 0 transport calls; the shadow makes 0 CLI spawns.
- FR-001/002: per-sweep cost unchanged (still ≤ `maxEntries` stats, ≤ `maxRemovals` removals).
### Observability / logging
- FR-003: hook-latency rows for `.sh` steps come from the runner (same `buildTimingRow` shape); `src/core/hookChainDoctor.js` (reads only `hook-chain-runner` rows) and `src/core/observability/adapters/ingest.js` (adapts every row) need no change.
- FR-004: `circuit-open` appears as a `fallbackCode` in decision receipts; the state file records `lastFallbackCode`.
### Deployment and rollback
- Shipped via `ukit install`/`ukit update` copying `template_project/**`. Rollback = revert the commit; the new state file and probe field are ignored by old code (extra JSON keys are harmless).

## 7. Data model

- `decision-circuit.json` — see FR-004. Invariants: `consecutiveFailures` integer ≥ 0; `openedAt` null or finite epoch ms; unknown/corrupt → closed.
- `compact-pressure.json` → `sessions[*].transcriptBoundaryProbe` gains optional `scannedSize: number` (FR-005). Missing → full rescan; extra key ignored by older runtimes.
- hook-latency rows unchanged in shape (FR-003 only changes who writes `.sh` rows).

## 8. API contract

Internal module exports (exact signatures):
- `sweepTeeCache(dir, { now, maxAgeMs, maxFiles, maxEntries, maxRemovals, random = Math.random } = {})`, `maybeSweepTeeCache(dir, { probability, random = Math.random, ...options } = {})` (runtime + src mirror).
- `sweepTelemetryDir(dir, { now, maxAgeMs, maxFiles, maxEntries, maxRemovals, random })`, `sweepExecLedgerDir(dir, { …existing, random })`, `sweepStalePayloadsAsync(dir, { …existing, random })`, `sweepStalePayloads(dir, { …existing, random })`, `sweepHookErrorsDir(dir, { …existing, random })`.
- `readDecisionCircuit(projectRoot, { config, now })`, `isDecisionCircuitOpen(projectRoot, { config, now })` (unic-decision.mjs).
- `scanCompactBoundary(transcriptPath, { tailBytes, fromOffset }) → Promise<{ boundaryAt, scannedSize, size }>` (compact-threshold.mjs).
- Env: `UKIT_HOOK_TELEMETRY_BY_RUNNER=1` (set by hook-chain-runner.mjs for every step).

## 9. UI behavior

N/A — no UI; hook stdout/stderr and exit codes must stay byte-identical.

## 10. Edge cases

- Sweeps: `L = 0`; `L = maxEntries` exactly; `L = maxEntries + 1`; `random()` returns 0, 0.999…, 1, NaN; dir deleted between readdir and stat; non-file dirents (excluded from `eligibleNames`, unchanged); all files inside the retention window → zero removals even when the window wraps.
- Telemetry: marker set but hook sourced outside the runner (marker inherited by a nested direct call) → unarmed (acceptable: the runner owns that step's row); hook-telemetry.sh missing → unchanged unarmed path.
- Circuit: two processes failing concurrently (counter may lose one increment — acceptable, advisory); file corrupt JSON / wrong types / future `openedAt`; `projectRoot` undefined; clock moves backwards (`now < openedAt` → treat as open until `now - openedAt >= cooldownMs` is computed on non-negative delta; negative delta → closed).
- Probe: transcript truncated (size < scannedSize); transcript path changes (new session/resume); partial trailing line; boundary line split across the previous/next scan; transcript missing.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| FR-001 tee sweep | expired file at index ≥ maxEntries removed with `random` start; count cap evicts oldest in window not newest; within-window files never removed; L ≤ maxEntries unchanged; src mirror parity | `tests/liveness/teeSweepScanWindow.test.js` (new) |
| FR-002 other sweeps | per sweep: expired file past index 128 removed with injected `random`; protections (ledger receipts, 24 h floor) hold; NaN random; existing BUG-C22 tests stay green | `tests/liveness/sweepScanWindow.test.js` (new) |
| FR-003 telemetry spawn | chain `.sh` step → 0 `--finish` spawns + 1 runner row; direct invocation → 1 row (unchanged); marker value `0` → armed; verdict/exit identical | `tests/hooks/chainTelemetrySpawn.test.js` (new) |
| FR-004 circuit | 3 failures → 4th call 0 transport calls + `circuit-open`; cooldown → one half-open probe; success resets; corrupt file → closed; no projectRoot → no breaker; route shadow skips spawn when open | `tests/index/unicDecisionCircuit.test.js` (new) |
| FR-005 probe | unchanged size → 0 reads + probed false; growth → only delta read + new boundary detected; truncation → full rescan; legacy probe without scannedSize; partial last line | `tests/hooks/transcriptProbeIncremental.test.js` (new) |

## 12. Acceptance criteria

- [ ] All five new test files pass and each contains a regression case that fails on today's code.
- [ ] Targeted existing suites listed per task pass.
- [ ] `yarn test:release-core` passes once after all five tasks land.
- [ ] Every edited `template_project/.claude/**` / `template_project/.omp/**` file is byte-identical to its installed twin (`cmp` exit 0).
- [ ] No change to retention windows, caps, hook verdicts or exit codes.

## 13. Migration / upgrade steps

1. `ukit update` copies the new runtime files; no config change.
2. Existing `compact-pressure.json` probes lacking `scannedSize` trigger one full scan, then go incremental.
3. `decision-circuit.json` is created on the first counted failure; existing installs start closed.
4. Existing over-retention backlogs (374 tee, 45 telemetry files here) drain over subsequent sampled sweeps (≤ `maxRemovals` per sweep).

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Rotating window: random or persisted cursor? | Random start, injectable `random` | No extra state file/write; expected coverage of the whole dir within ~L/maxEntries sweeps; deterministic tests via injection. |
| Does `auth-rejected` count toward the breaker? | Yes — counted by outcome status (`unavailable`), same as `src/decision/client.js:552` code path (which counts `lastError === 'unavailable'`, the status 401/403 maps to) | 4,820 auth-rejected rows prove repeated futile calls; status-based counting keeps runtime and src semantics aligned. |
| Breaker scope without `projectRoot` | Disabled | Keeps existing unit callers (`tests/index/unicDecision.test.js`) and any root-less caller unchanged. |
| Should open circuit suppress receipts? | No — receipt rows still land with `fallbackCode: circuit-open` | Keeps observability; decisions.tsv growth is out of scope. |
| Telemetry marker name | `UKIT_HOOK_TELEMETRY_BY_RUNNER` | Must be independent of `UKIT_HOOK_CHAIN_RUNNER`, which selects the omp decision contract and is intentionally absent under `--emit-verdict` (`hook-chain-runner.mjs:294-298`). |
| Probe persist threshold | 256 KiB of new scanned bytes | Bounds the delta re-read after a non-persisted call to ≤ 256 KiB while cutting ~95 % of pressure-file rewrites. |
| Split BUG-1 and BUG-2? | Yes, separate tasks | Different modules with independent retention contracts and tests; tee has the largest measured backlog and a src mirror. |

## 15. Review checklist

- [x] Every FR testable (Given/When/Then or exact contract above).
- [x] Every fullstack layer covered or N/A with reason.
- [x] No vague instruction remains.
- [x] Dependencies stated (none between tasks; disjoint files).
- [x] Phase 0 legacy sweep folded in (PLAN §2: queued SO-008, SO-009, roadmap measurement, planner-parity remain queued; no stale task records; only `docs/AI_HANDOFF/RUN.md` modified in git status, owned by the orchestrator).
