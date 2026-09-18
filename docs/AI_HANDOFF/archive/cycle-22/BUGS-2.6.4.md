# BUGS-2.6.4 — consolidated defect register

- Cycle: **C22** · Target release: **2.6.4** · Consolidated by: TASK-064 · Date: 2026-09-18
- Inputs: `audit/lane-a-hooks.md`, `audit/lane-b-runtime.md`, `audit/lane-c-cli.md`, `audit/lane-d-wiring.md`
- **Gate: ≥10 confirmed required — RESULT: 25 confirmed rows. Gate PASSED; wave 3 opens at full strength.** (SPEC §14 second-round audit not required.)
- Status transitions: `suspect → confirmed → fixed → verified`. `confirmed → deferred` only with written reason; deferred rows do not count toward the quota.

## Wave-3 EDIT PROTOCOL (binding on all fix tasks)

This register is the single sanctioned shared write in wave 3 — **row-scoped + append-only**:

- A fix lane may update ONLY the `Status:`, `Fix commit:`, and `Regression test:` fields of rows assigned to it (`Lane:` column).
- Never edit another lane's rows. Never edit this header. Never renumber rows.
- If two lanes must touch the same row, the orchestrator serializes.
- `Cross-lane files:` on a row is the cycle-scoped grant naming foreign-lane files the assigned lane may write for that row. All other file ownership follows SPEC §6.
- One file serving two rows is granted WHOLLY to one lane, which implements both rows' edits (recorded in both rows).

---

## Confirmed rows

### BUG-C22-01 · R1 — sync fs inside hardcap-gate deadline (compact-threshold + execution-ledger)
- Status: verified
- Severity: critical
- Lane: B
- Source: carried C21 residual R1
- Cross-lane files: `.claude/hooks/context-hardcap-gate.sh` + template twin, `.claude/hooks/skill-router.sh` + template twin (lane A; caller updates for async conversion — granted to lane B this cycle, ALSO see BUG-C22-15 arbitration); `src/core/compact/threshold.js`, `src/core/status.js` (lane C; caller updates — granted to lane B this cycle)
- Surface: `.claude/ukit/runtime/compact-threshold.mjs:465` (`readContextCapacityRecord` → `fsSync.readFileSync` of `.ukit/storage/cache/context-capacity.json`) reached via `buildCompactThresholds` at `context-hardcap-gate.sh:213`; `.claude/ukit/runtime/execution-ledger.mjs:1705` (`isDirectRun` → `fsSync.realpathSync`) executed at module evaluation via `await import` at `context-hardcap-gate.sh:187-189`
- Symptom: hang
- Root cause: sync fs on the `.ukit` volume inside the gate's armed deadline window — a stalled mount parks the event loop so the unref'd deadline can never fire (same class as fixed C21-04, surviving one call-frame past the grant); `await import` runs module-bottom `realpathSync` synchronously inside the importer's window
- Evidence: `readFileSync` live at compact-threshold.mjs:465; `isDirectRun()` called at module bottom execution-ledger.mjs:1711; call sites context-hardcap-gate.sh:187-189/:213 live (template twins identical)
- Fix spec: convert `readContextCapacityRecord`/`resolveCompactCapacity`/`buildCompactThresholds`/`buildCompactPressureState` to async `fsp` AND guard/relocate the execution-ledger module-bottom `isDirectRun` `realpathSync` (defer behind argv check or make lazy); update EVERY caller per the census below; mirror all changes into `templates/` twins and `src/core/compact/threshold.js` wrapper + `src/core/status.js:146`. Fallback allowed per SPEC §14: pre-read before arming if async proves too invasive — decision recorded here by executor.
- Caller census (FR-007 — required for TASK-066; verbatim from lane-b-runtime.md):
  - Internal dependents in `compact-threshold.mjs` (identical in template twin and `src/core/compact/threshold.js` re-export): `isHardCapExceeded` (:514-517), `buildReleaseThresholds` (:650, default-arg), `resolveCompactPhase` (:666-668, default-arg), `resolvePlanDeltaThreshold` (:692), `buildCompactPressureState` (:824→826), `buildThresholdCompactPlan` (:1076→1085).
  - Shipped callers to update:
    | Caller | Site | What it calls | Context |
    |---|---|---|---|
    | `.claude/hooks/context-hardcap-gate.sh` + template twin | :180-213 | `await import` compact-threshold.mjs; `buildCompactPressureState` (:198), `syncCompactPressureStateWithTranscript` (:200), `writeCompactPressureState` (:203), `buildCompactThresholds` (:213); also `await import` execution-ledger.mjs (:187-189) | inside gate deadline — THE R1 site |
    | `.claude/hooks/skill-router.sh` + template twin | :3097-3105 | spawns `node compact-threshold.mjs prompt` → `runCli()` → `readCompactPressureState`/`syncCompactPressureStateWithTranscript`/`updateCompactPressureFromPrompt`/`writeCompactPressureState` | CLI path; ALSO BUG-C22-15 |
    | `.claude/ukit/runtime/reinject-context.mjs` + template twin | imports :15-18; `buildThresholdCompactPlan` (:127), `readCompactPressureState` (:102), `resetCompactPressureState`+`writeCompactPressureState` (:111), `writeThresholdCompactPlan` | invoked by `reinject-context.sh` (PreCompact) |
    | `.claude/ukit/runtime/output-compression.mjs` + template twin | import :17; `updateCompactPressureFromOutput` (:1344,:1442) → internal `buildCompactPressureState` | invoked by `compress-output.sh` |
    | `src/core/compact/threshold.js` | :449 `readContextCapacityRecord`, :458 `buildCompactThresholds`, internal :488/:506/:530/:665/:922 | core re-export wrapper — propagate signature |
    | `src/core/status.js` | :8 import, :146 `buildCompactPressureState` | `ukit status` path |
    | `src/core/memory/retrieval.js` | :2 `readCompactPressureState` (already async), :384 call site | memory recall path |
    | `src/index/impactCatalog.js` | :86 — string label only | no change needed |
    | tests | `tests/core/compactThreshold.test.js` + importers | update with signature |
  - Note: `buildCompactPressureState` is sync AND transitively calls `buildCompactThresholds` — converting it makes the gate's :198 call async too. Skill-router CLI surface is `runCli` (already async) — its internal sync fs becomes `fsp` with no signature change there.
