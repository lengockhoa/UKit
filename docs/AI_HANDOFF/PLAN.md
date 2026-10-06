# Handoff Plan — C95 resource/perf bug sweep (5 bugs)

Spec: `docs/AI_HANDOFF/SPEC.md` (evidence table in §1, FR-001..FR-005 in §5).

## 1. Intent

The user reports UKit has become slow and resource-heavy. This cycle fixes exactly five measured
defects behind that: two retention sweeps that cannot reach expired files past the first 128
readdir names (disk growth: 374 expired tee files, 45 expired telemetry files / 28 MB dir), a
double telemetry spawn on every chained `.sh` hook (6 extra node processes per Edit chain), a
decision-plane circuit breaker that is configured but never enforced across processes (4,820
futile `auth-rejected` calls + 620 deadline waits since 09-27), and a transcript-boundary probe
whose 2 s TTL misses ~95 % of calls (4 MB re-read + 112 KB locked rewrite per Edit/Write/Bash).

Success = every FR in SPEC §5 holds, verified by a new regression test per bug that fails on
today's code, with no change to retention windows, caps, hook verdicts or exit codes, on
Claude Code, Codex and omp.

## 2. Scope

In scope (one task per bug; disjoint files, all `Dependencies: none` → one wave):

| Task | Bug | Files owned |
|------|-----|-------------|
| TASK-001 | BUG-1 tee-cache sweep window (FR-001) | `template_project/.claude/ukit/runtime/output-compression.mjs`, `src/core/output/index.js`, `tests/liveness/teeSweepScanWindow.test.js` (new) |
| TASK-002 | BUG-2 telemetry/ledger/payload/omp sweep window (FR-002) | `template_project/.claude/ukit/runtime/hook-telemetry.mjs`, `template_project/.claude/ukit/runtime/execution-ledger.mjs`, `template_project/.claude/ukit/runtime/hook-payload-store.mjs`, `template_project/.omp/hooks/pre/ukit-bridge.js`, `tests/liveness/sweepScanWindow.test.js` (new) |
| TASK-003 | BUG-3 duplicate chain telemetry spawns (FR-003) | `template_project/.claude/ukit/runtime/hook-telemetry.sh`, `template_project/.claude/ukit/runtime/hook-chain-runner.mjs`, `tests/hooks/chainTelemetrySpawn.test.js` (new) |
| TASK-004 | BUG-4 persisted decision circuit breaker (FR-004) | `template_project/.claude/ukit/index/unic-decision.mjs`, `template_project/.claude/ukit/index/route-task.mjs`, `tests/index/unicDecisionCircuit.test.js` (new) |
| TASK-005 | BUG-5 incremental transcript-boundary probe (FR-005) | `template_project/.claude/ukit/runtime/compact-threshold.mjs`, `tests/hooks/transcriptProbeIncremental.test.js` (new) |

Each task also copies its edited `template_project/.claude/**` / `template_project/.omp/**`
files to the gitignored installed twin (`.claude/**`, `.omp/**`) byte-identically — the twin is
not a git-tracked target and does not collide across tasks. Existing tests that assert
superseded behaviour (e.g. a test counting `.sh`-written rows in chain mode) may be updated
by the owning task only; each task lists the suites it may touch.

Out of scope this cycle (recorded, not silently dropped):
- Phase 0 queued items stay queued in INDEX.md: SO-008 adaptive budgets/model routing, SO-009 prompt-cache experiments (both gated on TASK-C89-007 evidence), roadmap GO measurement, planner-parity (omp `handoff-planner` §7).
- `decisions.tsv` unbounded append (3.6 MB, write-only, O(1) append) — minor; rotation is a separate design.
- Backups (218 MB): all 28 day-dirs are inside the 30 d window — retention works as designed; size-based cap would be a policy change.
- Tests that write telemetry into the real repo (`hook-latency/sess-task005-parity.jsonl`, `unknown.jsonl`) — test hygiene, not runtime cost.
- Orphaned 17-day-old processes from old liveness tmp dirs — environment leftovers, not reproducible from current code.
- `auto-allow-bash` odd rules (`Bash(-e:*)`, `Bash(-d:*)`, `Bash(bash:*)`) — security review, not perf.
- `record-execution` 3 sync git spawns per test command; skill-router ~100 ms heredoc per Edit — by design / architectural.
- No `docs/TASKS.md` exists (no Ready-for-AI items); no stale task records; `git status` shows only `docs/AI_HANDOFF/RUN.md` modified (orchestrator cursor).
- No version bump / CHANGELOG release / publish / commit (orchestrator P3+).

## 3. Approach

