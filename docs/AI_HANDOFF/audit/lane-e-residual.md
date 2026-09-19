# Lane-E audit — RESIDUAL: C22 re-verification + suspect re-trials + async census + lockout matrix

- Auditor: TASK-075 executor · Date: 2026-09-19 · Base: 2.6.4 (`f1e5a51`, branch `handoff/task-075`)
- Method: every verdict cites file:line in a SHIPPED file (installed `.claude/`/`.omp/`/`src/` at main repo; `templates/` twins parity-checked via `cmp` on the touched files — all byte-identical). Greps excluded `**/.ukit/backups/**` and `**/*.bak`. Execution evidence used where cheap (§3). Lane-c/lane-d audit files were NOT present in this worktree at audit time (only lane-a + lane-b committed) — challenge sweep covers those two; lanes C/D methodology covered via their register rows + shipped-file re-verification below.
- Regression-test run: `yarn test tests/liveness tests/hooks tests/handoff tests/consistency` → **1090/1091 pass, 1 fail**: `tests/hooks/stateConcurrencySweep.test.js` (not a C22 regression test — see E-01 below). All 25 rows' named regression tests exist on disk and passed.

## 1. C22 row re-verification (FR-011) — verdicts

All verdicts `holds` unless noted. Evidence = fix mechanism live in shipped file + regression test present + passing.

