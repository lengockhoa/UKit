# BUGS-2.6.2 — C21 consolidated register (hang/idle/silent-block)

- Cycle: C21 · Release target: 2.6.2
- Consolidated: 2026-09-18 by TASK-053 from `audit/lane-{a-hooks,b-runtime,c-cli,d-wiring}.md`
- Schema: SPEC §7. Status transitions: `suspect → confirmed → fixed → verified` (`confirmed → deferred` only with written reason).
- Edit protocol for wave-3 fix tasks: update ONLY `Status`, `Fix commit`, and (if refined) `Fix spec`/`Regression test` fields of your assigned rows. Never renumber.
- Gate: **17 confirmed ≥ 10 → wave 3 OPENS.** No second-round audit required.

## Confirmed bugs (fixable work list)

### BUG-C21-01 · Truncated/stalled staged stdin degrades every gate fail-OPEN, silently
- Status: fixed
- Severity: high
- Lane: A
- Cross-lane files: (none)
- Surface: `.claude/ukit/runtime/hook-input.sh` (sets `UKIT_INPUT_TRUNCATED=1`, `UKIT_HOOK_INPUT_STALLED=1`); template mirror `templates/.claude/ukit/runtime/hook-input.sh`; representative consumer `.claude/hooks/block-dangerous.sh:69` (`if [ -z "$COMMAND" ]; then exit 0; fi`)
- Symptom: silent-skip (security gate pass on uninspected payload)
- Root cause: on staging-bound expiry or overflow, `ukit_stage_hook_input` returns 0 with a short/empty staged file; the truncation flag is exported but no hook consumes it (`grep -rn 'UKIT_INPUT_TRUNCATED' .claude/hooks/*.sh .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs` → 0 hits outside the setter). Consumers parse empty/garbage JSON → "no command"/"irrelevant event" → `exit 0`. Dangerous-command gate, protected-file gate, stale-spec gate, context hardcap, handoff model guard and the Stop coordinator all pass on a payload never fully read.
- Evidence: `hook-input.sh` stall branch sets `UKIT_INPUT_TRUNCATED=1`; zero consumers (grep above). `task-watchdog.sh` comment: "A truncated payload simply fails JSON.parse inside node → {} → silent degrade exit 0 (documented posture)" — FR-003 requires degrade on error/timeout to be announced.
- Fix spec: consume `UKIT_INPUT_TRUNCATED`/`UKIT_HOOK_INPUT_STALLED` in each gated hook (or centrally in the staging helper's emitted contract): on truncated input, gates that cannot inspect the payload must emit a §8 reason — fail-closed gates (block-dangerous, protect-files, sensitive-data-guard) deny/ask with `permissionDecisionReason`; advisory gates emit `systemMessage` degrade notice. Decision-JSON shapes unchanged (§8 keys only).
- Regression test: `tests/hooks/hookInputBounds.test.js` (extend) — staged-truncation fixture → each gate emits the required §8 shape, none exits 0 silently.
- Fix commit: 4d157d4

### BUG-C21-02 · sensitive-data-guard staging refusal blocks with zero user-visible reason
- Status: fixed
- Severity: high
- Lane: A
- Cross-lane files: (none)
- Surface: `.claude/hooks/sensitive-data-guard.sh:44-46` (`exit "$STAGE_RC"` → exit 2, no stdout/stderr) and inline fallback `:70-78` (`exit 2`, silent); template mirror
- Symptom: silent-block
- Root cause: the `refuse` staging policy returns 2 fail-closed (correct refusal) but the wrapper exits 2 emitting nothing. Every sibling exit-2 path emits a §8 reason (`block-dangerous.sh:111`, `protect-files.sh:102`, `sensitive-data-guard.sh:394`). The refusal path is the one silent block — the user's exact complaint. Redaction is not a blocker: sibling paths emit label-only reasons.
- Evidence: file:lines above; contrast `sensitive-data-guard.sh:390-396` where the same gate emits a redacted `systemMessage` before `process.exit(2)`.
- Fix spec: emit `{"systemMessage":"<redacted refusal reason>"}` (or PreToolUse deny JSON with `permissionDecisionReason`) before `exit 2` on both refusal paths; no secret values in output.
- Regression test: `tests/hooks/*` — staging-refusal fixture → stdout carries §8 reason, exit 2 preserved.
- Fix commit: 4d157d4

### BUG-C21-03 · Fail-closed secret gate fails OPEN on self-deadline / node crash
- Status: fixed
- Severity: high
- Lane: A
- Cross-lane files: (none)
- Surface: `.claude/hooks/sensitive-data-guard.sh:85` (`setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()`) and `:400` (`exit $?` — node exit 1 propagates non-blocking); template mirror
- Symptom: silent-skip
- Root cause: fail-closed design ("an uninspected payload must never be treated as a clean scan") is enforced at staging (`refuse`→2) but inverted at evaluation: a wedged scanner (stalled-mount sync read, oversized regex scan) hits the deadline → `exit 0` → unscanned call proceeds; an uncaught throw → exit 1 → also non-blocking. Neither path emits a reason.
- Evidence: `sensitive-data-guard.sh:85` vs `:44-46` — same file refuses (2) when staging fails but passes (0) when evaluation fails; inconsistent fail-posture on the identical "payload never inspected" condition.
- Fix spec: on deadline/crash path, exit 2 with a redacted §8 reason (fail-closed parity with staging refusal), OR — if maintainers rule the scanner-deadline case must stay fail-open — emit `systemMessage` degrade notice on every non-inspected exit. Chosen posture recorded in this row.
- Regression test: `tests/hooks/*` — deadline-expiry fixture → exit code + emitted reason assert the chosen posture; no silent pass.
- Fix commit: 4d157d4

### BUG-C21-04 · Sync fs inside deadline-guarded node blocks defeats the self-kill (stalled mount)
- Status: fixed
- Severity: medium
- Lane: A
- Cross-lane files: `templates/.claude/hooks/context-window-guard.sh`, `.claude/hooks/context-window-guard.sh`, `templates/.claude/hooks/context-hardcap-gate.sh`, `.claude/hooks/context-hardcap-gate.sh` — **granted to Lane D for this cycle** (collision with BUG-C21-15's granted files; lane D fixes the sync-I/O lines in those two files under this row's spec so no wave-3 task pair shares a file)
- Surface: `.claude/hooks/task-watchdog.sh:101` (`fs.readFileSync` under a header stating the all-async invariant it violates); `.claude/hooks/skill-router.sh:61,178,185,195,837-838,864,909,2440-2495`; `context-hardcap-gate.sh:85,111,121,155,210,281,300`; `context-window-guard.sh:95,112,250-292,383`; `handoff-model-guard.sh:80,140-311`; `sensitive-data-guard.sh:91,105`
- Symptom: hang + orphan accumulation
- Root cause: every embedded node block arms `setTimeout(...).unref()` as the hard deadline, but an unref'd timer only fires while the event loop runs. A synchronous `readFileSync`/`statSync`/`readdirSync` on a stalled external volume parks the loop; the deadline cannot fire; the host kills only the bash wrapper → orphaned node grandchild (`skill-router.sh:159-162` documents "200+ accumulated over days" — the self-exit fix does not cover the sync-I/O case).
- Evidence: file:line list above; invariant stated verbatim at `task-watchdog.sh:93-96` and broken at `:101`.
- Fix spec: convert the listed sync reads to async (`fs.promises`/`readFile` with the existing deadline), or move them before the deadline is armed where the read is provably trivial. Preserve each hook's decision contract. Lane A fixes all listed files EXCEPT the two granted to lane D (see Cross-lane files), which lane D fixes while editing them for BUG-C21-15.
- Regression test: `tests/hooks/*` — injected stalled-fs (stubbed `readFileSync` blocking) → node block still self-terminates within its deadline; no orphan.
- Fix commit: 4d157d4

### BUG-C21-05 · Internal staging+node budgets exceed the registered host timeout
- Status: fixed
- Severity: medium
- Lane: D (fix confined to the settings timeout table — lane-D-owned files; per SPEC §6 `.claude/settings*.json` is WRITTEN only by lane D)
- Cross-lane files: (none — fix raises registered timeouts only; hook deadline constants unchanged. If the executor instead lowers hook budgets, the granted files would be `.claude/hooks/{completion-gate,task-watchdog,record-execution,compress-output}.sh` + templates — record before editing)
- Surface: `.claude/settings.json` + `templates/.claude/settings.json` — `completion-gate.sh` `timeout: 4` vs internal `UKIT_HOOK_STAGE_MS` 2000ms + `UKIT_HOOK_DEADLINE_MS` 3000ms ≈ 5s (`completion-gate.sh:69`); `task-watchdog.sh` `timeout: 4` vs ≈5s; `record-execution.sh` `timeout: 4` vs ≈5s (`record-execution.sh:58`); `compress-output.sh` `timeout: 8` vs ≈10s (`compress-output.sh:60`)
- Symptom: hang → orphan (host kill mid-evaluation); silent-block for the Stop gate
- Root cause: worst-case internal budget (staging bound + node self-deadline) exceeds the host timeout, so on a slow stage the harness SIGKILLs the bash wrapper while the node child still legally runs — orphan (no process-group kill) and, for `completion-gate.sh`, the single Stop decision is abandoned mid-evaluation with no emitted reason.
- Evidence: settings.json timeout column vs the two deadline constants cited per file (lane-A audit BUG-A5).
- Fix spec: raise the four registered timeouts in `templates/.claude/settings.json` (and installed mirror via install render) to ≥ stage-bound + deadline + margin; document the per-hook budget derivation in a comment.
- Regression test: `tests/integration/*` or manifest/settings test — for every registered hook, `timeout` ≥ declared `UKIT_HOOK_STAGE_MS` + `UKIT_HOOK_DEADLINE_MS` + margin.
- Fix commit: 4d157d4

### BUG-C21-06 · stale-spec-guard worktree pre-check: deadline exit(0) conflates "stall" with "match"
- Status: fixed
- Severity: low (latent — requires node stall, the class this cycle hunts)
- Lane: A
- Cross-lane files: (none)
- Surface: `.claude/hooks/stale-spec-guard.sh:67-87` — inline `node -e` arms `setTimeout(() => process.exit(0), 3000)`; wrapper treats exit 0 as ".worktrees/ match → `exit 0`, skip the real check"; template mirror
- Symptom: silent-skip
- Root cause: documented posture is "fails OPEN: any parse problem falls through to the normal check" — but the deadline path exits 0 (match), not 1 (no-match), so a stalled pre-check silently skips the guard instead of falling through to `stale-spec-check.mjs`.
- Evidence: `stale-spec-guard.sh:68` (`process.exit(0)` in the timer) vs `:84-87` (`if … then exit 0`).
- Fix spec: deadline path exits non-zero (or a distinct code the wrapper maps to fall-through), preserving fail-open-to-real-check semantics.
- Regression test: `tests/hooks/*` — stalled pre-check fixture → falls through to `stale-spec-check.mjs`, not silent skip.
- Fix commit: 4d157d4

### BUG-C21-07 · tee/ cache dir grows without bound
- Status: fixed
- Severity: medium
- Lane: B (majority of fix files: runtime writer + installed mirror)
- Cross-lane files: `src/core/output/index.js` (lane-C file granted to lane B for this cycle — the mirrored writer must gain the same bound)
- Surface: `templates/.claude/ukit/runtime/output-compression.mjs:388-404` (`persistRawOutput`); installed mirror `.claude/ukit/runtime/output-compression.mjs`; lane-C mirror `src/core/output/index.js:365-380`
- Symptom: unbounded-growth
- Root cause: `persistRawOutput` writes one preserved-output file per PostToolUse compression and no code path — hook, CLI, or sweep — ever deletes from `tee/`. Live dir = 3,642 files / 26M; on slow/external volumes every PostToolUse pays growing directory cost.
- Evidence: `ls .ukit/storage/cache/tee | wc -l` → 3642; `du -sh` → 26M; `grep -rn "prune|sweep|unlink|readdir" output-compression.mjs` → only `output-history` slice (:1122); no file references `teeCacheDir` for deletion.
- Fix spec: add a bounded pruner (count/age cap, amortized sampled sweep per the `hook-payload-store` SWEEP_MAX_ENTRIES pattern — never a full-dir scan on the hot path); apply identically in the `src/core/output/index.js` mirror; document the bound.
- Regression test: `tests/liveness/*` — seeded tee dir over cap → pruner bounds at cap within bounded work.
- Fix commit: 4d157d4

### BUG-C21-08 · provision-worktree spawnSync calls carry no timeout
- Status: fixed (dedupe of lane-B B-02 + lane-C "reassigned suspect" — same mechanism, one row)
- Severity: medium (helper not wired into a hook today — callers are tests/manual — but a hung `git` blocks the caller forever)
- Lane: B
- Cross-lane files: (none)
- Surface: `templates/.claude/ukit/index/provision-worktree.mjs:89` (`git rev-parse --git-common-dir`), `:112` (`git ls-files -- .claude`); installed mirror
- Symptom: hang
- Root cause: both `spawnSync` options objects contain only `encoding` — no `timeout`, no outer deadline — so a wedged git (hung credential helper, stalled volume) blocks the Node process indefinitely. FR-005 violation.
- Evidence: `grep -n "timeout" provision-worktree.mjs` → no matches (both lanes independently verified).
- Fix spec: add explicit `timeout` to both spawnSync calls (documented per-call budget) and surface `result.error`/`ETIMEDOUT` to the caller.
- Regression test: `tests/liveness/*` — wedged fake git → returns inside bound with error surfaced.
- Fix commit: 4d157d4

### BUG-C21-09 · hook-errors diagnostics jsonl is fully unbounded
- Status: fixed
- Severity: low-medium
- Lane: B
- Cross-lane files: (none)
- Surface: `templates/.omp/hooks/pre/ukit-bridge.js:335-342` (`recordHookErrorDiagnostic`)
- Symptom: unbounded-growth
- Root cause: every chain transport error appends a JSONL row to `hook-errors/<session>.jsonl` — no byte cap (unlike hook-telemetry), no rotation, no sweep; files accumulate per session forever.
- Evidence: `appendFileSync` at :339; `grep -rn "hook-errors" templates src` → writer only, no pruner.
- Fix spec: byte-cap/rotate per file (hook-telemetry ≤512KB pattern) + bounded directory sweep; keep the "advisory, never blocks" contract.
- Regression test: `tests/liveness/*` — seeded hook-errors over cap → bounded after write.
- Fix commit: 4d157d4

### BUG-C21-10 · hook-latency session files accumulate forever (count-unbounded)
- Status: fixed
- Severity: low
- Lane: B
- Cross-lane files: (none)
- Surface: `templates/.claude/ukit/runtime/hook-telemetry.mjs:90-126`
- Symptom: unbounded-growth
- Root cause: per-session file is byte-capped (≤512KB rotate) but the directory is explicitly never swept — comment at :91 "never lists or sweeps the telemetry directory". File count = session count, monotonically increasing (live: 31 files / 2.9M).
- Evidence: comment + code above; live `ls .ukit/storage/cache/hook-latency | wc -l` → 31.
- Fix spec: bounded count/age sweep of `hook-latency/` (sampled, off hot path); document the bound.
- Regression test: `tests/liveness/*` — seeded dir over cap → bounded sweep.
- Fix commit: 4d157d4

### BUG-C21-11 · exec-ledger session files accumulate forever (count-unbounded)
- Status: fixed
- Severity: low
- Lane: B
- Cross-lane files: (none)
- Surface: `templates/.claude/ukit/runtime/execution-ledger.mjs:96-125` (`exec-ledger/<session>.json`)
- Symptom: unbounded-growth
- Root cause: one ledger file per session identity; no directory-level GC/sweep/retention — live 29 files / 212K, growing with every session.
- Evidence: `grep -n "readdir|sweep|prune" execution-ledger.mjs` → none; live dir listing.
- Fix spec: bounded retention (count/age) applied at write time or on a bounded sweep; document the bound. Preserve ledger semantics for live sessions.
- Regression test: `tests/liveness/*` — seeded exec-ledger over cap → bounded.
- Fix commit: 4d157d4

### BUG-C21-12 · `ukit update`/`install` spawnSync calls have no timeout — wedged npm hangs the CLI forever
- Status: fixed
- Severity: high
- Lane: C
- Cross-lane files: (none)
- Surface: `src/core/update.js:26` (`spawnSync('npm',['root','-g'])`), `:53` (`spawnSync(execPath,[binPath,'install'])`), `:67` (`spawnSync('npm',['install','-g',pkg])`)
- Symptom: hang (indefinite idle, no message)
- Root cause: `spawnSync` without `timeout` blocks the event loop until the child exits. A wedged `npm root -g`, `npm install -g`, or hung install child never returns → `ukit update` sits silent forever; `runUpdate` has no watchdog. J3 violated.
- Evidence: code-level proof — none of the three call sites passes `timeout` (grep-verified; contrast `src/index/buildIndex.js:2040` which does). `spawnSync` default = no timeout.
- Fix spec: explicit `timeout` per call consistent with a documented per-operation CLI budget (e.g. `npm root -g` ~15s; `npm install -g`/install-child a larger documented bound); surface `result.error`/`ETIMEDOUT` as a printed actionable message.
- Regression test: `tests/core/*` — wedged fake npm (injected spawnSync stub) → returns/throws with message inside bound.
- Fix commit: 9fd7da6

### BUG-C21-13 · `promptYesNo` readline hangs forever on stdin EOF (and crashes on post-EOF re-question)
- Status: fixed
- Severity: high
- Lane: C
- Cross-lane files: (none)
- Surface: `src/cli/commands/install.js:84-102` (`promptYesNo`), `:154-161` (interface lifecycle)
- Symptom: hang (silent idle) + crash on sibling EOF path
- Root cause: `readline/promises` `question()` does not settle when the input stream emits EOF without a pending newline — promise stays pending after interface `close` (empirically reproduced, node v22.22.1). `promptYesNo`'s `while(true)` `await line.question(...)` never returns on Ctrl+D/stream-end → `pruneDeselectedAdapters` never resolves → `runInstall` idles with zero output. Second mechanism, same site: after interface close, next `question()` throws `ERR_USE_AFTER_CLOSE` — uncaught → crashes install.
- Evidence: repro on node v22.22.1 — PassThrough + `input.end()` → question unsettled after 3s probe ("HANG"); `write('garbage\n'); end()` → q1 resolves, q2 rejects `ERR_USE_AFTER_CLOSE` at `node:internal/readline/interface:400`.
- Fix spec: race `question()` against the interface `close` event (or AbortSignal wrapper / direct `'line'`/`'close'` handling); on EOF treat as default answer and break; make `line.close()` in `finally` idempotent; catch `ERR_USE_AFTER_CLOSE` as EOF-equivalent.
- Regression test: `tests/cli/*` — TTY-flagged stream that ends without input → `pruneDeselectedAdapters` resolves with retained paths inside a bound.
- Fix commit: 9fd7da6

### BUG-C21-14 · manifest drops `task-budget-validator.mjs` — documented command 404s on fresh installs
- Status: fixed
- Severity: medium
- Lane: D
- Cross-lane files: (none)
- Surface: `manifests/platform.full.yaml` (item list; gap), `templates/.claude/agents/handoff-planner.md:154`, `templates/.omp/agents/handoff-planner.md:153`
- Symptom: silent-skip (installed file absent; agent-facing documented command fails `ENOENT`)
- Root cause: `autoDiscoverTemplates: false` means only manifest-listed paths ship; `.claude/ukit/index/` is itemized file-by-file and `task-budget-validator.mjs` was never added (unlike `runtime/`'s directory-scan item `ukit-runtime-scripts` added after C19 TASK-035 hit the same bug class). Agent docs instruct running the never-installed file.
- Evidence: `grep -n 'task-budget' manifests/platform.full.yaml` → no item; `comm` of `find templates -type f` vs `sourceTemplate:` values → only gap under `.claude/ukit/index/`; installed `install.json` `files[]` lists 15 index files, validator absent.
- Fix spec: add a manifest item for `task-budget-validator.mjs` — preferably a directory item for `.claude/ukit/index` mirroring `ukit-runtime-scripts`, which also immunizes the next added index module.
- Regression test: `tests/integration/installPipeline.test.js` — every template file under `.claude/ukit/index/` is covered by the manifest / present in install.json files[].
- Fix commit: 9fd7da6

### BUG-C21-15 · `Phase: blocked` treated as live by 3 of 4 RUN.md consumers → dead runs nag forever
- Status: fixed
- Severity: medium
- Lane: D (SPEC §6: RUN.md semantics fixes are lane D's regardless of which hook reads them)
- Cross-lane files: `.claude/hooks/handoff-resume.sh`, `.claude/hooks/context-window-guard.sh`, `.claude/hooks/context-hardcap-gate.sh` + `templates/.claude/hooks/` mirrors (lane-A files granted to lane D for this cycle); lane D also fixes the BUG-C21-04 sync-I/O lines inside `context-window-guard.sh`/`context-hardcap-gate.sh` while holding them
- Surface: `templates/.claude/hooks/handoff-resume.sh:135`, `templates/.claude/hooks/context-window-guard.sh:385`, `templates/.claude/hooks/context-hardcap-gate.sh:123`
- Symptom: idle-loop (perpetual "run mid-flight — DO NOT stop" injections after a run is correctly closed `blocked`; also any stale/abandoned RUN.md)
- Root cause: only `stop-coordinator.mjs:507` treats `/^blocked\b/i` as terminal; the other three consumers exempt only `/^done\b/i`, so `Phase: blocked` — the sanctioned terminal state — reads as in-flight forever. No consumer has a staleness/mtime check; the SessionStart resume injection and context-window-guard nagging never terminate.
- Evidence: `handoff-resume.sh:135` `if (!phase || /^done\b/i.test(phase))` exits early — `blocked` falls through; identical pattern at `context-window-guard.sh:385`, `context-hardcap-gate.sh:123`. Contrast `stop-coordinator.mjs:507`.
- Fix spec: align the three consumers on the coordinator's predicate (`done`/`blocked` ⇒ not in flight); optionally add an mtime-age guard (cursor older than N days → one "stale run cursor" advisory, not silent resume-forever).
- Regression test: `tests/handoff/*` (lane-D-owned per SPEC §6) — `Phase: blocked` fixture → no resume injection / no DO-NOT-stop nag from the three consumers.
- Fix commit: 9fd7da6

### BUG-C21-16 · `verification-guard.sh` shipped + installed + manifest-listed, registered on zero events
- Status: fixed
- Severity: low-medium
- Lane: D
- Cross-lane files: (none)
- Surface: `templates/.claude/settings.json` `hooks.*` (absent), `templates/.omp/hooks/pre/ukit-bridge.js:33-60` `HOOK_EVENT_MAP` (absent), `manifests/platform.full.yaml:1107-1112`
- Symptom: silent-skip (configured-by-manifest work that can never execute)
- Root cause: the hook is installed by manifest (`hook-verification-guard`) and documented as a PreToolUse gate, but no matcher in settings.json and no entry in the omp bridge event map ever invokes it — the policy it enforces is silently dead on every harness.
- Evidence: `grep 'verification-guard' templates/.claude/settings.json` → 0 hits; absent from `HOOK_EVENT_MAP`/`FAIL_CLOSED_SCRIPTS`/`ADVISORY_SCRIPTS`; `git log -S verification-guard -- templates/.claude/settings.json` → never registered.
- Fix spec: register under `PreToolUse` `Bash` matcher in `templates/.claude/settings.json` + add to bridge `tool_call.Bash` chain and `ADVISORY_SCRIPTS` (or `FAIL_CLOSED_SCRIPTS` per its exit contract) — OR remove from manifest if intentionally retired. Decision recorded in this row. NOTE: `tests/integration/installPipeline.test.js:867` currently asserts the NOT-wired posture — the test must be updated with whichever decision lands (spec deviation recorded).
- Regression test: `tests/integration/installPipeline.test.js` — updated assertion matching the chosen registration/removal.
- Fix commit: 9fd7da6

### BUG-C21-17 · shipped `config.json` `subagents.decisionPolicy.decisions` missing `codex-context-budget`
- Status: fixed
- Severity: low
- Lane: D
- Cross-lane files: (none)
- Surface: `templates/ukit/storage/config.json` `subagents.decisionPolicy.decisions` vs `src/core/runtimeConfig.js` `buildDefaultRuntimeConfig()` same key
- Symptom: silent-skip (installed config lacks one decision class the code default carries; `codex-context-budget` decisions may fall through the routed policy)
- Root cause: code default list carries `codex-context-budget`; shipped template omits it — drift introduced when the codex-context lane was added to defaults without updating the shipped file.
- Evidence: programmatic flatten-diff of `buildDefaultRuntimeConfig()` vs `templates/ukit/storage/config.json` — the only semantic DIFF besides the `version` render placeholder.
- Fix spec: add `codex-context-budget` to the shipped array (or delete from defaults if intentionally un-routed).
- Regression test: `tests/*` — flatten-diff of shipped config vs code defaults asserts parity (excluding documented render placeholders).
- Fix commit: 9fd7da6

## Residuals — confirmed in review, deferred out-of-grant (post-2.6.2 candidates)

### BUG-C21-R1 · `buildCompactThresholds()` re-imports the sync-fs defeat inside the gate deadline
- Status: recorded (R4 review major; fix requires a sync→async API change — out of wave-3 grant).
- Root cause: `context-hardcap-gate.sh:200` calls `buildCompactThresholds()` (sync) → `resolveCompactCapacity` → `readContextCapacityRecord` does `fsSync.readFileSync` on `.ukit/storage/cache/context-capacity.json` **inside** the gate's deadline window; `realpathSync` also runs synchronously at module bottom of `execution-ledger.mjs:1685` (loaded via `await import`). On a stalled `.ukit` mount the unref'd deadline still cannot fire — the exact mechanism BUG-C21-04 removed from the granted hook blocks, surviving one call-frame past the grant boundary.
- Evidence: lane-D reviewer trace, TASK-057 verdict.
- Fix spec (next cycle): make `buildCompactThresholds`/`readContextCapacityRecord` async (or pre-read the capacity record before arming the deadline), and hoist/guard the `execution-ledger.mjs` module-bottom `realpathSync`.
- Owner decision needed: capacity-record read is on the hot path of every prompt; async conversion touches compact-threshold callers.

### BUG-C21-R2 · `handoff-resume.sh` keeps sync `readFileSync`/`existsSync` inside its own 3000ms deadline
- Status: recorded (R4 review minor; same class as C21-04, pre-existing surface not in the C21-04 grant).
- Root cause: `fs.readFileSync(INPUT_FILE)` (`:81`) and `fs.existsSync(runtimePath)` (`:97`) run synchronously inside the hook's deadline-guarded node block — a stalled mount defeats the self-kill the same way.
- Fix spec (next cycle): convert to `fsp` async reads like the C21-04 fix, or fold into the BUG-C21-R1 patch.
- Fix commit: —

## Suspects — recorded, NOT fixable (FR-002: below proof bar)

| ID | Lane-would-be | Surface | Suspect mechanism | Why not confirmed |
|---|---|---|---|---|
| SUS-01 | A | `.claude/hooks/reset-compact-pressure.sh` | SessionStart escape-hatch swallows all failure (`.catch(()=>{})`, `>/dev/null`, `exit 0`); wedged stdin leaves pressure record intact silently; 8s deadline races 8s host timeout | likely FR-003 scope, needs owner decision on intended posture |
| SUS-02 | A | `.claude/hooks/compress-output.sh` inline-fallback | staging stall sets `UKIT_INPUT_FILE=""` then `cat ""` → empty INPUT → compressor on nothing → silent `exit $?` | subsumed by BUG-C21-01; `cat ""` misfire is a distinct small defect, verify during C21-01 fix |
| SUS-03 | A | `.claude/hooks/auto-prune-bash.sh` | `.catch(()=>{})` + `|| true` + output to /dev/null → prune failure invisible | may be acceptable-as-designed housekeeping; needs owner decision |
| SUS-04 (B-06) | B | `extract-image.mjs:496-522` vs `:591-600` | 24h marker-dir sweep deletes `analyzed-*` receipts → pending re-arms → vision gate re-fires (idle-loop) | needs behavioral repro + intended retention semantics before fixing |
| SUS-05 (B-07) | B | `token-utils.mjs:178-183` | `catch { continue }` bypasses maxWait check and backoff → narrow busy-spin window on persistent stat errors | narrow trigger unproven; flagged for budget-check hoist pending repro |
| SUS-06 (B-08) | B | `extract-image.mjs:466-522` | legacy top-level `vision/analyzed-*.json` orphans match neither pruner → never removed (live: 17) | cosmetic/low; bounded in practice by unique-sha count |
| SUS-07 (LD-05) | D | `completion-gate.sh:72-78` | persistent coordinator crash → loud `decision:block` every Stop forever; no streak breaker (unlike `stopGateMaxStalledBlocks`) | every block is loud with instructions (arguably satisfies FR-004); persistent crash unreproduced |

## Lane assignment summary

| Lane | Rows | Count |
|---|---|---|
| A | C21-01, 02, 03, 04, 06 | 5 |
| B | C21-07, 08, 09, 10, 11 | 5 |
| C | C21-12, 13 | 2 |
| D | C21-05, 14, 15, 16, 17 | 5 |

- Confirmed total: **17** (≥10 gate PASSED — no second-round audit).
- Dedupes applied: lane-C "provision-worktree suspect" merged into BUG-C21-08 (lane B owns the file; both lanes' evidence retained).
- Collision resolution: BUG-C21-04 and BUG-C21-15 both need `context-window-guard.sh` + `context-hardcap-gate.sh`; files granted wholly to lane D for the cycle (recorded in both rows' `Cross-lane files:`); lane A skips those two files in its C21-04 fix. No wave-3 task pair shares a file.
- Cross-lane grants: C21-07 → lane B gains `src/core/output/index.js`; C21-15 → lane D gains the three hook files (+mirrors).
- Every lane has ≥2 assigned bugs → no `cancelled_superseded` recommendation needed.
