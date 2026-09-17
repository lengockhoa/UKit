# TASK-019 — Add direct-hook latency telemetry

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H08

## Goal
Give direct Claude hooks the same bounded observability as OMP so gateway silence, hook latency, overflow, and timeout can be correlated.

## Target Files
- `.claude/ukit/runtime/hook-telemetry.mjs`, template mirror — redacted append API.
- `.claude/hooks/*.sh`, template mirrors — envelope/finish markers through shared runner.
- `tests/hooks/hookTelemetry.test.js` — schema, bounds, redaction, rotation tests.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | direct hook invocation | RED: no row today; GREEN: one versioned timing row |
| happy | normal direct hook | one JSONL row with event/tool/hook/elapsed/outcome |
| edge | payload contains synthetic secret | value absent; only safe metadata stored |
| edge | telemetry dir unwritable | hook behavior/status unchanged |
| boundary | file exceeds cap | bounded rotation/pruning, no hot-path sweep |

## Test Files
- `tests/hooks/hookTelemetry.test.js`
- `tests/hooks/sensitiveDataGuard.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/hookTelemetry.test.js tests/hooks/sensitiveDataGuard.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [ ] Direct and OMP rows share a versioned schema.
- [ ] Telemetry is advisory and bounded.
- [ ] No stdin/stdout body or detected secret is persisted.

## Dependencies
- TASK-014, TASK-016, TASK-018

## Interfaces
- Consumes: `recordHookTiming({sessionId,event,tool,hook,elapsedMs,outcome})`.
- Produces: `.ukit/storage/cache/hook-latency/<session>.jsonl` metadata only.

## Discussion
Session IDs must pass existing `safeName`; telemetry failures never weaken fail-closed gates.

Executor design notes (TASK-019 implementation):
- **Envelope = staged file mtime.** No clock is read at arm time (bash 3.2 on macOS has no ms clock); the staged payload file's mtimeMs is the start marker. The finish subtracts `process.uptime()` so the row measures the hook, not the telemetry process boot. Hooks that exit before staging (refuse path) record `elapsedMs: null` — unknown stays unknown, never zero.
- **Finish flows through the shared runner exit path.** `ukit_cleanup_hook_input` (already the single EXIT-trap target in all 18 stdin-staging wrappers) emits the marker while the staged file still exists; the wrappers only gain one `source ... hook-telemetry.sh || true` line. The hook's exit status is captured BEFORE the cleanup conditionals can reset `$?` (this bit me once: a block verdict initially landed as `outcome: "ok"`).
- **Cost:** one `node` spawn per hook exit, measured ~18ms (benchmarked 8x). No extra work on the arm path. The 3 non-staging hooks (auto-prune-bash, reinject-context, reset-compact-pressure) are intentionally not armed — they have no envelope to time.
- **`UKIT_INPUT_FILE`/`PROJECT_ROOT` are passed explicitly** to the finish child: they are plain shell variables (never exported), so ambient-env inheritance silently produced `unknown` session rows in the first cut.
- **realpath main-detection:** the `--finish` CLI initially matched `import.meta.url` against unresolved `argv[1]`; through symlinked install paths (macOS `/var` → `/private/var`, `/tmp`) main-detection silently failed and no row was written. Caught by manually running an installed-tree mirror; pinned by the symlink regression test (written RED first, then fixed).
- **Redaction is allowlist-shaped, not filter-shaped:** `buildTimingRow` copies exactly eight known fields; payload bodies, `tool_input`, stdout/stderr, and any unknown key cannot reach a row even if a future caller passes them. Direct rows reuse the TASK-018 taxonomy (`ok` / `exit-code`; timeout/overflow kills bypass the EXIT trap so those kinds stay chain-runner-reported). Chain rows gain `v` + `outcome` computed from the existing per-script `failureKind`s — no re-measurement.
- **Bounded by design:** per-session cap (default 512 KiB, clamped env `UKIT_HOOK_TELEMETRY_MAX_BYTES`, per-call override) with newest-half pruning on the touched file only; the append path never lists the telemetry directory (asserted via an fs.readdirSync spy).
- **Pre-existing flake found (out of scope, documented for routing):** the 4 MiB refuse-path stress against `sensitive-data-guard.sh` intermittently hangs the guard until the harness timeout — reproduced on the main build too (main 1/25; this worktree 3/25; this worktree with node removed from PATH so telemetry cannot spawn: 1/30). The hang lives in TASK-014's staging/refuse interaction (`head -c` + `cat` drain vs the still-writing producer), not in telemetry. Guard semantics are explicitly frozen for this wave, so I did not touch it — suggest routing to the TASK-015/H01 lane.

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: feature-implementer
- RED_OUTPUT: |
    Final RED run (2026-09-17 11:45:25 +07, `yarn vitest run tests/hooks/hookTelemetry.test.js` inside the worktree, before any implementation existed — 9/9 failing for the expected reasons):

    ```
     ❯ tests/hooks/hookTelemetry.test.js (9 tests | 9 failed) 741ms
       × hook-telemetry.mjs — shared versioned append API > builds a versioned metadata-only row from an allowlist of fields 15ms
         → Failed to load url /Volumes/.../templates/.claude/ukit/runtime/hook-telemetry.mjs (resolved id: ...). Does the file exist?
       × hook-telemetry.mjs — shared versioned append API > appends through safeName so hostile session ids cannot escape the latency dir 2ms
         → Failed to load url .../hook-telemetry.mjs. Does the file exist?
       × hook-telemetry.mjs — shared versioned append API > rotation keeps the file bounded, prunes oldest rows, and never sweeps the directory 1ms
         → Failed to load url .../hook-telemetry.mjs. Does the file exist?
       × hook-telemetry.mjs — shared versioned append API > is advisory: a broken telemetry target returns false and never throws 3ms
         → Failed to load url .../hook-telemetry.mjs. Does the file exist?
       × direct hook telemetry — sensitive-data-guard.sh > regression: a direct hook invocation writes exactly one versioned timing row 83ms
         → Error: ENOENT: no such file or directory, open '/var/folders/.../ukit-hook-tel-Nvboza/.ukit/storage/cache/hook-latency/tel-direct-1.jsonl'
     Test Files  1 failed (1)
          Tests  8 failed | 1 passed (9)
    ```

    Representative RED assertions:
    - Unit tests: `Failed to load url .../hook-telemetry.mjs` — the shared append API module did not exist.
    - E2E direct-hook tests: `ENOENT ... hook-latency/tel-direct-1.jsonl` — a direct guard invocation wrote no latency row today (the regression case's whole point).
    - The schema-sharing test's chain half reached a row but no `v` key existed on chain rows pre-implementation.

    First RED attempt showed `8 failed | 1 passed`: the unwritable-target test passed vacuously before telemetry existed, so it was strengthened (asserts the writable control root DID receive a row) — final RED before implementation: 9 failed | 0 passed. During development two more RED→GREEN cycles were run honestly: the strengthened control (RED), and the symlinked-install `--finish` regression test (RED: `Tests 1 failed | 9 passed` — no row through a `/tmp`-style symlink because `import.meta.url` is realpathed while `argv[1]` is not).
- Verification Output: |
    §Verification Command, fresh run inside the worktree (2026-09-17 12:04:10 +07):

    ```
    $ node_modules/.bin/vitest run tests/hooks/hookTelemetry.test.js tests/hooks/sensitiveDataGuard.test.js
     ✓ tests/hooks/hookTelemetry.test.js (10 tests) 646ms
     ✓ tests/hooks/sensitiveDataGuard.test.js (41 tests) 3436ms
     Test Files  2 passed (2)
          Tests  51 passed (51)
    Done in 4.18s.
    ```

    Consolidated blast-radius sweep, same worktree (2026-09-17 11:59:27 +07):

    ```
    yarn vitest run tests/hooks/hookTelemetry.test.js tests/hooks/sensitiveDataGuard.test.js tests/hooks/hookInputBounds.test.js tests/hooks/ompHookBridge.test.js tests/consistency/templateParity.test.js
     Test Files  5 passed (5)
          Tests  139 passed (139)
    Done in 3.90s.
    ```
    (139/139 confirmed again in 3 further consecutive runs; the consolidated set was additionally green in an earlier run between two flake observations.)

    Additional targeted sweeps, same worktree:
    - `yarn vitest run tests/hooks/blockDangerous.test.js tests/hooks/executionLedgerConcurrency.test.js tests/hooks/outputCompressionHook.test.js` → `Test Files 3 passed (3), Tests 34 passed (34)` (representatives for the edited wrapper variants: block-dangerous, record-execution 32 MiB staging + cleanup chain, compress-output's HOOK_DIR/indented source block).
    - Live-mirror e2e check (installed-tree layout, not templates): guard invoked via `<root>/.claude/hooks/sensitive-data-guard.sh` wrote `{"v":1,"ts":...,"hookEvent":"PreToolUse","toolName":"Read","toolUseId":null,"hook":"sensitive-data-guard.sh","elapsedMs":33,"outcome":"ok"}` — metadata only.
- Status: PASS
- Note: |
    Implementation summary: new `hook-telemetry.mjs` is the single versioned append API (`TELEMETRY_VERSION=1`; `buildTimingRow` allowlist → `{v,ts,hookEvent,toolName,toolUseId,hook,elapsedMs,outcome}`; `recordHookTiming` per the Interfaces contract; `appendTelemetryRow` with per-session cap 512 KiB default, clamped env `UKIT_HOOK_TELEMETRY_MAX_BYTES`, newest-half rotation on the touched file only, strictly advisory boolean returns). New `hook-telemetry.sh` arms the envelope for the 18 stdin-staging wrappers (one added source line each; mtime of the staged payload is the start marker). `hook-input.sh`'s `ukit_cleanup_hook_input` (the shared runner exit path) emits the finish marker before deleting the staged payload, capturing the hook's exit status before its own conditionals reset `$?`. `hook-chain-runner.mjs` drops its inline writer in favor of the shared API and now emits versioned rows with `hook: "hook-chain-runner"` and `outcome` aggregated from its own failure taxonomy (budget-exhausted wins, else first non-ok kind). Live mirrors (.claude/hooks, .claude/ukit/runtime, .omp/hooks/pre/ukit-bridge.js) copied inside the worktree so templateParity + bridge parity pass (they were absent in this fresh worktree — parity red pre-copy on main's own files, fixed by the copy, not by edits). Acceptance criteria: direct and OMP rows share the versioned core schema (asserted key-set equality/arrayContaining on both row sources); telemetry is advisory and bounded (broken-target unit test, rotation test, readdir-spy no-sweep assertion); no stdin/stdout body or detected secret is persisted (secret-payload e2e asserts the synthetic value and prompt text are absent from the raw file, and the row key set is exactly the eight-field allowlist). Out-of-scope flake documented in Discussion (TASK-014 refuse-path hang, reproducible on main without telemetry). Milestones committed in-worktree only: 640f0c0 (red-tests), b6f678d (green-module-wiring), 6ad1257 (finish-marker env passthrough + realpath main-detection).

## Reviewer Verdict

VERDICT: changes_requested
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important:
    - templates/.claude/ukit/runtime/hook-telemetry.sh:34 — the `--finish` child is spawned synchronously with no deadline (no `timeout`, no watchdog kill, no self-deadline timer in `finishMain`), so a wedged node holds the hook's EXIT trap indefinitely. Confirmed empirically: with a PATH shim where node sleeps only for the hook-telemetry.mjs invocation, sensitive-data-guard.sh did not exit within a 20s harness timeout, while the identical tree with hook-telemetry.sh removed exited in 0.33s. All 18 armed wrappers run this on every hook exit, including the fail-closed guard — a wedge (slow binary resolution, stalled external/network volume under .ukit/storage/cache) turns an exit-2 block verdict into a host hook-timeout error, exactly the C19 intermittent-hang class this wave exists to eliminate. Bound the child (background + bounded kill watchdog in `ukit_hook_telemetry_finish`, or a self-deadline timer in `finishMain` following the vision-router.sh / hook-process.mjs pattern) while keeping `return 0`, and pin it with a sleeping-node-shim regression test.
  minor:
    - templates/.claude/ukit/runtime/hook-telemetry.mjs:221,242 — spawnOverheadMs is captured at finishMain entry, before readEnvelope (up to 2 MiB read+JSON.parse), so elapsedMs includes the telemetry's own envelope read; bias is sub-ms for typical payloads but grows with payload size. Measure the overhead immediately before building the row.
    - templates/.claude/ukit/runtime/hook-telemetry.mjs:118 — appendTelemetryRow serializes any row object it receives; the buildTimingRow allowlist is enforced only on the direct path, while hook-chain-runner.mjs:144-158 passes its own richer object (budgetMs/scripts[]). Today those fields are metadata-only, but the header's "buildTimingRow is the ONLY place row fields are chosen" contract is caller-discipline, not API-enforced — either apply the allowlist inside appendTelemetryRow or scope the header claim to direct rows.
    - templates/.claude/ukit/runtime/hook-telemetry.mjs:231 — refuse-path rows (UKIT_INPUT_FILE empty, e.g. the guard's refuse exit) have no envelope, so every refuse event across all sessions lands in one shared unknown.jsonl, losing per-session correlation exactly on fail-closed exits. Acceptable per the "unknown stays unknown" note; reconsider only if refuse correlation becomes a need.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Targeted verification re-run green (51/51: hookTelemetry 10, sensitiveDataGuard 41). Redaction held: synthetic-secret e2e shows raw file contains only the eight-field allowlist row; templateParity/live mirrors match; the context-window-guard capacitySource clobber from the copy-back was repaired in 70e716e. The single blocking item is the unbounded finish child (known prior finding — confirmed, not refuted). Reviewer config alias is unic-smart (smart tier); actual reviewer model is bao-opus, which differs from executor bao-sonnet — isolation satisfied.
