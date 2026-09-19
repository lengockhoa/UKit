# BUGS-2.6.5 — Cycle C23 confirmed-defect register

- Consolidated: TASK-076 · Base: 2.6.4 · Inputs: `audit/lane-{a,b,c,d,e}.md`
- **Gate: PASS — 15 confirmed NEW-mechanism rows (≥10 required).** Second-round inline audit NOT needed. All 25 C22 rows verified `holds` by lane E (25/25 — not re-listed; zero `regressed`/`incomplete`).

## Edit protocol (wave-3 shared-write rule — SPEC §6)

This register is the single sanctioned shared write in wave 3. **Row-scoped + append-only:** a fix lane may update ONLY the `Status:` / `Fix commit:` / `Regression test:` fields of rows assigned to its `Lane:`. Never edit another lane's rows, never edit this header, never renumber rows. If two lanes must touch one row, the orchestrator serializes. Status flow: `confirmed → fixed → verified` (or `deferred` with written reason).

## Wave-3 lane write sets (verified pairwise disjoint)

- **Lane A (TASK-077)** — `.claude/hooks/`: `context-hardcap-gate.sh` (C23-05), `completion-gate.sh` (C23-06), `skill-router.sh` (C23-07, C23-15 — two rows one file, same lane, no grant needed), `vision-router.sh`, `task-watchdog.sh` (C23-07), `auto-allow-bash.sh`, `auto-prune-bash.sh` (C23-12) + `templates/` twins + `tests/hooks/**`.
- **Lane B (TASK-078)** — `output-compression.mjs` (C23-01, -04, -10, -13), `reinject-context.mjs` (C23-01, -04, -13), `post-edit-verify.mjs` (C23-01, -03, -04), `stale-spec-check.mjs` (C23-03, -04), `compact-threshold.mjs` (C23-02, -09), `stop-coordinator.mjs` (C23-08), `execution-ledger.mjs`, `hook-telemetry.mjs` (C23-10) + `templates/` twins + `tests/liveness/**` (except `classifyHang.test.js`).
  - **Cross-lane grant → lane B:** `.claude/hooks/handoff-resume.sh` (+ template twin) for C23-04 only — recorded on the row.
- **Lane C (TASK-079)** — `src/core/memory/store.js` (C23-11), `bin/ukit` + `src/cli/index.js` (C23-14) + `tests/core|cli/**`.
- **Lane D (TASK-080)** — **0 rows → recommend `cancelled_superseded`** (lane-D audit: 0 confirmed, 9 cleared, 2 informational).
- Lane E — audit-only, E1 reassigned to lane A (C23-15).

Collision resolution notes: `stop-coordinator.mjs` serves C23-06 (lane-A surface) and C23-08 (lane B) — granted WHOLLY to lane B; C23-06's fix is scoped shell-side only (bounding the spawn makes the coordinator-internal park unreachable), so no grant needed. `skill-router.sh` serves C23-07 + C23-15 — both lane A. `post-edit-verify.mjs`/`output-compression.mjs`/`reinject-context.mjs` serve multiple rows — all lane B.

## Confirmed rows

