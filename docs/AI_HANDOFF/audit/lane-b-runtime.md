# Lane-B audit — runtime modules + index helpers + omp bridge + cache growth

- Task: TASK-050 (read-only audit; no shipped source modified)
- Scope: `templates/.claude/ukit/runtime/*.mjs` (incl. shared-read `hook-input.*`), `templates/.claude/ukit/index/*.mjs` + `lib/index-core.mjs`, `templates/.omp/hooks/pre/ukit-bridge.js`, `.ukit/storage/cache/**` live behavior.
- Method: code-level inspection (file:line), live `.ukit/storage/cache/` + `.claude/ukit/` inspection on the dev repo, `node --check` on all 16 audited modules (all OK), template↔installed-mirror `diff -q` spot checks (parity OK on provision-worktree, output-compression, token-utils, ukit-bridge).
- Row shape: SPEC §7 minus fix fields (audit rows; `Fix spec`/`Regression test`/`Fix commit` owned by wave-3 fix tasks).

## Seed verdicts (SPEC §1 lane-B seeds)

| Seed | Verdict | Proof |
|---|---|---|
| `.ukit/storage/cache/tee/` unbounded growth | **confirmed** (B-01) | 3,642 files / 26M live; writer `output-compression.mjs:388-404` + mirror `src/core/output/index.js:365-380`; zero prune/sweep/readdir in writer or any hook (`grep -rn "prune|sweep|unlink" output-compression.mjs compress-output.sh` → only output-history slice at :1122) |
| `provision-worktree.mjs` spawnSync timeouts | **confirmed** (B-02) | `:89` and `:112` `spawnSync('git', …, { encoding:'utf8' })` — no `timeout` key; wedged git (credential helper / NFS stall) blocks forever |
| `route-task.mjs` exec paths | **cleared** | single spawn site `:81-85` carries `timeout: VISION_DETECT_TIMEOUT_MS` (800ms, `:57`); spawnSync timeout kills the direct child and `extract-image --detect` spawns no grandchildren; adapter calls wrapped in `awaitBoundedRouteCacheOperation` deadline (`:254-318`) |
| lock-file lifecycle (`query-index-cache.json.lock` etc.) | **cleared** (with cosmetic note B-07) | `token-utils.mjs:132-204` withFileLock: atomic `mkdir` acquire, owner stamp, 10s stale reclaim via dead-pid check (`LOCK_STALE_MS:74`), 5s `LOCK_MAX_WAIT_MS:75` fail-open bound, token-checked release; `async-lock.mjs` adds generation-quarantine reclaim (`:178-201`) + 1.2s `LOCK_MAX_SLICE_MS:38`. Live evidence: leaked `.claude/ukit/query-index-cache.json.lock` (owner `{"pid":2,…,"ts":1789670654021}`, ~17h old) is stale-reclaimable on next waiter — does not block |

## Spawn/exec call-site enumeration (Test Case 2)

| Site | Classification |
|---|---|
| `runtime/hook-process.mjs:81` `spawn` | **bounded** — C19 TASK-016 runner: detached POSIX group, TERM→KILL grace 500ms, `HARD_SETTLE_SLACK_MS` 2000ms backstop, overflow culls tree |
| `runtime/stop-coordinator.mjs:358` `spawn` evaluator | **bounded** — `setTimeout(budgetMs)` → SIGKILL (`:369-372`); child env carries its own smaller `UKIT_HOOK_DEADLINE_MS`; `liveEvaluatorChildren` reaping on hook-deadline path. Caveat: direct-child SIGKILL only (not detached) — evaluator is a single node process, no grandchildren expected; noted, not flagged |
| `runtime/hook-chain-runner.mjs` (via `runHookProcess`) | **bounded** — per-child budget + chain total budget from `hook-chain-budget.mjs`; `budget-exhausted` taxonomy at `:38-50` |
| `index/provision-worktree.mjs:89` `spawnSync git rev-parse` | **confirmed** — no timeout (B-02) |
| `index/provision-worktree.mjs:112` `spawnSync git ls-files` | **confirmed** — no timeout (B-02) |
| `index/route-task.mjs:81` `spawnSync extract-image --detect` | **bounded** — `timeout: 800` |
| `index/lib/index-core.mjs:3834` `spawnSync git` (`runGit`) | **bounded** — `timeout: Math.ceil(remainingDiscoveryMs(budget))`; `budgetMs <= 0` short-circuits before the call (`:3829-3832`); discovery deadline 30s (`DEFAULT_DISCOVERY_DEADLINE_MS:12`) |
| `templates/.omp/hooks/pre/ukit-bridge.js:351` `spawnSync --version` probe | **bounded** — `timeout: 2000`, result cached per process |
| `templates/.omp/hooks/pre/ukit-bridge.js:415` `pi.exec` chain | **bounded** — `timeout: chainExecTimeoutMs(scripts.length)` = runner chain budget + margin via shared `hook-chain-budget.mjs` (TASK-018); transport failure recorded via `recordHookErrorDiagnostic` |