| Row | Verdict | Evidence (installed copy; template twin parity confirmed where cited) |
|---|---|---|
| C22-01 sync fs in hardcap gate | **holds** | `compact-threshold.mjs:460` — only remaining `readFileSync` reference is a COMMENT explaining the removal; `execution-ledger.mjs:1713-1724` `isDirectRun` basename-gated comment + `if (isDirectRun())` guard. Gate callers all `await` (`context-hardcap-gate.sh:214,216,220,223,228`). EXECUTED: `buildCompactThresholds({projectRoot})` returned `hardCapTokens=100000` (real number, not Promise). Test `tests/liveness/compactThresholdAsync.test.js` present+pass. |
| C22-02 handoff-resume sync fs | **holds** | `handoff-resume.sh:98,125,138` all `await fs.promises.*`; zero `readFileSync`/`existsSync` in file. Test `c22LaneAFixes.test.js` pass. |
| C22-03 reset-compact-pressure swallow+sync fs | **holds** | `reset-compact-pressure.sh:35-46` `emitDegrade` fn + deadline emit `:44`; failure-path emit `:184`. Test pass. |
| C22-04 auto-prune-bash same | **holds** | `auto-prune-bash.sh:24-35` emitDegrade + `:33` deadline emit + `:187` failure emit. Test pass. |
| C22-05 completion-gate crash-streak | **holds** | `completion-gate.sh:89-111` streak file + cap + loud release `:100` + fail-closed block `:106`; omp twin `ukit-bridge.js:827-906` breaker present (LD-06 parity verified). Test `completionGateCrashStreak.test.mjs` pass. |
| C22-06 auto-allow sync fs | **holds** | `grep -c "readFileSync\|existsSync\|statSync\|writeFileSync\|mkdirSync\|readdirSync" auto-allow-bash.sh` = **0**. Test pass. |
| C22-07 missing-script silent exit | **holds** | `stale-spec-guard.sh:65`, `post-edit-verify.sh:65`, `pre-edit-backup.sh:65`, `context-hardcap-gate.sh:193-196` all emit `systemMessage` before `exit 0`. Test pass. |
| C22-08 deadline-expiry silent | **holds** | `verification-guard.sh:73`, `handoff-model-guard.sh:91`, `context-hardcap-gate.sh:93-100` emit `systemMessage` on deadline. Test pass. |
| C22-09 verification-guard stderr-only catch | **holds** | `verification-guard.sh:560` catch-all emits `systemMessage` on stdout. Test pass. |
| C22-10 tee sweep count cap | **holds** | `output-compression.mjs:426-445` `eligibleNames` full-readdir count → `overflow` reachable; comment `:422` documents prior dead-code. Test `c22SweepCountCap.test.js` pass. |
| C22-11 telemetry sweep cap | **holds** | `hook-telemetry.mjs:156-160` same eligible-count fix + comment. Test pass. |
| C22-12 exec-ledger sweep cap | **holds** | `execution-ledger.mjs:160-166` same fix + comment. Test pass. |
| C22-13 omp hook-errors sweep cap | **holds** | `ukit-bridge.js:397-400` eligible-count fix + comment. Test pass. |
| C22-14 vision receipt re-arm loop | **holds** | `extract-image.mjs:49-54` receipt-preservation comments + `ANALYZED_RECEIPT_MAX_AGE_MS` (:54) + `pruneMarkerDirs` guard `:537`. Test `visionReceiptRetention.test.js` (d1b41a1) pass. |
| C22-15 unbounded compact CLI | **holds** | `compact-threshold.mjs:1318-1327` armed `UKIT_COMPACT_CLI_DEADLINE_MS` 4s deadline → stdout degrade + `exit(0)`; `.catch` at `:1411`. EXECUTED: `echo {...} \| node compact-threshold.mjs prompt` → RC=0 bounded. Test `compactThresholdCliDeadline.test.js` pass. (Emission-shape caveat = lane-A A02, not a regression of this row's bound.) |
| C22-16 token-utils lock spin | **holds** | `token-utils.mjs:177-188` catch-path now checks maxWait + sleeps. Test `tokenUtilsLockSpin.test.js` pass. |
| C22-17 fileOps lock spin | **holds** | `src/core/fileOps.js:258-268` identical symmetric fix. Test `fileOpsLockSpin.test.js` pass. |
| C22-18 analyzed-* orphans | **holds** | `extract-image.mjs:501-510` top-level `analyzed-*.json` TTL prune present. Same test file pass. |
| C22-19 `.claude/ukit/.ukit/backups/` pruner | **holds** | `applyPlan.js:52` `pruneOldBackups` + wired `runInstallPipeline.js:317`. Test `applyPlanBackupPrune.test.js` pass. Convergence still install-dependent (documented, see lane-B census). |
| C22-20 verify-release spawn timeout | **holds** | `verify-release.mjs:9,81-91` `spawnBounded` with timeout + kill. Test `verifyReleaseTimeout.test.js` pass. |
| C22-21 parallel-agents partial settle | **holds** | `parallel-agents.mjs:23-27,57-69` `UKIT_BENCH_LEVEL_TIMEOUT_MS` + `detached` group SIGKILL + `timedOut` marker. Test pass. |
| C22-22 auto-allow 13s>12s | **holds** | `.claude/settings.json` auto-allow-bash timeout=**15** (>13000). Test `settingsTimeoutBudget.test.js` pass. |
| C22-23 skill-router 14s>8s | **holds** | settings timeout=**20** (>18000 worst). Same suite pass. |
| C22-24 stale-spec 8s=8s | **holds** | settings timeout=**11** (>8000+margin). Same suite pass. |
| C22-25 omp chain child 4000 | **holds** | `hook-chain-budget.mjs:32-33` fallbacks 12000/52000 + margin comment. Test `hookChainBudget.test.js` pass. |

**Result: 25/25 hold. Zero `regressed`, zero `incomplete`.**

## 2. C22 suspect re-trials (proof bar unchanged)

| Suspect | Verdict | Evidence |
|---|---|---|
| LA-05 completion-gate unbounded coordinator spawn | **CONFIRMED** (promoted by lane A → row A06; lane-E re-verifies the mechanism) | `completion-gate.sh:81` bare `$(… node "$SCRIPT" --evaluate-stop)` — no `timeout`, no watchdog; `stop-coordinator.mjs:684-690` still calls `fsSync.realpathSync` inside `isDirectRun()` at module evaluation → a stalled volume parks the loop, the unref'd deadline can't fire, node never exits, shell waits until host SIGKILL at registered 8s. Shipped-file proof stands. |
| LA-06 hook-input.mjs dormant unbounded stdin + realpathSync | **cleared (still dormant)** | `grep -rln "hook-input.mjs"` over `.claude/hooks templates/.claude .omp src` → no shipped consumer (tests only). No new consumer appeared since C22. |
| LA-07 session-start.md template↔installed drift | **cleared** | Template ships `{{ project.name }}` placeholders rendered at install — diff is by design, not drift; `.md` files are not parity-test files. |
| LA-08 compress-output `exit $?` passthrough | **CONFIRMED** (promoted by lane A → row A01; runtime half = lane-B LB-08) | `compress-output.sh:69-70`; module crash path `output-compression.mjs:1489-1492` stderr-only + `exitCode=1` → silent non-zero propagate. Same shape `reinject-context.sh:13-14`, `post-edit-verify.sh` tail. |
| LD-05 installed settings env keys absent from template | **cleared** | `src/core/gatewayResilienceEnv.js:47` + `applyGatewayResilienceEnv` wired at `runInstallPipeline.js:341` — runs on EVERY `ukit install`; installed keys `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK`/`CLAUDE_STREAM_IDLE_TIMEOUT_MS` are installer-managed posture, not drift. Verified live. |
| LD-06 ukit-bridge evaluateCompletion parity | **verified — breaker landed** | `ukit-bridge.js:827-906` carries `COMPLETION_CRASH_STREAK_FILE` + bump→cap→release→reset, shared file with the shell hook, resets at `:906`. Grant honored. |

## 3. Cross-lane async-export census double-check (SPEC §1 top seed)

**Methodology audit (the required spot-check):** lanes A and B verified the census by **static read** (per-call-site `await` confirmation), not execution — lane B additionally executed a repro only for the unrelated LB-01 stall-breaker. Lane E closed the gap: (a) EXECUTED `compact-threshold.mjs prompt` CLI → RC=0 bounded; (b) EXECUTED `buildCompactThresholds` via `import()` → returns real object with `hardCapTokens=100000` (the C22 observed bricking shape — Promise-as-value → `undefined` — does NOT reproduce); (c) re-grepped ALL 18 converted exports across `.claude/hooks`, `.claude/ukit/{runtime,index}`, `.omp`, `src`, `scripts` — every hit is an import line, a comment, an `await`-ed call, or a mutator arrow whose return is `await`ed inside `await mutator(current)` (`compact-threshold.mjs:1233`, `src/core/compact/threshold.js:1062`); (d) `src/core/` callers (`status.js:146`, `memory/retrieval.js:384`, `compact/threshold.js:451,511,668,738`) all `await`. **Zero un-awaited callers in shipped code — lanes A/B/C zero-claims verified true.**

Other-boundary spot checks: `ukit-bridge.js` consumers of `execution-ledger`/`hook-payload-store`/`task-watchdog` awaited or correctly sync (lane-B table re-verified at :753,875-879,929-930); `evaluateCompletion` is a SYNC export correctly un-awaited. LB-09 (unguarded `main()` on import) **EXECUTED by lane E**: `node -e "import('…/reinject-context.mjs')" </dev/null` ran `main()` and printed the reinjection block — lane-B's claim confirmed by my own repro.

## 4. Gate-lockout matrix (blocking gate × own source × escape valve)

| Blocking gate | Blocks | Own-source edit while it blocks? | Escape valve present? | Announced? |
|---|---|---|---|---|
| `context-hardcap-gate.sh` (cap → block Edit\|Write\|Bash) | edits incl. its own source | **Yes — self-lockout possible at cap** | `compact.hardCapBlock:false` in `.ukit/storage/config.json` — BUT writing config is also a gated Write → user must edit it from an external terminal/editor or run `reset-compact-pressure.sh` / compact / `ukit install`. Read/Grep stay free. | Block announced `:398-401`; escape documented in header `:29`. **Valve exists but is out-of-session only — recorded as residual exposure (J5), not a bug: announced + bounded.** Caveat: silent fail-open catch = lane-A A05. |
| `completion-gate.sh` (Stop block) | the Stop needed to checkpoint/exit | Own-source Edit unaffected (different event) | crash-streak cap `:96-104` → loud release; `RUN.md Phase: done`; `ukit install` repair. **BUT the sibling stall-breaker (`bumpHandoffStallCount`) is dead — lane-B LB-01 confirmed AND re-verified by lane E (`stop-coordinator.mjs:565` dedupe write clobbers `handoff` slot; live `state.json` contains only `lastStop`) → a wedged RUN.md cursor + crash-looping coordinator can jointly block Stops with NO working streak escape → THE lockout incident of this cycle.** | Block announces `:106`; release announces `:100`. |
| `sensitive-data-guard.sh` (fail-closed deny) | edits carrying secret-like content | Could refuse an edit embedding a blocked pattern | user allowlist `.ukit/storage/security/allowlist.json` (protected-file → user-owned by design); manual user edit | deny emits reason (no values); refuse-policy silent exit-2 documented-by-design `:34`. OK. |
| `protect-files.sh` (deny/ask) | protected-path edits | Its own source is NOT in the protected list → no self-lockout | `permissionDecision:ask` → user approves manually | announced `:115`. OK. |
| `handoff-model-guard.sh` (exit 2 hard-block in handoff mode) | Edit/Write under wrong model tier | Could block fixing itself during a live run under wrong tier | run the edit under the correct tier, or outside handoff mode; block reason names the requirement | announced `:121-127` stderr+stdout pair. OK. |
| `stale-spec-guard.sh` + `stale-spec-check.mjs` (exit 2 on stale anchor) | Edit/Write with stale spec | Same class — a stale-spec edit of the guard itself also blocks | correct the `old_string` (the block message instructs); `safePatch.advisoryOnly` config; re-read current file. Not permanent | block message emitted (stderr-only shape = lane-A A03 row). Valve exists. |
| `block-dangerous.sh` | dangerous Bash | Could refuse a shell command that edits its own file | `permissionDecision:ask` → user approves; Edit tool remains free | announced `:119-126`. OK. |
| `task-watchdog.sh` | advisory only (`:203` NEVER emits decision) | n/a | n/a | n/a — not a blocker. |
| `verification-guard.sh`, `post-edit-verify.sh` | exit-2 on verify-refuse paths | Could block an edit it flags | same corrected-spec/advisory escapes; verify guard itself is fail-open | partially — A03 (stderr-only reason) is the announcement gap. |

**Lockout headline:** the only *missing* escape found is the compound `completion-gate` case — LB-01 kills the stall-breaker, so a wedged RUN.md + persistent coordinator crash leaves no in-session valve (crash-streak caps the *coordinator* failures, but a wedged-cursor block-loop with a working coordinator never trips it). All other gates have an announced escape; the hardcap gate's valve is external-by-design and announced.

## 5. New confirmed findings (register feeds — SPEC §7 shape minus fix fields)

### BUG-C23-E1 · route-audit lock fail-open merge silently drops entries under contention
- Status: confirmed · Severity: low-medium · Lane: A (file `.claude/hooks/skill-router.sh`) · Source: new
- Surface: `.claude/hooks/skill-router.sh:2456-2504` (`withStateLock` → `appendRouteAuditEntry`)
- Symptom: silent-skip / data loss (route-audit entries)
- Root cause: the lock's own comment (`:2461-2463`) claims "the merge runs unlocked … rather than hanging **or dropping the entry**" — but unlocked read-modify-write is exactly the lost-update race the lock exists to prevent (comment `:2440-2441`: without lock, 16 concurrent invocations keep only 13/16). When `maxWaitMs=5000` expires under I/O contention, entries are silently dropped.
- Evidence: **test repro** — `tests/hooks/stateConcurrencySweep.test.js` FAILED in the lane-E regression run: 3 attempts, merges kept 15/16 and 14/16 distinct requestKeys ("known fail-open merge when the hook's 5s lock wait expires under I/O contention"). Code: `if (Date.now() - startedAt > maxWaitMs) break;` → falls through to `return await fn()` unlocked (`:2491-2504`), no announce, no retry.
- Fix spec (advisory): on lock-wait expiry either (a) retry the merge on a short bounded second pass, or (b) append via an atomic append-only sidecar file + merge-on-read, and emit a bounded telemetry/degrade note when an unlocked merge runs — never silently lose the entry.

No other new confirmed defects found by lane E (the census + re-verification consumed the scope; surfaces not in C22 rows or seeds were covered by lanes A–D).

## 6. Row challenges (advisory — routed to TASK-076; lane E does NOT edit other lanes' files)

- **None disproven.** Lane-B LB-01 re-verified by my own read (`stop-coordinator.mjs:565` whole-file overwrite vs `:468` spread write — confirmed) AND live `state.json` (contains only `lastStop`, no `handoff` — matches the repro). Lane-B LB-09 re-verified by direct execution (§3). Lane-A A02 mechanism re-verified (`compact-threshold.mjs:1319-1327` — `process.stdout.write` then `process.exit(0)` same-tick inside the deadline handler; contrast `stop-coordinator.mjs` `writeSync(1,…)` precedent cited by lane A is real).
- **One amendment note (not a disproof):** lane-A row A06's secondary claim "host kill produces no §8 output" is accurate, but the completion-gate crash path DOES count each wedged spawn toward the crash-streak only when the coordinator *exits non-zero* — a SIGKILLed-hung spawn produces no streak increment either (shell `OUTPUT` empty → `STATUS` non-zero → it does append `:` to the streak file at `:92-96`, so the cap still trips eventually — the lockout shrinks to ≤MAX_STREAK host-kills ≈ 24s of silence before loud release). Severity stays medium; fix stays worthwhile; note is for the arbitrator's calibration only.

## 7. Hygiene

- `git status --porcelain` shows only this audit file (+ task-file executor report). All scratch under `/tmp` (`/tmp/task075-tests.log`). No `.bak` evidence used; greps excluded backup dirs.
- `yarn test` subset result recorded in §1 header: 1090/1091; the single failure is E-01 (a NEW finding, not a C22 regression-test failure).