### BUG-C23-01 · stderr-only crash + shell `exit $?` passthrough → silent non-zero hook failure
- Status: verified
- Fix commit: 616eb74
- Regression test: tests/liveness/c23LaneBFixes.test.js › BUG-C23-01 (3 crash-path assertions)
- Severity: medium
- Lane: B
- Source: C22-suspect LA-08 (promoted; merged lane-A A01 + lane-B B4 crash component — same mechanism)
- Surface: `.claude/ukit/runtime/output-compression.mjs:1489-1492` (`main().catch` → stderr + `exitCode=1`); `.claude/ukit/runtime/reinject-context.mjs:1050-1053`; `.claude/ukit/index/post-edit-verify.mjs:228-231`; consumers `.claude/hooks/compress-output.sh:69-70`, `reinject-context.sh:13-14`, `post-edit-verify.sh` tail propagate via `exit $?` / last-statement exit code.
- Symptom: silent-skip
- Root cause: the three modules crash with stderr-only output and a non-zero exit — no §8 stdout JSON. The shell wrappers propagate the code verbatim, so a module crash abandons configured work (compression, context reinjection, safe-patch verify) with no user-visible reason. SPEC §8(ii)/§9: stderr does not satisfy the announce contract.
- Evidence: file:line citations (both lanes concur); repro shape `echo '{}' | UKIT_HOOK_DEADLINE_MS=3000 node reinject-context.mjs` against broken `.ukit` → exit 1, stderr line, empty stdout.
- Fix spec: emit a §8 `systemMessage` on stdout in each module's `main().catch` before the non-zero exit (redacted, matching `stop-coordinator.mjs` emission posture). Shell wrappers keep `exit $?` — propagation is correct once the module announces; no lane-A file changes required.
- Regression test: `tests/liveness/` — invoke each module with a forced internal failure; assert stdout carries `systemMessage` JSON and RC≠0.

### BUG-C23-02 · compact-threshold runCli deadline emission lost — `stdout.write` + `process.exit(0)` same tick
- Status: verified
- Fix commit: 938dc04
- Regression test: tests/liveness/c23LaneBFixes.test.js › BUG-C23-02
- Severity: medium
- Lane: B
- Source: new (post-C22 regression surface — emission added by C22-15)
- Surface: `.claude/ukit/runtime/compact-threshold.mjs:1314-1325` (runCli deadline handler)
- Symptom: silent-skip (intermittent)
- Root cause: `process.stdout.write(<text>)` immediately followed by `process.exit(0)` in the same tick — on a pipe (hook invocation always is) `process.exit` discards the unflushed async write. Shipped proof of mechanism: `stop-coordinator.mjs:120-134` documents this exact hazard and uses `fsSync.writeSync(1, …)`; compact-threshold did not adopt it. Secondary: emitted text is a bare `[ukit-skill-router]` line, not §8 JSON.
- Evidence: compact-threshold.mjs:1316-1324 vs stop-coordinator.mjs:127-134; lane-E re-verified same-tick write+exit. Caller `.claude/hooks/skill-router.sh:3104` runs the CLI under `|| true` + `2>/dev/null` — a lost write is invisible in-session.
- Fix spec: route the deadline emission through `fsSync.writeSync(1, …)` (or await drain) and shape it as §8 `systemMessage` JSON. Contract preserved: same deadline, same exit 0.
- Regression test: `tests/liveness/` — pipe stdout, force deadline expiry, assert the JSON line is delivered before exit.

### BUG-C23-03 · safe-patch blocking gates write exit-2 reason to stderr only
- Status: verified
- Fix commit: ef001fc
- Regression test: tests/liveness/c23LaneBFixes.test.js › BUG-C23-03 (stale-spec + post-edit-verify exit-2)
- Severity: medium
- Lane: B
- Source: new
- Surface: `.claude/ukit/index/stale-spec-check.mjs:187,189-201` and `.claude/ukit/index/post-edit-verify.mjs:211-223` — block path writes `[ukit-safe-patch] <message>` to stderr then `process.exit(2)`; stdout carries only a terse text line, not a §8 decision shape.
- Symptom: silent-block (user-invisible reason)
- Root cause: §8 requires the blocking path to emit `hookSpecificOutput.permissionDecisionReason` or `decision.reason`/`systemMessage` on stdout; both modules emit the reason on stderr only. Precedent in-repo: `context-hardcap-gate.sh:395-401`, `handoff-model-guard.sh:121-127` pair every exit-2 with a stdout `systemMessage`.
- Evidence: file:line citations; handoff-model-guard.sh:121-127 comment ("stderr reaches the model, not reliably the user").
- Fix spec: add the paired stdout emission (§8 shape) on both modules' exit-2 paths; keep stderr line for the model. No signature changes.
- Regression test: `tests/hooks/` or `tests/liveness/` — trigger a stale-spec/verify-refuse block; assert stdout JSON carries the user-visible reason.