## Cache writer → pruner map (Test Case 3, `.ukit/storage/cache/`)

| Writer | Dir/file | Bound? | Evidence |
|---|---|---|---|
| output-compression `persistRawOutput` (:388-404) + `src/core/output/index.js` mirror | `tee/` | **NO — confirmed B-01** | live: 3,642 files / 26M; no pruner exists anywhere |
| ukit-bridge `recordHookErrorDiagnostic` (:335-342) | `hook-errors/<session>.jsonl` | **NO — confirmed B-03** | `appendFileSync`, no rotation, no sweep; file grows per error AND file count grows per session |
| hook-telemetry `appendTelemetryRow` (:112-126) | `hook-latency/<session>.jsonl` | per-file only — **confirmed B-04** (count) | per-file cap ≤512KB rotate `:45-114`, but `:91` comment: "never lists or sweeps the telemetry directory" — one file per session forever (live: 31 files / 2.9M) |
| execution-ledger `ledgerPath` (:96-125) | `exec-ledger/<session>.json` | **confirmed B-05** (count) | one JSON per session; `grep readdir|sweep` → no dir GC (live: 29 files / 212K) |
| extract-image image writer (:689-705) | `vision/<sha>.<ext>` | YES | `pruneImageFiles` `RETENTION_MAX_IMAGE_FILES=20` (:47,466-494) |
| extract-image session marker dirs | `vision/<sessionId>/{pending,analyzed}-*.json` | YES (with suspect B-06) | `pruneMarkerDirs` removes dirs >24h (:496-522) |
| vision legacy top-level `analyzed-*.json` | `vision/analyzed-*.json` | **NO — suspect B-08** | live dir holds 17 top-level `analyzed-<sha>.json` orphans; both pruners skip non-dir non-image files |
| hook-payload-store staged payloads | `hook-payloads/` | YES | sampled sweep (1/16) `SWEEP_MAX_ENTRIES=128`, `SWEEP_MAX_AGE_MS` (:27,115-159); live: 0 files |
| compact-threshold / output-compression state JSONs | `compact-history.json`, `output-history.json`, `compact-pressure.json`, `context-capacity.json`, `prompt-cache.json`, `route-audit.json` | YES | entry-count slices (:814,840,845; output :29,1122) |
| stop-coordinator / task-watchdog state | `stop-coordinator/state.json`, `task-watchdog/state.json` | YES | single fixed-name file each (live: 1 file, ~90B) |
| token-utils/async-lock `<target>.lock` dirs | adjacent to state files | reclaim-bounded — cosmetic note B-07 | leaked dirs persist forever only until the next waiter reclaims (live: one 17h-old leaked lock, dead pid 2 — reclaimable, not blocking) |

## Findings register rows (SPEC §7 minus fix fields)

### BUG-C21-B01 · tee/ cache dir grows without bound
- Status: confirmed
- Severity: medium
- Lane: B (writer also mirrored in lane-C `src/core/output/index.js` — cross-lane fix likely; majority file TBD by owning lane)
- Surface: `templates/.claude/ukit/runtime/output-compression.mjs:388-404`
- Symptom: unbounded-growth
- Root cause: `persistRawOutput` writes one preserved-output file per PostToolUse compression (`buildRecoveryFileName` + `fs.writeFile`) and no code path — hook, CLI, or sweep — ever deletes from `tee/`. Live dir = 3,642 files / 26M; on slow/external volumes every PostToolUse pays growing directory cost.
- Evidence: `ls .ukit/storage/cache/tee | wc -l` → 3642; `du -sh` → 26M; `grep -rn "prune|sweep|unlink|readdir" output-compression.mjs` → only `output-history` slice (:1122); no other file references `teeCacheDir` for deletion (`grep -rln "tee" src/ templates` → writers only).