- Regression test: `tests/liveness/compactThresholdAsync.test.js` (stalled-fs capacity read → gate deadline still fires; all callers updated)
- Fix commit: a9e7bac

### BUG-C22-02 · R2 — sync fs inside handoff-resume deadline
- Status: verified
- Severity: critical
- Lane: A
- Source: carried C21 residual R2
- Surface: `.claude/hooks/handoff-resume.sh:93` `fs.readFileSync(INPUT_FILE)` + `:109` `fs.existsSync(runtimePath)` + template twin
- Symptom: hang
- Root cause: both sync calls run inside the node block whose 3000ms unref'd deadline arms at :90; a stalled mount parks the loop so the deadline cannot fire — identical mechanism to C21-04. The RUN.md read was converted (`await fs.promises.readFile` :136); the fix was partial.
- Evidence: live code at :93/:109; deadline armed :90; header comment :87-88 states the all-async invariant these violate. Line drift from recorded :81/:97 acknowledged — mechanism anchored.
- Fix spec: convert both reads to `fsp` async inside the armed window (same pattern as C21-04); mirror to template twin.
- Regression test: tests/hooks/c22LaneAFixes.test.js (BUG-C22-02 describes)
- Fix commit: 21565e6

### BUG-C22-03 · reset-compact-pressure — swallow-all + sync fs inside deadline
- Status: verified
- Severity: high
- Lane: A
- Source: C21-suspect SUS-01 (+ SUS-01b new facet, merged — same file)
- Surface: `.claude/hooks/reset-compact-pressure.sh:169` `.catch(()=>{})` + `:171` `>/dev/null 2>&1 || true` + `:173` silent `exit 0`; sync fs at :49,64,66,73,81,86,103,126,133,142,153,162,165 inside the 8000ms deadline armed :32 + template twin
- Symptom: silent-skip + hang
- Root cause: (1) every failure path is swallowed → pressure record stays intact with zero output → the documented "restart clears a stuck gate" escape hatch fails silently (FR-003(ii)); (2) ~13 sync fs calls inside the unref'd 8s deadline — stalled mount defeats the escape hatch itself (host kills at 12s, silently)
- Evidence: `.catch(()=>{})` :169; `|| true` :171; `exit 0` :173 with no emission anywhere; grep inventory of sync fs calls; deadline :32 unref'd. NOTE: C21's "8s deadline races 8s host timeout" sub-claim was WRONG — settings registers SessionStart timeout=12s; the silent-swallow stands on its own.
- Fix spec: add §8 `systemMessage` degrade emission on every failure path before `exit 0`; convert sync fs to `fsp` inside the armed window; mirror to template twin.
- Regression test: tests/hooks/c22LaneAFixes.test.js (BUG-C22-03 describes)
- Fix commit: 060d429

### BUG-C22-04 · auto-prune-bash — invisible prune failure + sync fs inside deadline
- Status: verified
- Severity: high
- Lane: A
- Source: C21-suspect SUS-03 (+ SUS-03b new facet, merged — same file)
- Surface: `.claude/hooks/auto-prune-bash.sh:171` `.catch(()=>{})` + `:172` `>/dev/null 2>&1 || true` + `:174` silent `exit 0`; sync fs at :34,41,44,45,48,55,88,89,91,98,106,111,128 inside the 8000ms deadline armed :20 + template twin
- Symptom: silent-skip + hang + unbounded-growth (unpruned `permission-usage.json`)
- Root cause: same dual mechanism as BUG-C22-03 — every failure produces zero output (FR-003(ii) abandoned configured work) and ~12 sync fs calls defeat the unref'd deadline on a stalled mount
- Evidence: no stdout emission on any path except file-internal `appendAudit`; sync fs grep inventory; deadline :20 unref'd
- Fix spec: add rate-limitable §8 `systemMessage` degrade on failure paths; convert sync fs to `fsp`; mirror to template twin. Owner posture decision: emit on failure only (keep success silent per §8 no-op row).
- Regression test: tests/hooks/c22LaneAFixes.test.js (BUG-C22-04 describes)
- Fix commit: 8813e09

