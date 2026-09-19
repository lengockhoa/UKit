# SPEC — Cycle C23: third-pass hang/idle/silent-block re-audit + fix, release 2.6.5

## 1. Problem and context

User report (verbatim, vi): "làm lại. giờ ở patch này. tôi muốn review lại toàn bộ ukit. hãy debug và fix toàn bộ những lỗi liên quan tới đứng im hệ thống, treo lại và không làm gì. để ý mấy cái hook gây nghẽn mà im lặng không nói gì, nếu có thì phải thông báo ra để tôi biết và fix. tìm cho tôi ít nhất 10 lỗi với root cause cụ thể. phải có root cause mới fix. fix phải thật chính xác. không được fix chỗ này thì hư chỗ khác. tôi muốn lên patch mới là bản ít bug nhất có thể. đặc biệt phải fix được lỗi đứng im và không làm gì tiếp."

Translation/intent: re-audit ALL of UKit on the 2.6.4 base for freeze/hang/idle/silent-block defects — the same mandate as cycle-21 and cycle-22, run a THIRD time on the new patch. Hooks that block or degrade MUST announce (§8 contract). ≥10 bugs with concrete root cause; no fix without root cause; precise fixes with no regressions ("fix here, break there" is banned); ship 2.6.5 as the least-buggy patch; the freeze/idle-deadlock class is the priority.

Context: C21 (archive/cycle-21/, shipped 2.6.2 + 2.6.3) fixed 17 confirmed bugs — §8 announcements on all gated hooks, sync fs in context-window-guard/context-hardcap-gate, internal-vs-registered timeout budgets, spawn timeouts, bounded caches, `Phase:blocked` terminal in RUN.md consumers. C22 (archive/cycle-22/, shipped 2.6.4) fixed 25 confirmed bugs — sync fs inside armed deadlines (handoff-resume, reset-compact-pressure, auto-prune-bash, auto-allow-bash, compact-threshold.mjs + execution-ledger module-bottom), missing-script/deadline-expiry/stderr-only silent exits, completion-gate crash-streak breaker, sweep count-cap dead code (tee/telemetry/exec-ledger/omp-hook-errors), vision receipt re-arm loop, withFileLock busy-spin (both twins), `.claude/ukit/.ukit/backups/` pruner, spawn timeouts (verify-release, parallel-agents), registered-timeout budget fixes (auto-allow 15s, skill-router 20s, stale-spec 11s), omp chain child budget 4000→12000. C23 is a THIRD full pass: it hunts defects C21+C22 missed, defects C22's own fixes introduced (post-fix regression surface), the six C22 suspects that sat below the proof bar, and re-verifies all 25 C22 fixes still hold. Re-verifying a fix as still-clean is a valid audit result; re-opening one requires NEW evidence it regressed or was incomplete.

Planner recon (2026-09-19, verified live) seeded these suspect surfaces — audits must confirm or clear each:

- **Async-export vs sync-caller boundary class (NEW, top priority)**: C22-01 converted `compact-threshold.mjs` to async — 18 exported functions are now `async` (`readContextCapacityRecord`, `resolveCompactCapacity`, `buildCompactThresholds`, `isHardCapExceeded`, `resetCompactPressureState`, `detectLatestCompactBoundaryAt`, `syncCompactPressureStateWithTranscript`, `resolveCompactPhase`, `buildCompactPressureState`, `registerPromptPressure`, `registerOutputPressure`, `registerThresholdCompactPlan`, `buildThresholdCompactPlan`, `readCompactPressureState`, `writeCompactPressureState`, `updateCompactPressureFromPrompt`, `updateCompactPressureFromOutput`, `writeThresholdCompactPlan`), and `src/core/compact/threshold.js` mirrors 13 of them. Live observation in C22: **undefined thresholds bricked the gate** (a caller receiving a Promise instead of a value → `thresholds.hardCapTokens` undefined → `estimatedTotalTokens < undefined` false → gate proceeds to block path). Audits MUST enumerate EVERY caller of every converted export across `.claude/hooks/*.sh` node blocks, `.claude/ukit/runtime/*.mjs`, `.claude/ukit/index/*.mjs`, `.omp/**`, `src/**` and verify each call site `await`s (or sits inside an `await`ed expression / `.then`); an un-awaited call OR an awaited call whose REJECTED promise is swallowed into a downstream `undefined`/`NaN` comparison are both this bug class. Also the same class at OTHER boundaries: any module whose exports went async in C21/C22 (e.g. `hook-chain-*`, `stop-coordinator`, `extract-image`, `output-compression` helpers).
- **Gate-blocks-its-own-fix lockout class (NEW)**: mechanisms that block Edit/Write (context-hardcap-gate at cap, stale-spec-guard, verification-guard, protect-files, sensitive-data-guard, completion-gate) may block the very edit that would unbrick them or fix them — e.g. a hard-capped session cannot edit `.claude/hooks/context-hardcap-gate.sh` to fix the gate, or a crash-looping stop gate blocks the Stop needed to checkpoint. Audits enumerate each blocking gate × its own source files × documented escape valve (env kill-switch, reset hook, `ukit install` repair) and verify the valve actually exists + announces.
- **`buildCompactThresholds` double capacity read**: `compact-threshold.mjs:486-509` reads `readContextCapacityRecord` at :492, then `resolveCompactCapacity` reads it AGAIN internally (:477-484→:462). Two serial `.ukit`-volume reads on the hardcap hot path — double stall exposure per gate pass. Cheap fix (pass the record through) but must preserve the `negotiated=null` semantics.
- **Storage census 2026-09-19**: `.ukit/storage/cache/tee/` = **2,727 files** (C22-10 fixed the overflow computation — verify the sweep actually converges now: still `maybeSweepTeeCache` only inside `persistRawOutput` → idle sessions never drain; `TEE_SWEEP_PROBABILITY_DEFAULT=1/16` × `MAX_REMOVALS=64` → expected drain time vs backlog). `.claude/ukit/.ukit/backups/` = **239 files** — C22-19's `pruneOldBackups` runs only inside `runInstallPipeline` (`:317`); no install has run since → verify on next install the first sweep is bounded (scanLimit) and the count actually drops. `.ukit/storage/backups/` = **1,017 files across 11 date-dirs** — `pre-edit-backup.mjs` prunes by `backupRetentionDays` (default 30): verify the retention check runs on EVERY backup write (not just same-day paths) and that 11 dirs × ~90 files is expected under 30d retention, not a leak.
- **C22 suspects re-trial (proof bar re-run, 6 items)**: LA-05 `completion-gate.sh` unbounded coordinator spawn (post-C22-01: does the coordinator's internal deadline now survive? shell-side still unbounded — a wedge INSIDE the coordinator between deadline-arm and exit still hangs the shell); LA-06 `hook-input.mjs:37` unbounded stdin await + `:106` module-bottom `realpathSync` (dormant — verify no NEW shipped consumer appeared); LA-07 `session-start.md` template↔installed drift (verify still drifted, which side newer, whether parity tests cover `.md`); LA-08 `compress-output.sh:69-70` `exit $?` passthrough (does `output-compression.mjs` have a silent non-zero exit path — its `runCli` deadline exits 0 but crash paths may exit non-zero with no stdout); LD-05 `.claude/settings.json` env keys absent from template (verify `gatewayResilienceEnv.js` coverage on install); LD-06 `ukit-bridge.js evaluateCompletion` parity with `stop-coordinator.mjs` (C22-05 landed the crash-streak breaker in `completion-gate.sh` instead of the spec-named `stop-coordinator.mjs` — verify `evaluateCompletion` in the omp bridge ALSO carries the breaker, per the recorded grant).
- **Post-C22 regression surface (mirrors C22's post-C21 audit)**: C22 added NEW `await fsp.*` sites (handoff-resume :93/:109, reset-compact-pressure ~13, auto-prune-bash ~12, auto-allow-bash 10) and NEW §8 emissions (missing-script cluster on 4 hooks, deadline-expiry on 3 gated hooks, verification-guard catch-all, reset/auto-prune failure paths, runCli deadline degrade). Verify each new await sits inside an armed deadline; each new emission is on a path that can actually reach it (an emission AFTER `process.exit(0)` or inside a `.catch` that can't fire is dead code); each new deadline (compact-threshold `runCli` `UKIT_COMPACT_CLI_DEADLINE_MS` 4s) actually fires.
- **Crash-streak file I/O**: C22-05 added a byte-append streak file shared shell↔omp (`stopGateMaxCrashStreaks`, default 3). Audit: the append path is bounded (file size?), a wedged/corrupt streak file doesn't itself wedge the gate (fail-open or fail-closed posture documented), and the streak resets on a clean run in BOTH transports.
- **`output-compression.mjs:502` `await maybeSweepTeeCache(teeCacheDir).catch(() => {})`**: a sweep failure is swallowed — combined with C22-10's overflow fix, a persistent sweep error = permanent silent non-convergence. Verify announce posture (rate-limited degrade?) — same swallow-all class C22 fixed in reset-compact-pressure/auto-prune-bash.
- **`hook-chain-runner.mjs` post-C22-25**: child budget now 12000, ceiling 52000 — verify `chainExecTimeoutMs`/`ceiling` config consumers re-baselined everywhere (BUG-C22-25 fix-fallout — logged by C22 review TASK-069, commit `6d3e58f` — re-baselined test expectations to the new 12000/52000 defaults; any OTHER consumer of the old 4000/16000 literals still live?), and that a killed-child `failureKind:'timeout'` record emits something user-visible on the fail-closed `tool_call` chain.
- **New/uncharted surfaces** (never deeply audited): `.ukit/storage/cache/stop-coordinator/`, `.ukit/storage/cache/task-watchdog/`, `.ukit/storage/cache/hook-latency/`, `.ukit/storage/cache/hook-payloads/`, `.ukit/storage/cache/exec-ledger/`, `.ukit/storage/memory/` growth bounds; `task-watchdog.sh` (its own deadline/spawn posture); `context-window-guard.sh` abort-at-deadline-250ms path; `reinject-context.mjs` PreCompact path; `bin/ukit` entry + `doctor`/`uninstall`/`repairBrokenHooks` spawn budgets; `src/index/*` watch modes / long-running index processes; `hook-input.sh` background-reader kill-waiter on stdin-stall; omp `config.yml` `chainExecTimeoutMs` consumers; install-pipeline partial-apply recovery (interrupted `ukit install` leaving mixed template generations).
- **`.claude/ukit/.ukit/` nested dir** remains a verified CONVENTION — NOT a bug; audits must not re-flag the dir itself. Growth under it IS in scope.
- **Audit hygiene (carried)**: all source-tree greps MUST exclude `**/.ukit/backups/**` and `**/*.bak` — stale pre-fix copies still produce false hits; a finding whose only evidence is a `.bak` file is automatically `suspect`.

## 2. Goals

- G1: ≥10 confirmed NEW bugs, each with documented root cause (repro evidence OR code-level proof citing file:line + mechanism), consolidated in `docs/AI_HANDOFF/BUGS-2.6.5.md`. Rows with `Source: C22-regression` count ONLY when the mechanism is new or the fix was incomplete — a clean re-verification does not count.
- G2: Every confirmed bug fixed with a RED→GREEN regression test; no fix lands without its root-cause entry.
- G3: Announcement contract enforced: any hook path that blocks a tool call, blocks a Stop, or silently abandons work it was configured to do emits a user-visible reason (`systemMessage`, `permissionDecisionReason`, or `decision.reason`).
- G4: Zero regression: `yarn test`, `yarn test:liveness`, `yarn test:release-core`, `yarn test:artifact` all green at the gate; template↔mirror parity green; all 25 C22 fixes verified holding.
- G5: Release 2.6.5 published atomically in-cycle (bump + publish + registry parity). Publish is pre-approved — never ask.

## 3. Non-goals

- Re-auditing mechanisms C21/C22 already fixed and verified — EXCEPT (a) regression-checking that the fixes still hold (lane E's job), and (b) the named C22 suspects. New findings must be new mechanisms or new surfaces.
- PT-06/PT-09 benchmark fixtures (deferred — needs spending cap).
- Redesign of the C19 liveness architecture or the C21/C22 announcement layer — fix within the design.
- Weakening security invariants: sensitive-data gate stays fail-closed default-ON; no secret values in any output; allowlist stays user-owned.
- New user-facing commands; `ukit install` remains the whole surface.
- Provider-side gateway availability.
- Performance re-tuning unrelated to hang/idle/silent-block/unbounded-growth.

## 4. User journeys

- J1 (primary): user submits a prompt / tool call → a UKit hook or helper wedges → session sits idle with no message. After this cycle: the wedge either cannot happen (bounded path) or the user sees exactly which component stalled and why.
- J2: a hook must legitimately block (dangerous command, protected file, hard cap, fail-closed stop) → user ALWAYS sees the reason in-session; never a silent swallow.
- J3: `ukit install`/`ukit update`/`ukit uninstall` on a slow network, dead npm, or non-TTY → terminates with a message inside a bounded time; never spins forever.
- J4: stale handoff state (old RUN.md, dead lock, wedged cache) → system recovers or announces; never blocks all future sessions.
- J5 (new this cycle): a gate or gate-adjacent module is itself broken (undefined thresholds, missing runtime, crash-loop) → the user can still apply the fix — a documented, announced escape valve exists; the system never locks the user out of fixing the thing that locks them out.
- J6: maintainer reads `BUGS-2.6.5.md` → each bug traces evidence → root cause → fix → regression test → commit; carried-over items show C21/C22 lineage.

## 5. Functional requirements

- FR-001 (audit coverage): every file family in §6 audited for hang/idle/silent-block classes: unbounded waits, missing timeouts on spawn/exec, sync I/O on hot paths (incl. sync module-bottom side effects reached via `await import` inside a deadline window), lock waits, retry/while loops without exit, unbounded growth (files AND count), stdin reads, dead-letter paths, silent exit-0 on configured work, post-C22-fix regression surface, AND the two new classes: **async-export/sync-caller mismatches** (Promise consumed as value → undefined/NaN downstream → wrong-branch decisions incl. bricking) and **gate-blocks-own-fix lockout** (blocking gate × own-source-file × missing/non-announcing escape valve).
- FR-002 (root-cause gate): a bug enters `BUGS-2.6.5.md` as `confirmed` only with (a) repro output, or (b) code-level proof: file:line + mechanism + why it produces hang/idle/silence. Suspects without proof are recorded `suspect — not fixable` and MUST NOT be fixed.
- FR-003 (announcement contract): for every hook exit path that (i) blocks a tool/Stop decision, or (ii) abandons configured work due to error/timeout/degrade, the emitted stdout JSON MUST carry a user-visible reason. Early exits for irrelevant `hook_event_name`/tool matchers and pure no-op advisory passes MAY stay silent. Fixes add the missing emission; tests assert the JSON shape. §8 shapes only — no invented keys.
- FR-004 (block-loop termination): any mechanism that can block repeatedly (Stop gate, RUN.md cursor, watchdog hard-block, continuation cap, streak counters, crash-streak files) MUST reach a loud terminal state within its configured cap — release-with-notice or block-with-instructions — never an unbounded loop, silent or loud-without-exit.
- FR-005 (bounded spawns): every `spawnSync`/`execSync`/`execFileSync`/`spawn`/`exec` in shipped code carries an explicit `timeout`/`killSignal` (or a documented outer deadline that provably kills the tree). Fixes set timeouts consistent with the caller's budget.
- FR-006 (bounded growth): `.ukit/storage/**` (tee, backups date-dirs, exec-ledger, hook-latency, hook-payloads, task-watchdog, stop-coordinator, vision, memory/sessions, history JSONs) and `.claude/ukit/.ukit/backups/` have an enforced bound — prune/rotate at write time or on a bounded sweep; the bound, its owner, and its convergence property are documented. A bound that only converges probabilistically MUST state expected drain time and degrade gracefully; a bound depending on writes happening MUST say so.
- FR-007 (fix precision): each fix changes only the documented mechanism; surrounding contracts (decision JSON shapes, exit codes, manifest items, settings schema, env-var names, exported signatures used by other callers) are preserved unless the bug IS the contract, in which case the deviation is recorded in the register. An exported-signature change MUST enumerate and update every caller — a missed caller is a fix-one-break-another violation. For async/sync boundary rows the caller census IS the fix.
- FR-008 (mirror parity): template ↔ installed dev-mirror byte-parity (`templates/.claude/**` ↔ `.claude/**`, `templates/.omp/**` ↔ `.omp/**`) is preserved by every fix; parity tests stay green.
- FR-009 (register): `BUGS-2.6.5.md` is the single ledger; schema per §7. Status transitions: `suspect → confirmed → fixed → verified`. `confirmed → deferred` only with written reason; deferred bugs do not count toward the ≥10 quota.
- FR-010 (release): `package.json` + `.ukit/storage/config.json` bumped to `2.6.5`; CHANGELOG entry lists every fixed BUG-ID; `release:verify` + publish + `--post-publish` parity per repo release policy.
- FR-011 (residual integrity): every C22 `verified` row is re-checked on the 2.6.4 tree by lane E — a row that regressed or was incomplete becomes a `C22-regression` finding with new evidence; a clean row is recorded `holds` (not re-counted). The re-check includes: each fixed mechanism still absent/present per spec, each new regression test still in the suite and passing, each new env/config key still consumed.

## 6. Fullstack scope

Lane map below is the WRITE-ownership map for fix lanes. Wave-1 audits are read-only-shared-read: audit read surfaces may overlap freely; only writes must be disjoint within a wave. Throwaway audit repro/scratch scripts live under `/tmp` ONLY — never in the repo (not `tests/fixtures/`, not anywhere else) — so each wave-1 lane writes exactly one file (its `audit/lane-*.md`) and `git status` shows only that file.

### Hook boundary (lane A)
`.claude/hooks/*.sh` + `templates/.claude/hooks/*.sh` (22 scripts), `.claude/ukit/runtime/hook-input.sh|mjs` staging + `templates/.claude/ukit/runtime/hook-input.*`, `.claude/settings.json` + `templates/.claude/settings.json` registration/timeout table (read by lane A, WRITTEN only by lane D), `tests/hooks/**`.

### Installed runtime + adapters (lane B)
`.claude/ukit/runtime/*.mjs` (except `hook-input.*` — lane A), `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/**` (except `runtime/hook-input.*`), `templates/.omp/**` EXCEPT `config.yml` (lane D), `.omp/**` EXCEPT `config.yml`, `.ukit/storage/**` EXCEPT `config.json` (lane D owns defaults drift) — behavior: tee, backups date-dirs, ledger, locks, payload store, vision, memory/sessions, `.claude/ukit/*.json` top-level state (incl. `*.lock`), `tests/liveness/**` except `classifyHang.test.js`.

### CLI / source core (lane C)
`bin/ukit`, `src/cli/**`, `src/core/**` (install pipeline incl. `.claude/ukit/.ukit/backups/` write path + its pruner, update, uninstall, gatewayProbe, runtimePaths, migrateLegacy, repairBrokenHooks, detectProjectContext/Providers), `src/index/**`, `src/diagnostics/classifyHang.js`, `src/bug/**`, `scripts/**`, `tests/cli/**`, `tests/core/**`, `tests/index/**`, `tests/context/**`, `tests/scripts/**`, `tests/stack/**`, `tests/render/**`, `tests/liveness/classifyHang.test.js`.

### Wiring / state / handoff machinery (lane D)
`.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml` + `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/RUN.md` state semantics (cursor consumers), `.ukit/storage/config.json` defaults drift, `tests/manifest/**`, `tests/consistency/**`, `tests/handoff/**`. Any OTHER `docs/AI_HANDOFF/**` file a confirmed row needs resolves via TASK-076 majority-ownership arbitration — there is no blanket lane-D grant over the whole directory.

### Residual lane (lane E — AUDIT ONLY, never a fix lane)
Re-verification of all 25 BUG-C22 rows on the 2.6.4 tree + re-trial of the 6 C22 suspects + the async/sync caller census + gate-lockout enumeration. Reads across ALL lanes' surfaces (shared-read); writes ONLY `docs/AI_HANDOFF/audit/lane-e-residual.md`. Confirmed NEW defects are reassigned to lanes A–D by file ownership at consolidation — lane E has no wave-3 fix task.

### Lane-assignment rules (enforced at TASK-076 consolidation)
- `tests/liveness/classifyHang.test.js` is lane C's; all other `tests/liveness/**` is lane B's.
- `tests/handoff/**` is lane D's even when the bug's code lives in lane A — lane A documents the needed assertion in its register row instead of editing there.
- `docs/AI_HANDOFF/RUN.md` semantics fixes are lane D's regardless of which hook reads it.
- `templates/.omp/config.yml` + `.omp/config.yml` + `.ukit/storage/config.json` are lane D's.
- A confirmed bug whose `Surface:` sits outside its reporting lane's set is reassigned to the owning lane before wave 3 (lane-E findings always reassign — E owns no fix files).
- **Cross-lane-spanning fix**: a confirmed bug whose fix needs files in two lanes' sets is assigned WHOLLY to the lane owning the majority of the fix's files; that lane gains explicit cycle-scoped ownership of the foreign file(s), recorded in the register row's `Cross-lane files:` field. Never two lanes editing one file.
- **Two-rows-one-file arbitration**: when one file serves two confirmed rows, the file is granted WHOLLY to ONE lane; that lane implements BOTH rows' edits in that file, recorded in both rows.
- **Register shared-write protocol**: `docs/AI_HANDOFF/BUGS-2.6.5.md` is the single sanctioned shared write in wave 3 — row-scoped + append-only: a fix lane may update ONLY the `Status:`/`Fix commit:`/`Regression test:` fields of rows assigned to it, never another lane's rows, never the header. If two lanes must update the same row, orchestrator serializes.
- `tests/{benchmarks,fixtures,integration,helpers.js}` and any other unlisted test path resolve via majority-ownership of the bug's source surface at TASK-076 consolidation.

### Database / schema / migrations
N/A — no database; state is JSON files under `.ukit/storage/` and `.claude/ukit/`.

### API contract
N/A — no endpoints. Hook stdout decision shapes covered in §8; exported `.mjs` signatures covered by FR-007 caller-enumeration rule.

### Frontend UI and state
N/A — no frontend.

### Integration
Hook↔harness contract (settings registration, stdout JSON, exit codes); CLI↔npm/git subprocess contract; runtime↔`.ukit/storage` file contract; template↔mirror parity contract; module-import contract (`await import` module-bottom side effects; **Promise-vs-value contract across every async-export boundary** — the C23 top-priority class).

### Security and permissions
Sensitive-data gate stays fail-closed; announcements must never echo secrets or protected-file contents; allowlist file stays user-owned (read-only); `.claude/ukit/.ukit/backups/` may contain copies of user files — prune/deletion fixes must never exfiltrate contents.

### Performance
Hook-internal deadlines ≤ registered host timeouts; CLI subprocess timeouts bounded per operation; bounded cache sweeps amortized; async conversions must not add serial fs round-trips to hot paths beyond the reads they replace (the `buildCompactThresholds` double-read seed is exactly this class).

### Observability / logging
Announcement contract (FR-003); hook telemetry stays redacted; register records evidence verbatim; prune/sweep actions that delete user-adjacent files emit a bounded log line (never silent mass deletion); sweep failures must not be swallowed into permanent silent non-convergence.

### Deployment and rollback
Single release 2.6.5; every fix is independently revertible (one bug ↔ one commit slice); rollback = `ukit install` after revert.

## 7. Data model

`docs/AI_HANDOFF/BUGS-2.6.5.md` register — one entry per bug:

```
### BUG-C23-NN · <short title>
- Status: suspect | confirmed | fixed | verified | deferred
- Severity: critical | high | medium | low
- Lane: A | B | C | D        (fix owner per §6 file-ownership map; lane E never owns)
- Source: new | C22-suspect <id> | C22-regression <id>   (lineage)
- Cross-lane files: <paths>   (required when the fix spans lane sets — §6 rules)
- Surface: <file:line>
- Symptom: hang | idle-loop | silent-block | silent-skip | unbounded-growth | lockout
- Root cause: <mechanism — the WHY, not the WHAT>
- Evidence: <repro output OR code-level proof with file:line>
- Fix spec: <exact change; contract preserved or deviation recorded>
- Regression test: <test file + test name>
- Fix commit: <sha>
```

Invariants: no `confirmed` without Root cause + Evidence; no `fixed` without Regression test + commit; ≥10 `verified` NEW-mechanism bugs before release task runs; any fix spanning two lanes' file sets carries `Cross-lane files:`; C22-suspect and C22-regression rows keep their lineage IDs in `Source:`. Lane E additionally records per-C22-row verdicts (`holds` / `regressed` / `incomplete`) in its lane file — `holds` rows are evidence, not register entries.

## 8. API contract

Hook stdout decision shapes (normative — fixes must emit these, not invent new keys):

| Event | Shape | When |
|---|---|---|
| PreToolUse allow/block | `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"allow"|"ask"|"deny","permissionDecisionReason":"<user-visible>"}}` | decision-emitting hooks |
| Stop block | `{"decision":"block","reason":"<user-visible>"}` | stop coordinator / completion gate |
| Advisory | `{"systemMessage":"<user-visible>"}` | non-blocking notices incl. degrade notices |
| Silent | no output, exit 0 | ONLY: irrelevant event/matcher, pure no-op pass |

Subprocess contract: every spawned helper has an explicit timeout AND a tree-kill on expiry (C19 `hook-process.mjs` posture); CLI spawns document their per-call budget.

## 9. UI behavior

N/A as screens. Notification state machine per blocking path: `deciding → (allow: silent | ask/deny: reason shown) | (degrade: systemMessage shown) | (stop-block: reason + next action shown)`. "Shown" = emitted on stdout JSON per §8; stderr-only output does NOT satisfy the contract (hosts may not surface it).

## 10. Edge cases

- Stalled `.ukit` mount mid-read inside a deadline window → deadline must still fire; sync fs anywhere in the call chain defeats it.
- `await fsp.*` converted reads placed BEFORE the timer arms, or a missing `process.exit` after the deadline handler, recreates the hang — C22 added ~35 new conversion sites to re-check.
- **Promise-as-value**: an un-awaited call of an async export yields a Promise; member access gives `undefined`; `undefined < N` is false → wrong branch silently (the observed C22 gate-bricking shape). Same for `NaN` comparisons. A `.catch(() => fallback)` that swallows a REAL error into a fallback object can equally produce wrong-branch silence.
- **Lockout**: a hard-capped session cannot edit the gate file that would fix the cap; a crash-looping stop gate blocks the checkpoint Stop; escape valves (env kill-switch, `ukit install` repair, reset hook) must exist AND announce.
- Slow producer streams stdin past `UKIT_HOOK_STAGE_MS` → truncated payload; degrade path must announce.
- External-volume `readdir` on large dirs on hot paths → bounded listing, amortized pruning.
- Dead npm/git → spawn timeout + tree kill + message.
- Stale RUN.md / dead lock / corrupt state JSON / stale `.bak` mirrors → loud recovery, not permanent block or audit false-positive.
- Probabilistic sweep + large backlog → expected drain stated; idle sessions (no writes) never drain — bound must not depend on writes happening.
- Duplicate hook registration → no double decision/side-effect per event.
- Template↔mirror edit of only one side → parity test fails RED (guard, not bug).
- Bug fixed in source but shipped template still old → release task verifies packed artifact carries the fix.
- Crash-streak/ledger append files unbounded or corrupt → the breaker itself must not become the wedge.
- Interrupted `ukit install` → mixed template generations (some files 2.6.4-shape, some 2.6.5) → reinstall must converge; a half-applied generation must not wedge hooks.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| Async/sync boundary | every converted export's callers all `await`; un-awaited repro → wrong-branch proven then fixed; rejected-promise→undefined paths handled | `tests/liveness/*`, `tests/hooks/*` per bug |
| Gate lockout | each blocking gate × own-source edit has a working announced escape valve | `tests/hooks/*`, `tests/handoff/*` |
| Hook announcements | blocking/degrade paths emit §8 shapes; C22 emission sites verified reachable | `tests/hooks/*` |
| Post-fix async audit | each C22-added `await fsp.*` sits inside an armed deadline; each new deadline fires | `tests/hooks/*` static/dynamic |
| Storage growth | tee sweep converges to `TEE_MAX_FILES` (drain time stated); backups date-dirs pruned cross-day; `.claude/ukit/.ukit/backups/` bound engages on install; new dirs (stop-coordinator, task-watchdog, hook-latency, hook-payloads, exec-ledger) bounded | `tests/liveness/*`, `tests/core/*` |
| Stop machinery | stale cursor/dead lock/coordinator-crash streak → loud terminal state; streak file bounded + reset verified both transports | `tests/handoff/*`, `tests/liveness/*` |
| CLI/scripts spawns | wedged fake npm/git/helper → timeout + message | `tests/cli/*`, `tests/core/*`, `tests/scripts/*` |
| Residual integrity | all 25 C22 regression tests still pass; each C22 fix verified in shipped file | existing suite + lane-E evidence |
| Regression net | every fixed bug's repro test is permanent; full suite green | all of the above + `yarn test` |

## 12. Acceptance criteria

- [ ] `BUGS-2.6.5.md` lists ≥10 `verified` NEW-mechanism bugs; each has root cause + evidence + fix + regression test + commit.
- [ ] Zero `confirmed` bugs left unfixed without a `deferred` reason on record.
- [ ] Announcement contract: an automated sweep asserts every blocking/degrade exit path in shipped hooks emits a §8 reason.
- [ ] Async/sync caller census complete: zero un-awaited callers of converted exports remain (or every exception is a confirmed-and-fixed row).
- [ ] All 25 C22 rows recorded `holds`/`regressed`/`incomplete` in `audit/lane-e-residual.md`; regressions carried into the register.
- [ ] `yarn test`, `yarn test:liveness`, `yarn test:release-core`, `yarn test:artifact` green at the regression gate.
- [ ] Template↔mirror parity suites green; packed artifact contains every fixed file.
- [ ] `package.json` + runtime config = `2.6.5`; CHANGELOG enumerates fixed BUG-IDs; publish + registry parity done (`npm view` == 2.6.5).

## 13. Migration / upgrade steps

Existing installs self-repair on `ukit install` (templates overwrite managed files). No data migration; new pruners tolerate pre-existing large dirs (first sweep bounded and amortized). Any signature change updates every shipped caller in the same fix — no half-migrated release. If a fix changes settings.json registration, manifest/settings coverage tests and reinstall path carry it — no manual user step.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| How are the ≥10 bugs split? | However they fall by lane; a lane with 0 confirmed rows → its fix task is `cancelled_superseded` (Discussion note); a lane with ≥1 keeps its own fix task | Can't know bug distribution pre-audit |
| What if audits find <10 real NEW bugs? | TASK-076 executor runs the second audit round INLINE on deprioritized surfaces (benchmarks helpers, adapter-presets, docs/tooling scripts, `templates/.codex/**` if present — NOT `src/stack/**`, already lane C wave-1) before gating; outcome + count recorded in register header; if still <10, wave 3 opens short and the shortfall is stated honestly — never fabricate | "No fix without root cause" is absolute; ≥10 is the user's ask |
| Do re-verified C22 fixes count toward ≥10? | No — only NEW mechanisms (incl. C22-regression rows where the fix was incomplete/regressed) | A clean re-verification is not a bug |
| A C22 fix found regressed/incomplete | Recorded `C22-regression <id>` row with new evidence; counts toward ≥10 only if the mechanism is effectively new (fix never worked) — a partially-regressed fix counts as NEW since it needs a new root cause + new fix | Honest counting; the user asked for ≥10 fixable defects |
| C22 suspects re-tried and still unproven | Stay `suspect`, recorded with the new attempt's evidence | Proof bar doesn't lower |
| Silent `exit 0` that is intentional | Documented in the hook's header AND left silent only if it matches §8 "Silent" row | Contract defines the boundary |
| Fix tasks' exact file list | Executors bind to the register's `Surface:` + §6 lane map; Target Files lists families, not final paths | Bugs aren't enumerable at plan time |
| `.claude/ukit/.ukit/backups/` stale-grep noise | Audit greps MUST exclude `**/.ukit/backups/**` and `**/*.bak` | Carried from C22 — still live (239 files) |
| Double capacity read fix | Pass the already-read record into `resolveCompactCapacity` (or memoize within `buildCompactThresholds`) preserving `negotiated=null` semantics | Kills the second stall window without contract change |
| Version target | 2.6.5 (next patch after shipped 2.6.4) | "patch mới" = next patch |

## 15. Review checklist

- [ ] Every FR testable (command, JSON assertion, or register check).
- [ ] All five lanes have explicit audit scope + file-ownership map (§6) — no same-wave WRITE shared; wave-1 audit reads are declared shared-read.
- [ ] No vague instruction: "audit" is bounded by the seed list + defect-class list (FR-001); "fix" is bound by register entries.
- [ ] Dependencies: audits → consolidate → fixes → regression → release; no cycle.
- [ ] C21/C22 work respected: re-verification allowed (lane E), re-doing forbidden without new evidence; 6 C22 suspects re-tried under the same proof bar.
- [ ] Async/sync caller-enumeration requirement (FR-007) stated before any signature change.
- [ ] PT-06/PT-09 excluded; security invariants restated; single-command install preserved.