### BUG-C21-B02 · provision-worktree spawnSync calls carry no timeout
- Status: confirmed
- Severity: medium (helper is not wired into a hook today — callers are tests/manual — but any hung `git` blocks the caller forever)
- Lane: B
- Surface: `templates/.claude/ukit/index/provision-worktree.mjs:89` (`git rev-parse --git-common-dir`), `:112` (`git ls-files -- .claude`)
- Symptom: hang
- Root cause: both `spawnSync` options objects contain only `encoding` — no `timeout` and no outer deadline — so a wedged git (hung credential helper, stalled external volume) blocks the Node process indefinitely.
- Evidence: file:line above; `grep -n "timeout" provision-worktree.mjs` → no matches. FR-005 violation.

### BUG-C21-B03 · hook-errors diagnostics jsonl is fully unbounded
- Status: confirmed
- Severity: low-medium
- Lane: B
- Surface: `templates/.omp/hooks/pre/ukit-bridge.js:335-342` (`recordHookErrorDiagnostic`)
- Symptom: unbounded-growth
- Root cause: every chain transport error appends a JSONL row to `hook-errors/<session>.jsonl` — no byte cap (unlike hook-telemetry), no rotation, no sweep; files accumulate per session forever.
- Evidence: `appendFileSync` at :339 with comment "advisory and must never block"; `grep -rn "hook-errors" templates src` → writer only, no pruner.

### BUG-C21-B04 · hook-latency session files accumulate forever (count-unbounded)
- Status: confirmed
- Severity: low
- Lane: B
- Surface: `templates/.claude/ukit/runtime/hook-telemetry.mjs:90-126`
- Symptom: unbounded-growth
- Root cause: per-session file is byte-capped (≤512KB rotate) but the directory is explicitly never swept — comment at :91: "never lists or sweeps the telemetry directory". File count = session count, monotonically increasing (live: 31 files / 2.9M).
- Evidence: comment + code above; live `ls .ukit/storage/cache/hook-latency | wc -l` → 31.

### BUG-C21-B05 · exec-ledger session files accumulate forever (count-unbounded)
- Status: confirmed
- Severity: low
- Lane: B
- Surface: `templates/.claude/ukit/runtime/execution-ledger.mjs:96-125` (`ledgerPath`/`sessionIdentity` → `exec-ledger/<session>.json`)
- Symptom: unbounded-growth
- Root cause: one ledger file per session identity; no directory-level GC, sweep, or retention — live 29 files / 212K and growing with every session.
- Evidence: `grep -n "readdir|sweep|prune" execution-ledger.mjs` → none; live dir listing.

### BUG-C21-B06 · vision marker-dir 24h sweep resurrects pending markers → recurring vision dispatch (idle-loop)
- Status: suspect — needs behavioral repro
- Severity: low-medium
- Lane: B
- Surface: `templates/.claude/ukit/index/extract-image.mjs:496-522` (`pruneMarkerDirs`) vs `:591-600` (`isAlreadyAnalyzed`)
- Symptom: idle-loop
- Root cause (candidate): `pruneMarkerDirs` removes whole session marker dirs older than 24h — including `analyzed-<sha>.json` receipts. `selectImages` always re-selects transcript-resident images, and `vision-router.sh` calls `--mark-pending` every prompt, so once the marker dir ages past 24h the `analyzed-` receipt is gone → pending re-arms → vision gate re-fires on unrelated prompts — the exact loop the `isAlreadyAnalyzed` filter was added to prevent.
- Evidence: code-level mechanism above; live `vision/` shows 4 session dirs + 17 legacy top-level `analyzed-*.json` orphans. Fix requires confirming intended retention semantics first (FR-002: not fixable yet).

### BUG-C21-B07 · token-utils withFileLock `catch { continue }` bypasses maxWait and backoff (narrow spin window)
- Status: suspect — narrow trigger
- Severity: low
- Lane: B
- Surface: `templates/.claude/ukit/runtime/token-utils.mjs:178-183`
- Symptom: hang (bounded-window busy spin)
- Root cause (candidate): the `catch` around the stale-check `fs.stat` does `continue` before the `Date.now() - startedAt >= maxWaitMs` break AND before the backoff sleep. A path state where `mkdir` persistently returns EEXIST while `stat` persistently throws (e.g., transient I/O errors on the external volume) spins a tight retry loop with no budget check per iteration — CPU-bound until the error clears.
- Evidence: code path `:156-184`; normal case is safe (vanished lock → next mkdir succeeds). Flagged for a budget-check hoist, pending repro.