### BUG-C22-05 · completion-gate — persistent coordinator crash → block-forever
- Status: verified
- Severity: critical
- Lane: B
- Source: C21-suspect SUS-07
- Cross-lane files: `.claude/hooks/completion-gate.sh` + template twin (lane A; crash-path emission/streak wiring — granted to lane B this cycle); `.ukit/storage/config.json` + template (lane D; new `crashStreak` cap key — granted to lane B this cycle); `.omp/hooks/pre/ukit-bridge.js` `evaluateCompletion` (lane B already; LD-06 requires the same streak-breaker there)
- Surface: `.claude/hooks/completion-gate.sh:84-89`; streak-breaker lands in `.claude/ukit/runtime/stop-coordinator.mjs` (twin of `stopGateMaxStalledBlocks` :512-523) + `ukit-bridge.js:823-860`
- Symptom: idle-loop (unbounded loud block)
- Root cause: the `STATUS -ne 0` crash path emits `decision:block` unconditionally on EVERY Stop with no streak counter — a persistent coordinator failure blocks every Stop forever; FR-004 requires a loud terminal state within a configured cap
- Evidence: repro — 3 consecutive Stops against a stub crashing coordinator each emitted identical `{"decision":"block","reason":"UKit stop coordinator: infrastructure failure..."}` rc=0, no counter, no release
- Fix spec: add a crash-streak counter (config key e.g. `handoff.fullstack.stopGateMaxCrashStreaks`) that after N consecutive crash-blocks releases with a loud `systemMessage`/`decision.reason` naming the infra failure and remediation; apply the same streak-breaker to `evaluateCompletion` in `ukit-bridge.js` (LD-06 parity); keep block-until-cap posture fail-closed.
- Regression test: `tests/handoff/completionGateCrashStreak.test.js` (crash-streak → release-with-notice after N blocks; assertion spec recorded here — tests/handoff/** is lane D, lane B writes the needed assertions in this row and lane D implements, OR orchestrator grants the file; DEFAULT: lane D writes the test from this spec, lane B writes the code — DONE: tests/handoff/cycle22/completionGateCrashStreak.test.mjs @ e37d3eb)
- Fix commit: 9cc2eb3

### BUG-C22-06 · auto-allow-bash — sync fs inside deadline
- Status: verified
- Severity: high
- Lane: A
- Source: new (LA-01)
- Surface: `.claude/hooks/auto-allow-bash.sh:160,162,169,172,173,176,183,244,245,250` inside the 8000ms deadline armed :147 + template twin
- Symptom: hang
- Root cause: 10 sync fs calls inside the unref'd deadline on the PreToolUse Bash hot path (host timeout 12s); stalled mount defeats the deadline — same defect class as R2, file was never in the C21-04 grant
- Evidence: grep inventory of shipped file; `unref()` at :147
- Fix spec: convert sync fs to `fsp` inside the armed window; mirror to template twin.
- Regression test: tests/hooks/c22LaneAFixes.test.js (BUG-C22-06 describes)
- Fix commit: ca6e9c3

### BUG-C22-07 · missing-script silent `exit 0` cluster (4 hooks)
- Status: verified
- Severity: high
- Lane: A
- Source: new (LA-02)
- Surface: `.claude/hooks/stale-spec-guard.sh:64-65`, `post-edit-verify.sh:64-66`, `pre-edit-backup.sh:64-66`, `context-hardcap-gate.sh:181-183` (`!(await pathExists(thresholdModulePath)) → exit 0`) + template twins
- Symptom: silent-skip
- Root cause: `[ ! -f "$SCRIPT" ] → exit 0` silently disables a registered, configured gate/backup on any broken/partial install — zero output; inconsistent with sibling hooks that DO announce (`project-important.sh:67-70`, `record-execution.sh:66-68`, `completion-gate.sh:76-78`). For the hardcap gate it silently drops a fail-closed control.
- Evidence: code-level proof in 4 shipped files; contrast rows cited
- Fix spec: emit §8 `systemMessage` (or `permissionDecisionReason` where a decision shape is already emitted) naming the missing script before `exit 0` on all 4 paths; mirror to template twins.
- Regression test: tests/hooks/c22LaneAFixes.test.js (BUG-C22-07 describes; lane-A sites only — hardcap site delegated to lane B)
- Fix commit: a75f1f2

### BUG-C22-08 · deadline-expiry silent `exit(0)` on 3 gated hooks
- Status: verified
- Severity: high
- Lane: A
- Source: new (LA-03)
- Surface: `.claude/hooks/verification-guard.sh:68`, `context-hardcap-gate.sh:92`, `handoff-model-guard.sh:86` + template twins
- Symptom: silent-skip
- Root cause: each deadline-killer is `setTimeout(() => process.exit(0), …)` — on expiry the gate times out and the tool call proceeds with NO §8 emission, while sibling fail-closed gate `sensitive-data-guard.sh:98-110` announces + exits 2 on the same condition; a timed-out gate silently passes work it never evaluated
- Evidence: deadline bodies emit nothing before `process.exit(0)`; contrast :98-110
- Fix spec: on deadline-expiry emit §8 degrade (`systemMessage` naming the gate + timeout) before `exit(0)`; posture per gate (fail-open gates keep exit 0 + announce; do NOT change allow/deny posture in this fix). Mirror to template twins.
- Regression test: tests/hooks/c22LaneAFixes.test.js (BUG-C22-08 describes; lane-A sites only — hardcap site delegated to lane B)
- Fix commit: 31fb726 + b045229

### BUG-C22-09 · verification-guard — catch-all degrade on stderr only
- Status: verified
- Severity: medium
- Lane: A
- Source: new (LA-04)
- Surface: `.claude/hooks/verification-guard.sh:544-549` + template twin
- Symptom: silent-skip
- Root cause: `.catch((err) => { stderr.write(...); process.exit(0) })` — the only diagnostic for an unexpected gate failure goes to stderr, which SPEC §9 says hosts may not surface; a wedged/crashed gate looks identical to a clean pass
- Evidence: code-level proof at :544-549
- Fix spec: emit §8 `systemMessage` degrade on stdout in the catch-all before `exit(0)` (keep stderr mirror); mirror to template twin.
- Regression test: tests/hooks/c22LaneAFixes.test.js (BUG-C22-09 describes)
- Fix commit: 31fb726

### BUG-C22-10 · tee sweep count cap unreachable — `TEE_MAX_FILES=500` never enforced
- Status: verified
- Severity: high
- Lane: B
- Source: new (B-03)
- Surface: `.claude/ukit/runtime/output-compression.mjs:434` `const overflow = Math.max(0, entries.length - maxFiles)` + template twin
- Symptom: unbounded-growth
- Root cause: `entries` is built from at most `TEE_SWEEP_MAX_ENTRIES=128` scanned names (`scanned >= maxEntries → break`, :419-427), so `entries.length ≤ 128 < maxFiles=500` → `overflow` is ALWAYS 0 → the count-eviction branch is dead code. Only the 7-day age cutoff deletes; idle sessions never sweep at all (`maybeSweepTeeCache` only runs inside `persistRawOutput` :491).
- Evidence: live `tee/` = 3,422 files (>6.8× cap); only 705 >7d old — even a full age pass leaves ~2,700; math: `removed < overflow` unreachable
- Fix spec: compute `overflow` from the eligible-file count (full bounded readdir or running total of eligible names), not the scanned sample; additionally trigger the sweep on a bounded interval independent of writes (or state expected drain time per FR-006). Mirror to template twin.
- Regression test: tests/liveness/c22SweepCountCap.test.js
- Fix commit: 060d429 (fix shipped inside lane-A BUG-C22-03 commit — cross-lane slicing deviation recorded by reviewer; 0c9764b contains only the test file)

### BUG-C22-11 · hook-telemetry sweep count cap unreachable
- Status: verified
- Severity: medium
- Lane: B
- Source: new (B-04)
- Surface: `.claude/ukit/runtime/hook-telemetry.mjs:171` + template twin
- Symptom: unbounded-growth (latent)
- Root cause: identical shape — `TELEMETRY_SWEEP_MAX_ENTRIES=128 < TELEMETRY_MAX_FILES=200` → `overflow` always 0; only the 14d age cutoff deletes
- Evidence: identical `overflow = Math.max(0, entries.length - maxFiles)` after a `scanned >= maxEntries` break; live dir 31 files (latent)
- Fix spec: same one-line-class fix as BUG-C22-10 — compute overflow from eligible count, not scanned sample. Mirror to template twin.
- Regression test: tests/liveness/c22SweepCountCap.test.js
- Fix commit: 75113b2

### BUG-C22-12 · exec-ledger sweep count cap unreachable
- Status: verified
- Severity: medium
- Lane: B
- Source: new (B-05)
- Surface: `.claude/ukit/runtime/execution-ledger.mjs:~165` (template twin :174)
- Symptom: unbounded-growth (latent)
- Root cause: `LEDGER_SWEEP_MAX_ENTRIES=128 < LEDGER_MAX_FILES=200` → count-cap branch (`removed < overflow && evictable && !receiptProtected`) unreachable; only the 30d age cutoff deletes
- Evidence: code proof identical to BUG-C22-10; live dir 29 files
- Fix spec: compute overflow from eligible count. Mirror to template twin. NOTE: same file as BUG-C22-01's `isDirectRun` edit — both rows already Lane B; single lane implements both, keep commits sliced one-bug-one-commit.
- Regression test: tests/liveness/c22SweepCountCap.test.js
- Fix commit: 9fa42e1

### BUG-C22-13 · omp bridge hook-errors sweep count cap unreachable
- Status: verified
- Severity: medium
- Lane: B
- Source: new (B-06)
- Surface: `.omp/hooks/pre/ukit-bridge.js:412` + `templates/.omp/hooks/pre/ukit-bridge.js:412`
- Symptom: unbounded-growth (latent)
- Root cause: `HOOK_ERROR_SWEEP_MAX_ENTRIES=128 < HOOK_ERROR_MAX_FILES=200` → `overflow` always 0; only age cutoff deletes
- Evidence: `grep -n "overflow = Math.max" .omp/hooks/pre/ukit-bridge.js` → :412
- Fix spec: compute overflow from eligible count. Mirror to template twin.
- Regression test: tests/liveness/c22SweepCountCap.test.js
- Fix commit: b902179

### BUG-C22-14 · vision marker-dir sweep deletes `analyzed-*` receipts → vision gate re-fires
- Status: verified
- Severity: high
- Lane: B
- Source: C21-suspect SUS-04
- Surface: `.claude/ukit/index/extract-image.mjs:496-522` (`pruneMarkerDirs` deletes marker dirs with mtime > `MARKER_MAX_AGE_MS=24h`, :48) vs `:595` `isAlreadyAnalyzed` reading `markerDir/analyzed-<sha>.json`
- Symptom: idle-loop
- Root cause: the 24h dir sweep removes the dir containing `analyzed-<sha>.json` receipts; `isAlreadyAnalyzed` (whose own comment :590-594 says it exists to stop re-arm loops) then sees no receipt → `--mark-pending` re-arms `pending-<sha>.json` for the same already-analyzed image → gate re-dispatches; repeats every 24h forever for any image in the selectImages window
- Evidence: `pruneMarkerDirs` removes dirs only (`entry.isDirectory()` gate :505) and `analyzed-*` files live INSIDE those dirs; live tree shows both states coexisting (6 marker dirs with `pending-*` armed, 16 top-level orphans)
- Fix spec: preserve/relocate `analyzed-*` receipts when pruning their marker dir (e.g., write receipts to an age-bounded sibling file, or skip dirs containing `analyzed-*` until a longer receipt TTL); mirror to template twin.
- Regression test: tests/liveness/* (C22-14/18 regression tests, commit d1b41a1)
- Fix commit: 6be5ef6

### BUG-C22-15 · skill-router spawns `node compact-threshold.mjs prompt` unbounded
- Status: verified
- Severity: critical
- Lane: B
- Source: new (B-11)
- Cross-lane files: `.claude/hooks/skill-router.sh` + template twin (lane A; IF the fix needs a spawn-side timeout too — granted to lane B this cycle)
- Surface: `.claude/hooks/skill-router.sh:3104` `printf … | node "$THRESHOLD_SCRIPT" prompt 2>/dev/null || true` + `.claude/ukit/runtime/compact-threshold.mjs` `runCli()` (no `setTimeout`/deadline anywhere)
- Symptom: hang (silent)
- Root cause: the shell pipeline waits on the node child; the child has no self-deadline and all its work (`loadRuntimeConfig` → readJson of config.json, `readCompactPressureState`, transcript read, `updateCompactPressureFromPrompt` → `readContextCapacityRecord` readFileSync) is on the `.ukit`/transcript filesystem — a stalled mount hangs the child forever; `|| true` swallows exit codes, not time; host hook timeout SIGKILLs silently
- Evidence: `grep -n "setTimeout|DEADLINE" compact-threshold.mjs` → no deadline in runCli; spawn line carries no `timeout` (contrast: telemetry child gets a kill-watchdog in hook-telemetry.sh)
- Fix spec: add a self-deadline inside `runCli()` (unref'd `setTimeout` → emit degrade + `process.exit(0)`) so the CLI is bounded for ALL invokers; optionally also bound the shell spawn. Coordinates with BUG-C22-01 — `compact-threshold.mjs` is wholly lane B for both rows.
- Regression test: `tests/liveness/compactThresholdCliDeadline.test.js` (stalled-fs → runCli exits within deadline with degrade notice)
- Fix commit: b121ac7

### BUG-C22-16 · `withFileLock` busy-spin — runtime twin (token-utils.mjs)
- Status: verified
- Severity: high
- Lane: B
- Source: C21-suspect SUS-05
- Surface: `.claude/ukit/runtime/token-utils.mjs:177-178` (stat `catch { continue }`) vs maxWait check :182 + `await sleep(lockBackoffDelayMs())` :183 + template twin
- Symptom: busy-spin (idle-burn)
- Root cause: a persistent `fs.stat(lockPath)` error (EPERM/ENOTDIR/EIO — not the ENOENT "vanished" case the comment assumes) makes `continue` jump to `while (!locked)` top BEFORE both the `maxWaitMs` break and the backoff sleep → tight mkdir→stat→throw loop for the process lifetime
- Evidence: code path trace — acquire fails EEXIST → stat throws → continue → mkdir EEXIST → stat throws → loop; exits at :154/:182 unreachable while stat keeps throwing
- Fix spec: move the `maxWaitMs` check (and a bounded failure counter) before/inside the catch so a persistent stat error still reaches the exit path and sleeps between retries; mirror to template twin. Keep patch symmetric with BUG-C22-17.
- Regression test: tests/liveness/tokenUtilsLockSpin.test.js
- Fix commit: 6f07717

### BUG-C22-17 · `withFileLock` busy-spin — core twin (fileOps.js)
- Status: verified
- Severity: high
- Lane: C
- Source: new (C-08; lane-C twin of B-09)
- Surface: `src/core/fileOps.js:258-259` (`catch { continue }`) vs maxWait check :262 + `sleep` :263
- Symptom: busy-spin (idle-burn)
- Root cause: identical mechanism to BUG-C22-16 — persistent stat error → `continue` skips maxWait check and backoff → tight loop for process lifetime
- Evidence: code path trace — `mkdir` → EEXIST (:241) → `stat` throws → `continue` (:259) → loop; exits at :239/:262 unreachable
- Fix spec: same fix as BUG-C22-16 — check maxWait/attempt budget inside the catch path. Two-files-two-lanes: each lane patches its own file symmetrically (no cross-grant needed).
- Regression test: `tests/core/fileOpsLockSpin.test.js`
- Fix commit: 4d9bbe7

### BUG-C22-18 · legacy top-level `vision/analyzed-*.json` orphans never pruned
- Status: verified
- Severity: low
- Lane: B
- Source: C21-suspect SUS-06
- Surface: `.claude/ukit/index/extract-image.mjs` — `pruneImageFiles` (:466-494) only matches `^[0-9a-f]{64}\.(png|jpg|gif|webp)$`; `pruneMarkerDirs` (:496-522) only touches directories
- Symptom: unbounded-growth (low)
- Root cause: top-level `analyzed-<sha>.json` files match neither pruner's filter and no other code path removes them; growth bounded only by unique-sha count but never converges
- Evidence: live `find .ukit/storage/cache/vision -maxdepth 1 -name "analyzed-*"` = 16 files; zero removal code for that path
- Fix spec: extend `pruneImageFiles` (or add a third bounded pass) to remove aged top-level `analyzed-*.json` receipts — coordinate the TTL with BUG-C22-14 so receipts needed by `isAlreadyAnalyzed` are not deleted early; mirror to template twin.
- Regression test: tests/liveness/* (C22-14/18 regression tests, commit d1b41a1)
- Fix commit: 151c355

### BUG-C22-19 · `.claude/ukit/.ukit/backups/` `.bak` writer has no pruner
- Status: verified
- Severity: high
- Lane: C
- Source: new (B-07 ≈ C-01, deduped — one row; fix file is lane C)
- Surface: writer `src/core/applyPlan.js:76-80` (`${relPath}.${Date.now()}.bak` under `backupRoot` = `src/core/paths.js:11`), called from `src/core/runInstallPipeline.js:309`; symptom dir `.claude/ukit/.ukit/backups/`
- Symptom: unbounded-growth + stale-grep pollution (stale pre-fix `.bak` copies produce audit false-positives)
- Root cause: one new timestamped `.bak` per `overwrite_with_backup`/`merge_env_overwrite_with_backup` entry on EVERY `ukit install`/`update`; no `readdir`/delete path exists for `backupRoot` in `src/**` (only refs: paths.js:11, runInstallPipeline.js:309, applyPlan.js)
- Evidence: `grep -rn "backupRoot" src/` → writer only; live census 239 files, timestamps spanning 1788863254416→1789746773661 (still growing today); `uninstall.js:142` removes a different candidate path, not this dir
- Fix spec: add a bounded prune of `backupRoot` in the install pipeline (age- and/or count-capped, amortized; e.g., prune during `runInstallPipeline` after apply); emit a bounded log line on deletion (never silent mass deletion per SPEC observability); tolerate pre-existing large dirs (first sweep bounded).
- Regression test: `tests/core/applyPlanBackupPrune.test.js` (seeded stale .bak set → pruned to bound; contents never echoed)
- Fix commit: 0f0c635

### BUG-C22-20 · `verify-release.mjs` spawns with no timeout
- Status: verified
- Severity: medium
- Lane: C
- Source: new (C-02)
- Surface: `scripts/release/verify-release.mjs:72` (`runStep`), `:85` (`readRegistryVersion`)
- Symptom: hang
- Root cause: `spawn` resolves only on `close`/`error`; a wedged npm child (network partition / hung credential helper — the class C21-12 fixed in `update.js`) waits forever; no `timeout` option, no kill watchdog
- Evidence: `sed -n 70,100p` — options carry `cwd/env/stdio` only; `npm view` is a live network call
- Fix spec: add explicit `timeout` + `killSignal:'SIGKILL'` (or an armed watchdog that tree-kills and rejects with a named step-timeout error) to both spawn sites; document per-step budgets.
- Regression test: `tests/scripts/verifyReleaseTimeout.test.js` (wedged fake child → step fails with timeout error in bounded time)
- Fix commit: 7508c3b

### BUG-C22-21 · `parallel-agents.mjs` — N children, no timeout, partial-settle hang
- Status: verified
- Severity: medium
- Lane: C
- Source: new (C-03)
- Surface: `scripts/bench/parallel-agents.mjs:51` + `runLevel` settle loop `:68-72`
- Symptom: hang
- Root cause: `resolve` fires only when `settled === n`; one wedged `shell:true` child leaves `settled < n` forever → benchmark hangs mid-level with partial output; no `timeout`, no kill timer, no level deadline
- Evidence: code inspection — `exit`/`error` are the only settle paths
- Fix spec: add a per-level deadline (armed `setTimeout` → SIGKILL unsettled children, resolve with marked-failed results) and/or per-child `timeout`+`killSignal`. IMPLEMENTED: unref'd per-level deadline (`UKIT_BENCH_LEVEL_TIMEOUT_MS`, default 30min) → `detached:true` children, process-group `SIGKILL` on unsettled, level resolves `timedOut:true` + console.error notice; `timedOut` propagated to result JSON.
- Regression test: `tests/scripts/parallelAgentsTimeout.test.js` (one wedged child → level resolves with failure marker in bounded time)
- Fix commit: 690c563

### BUG-C22-22 · auto-allow-bash worst-case internal budget (13s) > registered timeout (12s)
- Status: verified
- Severity: high
- Lane: D
- Source: new (LD-01)
- Cross-lane files: `.claude/hooks/auto-allow-bash.sh` + template twin (lane A; ONLY if the fix lowers a script-side deadline instead of raising the timeout — granted to lane D this cycle if used)
- Surface: `.claude/settings.json` `PreToolUse/Bash → auto-allow-bash.sh timeout:12` + `templates/.claude/settings.json` vs `.claude/hooks/auto-allow-bash.sh:35` (stage 2000) + `:66-68` jq-fallback node block (deadline 3000) + `:145-147` main block (deadline 8000)
- Symptom: silent-kill → orphan node child; mid-eval loss of the auto-allow decision
- Root cause: the jq-fallback parse block runs unconditionally when `jq` is absent (file's own comment :61-62: "jq is absent on stock macOS"), so on the supported platform worst case = 2000+3000+8000 = 13000ms > 12000ms registered. C21-05's fix raised the timeout but counted only stage+main, missing the pre-block.
- Evidence: arithmetic on shipped constants; settings timeout `12`; deadlines `:35`/`:68`/`:147`; template twins identical
- Fix spec: raise the registered timeout to cover stage + Σ sequential block deadlines + margin (e.g., 15s) in `templates/.claude/settings.json` (install renders installed copy) — matches C21-05's chosen posture; OR lower/remove a script-side deadline via the cross-lane grant. Record chosen option in row when fixing.
- Regression test: `tests/consistency/settingsTimeoutBudget.test.js` (every registered hook: timeout > stage + Σ sequential block deadlines + margin)
- Fix commit: 1db6673 (settings option: timeout 12→15)

### BUG-C22-23 · skill-router worst-case internal budget (≤14s+) > registered timeout (8s)
- Status: verified
- Severity: high
- Lane: D
- Source: new (LD-02)
- Cross-lane files: `.claude/hooks/skill-router.sh` + template twin (lane A; ONLY if fix short-circuits pre-blocks script-side — granted to lane D this cycle if used)
- Surface: `.claude/settings.json` `PreToolUse Edit|Write` + `UserPromptSubmit → skill-router.sh timeout:8` vs `.claude/hooks/skill-router.sh:36` (stage 2000) + `:68-71` orchestration pre-block (3000) + `:109-115` worktree pre-block (3000) + `:150-155` sidechain pre-block (3000) + `:187-188` main (3000) + `:3104` unbounded child (BUG-C22-15)
- Symptom: silent-kill → orphan; routing hint + compact-pressure bookkeeping dropped mid-pass
- Root cause: four sequential node blocks each arm a 3000ms deadline; the orchestration pre-block fires on every real prompt (`<system-reminder>` is always present), so the common path is already 2000+3000+3000 = 8000 = host timeout (zero margin); worst case 14000. C21-05 counted only the single main deadline.
- Evidence: block map `:68`/`:109`/`:150`/`:173` with unref'd deadlines `:71`/`:115`/`:155`/`:188`; spawn `:3104`
- Fix spec: raise registered timeout to cover worst sequential case + margin (e.g., 16-18s) in `templates/.claude/settings.json`; OR reduce sequential pre-blocks script-side. Interacts with BUG-C22-15 (unbounded child) — fix independently; the child self-deadline shrinks the tail term.
- Regression test: `tests/consistency/settingsTimeoutBudget.test.js` (same suite — asserts skill-router entry specifically)
- Fix commit: 1db6673 (settings option: timeout 8→20 — worst case 2000+4×3000+4000 child=18000)

### BUG-C22-24 · stale-spec-guard internal budget == registered timeout (zero margin)
- Status: verified
- Severity: medium
- Lane: D
- Source: new (LD-03)
- Cross-lane files: `.claude/hooks/stale-spec-guard.sh` + template twin (lane A; ONLY if fix is script-side — granted to lane D this cycle if used)
- Surface: `.claude/settings.json` `PreToolUse Edit|Write → stale-spec-guard.sh timeout:8` vs `.claude/hooks/stale-spec-guard.sh:35` (stage 2000) + `:76-87` worktree pre-check (deadline 3000) + `:106` main (`UKIT_HOOK_DEADLINE_MS:-3000`)
- Symptom: silent-kill at boundary — host SIGKILL races the internal deadline; degrade path cannot emit
- Root cause: worst case 2000+3000+3000 = 8000 = registered 8000; contract requires timeout to EXCEED internal deadline+stage — at equality the kill can land before the main block's exit/cleanup
- Evidence: `:35` stage; pre-check deadline `:84`; main deadline env `:106`; timeout `8` in both settings files
- Fix spec: raise registered timeout to ≥10s in `templates/.claude/settings.json` (margin per C21-05 formula); OR tighten the pre-check deadline.
- Regression test: `tests/consistency/settingsTimeoutBudget.test.js` (same suite)
- Fix commit: 1db6673 (settings option: timeout 8→11 — worst case 8000 needed >0 margin)

### BUG-C22-25 · omp chain child budget (4000ms) < every staged hook's internal worst case (5000-10000ms)
- Status: verified
- Severity: high
- Lane: B
- Source: new (LD-04)
- Cross-lane files: `.omp/config.yml` + `templates/.omp/config.yml` (lane D; IF chain `ceiling`/`chainExecTimeoutMs` must rise with the child budget — granted to lane B this cycle if used)
- Surface: `.claude/ukit/runtime/hook-chain-budget.mjs:26` (`child: UKIT_HOOK_CHILD_BUDGET_MS` fallback 4000) consumed at `.claude/ukit/runtime/hook-chain-runner.mjs:102` (`deadlineMs: Math.min(childBudgetMs, remainingMs)`); children spawned :97-104 with NO `UKIT_HOOK_STAGE_MS`/`UKIT_HOOK_DEADLINE_MS` override
- Symptom: silent-kill (recorded `failureKind:'timeout'`); on `tool_call` chain the killed script is a FAIL_CLOSED gate → tool call blocked
- Root cause: on omp every `.sh` child stages stdin (default 2000) + arms node deadline 3000-8000 → internal worst case 5000-10000ms vs a 4000ms child deadline; a slow stdin producer or stalled mount makes the runner kill a legally-running hook mid-evaluation — same class as fixed C21-05 on the transport it never touched
- Evidence: `hook-chain-budget.mjs:24-27` specs; `hook-chain-runner.mjs:74,:97-104`; per-hook budget table in lane-d audit; defaults apply because the runner passes no override env
- Fix spec: raise `UKIT_HOOK_CHILD_BUDGET_MS` fallback to ≥ stage+deadline+margin (e.g., 12000) OR pass tightened `UKIT_HOOK_STAGE_MS`/`UKIT_HOOK_DEADLINE_MS` env to children; check chain `ceiling` still covers per-child growth (config grant recorded above if needed). Mirror to template twin.
- Regression test: `tests/liveness/hookChainBudget.test.js` (child with 5000ms internal worst case is not killed at 4000; chain ceiling consistent)
- Fix commit: 19d68c6

---

## Suspects — not fixable (proof bar not met)

| ID | Surface | Reason it stays suspect |
|---|---|---|
| LA-05 | `.claude/hooks/completion-gate.sh:81` unbounded coordinator spawn | Mechanism plausible (no shell-side bound; internal deadline defeatable by R1-class sync fs) but no repro of a persistent-fs stall defeating it; R1 fix may collapse the exposure. Re-trial after BUG-C22-01 lands. |
| LA-06 | `.claude/ukit/runtime/hook-input.mjs:37` unbounded stdin await + :106 `realpathSync` | Dormant — grep finds no shipped consumer (tests only; hooks use the bounded `.sh` twin). Latent trap, recommend `deferred` unless a caller appears. |
| LA-07 | `.claude/hooks/session-start.md` template↔installed drift | Doc file, not a registered hook; unproven whether drift fails parity or which side is newer. Cheapest fix is re-syncing the doc — no defect mechanism proven. |
| LA-08 | `.claude/hooks/compress-output.sh:69-70` `exit $?` passthrough | Depends on whether `output-compression.mjs` can exit non-zero silently (lane-B internals unproven). |
| LD-05 | `.claude/settings.json:14-16` env keys absent from template | Keys are intentionally written by `src/core/gatewayResilienceEnv.js:34-35` (managed posture); installer coverage on every `ukit install` unverified — likely-intentional drift, not a proven defect. |
| LD-06 | `.omp/hooks/pre/ukit-bridge.js` `evaluateCompletion` vs `stop-coordinator.mjs` | Parallel stop-gate implementation is documented intent; no divergence proven. Tracked: BUG-C22-05's fix MUST land the streak-breaker in `evaluateCompletion` too (recorded in its Cross-lane files). |

## Verified-clean summary (does NOT count toward ≥10 — SPEC §14)

- **C21-04 holds**: all ~51 `await fsp.*` sites sit after an armed unref'd deadline; no deadline-escape found; every block reaches `process.exit`.
- **C21-01 holds**: `ukit_emit_input_degraded`/`ukit_input_degraded` shims verified in helper + inline-fallback paths of all 18 staged hooks, both copies; SUS-02 cleared (`cat ""` unreachable on failure path).
- **C21-15 holds**: exactly 4 RUN.md `Phase:` consumers, all treat `done|blocked` terminal; no 5th consumer.
- **C21-12/C21-13/C21-14/C21-16/C21-17**: all verified-clean (spawnSync timeouts, promptYesNo EOF, manifest task-budget-validator, verification-guard registration both harnesses, zero config defaults drift).
- Timers cleared: `task-watchdog.sh:154`, `vision-router.sh:251`, `sensitive-data-guard.sh:98` — all deadline-killers, unref'd, emitting per posture.
- Cleared this cycle: B-12 (backups retention DOES prune cross-day — spec seed stale), B-13, B-14, B-15, B-16, B-17, C-04..C-07, C-09..C-13, LD-07.
- Registration parity: 22/22 commands in both settings files; no orphan scripts; no duplicate-registration double-decision.

## Lane-assignment summary

| Lane | Confirmed rows | BUG-IDs | Fix task |
|---|---|---|---|
| A (hooks `.sh`) | 7 | C22-02 (R2), 03, 04, 06, 07, 08, 09 | TASK-065 — keeps task |
| B (runtime `.mjs` + omp adapters + storage) | 11 | C22-01 (R1), 05, 10, 11, 12, 13, 14, 15, 16, 18, 25 | TASK-066 — keeps task |
| C (CLI/src/scripts) | 4 | C22-17, 19, 20, 21 | TASK-067 — keeps task |
| D (wiring/settings/manifest) | 3 | C22-22, 23, 24 | TASK-068 — keeps task |

**Total confirmed: 25 rows** (A7 + B11 + C4 + D3). No lane at 0 → no `cancelled_superseded` recommendation this cycle.

## Collision-resolution notes

- **Dedup B-07≈C-01** → single row BUG-C22-19, Lane C (fix file `src/core/applyPlan.js`); lane B's census evidence retained in the row.
- **B-09≈C-08 busy-spin twins** → TWO rows (BUG-C22-16 lane B / BUG-C22-17 lane C), one per file — each lane patches its own file symmetrically, no cross-grants needed.
- **B-03..B-06 same-mechanism sweep overflow** → kept as FOUR rows, one per file (BUG-C22-10..13), each with its own regression test — clean one-bug-one-commit slices.
- **SUS-01/01b and SUS-03/03b** → merged to one row each (BUG-C22-03, BUG-C22-04) — same file, same fix pattern, one commit per file.
- **SUS-07 (BUG-C22-05)** → assigned Lane B by fix-file majority (stop-coordinator.mjs + ukit-bridge.js are lane B; completion-gate.sh lane A and config.json lane D recorded as Cross-lane grants). Its `tests/handoff/**` test file is lane D per §6 — lane D writes the test from the recorded spec; orchestrator serializes if contention.
- **Two-rows-one-file**: `compact-threshold.mjs` serves BUG-C22-01 and BUG-C22-15 — both Lane B, no grant needed; lane B slices commits per row. `execution-ledger.mjs` serves BUG-C22-01 + BUG-C22-12 — same. `extract-image.mjs` serves BUG-C22-14 + BUG-C22-18 — same.
- **R1 caller updates** cross lanes A (`.sh` call sites) and C (`src/core/*` callers) — granted to Lane B for this cycle and recorded in BUG-C22-01's Cross-lane files; file grants are whole-file for the caller-update edits only (BUG-C22-15 may also touch `skill-router.sh` — lane B already holds the grant; no lane-A write this cycle to those two `.sh` files beyond what lane A's own rows list).
- **Wait — lane-A overlap check**: BUG-C22-02/03/04/06/07/08/09 fix `.sh` files that are NOT in lane B's grant set (handoff-resume, reset-compact-pressure, auto-prune-bash, auto-allow-bash, stale-spec-guard, post-edit-verify, pre-edit-backup, context-hardcap-gate:181-183/:92, verification-guard, handoff-model-guard). POTENTIAL COLLISION: `context-hardcap-gate.sh` is in BOTH lane A's BUG-C22-07/08 (emission fixes at :181-183/:92) AND lane B's BUG-C22-01 caller-update grant (:180-213). RESOLUTION: `context-hardcap-gate.sh` + template twin is granted WHOLLY to **Lane B** for the entire wave — lane B implements the BUG-C22-01 caller updates AND the BUG-C22-07 missing-script emission at :181-183 AND the BUG-C22-08 deadline-expiry emission at :92; the needed edits are recorded in rows BUG-C22-07/08 and lane A implements its remaining three/two sites only. Amended row ownership: BUG-C22-07 lane A sites = stale-spec-guard, post-edit-verify, pre-edit-backup (hardcap site delegated to lane B via this note); BUG-C22-08 lane A sites = verification-guard, handoff-model-guard (hardcap site delegated to lane B). Tests stay in `tests/hooks/**` (lane A writes from spec, or orchestrator serializes — DEFAULT: lane A writes the hook tests covering all sites).
- **Similarly `skill-router.sh`**: lane B holds the grant (BUG-C22-01/15); lane D's BUG-C22-23 fix is settings-side only — no `.sh` write needed; if executor chooses the script-side option, orchestrator serializes with lane B's grant.
- **`.ukit/storage/config.json` + template**: lane D file; granted to lane B for BUG-C22-05's new streak key only — recorded; lane D's own rows (settings.json timeouts) touch `.claude/settings.json`, a different file. No collision.
- **`tests/consistency/settingsTimeoutBudget.test.js`** serves BUG-C22-22/23/24 — all lane D, single suite covers all three.