### BUG-C23-04 · silent `exit 0` deadline-expiry in four called .mjs modules + handoff-resume — configured work abandoned with no degrade notice
- Status: verified
- Fix commit: 616eb74, ef001fc, c28ee8d
- Regression test: tests/liveness/c23LaneBFixes.test.js › BUG-C23-04 (5 files incl. handoff-resume.sh)
- Severity: medium
- Lane: B
- Source: new (merged lane-A A04 + lane-B B4 deadline component — same mechanism, overlapping files)
- Cross-lane files: `.claude/hooks/handoff-resume.sh` + `templates/.claude/hooks/handoff-resume.sh` (granted to lane B for this row's edit only — majority of fix files are lane-B `.mjs`)
- Surface: `output-compression.mjs:23-24`, `reinject-context.mjs:26-27`, `post-edit-verify.mjs:11-12`, `stale-spec-check.mjs:20-21` — all share `setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()` with no emission; `handoff-resume.sh:90` same shape (advisory resume hint dropped silently).
- Symptom: silent-skip
- Root cause: deadline expiry is a degrade — configured work is abandoned; §8(ii) requires `systemMessage`. Siblings converted in C22 emit `emitDegrade` first (`reset-compact-pressure.sh:43-46`, `auto-prune-bash.sh:32-35`, `verification-guard.sh:71-76`, `context-hardcap-gate.sh:93-100`); these five were converted with the bare-exit variant.
- Evidence: file:line citations; contrast verification-guard.sh:69-76 emission on the identical posture.
- Fix spec: emit a bounded §8 `systemMessage` degrade on deadline expiry in each of the five files before `process.exit(0)` (stdout JSON; in .mjs via `writeSync(1,…)` per C23-02 mechanism). Preserve deadline values and exit codes.
- Regression test: `tests/liveness/` + one `tests/hooks/` assertion for handoff-resume (lane A documents the assertion; per §6 `tests/hooks/**` is lane A's — handoff-resume test may live in `tests/liveness/` to keep write sets disjoint, decided at fix time and recorded here: **assign to lane B under `tests/liveness/`**).

### BUG-C23-05 · context-hardcap-gate internal-error catch fails OPEN with stderr-only notice — fail-closed gate self-disables silently
- Status: verified
- Fix commit: 4c4c84a
- Severity: medium
- Lane: A
- Source: new
- Surface: `.claude/hooks/context-hardcap-gate.sh:402-407` — `})().catch((err) => { process.stderr.write('…failing open…'); process.exit(0); })`
- Symptom: silent-skip (gate silently off)
- Root cause: gate is documented fail-closed; its catch-all fails open (reasonable liveness) but announces only on stderr. Every other degrade path in the same file emits stdout `systemMessage` (:93-100, :192-196); the catch path was missed → persistent internal error = permanently disabled cap gate, no in-session signal.
- Evidence: file:line; the file's own comment (:368-371) documents why stdout is required.
- Fix spec: add stdout `systemMessage` degrade in the catch before `exit 0` (same shape as :93-100). Fail-open posture preserved.
- Regression test: `tests/hooks/c23LaneAFixes.test.js` — BUG-C23-05: injecting an internal error (throwing compact-threshold runtime) → exit 0 + stdout `systemMessage`.

### BUG-C23-06 · completion-gate shell spawn of stop-coordinator unbounded — internal deadline defeasible by sync-fs park
- Status: verified
- Fix commit: 120e369
- Severity: medium
- Lane: A
- Source: C22-suspect LA-05 (promoted)
- Surface: `.claude/hooks/completion-gate.sh:81` — `OUTPUT=$(printf '%s' "$INPUT" | … node "$SCRIPT" --evaluate-stop)`; no `timeout(1)`, no watchdog — shell waits on node until exit or host SIGKILL at the registered 8s (settings.json:217).
- Symptom: silent-block (bounded only by host kill → silent release of a fail-closed Stop gate)
- Root cause: the coordinator's self-deadline (`stop-coordinator.mjs:159-160`, unref'd) cannot fire while the event loop is parked in synchronous fs on a stalled mount — `fsSync.realpathSync` still runs in `isDirectRun()` (stop-coordinator.mjs:684-690) at module evaluation on every direct invocation. The C22 suspect's mechanism is still live.
- Evidence: completion-gate.sh:81 verbatim; stop-coordinator.mjs:684-690; lane-E amendment (§6 of lane-e file): a SIGKILLed spawn still appends to the crash-streak at :92-96, so loud release arrives after ≤MAX_STREAK host-kills (~24s silence) — severity stays medium.
- Fix spec (shell-side only — `stop-coordinator.mjs` is wholly lane-B's this wave): bound the spawn in `completion-gate.sh` with the same watchdog pattern used elsewhere in the file/hook family (background killer + `wait`, or `timeout`-equivalent inside node) ≤ coordinator deadline + margin, emitting the existing crash-streak path on forced kill. No lane-B file change.
- Regression test: `tests/hooks/c23LaneAFixes.test.js` — BUG-C23-06: never-exiting coordinator → bounded release (<8s) + crash-streak file + `decision:block` announce.

### BUG-C23-07 · silent error/degrade exits in advisory hooks — skill-router, vision-router, task-watchdog crash paths
- Status: verified
- Fix commit: 5da4afc (+ 81bfa74 — skill-router catch ships in the C23-15 commit, same file)
- Severity: low
- Lane: A
- Source: new
- Surface: `.claude/hooks/skill-router.sh:3090-3094` (catch → stderr-only exit 0); `.claude/hooks/vision-router.sh:458-461` (catch → stderr-only) + `:303-308` (extractor-call failure stderr-only); `.claude/hooks/task-watchdog.sh:231-236` (catch → fully silent exit 0), `:159-162` (spawn `error` → silent exit 0), `:163-168` (killed-child empty-output close → silent exit 0).
- Symptom: silent-skip
- Root cause: same §8(ii) class as C23-04 — error paths abandoning configured advisory work must emit `systemMessage`; these hooks were built fail-open with no degrade emission.
- Evidence: file:line citations (lane-A exit-path sweep §3).
- Fix spec: add stdout `systemMessage` degrade on each enumerated error path; keep exit 0 fail-open posture; keep legal-silent event/matcher early-exits silent.
- Regression test: `tests/hooks/c23LaneAFixes.test.js` — BUG-C23-07: per-hook forced error path (vision extractor failure / skill-router crash / watchdog runtime crash / killed delegate) → stdout `systemMessage` + exit 0.

### BUG-C23-08 · handoff stall-breaker streak erased every Stop — wedged RUN.md blocks forever (cycle lockout headline)
- Status: verified
- Fix commit: d3ad7d5
- Regression test: tests/liveness/c23LaneBFixes.test.js › BUG-C23-08
- Severity: high
- Lane: B
- Source: new (lane-B LB-01; lane-E re-verified with live state + repro)
- Surface: `.claude/ukit/runtime/stop-coordinator.mjs:565` (+ `templates/` twin)
- Symptom: silent-block / lockout — unbounded block loop
- Root cause: `alreadyCoordinatedThisStop` writes `JSON.stringify({ lastStop: … })` — replaces the whole `state.json`, dropping the `handoff` slot written by `bumpHandoffStallCount` (:468). Dedupe runs before cursor eval each invocation (:593 → :620) → count always reads `prev={}` → stays 1 → `streak > maxStalledBlocks` (:513) unreachable → the FR-004 liveness breaker can never fire. Combined with a wedged RUN.md this is the compound lockout identified in lane-E's gate matrix.
- Evidence: repro `/tmp/repro-stall.mjs` — 15 invocations, `handoff.count`=1 every pass; live `.ukit/storage/cache/stop-coordinator/state.json` contains only `lastStop`.
- Fix spec: spread current state in the dedupe write — `JSON.stringify({ ...current, lastStop: { key: sessionKey, ts: now } })` — matching `bumpHandoffStallCount`'s own spread at :468.
- Regression test: `tests/liveness/` — N coordinator invocations against a stuck cursor; assert count increments and releases at cap with a loud release.

### BUG-C23-09 · `buildCompactThresholds` double capacity read on hardcap hot path
- Status: verified
- Fix commit: 938dc04
- Regression test: tests/liveness/c23LaneBFixes.test.js › BUG-C23-09 (one-shot FIFO, single read)
- Severity: medium
- Lane: B
- Source: new (SPEC §1 seed; merged lane-B B2 + lane-C C1 — same mechanism/same file)
- Surface: `.claude/ukit/runtime/compact-threshold.mjs:492-493` → `:478` → `:462` (+ `templates/` twin at :491-492)
- Symptom: hang exposure — second serial stalled-mount window per gate pass
- Root cause: `resolveCompactCapacity` re-reads the capacity record `buildCompactThresholds` already fetched — two serial `fs.readFile`s on `.ukit` per gate pass (and per `isHardCapExceeded` at :518). Src mirror `src/core/compact/threshold.js:451-457` reads once — does NOT share the defect.
- Evidence: file:line reads by two independent lanes.
- Fix spec (§14 chosen default): pass the already-read record into `resolveCompactCapacity` (new optional param) or memoize within `buildCompactThresholds`, preserving `negotiated=null` semantics; callers unchanged (FR-007 census already done — zero un-awaited callers).
- Regression test: `tests/liveness/` — spy on `readContextCapacityRecord`; assert single call per `buildCompactThresholds`, incl. `negotiated=null` path.

### BUG-C23-10 · sweep failures swallowed silently — tee/exec-ledger/hook-latency non-convergence invisible
- Status: verified
- Fix commit: c28ee8d
- Regression test: tests/liveness/c23LaneBFixes.test.js › BUG-C23-10 (rate-limited degrade ×3 modules)
- Severity: medium
- Lane: B
- Source: new (SPEC §1 seed + two same-class siblings)
- Surface: `output-compression.mjs:502` `.catch(() => {})`; `execution-ledger.mjs:1189` `catch { /* advisory */ }`; `hook-telemetry.mjs:214` `catch { /* advisory */ }`
- Symptom: silent-skip → unbounded-growth under persistent sweep error
- Root cause: bare swallows with no emit/telemetry — a persistent EACCES/ENOSPC on `.ukit` = permanent silent non-convergence, the exact class C22 fixed via `emitDegrade` elsewhere. Live tee backlog 2,417 files makes it observable. Companion doc defect: `output-compression.mjs:423-424` comment falsely claims the 7d cutoff "drains the rest even without new writes" — no sweep runs without a write.
- Evidence: file:line; lane-B storage census (tee 2,417 files, write-dependent drain ≈480 writes at 1/16×64).
- Fix spec: rate-limited §8 `systemMessage` degrade on repeated sweep failure (one per N failures, C22 posture) + correct the convergence comment to state write-dependency (FR-006).
- Regression test: `tests/liveness/` — force sweep throw; assert bounded degrade emission (and silence below rate limit).

### BUG-C23-11 · `memory/projects/<id>.archive.json` append-only, unbounded
- Status: verified
- Fix: `memory.maxArchivedSessions` config (default 50, validated positive number) caps archive at write time in `appendSessionArchive`; oldest evicted via `slice(-cap)`.
- Test: `tests/core/sessionArchiveBound.test.js`
- Severity: low
- Lane: C
- Source: new (lane-B storage census; file ownership → lane C)
- Surface: `src/core/memory/store.js:210-218` `appendSessionArchive`
- Symptom: unbounded-growth
- Root cause: archive rewritten as `[...sessions, ...archived]` with no cap/prune/TTL — grows on every hygiene run that archives a session; only the live sessions list is bounded (maxSessionsKept=20).
- Fix spec: cap archived sessions (count or age) at write time inside `appendSessionArchive`.
- Regression test: `tests/core/` — exceed cap; assert archive bounded and oldest evicted.

### BUG-C23-12 · `permission-audit.log` append-only, no rotation
- Status: verified
- Fix commit: 886170b
- Severity: low
- Lane: A
- Source: new (lane-B census; hook-file ownership → lane A)
- Surface: `.claude/hooks/auto-allow-bash.sh:192` + `.claude/hooks/auto-prune-bash.sh:70` (`appendFile` JSONL; `reset-auto-permissions.mjs` deletes only on explicit reset)
- Symptom: unbounded-growth (low churn — live 4KB — but no bound exists, FR-006)
- Fix spec: prune lines older than TTL during the existing `auto-prune-bash` pass (it already computes `cutoff`); document bound.
- Regression test: `tests/hooks/c23LaneAFixes.test.js` — BUG-C23-12: seeded old+new+garbage lines → prune keeps only in-window entries.

### BUG-C23-13 · unguarded `main()` at module bottom runs on `import()` — silent exit-0 kills importers
- Status: verified (latent — no shipped importer yet)
- Fix commit: 616eb74
- Regression test: tests/liveness/c23LaneBFixes.test.js › BUG-C23-13 (import() inert + direct run)
- Severity: medium
- Lane: B
- Source: new (lane-B LB-09; lane-E re-verified by execution)
- Surface: `output-compression.mjs` module bottom; `reinject-context.mjs` module bottom — `main().catch(...)` runs on ANY `import()`
- Symptom: silent-skip / potential hang (stdin `for await`) inside any future importer
- Root cause: missing `isDirectRun()`/`invokedPath` guard — `import()` executes `main()`, reads stdin, calls `process.exit(0)` inside the importer's process. Siblings guard correctly (`execution-ledger.mjs:1724`, `compact-threshold.mjs:1409`, `stop-coordinator.mjs`). Dormant only because no shipped `.mjs` imports them.
- Evidence: `node -e "import('…/reinject-context.mjs')" </dev/null` ran `main()` and printed the reinjection block (lane-E execution).
- Fix spec: wrap module-bottom `main()` in the invoked-path guard used by `compact-threshold.mjs:1408-1412`.
- Regression test: `tests/liveness/` — `import()` the module in-process; assert `main()` does NOT run; direct CLI invocation still runs.

### BUG-C23-14 · no overall deadline on `runCli` — wedged fs/prompt stalls the CLI silently forever
- Status: verified
- Fix: unref'd wall-clock watchdog in `bin/ukit` `main()` (`UKIT_CLI_DEADLINE_MS`, default 120000ms) — on expiry prints `[UKit] timed out after Nms — likely wedged filesystem; retry` and `process.exit(1)`; cleared on normal completion.
- Test: `tests/cli/cliDeadline.test.js`
- Severity: low
- Lane: C
- Source: new
- Surface: `bin/ukit:17-24` → `src/cli/index.js:12` (`runCli` dispatch has no wall-clock bound)
- Symptom: idle / silent-hang
- Root cause: `main()` awaits `runCli` with no deadline/watchdog; every command's `fsp`/readline awaits are individually unbounded. Spawns are bounded and the install prompt is EOF-guarded (C21-13), but a stalled `.ukit`/external mount mid-`status`/`diff`/`doctor`/`memory`/`index` parks the process forever with no message — the same class fixed inside hooks, still open at the CLI boundary (J3).
- Evidence: `bin/ukit` (30 lines, no deadline); `src/cli/index.js` dispatch table; only per-subprocess timeouts exist (`update.js`, `buildIndex.js:2040`).
- Fix spec: wrap `runCli` in an unref'd watchdog (`UKIT_CLI_DEADLINE_MS`, default ~120s) → on expiry print `[UKit] timed out after Nms — likely wedged filesystem; retry` + `process.exit(1)`.
- Regression test: `tests/cli/` — inject a never-resolving fs read; assert bounded exit + message.

### BUG-C23-15 · route-audit lock fail-open merge silently drops entries under contention
- Status: verified
- Fix commit: 81bfa74
- Severity: low-medium
- Lane: A
- Source: new (lane-E E1 — reassigned per file ownership `.claude/hooks/skill-router.sh`)
- Surface: `.claude/hooks/skill-router.sh:2456-2504` (`withStateLock` → `appendRouteAuditEntry`)
- Symptom: silent-skip / data loss (route-audit entries)
- Root cause: on `maxWaitMs=5000` expiry the lock falls through to `return await fn()` UNLOCKED (`:2491-2504`) — the exact lost-update read-modify-write race the lock exists to prevent (comment :2440-2441: 16 concurrent invocations keep only 13/16), contradicting the fail-open comment's own claim (:2461-2463) that it avoids "dropping the entry". No announce, no retry.
- Evidence: **failing test** — `tests/hooks/stateConcurrencySweep.test.js` in lane-E's regression run (1090/1091): merges kept 15/16 and 14/16 distinct requestKeys under I/O contention.
- Fix spec (advisory): on lock-wait expiry either retry the merge on a bounded second pass, or append via an atomic append-only sidecar merged on read; emit a bounded degrade/telemetry note when an unlocked merge runs — never silently lose the entry.
- Regression test: `tests/hooks/stateConcurrencySweep.test.js` (existing — now GREEN: 16/16 entries kept incl. exit-fold of staged lines) + `tests/hooks/c23LaneAFixes.test.js` BUG-C23-15: held lock → sidecar stage + announced degrade → next pass folds into route-audit.json.

## Suspects (below proof bar — MUST NOT be fixed)

| ID | Item | Reason |
|---|---|---|
| C23-S1 | `record-execution.sh` / `project-important.sh` silent catch sweep (lane-A A08) | `systemMessage` emissions present (3 and 1); full per-path walk not completed — no defect proven. Next pass resumes here. |
| C23-S2 | `skill:audit record` TTY stdin wait (lane C) | Intended piped-stdin CLI contract; waits like `cat` on TTY — not a silent-abandon class. |
| C23-S3 | `stop-coordinator.mjs:59` comment "default 3000ms" vs env-only deadline (lane D informational) | Cosmetic comment drift; code guards `Number.isFinite` and sole caller passes `:-3000`. |
| C23-S4 | Sequential `Edit|Write` matcher latency ceiling ~63s (lane D) | Documented, bounded, non-blocking-by-design; flag only if user-visible stall reports implicate it. |

## Lane-E residual summary (evidence, not bug rows)

- **25/25 C22 rows `holds`** — zero regressed, zero incomplete (audit/lane-e-residual.md §1, incl. executed repros for C22-01, C22-15).
- C22 suspects re-tried: LA-05→confirmed (C23-06), LA-08→confirmed (C23-01), LA-06 cleared (still dormant), LA-07 cleared (rendered-by-design), LD-05 cleared (install-time ownership), LD-06 verified (breaker landed in omp bridge).
- Async/sync caller census: **zero un-awaited callers of converted exports in shipped code** — lanes A/B/C zero-claims re-verified by lane E incl. executed `buildCompactThresholds` (returns real object, Promise-as-value bricking does NOT reproduce).
- Lockout matrix: only missing escape = compound completion-gate case → root cause is C23-08 (dead stall-breaker); hardcap-gate valve is external-by-design and announced.

## Lane-assignment summary

| Lane | Task | Rows | IDs |
|---|---|---|---|
| A | TASK-077 | 5 | C23-05, C23-06, C23-07, C23-12, C23-15 |
| B | TASK-078 | 8 | C23-01, C23-02, C23-03, C23-04, C23-08, C23-09, C23-10, C23-13 |
| C | TASK-079 | 2 | C23-11, C23-14 |
| D | TASK-080 | 0 | recommend `cancelled_superseded` |
| E | — | 0 | audit-only; E1 → lane A (C23-15) |

Dedupe merges applied: A01+B4(crash)→C23-01 · A04+B4(deadline)→C23-04 · B2+C1→C23-09. Cross-lane grants: `handoff-resume.sh` → lane B (C23-04). `stop-coordinator.mjs` wholly lane B (C23-08); C23-06 scoped shell-side.