- **BUG-1/2 (scan window):** keep one bounded `readdir` and the existing caps; replace the head-of-list loop with a circular window of `min(maxEntries, L)` names starting at `Math.floor(random() * L)` (clamped). `random` is an injectable option (default `Math.random`) explicitly forwarded by every `maybe*` wrapper so tests are deterministic. Rejected: a persisted cursor (extra state file + write per sweep); sorting all names by mtime (needs `stat` for all L entries — the exact cost the 128 cap exists to bound); raising `maxEntries` (only moves the cliff). Count-cap eviction stays "oldest within the scanned window" — with a rotating window it converges to the true oldest over sweeps and never removes anything inside the age window unless the dir is over its file cap (today's semantics).
- **BUG-3 (telemetry spawns):** the runner already measures every child (`childStartedAt`); make it the single owner of `.sh` step rows by dropping the `.mjs`-only condition at `hook-chain-runner.mjs:356` and exporting `UKIT_HOOK_TELEMETRY_BY_RUNNER=1` to every child in both modes. `hook-telemetry.sh` reads the marker once at source time and stays unarmed, making `arm`/`finish` no-ops. A new marker (not `UKIT_HOOK_CHAIN_RUNNER`) because that one selects the omp decision contract and is deliberately absent under `--emit-verdict`. Rejected: batching `--finish` calls (still ≥1 spawn); removing direct-mode telemetry (Codex direct hooks need it). Row semantics change slightly: the `.sh` row now includes bash start-up time — that is the true chain cost the doctor wants.
- **BUG-4 (circuit breaker):** a tiny file-backed breaker in `unic-decision.mjs` around the network loop of `requestBatch` (the only network entry for the CLI, route shadow and review-verdict). Status-based counting mirrors `src/decision/client.js:552` (`timeout`/`unavailable` count, which includes `auth-rejected` and `gateway-error`). Half-open admission is a lease: the probing process rewrites `openedAt = now()` before calling out, so concurrent processes see `open`. `route-task.mjs` lazily imports `isDecisionCircuitOpen` and skips the CLI `spawnSync` when open (saves a node spawn per prompt). Rejected: changing skill-router.sh to read JSON in bash (fragile, and the detached route-task child is already cheap compared with the CLI spawn + network wait); suppressing receipts while open (loses observability).
- **BUG-5 (probe):** key the probe on bytes already scanned. Transcripts are append-only JSONL, so the newest `compact_boundary` can only appear in the appended delta; unchanged size → zero reads; growth → read only the delta; shrink/path change → today's full tail scan. Persist the probe only when something meaningful changed or ≥256 KiB of new bytes were scanned, which removes the ~95 % per-call pressure-file rewrites while bounding the re-read after a skipped persist. The 2 s TTL stays as a cheap fast path. Rejected: raising the TTL (delays auto-compact detection, which this probe exists to catch).
- **Unattended defaults** (no human available): all open questions are resolved in SPEC §14.
- **Task sizing:** each task is one bug with its own regression test. Task-budget validator: TASK-001/003/004/005 `VERDICT: ok`; TASK-002 `needs_breakdown` (5 target files > 3) — dismissed in its Discussion (identical ~5-line loop change in 4 runtime files + 1 shared test file; splitting would create a same-wave shared test file).
- **Wave plan:** all five tasks `Dependencies: none`, disjoint Target Files → wave 1 = 5 tasks (executed `handoff.maxParallelAgents = 2` at a time). Existing suites shared across tasks (`c22SweepCountCap`, `laneBBounds`, `ompHookBridge`) are read-only for every task.

## 4. Test Plan

| Type | Test Name | Expected |
|------|-----------|----------|
| regression | `tee sweep removes an expired file at readdir index >= maxEntries when the window starts there` (TASK-001) | 600 files, 300 expired at names sorting last; `random: () => 0.9` → `removed > 0` and every removed name is expired; RED today (`removed` = 0 among expired past index 127) |
| happy | `tee sweep with L <= maxEntries scans every file` (TASK-001) | 10 files, 3 expired → `scanned: 10, removed: 3` |
| edge (boundary) | `tee sweep never removes in-window files when under the file cap even when the window wraps` (TASK-001) | 200 fresh files, `random: () => 0.99` → `removed: 0`, all 200 remain |
| edge (malformed input) | `tee sweep tolerates random() returning NaN or 1` (TASK-001) | no throw; `scanned === min(maxEntries, L)` |
| regression | `sweepTelemetryDir/sweepExecLedgerDir/sweepStalePayloads(Async)/sweepHookErrorsDir reach an expired file past index 128` (TASK-002) | each removes the far expired file with injected `random`; RED today |
| edge (protection) | `exec-ledger window never removes receipt-protected names or files younger than 24 h under count cap` (TASK-002) | protected names survive; fresh files survive |
| edge (missing dir) | `each sweep on a missing dir returns removed 0 without throwing` (TASK-002) | `{ removed: 0 }` |
| regression | `chained .sh step spawns no hook-telemetry --finish and the runner writes one row for it` (TASK-003) | spawn log has 0 `--finish`; hook-latency has exactly 1 row with `hook: '<name>.sh'`; RED today (1 `--finish`, 2 rows) |
| happy | `direct .sh invocation (no runner) still writes exactly one --finish row` (TASK-003) | 1 row, unchanged |
| edge (env value) | `UKIT_HOOK_TELEMETRY_BY_RUNNER=0 leaves the hook armed` (TASK-003) | 1 `--finish` row |
| edge (verdict) | `chain verdict, stdout and exit code identical with and without the marker` (TASK-003) | byte-equal |
| regression | `three transport failures open the circuit; the fourth requestBatch makes zero transport calls` (TASK-004) | 4th returns `{status:'unavailable', fallbackCode:'circuit-open'}`, transport call count stays 3 (×retries); RED today (4th call hits transport) |
| happy | `after cooldown one half-open probe goes through; success closes the circuit` (TASK-004) | probe called once; state file `consecutiveFailures: 0, openedAt: null` |
| edge (corrupt state) | `corrupt/missing decision-circuit.json is treated as closed` (TASK-004) | transport called; no throw |
| edge (no root) | `requestBatch without projectRoot never opens a circuit` (TASK-004) | 5 failures → 5th still calls transport |
| edge (deterministic outcome) | `endpoint-rejected (400) does not increment the counter` (TASK-004) | `consecutiveFailures` unchanged |
| integration | `runRouteDecisionShadow skips spawnImpl when the circuit is open` (TASK-004) | `spawnImpl` call count 0; receipt `fallbackCode: 'circuit-open'` |
| regression | `unchanged transcript size → zero reads and probed false after the TTL` (TASK-005) | `now + 60_000`, same size → `fs.open` not called (spy) and `probed: false`; RED today (rescan + `probed: true`) |
| happy | `appended compact_boundary is detected on the next call by scanning only the delta` (TASK-005) | `reset: true`, bytes read ≤ appended length + 1 |
| edge (truncation) | `transcript shrink triggers a full tail rescan` (TASK-005) | boundaryAt from the new content; `probed: true` |
| edge (legacy record) | `probe without scannedSize does one full scan then goes incremental` (TASK-005) | first call `probed: true` with `scannedSize` set |
| edge (partial line) | `a trailing partial line is not counted as scanned` (TASK-005) | `scannedSize` = offset after last `\n`; boundary completed later is detected |

## 5. Verification

Repo scripts (from `package.json`): `test` = `vitest run`, `test:release-core` = `vitest run --exclude tests/integration/packageArtifact.test.js`. **This project has no `lint` and no `typecheck` script** — none is run; that is intentional, not an omission. Per task (exact commands are in each task file):

```bash
yarn vitest run <task's new test file> <task's targeted existing suites>
cp template_project/<edited runtime file> <installed twin> && cmp template_project/<edited runtime file> <installed twin>
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-00N.md
```

After all five tasks land (run once, never in parallel duplicates):

```bash
yarn test:release-core
```

## 6. Acceptance

- [ ] TASK-001: `yarn vitest run tests/liveness/teeSweepScanWindow.test.js` passes; its regression case fails on pre-fix code (RED captured in Executor Report).
- [ ] TASK-002: `yarn vitest run tests/liveness/sweepScanWindow.test.js tests/liveness/c22SweepCountCap.test.js` passes; RED captured.
- [ ] TASK-003: `yarn vitest run tests/hooks/chainTelemetrySpawn.test.js tests/hooks/hookTelemetryWiring.test.js tests/hooks/chainTelemetryRowShape.test.js` passes; RED captured.
- [ ] TASK-004: `yarn vitest run tests/index/unicDecisionCircuit.test.js tests/index/unicDecision.test.js tests/decision/shadow.test.js` passes; RED captured.
- [ ] TASK-005: `yarn vitest run tests/hooks/transcriptProbeIncremental.test.js tests/hooks/contextHardcapGate.test.js tests/core/compactRuntimeParity.test.js` passes; RED captured.
- [ ] Every edited `template_project/.claude/**` and `template_project/.omp/**` file: `cmp` with its installed twin exits 0.
- [ ] `yarn test:release-core` passes once after all tasks.
- [ ] No retention window, cap, probability, hook verdict or exit code changed (reviewer diff check).

## Planner Report
PLANNER_MODEL: claude-opus-5-5
PLAN_REVIEW: Approved by claude-opus-5-5

## Planner Self-Audit
Checklist: 14/14 pass
- Coverage: §6 rows map 1:1 to TASK-001..005 plus the shared twin-`cmp` and release-core rows; every task traces to one SPEC FR (FR-001→TASK-001, FR-002→TASK-002, FR-003→TASK-003, FR-004→TASK-004, FR-005→TASK-005); unhappy paths (missing dir, corrupt state, no root, truncation, partial line, unwritable telemetry dir) have test rows; Phase 0 leftovers are recorded in §2.
- Correctness: every existing Target File and test path was checked with `ls`; new files are marked `(new)`; commands use `yarn vitest run` / `yarn test:release-core` (defined scripts; no lint/typecheck script exists); same-wave Target Files are disjoint; no task consumes a symbol another task creates.
- Test quality: every task has a RED regression row plus ≥2 edge kinds (boundary/wrap, malformed input, protection, missing path, env value, verdict parity, corrupt state, truncation, partial line) with concrete expected values.
Fixed during audit: removed installed-twin and conditional test-file bullets from Target Files (validator counted copies as source targets); merged TASK-004 status-classification cases (9 → 8 rows); made `c22SweepCountCap` / `laneBBounds` / `ompHookBridge` read-only for all tasks so no two same-wave tasks can edit them; corrected the `src/decision/client.js` line reference (552).
Known gaps: (1) BUG-1 and BUG-2 are the same defect class (head-of-readdir scan window) in two independent retention surfaces; they are counted as two bugs because the code, data and tests are separate. (2) The new runner `.sh` rows include bash start-up in `elapsedMs` (truer chain cost, but not identical to the old in-hook number). (3) The cross-process breaker counter can lose an increment under concurrent failures (advisory; the threshold is still reached). (4) `decisions.tsv` growth and the detached `route-task.mjs` spawn per prompt remain (out of scope). (5) Planner investigation left probe rows in gitignored `.ukit/storage/cache/hook-latency/planner-probe.jsonl`, a `planner-probe` session in `compact-pressure.json` and a few `decisions.tsv` rows; tmp probe dirs under `mktemp -d` were not deleted because an `rm -rf` cleanup was refused by the dangerous-command hook. None of these affect `git:clean`.

## Plan Review Log

### Round 1 — 2026-10-06 · claude-opus-5-5
Status: Approved

COMPLETENESS:
  - none (no TODO/TBD; all 5 FRs have a Given/When/Then or exact contract, a task, a test file and an acceptance command; Phase 0 leftovers recorded in PLAN §2).
CONSISTENCY:
  1. (minor) SPEC §14 row 2 / PLAN §3 BUG-4 cite `src/decision/client.js:552` as precedent for counting `auth-rejected`; the code agrees (401/403 → `lastError='unavailable'` at client.js:505-507, counted at :552), but the comment at client.js:548-551 says auth rejection must NOT count. The spec follows the code; client.js is a non-goal, so that stale comment stays as known drift. TASK-004 must follow the code, not the comment.
CLARITY:
  2. (minor) SPEC §10 clock-backwards rule contradicts itself ("now < openedAt → treat as open until … ; negative delta → closed"). TASK-004 should use: negative delta (`now < openedAt`) → `closed` (the final clause, consistent with "corrupt/future openedAt → closed"). No test row covers it, so either reading passes the gate.
  3. (minor) PLAN §4 TASK-003 regression row says "RED today (1 `--finish`, 2 rows)". Today a chained `.sh` step already gives exactly 1 `<name>.sh` row (from `--finish`) plus the runner's aggregate `hook: 'hook-chain-runner'` row (hook-chain-runner.mjs:416), and that is still 2 rows after the fix. So the RED discriminator is the `--finish` spawn count (1 → 0), not a row count. Assertions must filter by `hook`; a total-row-count assertion would fail after the fix.
  4. (minor) SPEC FR-005 `persistedScannedSize` is never defined. Read it as `previousProbe.scannedSize` loaded from disk (`rawState.transcriptBoundaryProbe`), so the delta re-read after skipped persists stays ≤ `persistDeltaBytes`.
SCOPE:
  - none — one bug per task, disjoint Target Files, single wave; out-of-scope items listed explicitly.
YAGNI:
  - none — no new config keys; the injectable `random` and the breaker exports exist for deterministic tests and the route-shadow skip.

NOTES: Spot-checked against source: the head-of-readdir `scanned >= maxEntries` loop at every cited sweep (output-compression.mjs:481, src/core/output/index.js:407, hook-telemetry.mjs:250, execution-ledger.mjs:183, hook-payload-store.mjs:209/:261, ukit-bridge.js:473), unconditional `UKIT_TEL_ARMED=1` (hook-telemetry.sh:23), the `.mjs`-only runner row (hook-chain-runner.mjs:356), `circuitBreaker` unread in unic-decision.mjs, and the 2 s TTL (compact-threshold.mjs:558). All 5 bugs are real. Existing sweep suites (c22SweepCountCap, laneBBounds, ompHookBridge) are order-agnostic, so a random window keeps them deterministic. Reviewer model = planner model (claude-opus-5-5): no same-model rule applies to plan review, but this was not a cross-model check.