### BUG-C21-B08 · legacy top-level `vision/analyzed-*.json` orphans never pruned
- Status: suspect — cosmetic/low
- Severity: low
- Lane: B
- Surface: `templates/.claude/ukit/index/extract-image.mjs:466-522`
- Symptom: unbounded-growth (bounded in practice by unique-sha count; legacy layout)
- Root cause (candidate): `pruneImageFiles` only matches `^[0-9a-f]{64}\.(png|jpg|gif|webp)$`; `pruneMarkerDirs` only removes directories. Top-level `analyzed-*.json` receipts (live: 17 files, presumably pre-session-dir layout) match neither → never removed.
- Evidence: live `ls .ukit/storage/cache/vision` shows 17 top-level `analyzed-<sha>.json` alongside 4 session dirs.

## C19 posture re-checks (Test Case 4 — no re-flag without NEW evidence)

- `hook-process.mjs` — **verified-clean**: process-group kill, TERM→KILL grace, hard-settle slack, overflow cull all present (TASK-016 header :1-30).
- `async-lock.mjs` — **verified-clean**: bounded wait (`LOCK_MAX_SLICE_MS` 1.2s), stale reclaim requires dead-pid proof, generation-quarantine prevents successor-deletion race (:178-201), fail-closed `busy`/`aborted` outcomes.
- `stop-coordinator.mjs` — **verified-clean**: evaluator spawn bounded by `budgetMs` SIGKILL timer + child self-deadline env; `liveEvaluatorChildren` reaping.
- `task-watchdog.mjs` — **verified-clean**: all mutation inside `withAsyncLock` with caller-sliced `lockBudgetMs` (:185-192,403); cap-checked bump is one critical section (:441).
- `hook-chain-runner.mjs` — **verified-clean**: chain budget via shared `hook-chain-budget.mjs`; `budget-exhausted` is an explicit failure kind, never silent.
- `hook-payload-store.mjs` — **verified-clean**: atomic owner-only staging, integrity probe before cleanup, sampled bounded sweep off the request path (TASK-031).
- `hook-telemetry.mjs` — posture holds for the byte cap; NEW finding is the never-swept directory count (B-04), not a regression of the C19 fix.
- `hook-input.mjs` (shared-read w/ lane A) — not re-audited; lane A owns staging verdicts.

## Module enumeration coverage (FR-001)

Runtime: stop-coordinator ✓, task-watchdog ✓, execution-ledger ✓, async-lock ✓, hook-process ✓, hook-chain-runner ✓, hook-chain-budget ✓, hook-payload-store ✓, output-compression ✓, token-utils ✓, transcript-tail ✓ (bounded tail reads), compact-threshold ✓ (all slices capped), context-capacity ✓ (single state file), project-important ✓ (chunked strict decode bound at 6,001 code points, :170-190), reinject-context ✓ (stdin loop bounded by `UKIT_HOOK_DEADLINE_MS` self-kill :17-22 when hook-invoked), safe-patch-core ✓ (bounded scan loop :123), sensitive-value-scanner ✓ (regex exec loop over input text), text-profile ✓ (pure), hook-telemetry ✓ (B-04), hook-input.mjs (shared-read, lane A).
Index: route-task ✓, provision-worktree ✓ (B-02), safe-patch ✓, post-edit-verify ✓ (`HOOK_DEADLINE_MS` self-kill :12), pre-edit-backup ✓ (:12), refresh-index ✓, build-index ✓, query-index ✓, resolve-context ✓, verify-context ✓, triage ✓, stale-spec-check ✓ (:21), task-budget-validator ✓, reset-auto-permissions ✓, extract-image ✓ (B-06/B-08), anchor-search ✓, impact-context ✓, route-catalog ✓, unic-gateway ✓ (env+file probes only, no subprocess), cache-utils ✓, lib/index-core ✓ (discovery budget 30s, runGit bounded).
Bridge: `templates/.omp/hooks/pre/ukit-bridge.js` ✓ (B-03; exec + probe bounded; payload lifecycle sound).
Parity: `diff -q` spot checks — `provision-worktree.mjs`, `output-compression.mjs`, `token-utils.mjs`, `ukit-bridge.js` template ↔ installed mirror identical; `diff -rq` whole `.claude/ukit` tree shows only expected gitignored runtime-state files extra on the installed side.

## Observations handed to other lanes (no write)

- `.claude/ukit/permission-audit.log` (lane A writers: `auto-allow-bash.sh:104`, `auto-prune-bash.sh:7`) — append log, no rotation seen in lane-B surface; lane A should verify a bound exists.
- `provision-worktree.mjs` unbounded spawns matter most if a hook/CLI ever invokes it — currently only tests + artifact checks reference it; fix lane should still bound per FR-005.
