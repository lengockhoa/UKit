# Lane C audit — CLI + source core + diagnostics

- Task: TASK-051 · Cycle C21 (hang/idle/silent-block audit)
- Auditor: feature-implementer (read-only; no shipped source modified)
- Date: 2026-09-18
- Surface audited: `bin/ukit`, `src/cli/**`, `src/core/**` (incl. `compact/`, `memory/`, `output/`, `token/` subdirs), `src/context/**`, `src/index/**`, `src/diagnostics/classifyHang.js`, `src/bug/**`, `src/skill/**`, `src/manifest/**`, `src/render/**`, `src/stack/**`. Plus spot-checks of `templates/.claude/ukit/index/provision-worktree.mjs` and `route-task.mjs` per SPEC §1 seeds (file ownership: lane B — recorded for reassignment).

## Child-process call-site enumeration (Test Case 2 — grep-verified)

Complete list of `spawnSync`/`execSync`/`execFileSync`/`spawn(`/`execFile(`/`exec(` sites in `bin/ukit` + `src/` (excluding regex `.exec(` noise):

| # | Site | Timeout? | Verdict |
|---|------|----------|---------|
| 1 | `src/core/update.js:26` — `spawnSync('npm', ['root','-g'])` | NO | confirmed (BUG-LC-01) |
| 2 | `src/core/update.js:53` — `spawnSync(execPath, [binPath,'install'])` | NO | confirmed (BUG-LC-01) |
| 3 | `src/core/update.js:67` — `spawnSync('npm', ['install','-g',pkg])` | NO | confirmed (BUG-LC-01) |
| 4 | `src/index/buildIndex.js:2040` — `spawnSync('git', args, {timeout: budgetMs})` | YES — `timeout: Math.ceil(budgetMs)`, plus explicit `!(budgetMs>0)` short-circuit so `timeout:0` (="no timeout") is unreachable | cleared — C19 fix verified-clean |

No other child-process sites exist in `src/` or `bin/` (grep-verified 2026-09-18).

Cross-lane spot-checks (ownership lane B — recorded for reassignment, not claimed by lane C):

| Site | Timeout? | Verdict |
|------|----------|---------|
| `templates/.claude/ukit/index/provision-worktree.mjs:89` — `spawnSync('git', rev-parse --git-common-dir)` | NO | suspect — confirmed mechanism (no timeout), reassign to lane B |
| `templates/.claude/ukit/index/provision-worktree.mjs:112` — `spawnSync('git', ls-files -- .claude)` | NO | suspect — same, lane B |
| `templates/.claude/ukit/index/route-task.mjs:81` — vision-detect spawn | YES (`VISION_DETECT_TIMEOUT_MS`) | cleared |
| `templates/.claude/ukit/index/lib/index-core.mjs:3834` — `runGit` | YES (budget timeout, same C19 pattern) | cleared |
| `templates/.omp/hooks/pre/ukit-bridge.js:351,417` | YES (`timeout: 2000` / `chainExecTimeoutMs`) | cleared |
| `templates/.claude/ukit/runtime/hook-process.mjs`, `stop-coordinator.mjs` | bounded (C19 runner posture) | cleared |

## Interactive / readline paths (Test Case 3)

Only one readline path in lane C: `src/cli/commands/install.js:84-102` `promptYesNo`, called from `pruneDeselectedAdapters` (line 154-161).

- Non-TTY guard at `install.js:145-152`: when `!input.isTTY || !output.isTTY`, the function returns early with a printed skip message — verified, terminates.
- TTY + EOF **empirically reproduced HANG** (RED): `readline/promises` `line.question()` never resolves when the input stream ends without a newline. Repro (node v22.22.1):

  ```
  const line = readline.createInterface({ input: passThrough, output: passThrough });
  line.question('Remove? '); input.end();  // → promise NEVER settles (3s probe: "HANG")
  ```

  In `promptYesNo`, a user pressing Ctrl+D (EOF) at the prune prompt, or any TTY stream that ends, leaves the `await line.question()` pending forever → `ukit install` sits idle with no output. **BUG-LC-02 confirmed.**
- Related defect in the same loop: EOF after at least one answered question makes the NEXT `line.question()` throw `ERR_USE_AFTER_CLOSE` (`node:internal/readline/interface:400`) — repro: `write('garbage\n'); end()` → first question resolves `"garbage"`, second question rejects `ERR_USE_AFTER_CLOSE`, uncaught → crashes install rather than degrading. Same root cause (no close/EOF handling on the shared interface); folded into BUG-LC-02 evidence.
- Repeated-invalid-input on a live TTY loops forever printing `[UKit] Please answer y/yes or n/no.` — that is correct interactive behaviour (user can still answer); the unbounded part is only the EOF/stream-end case.

## Bounded-loop / lock / growth review

- `src/core/fileOps.js` `withFileLock` (lines 216-264): `LOCK_MAX_WAIT_MS = 5_000` fail-open + `LOCK_STALE_MS = 10_000` pid-proven stale reclaim — bounded, fail-loud-by-design ("run unlocked beats freezing"). Cleared.
- `src/core/ensureGitignore.js:180` `for(;;)` — terminates via `locateBlock` returning null (monotone shrink of `result`). Cleared.
- `src/core/projectImportant.js:163` `while(!done)` — bounded read loop: `bytesRead===0` sets `done`; decoder stops at code point 6,001. Cleared.
- `src/index/importResolution.js:320` `while(true)` — `findNodeModulePackageRoot` walks to filesystem root (`parentDir === currentDir → return null`). Cleared.
- `src/index/buildIndex.js` discovery — `resolveDiscoveryOperation` races every op against `remainingDiscoveryMs` budget (`IndexDiscoveryTimeoutError`); git enumeration bounded as above. Cleared.
- `src/core/gatewayProbe.js` — both probes use `AbortController` + `setTimeout(abort, timeoutMs)` (default 30 000 ms); abort cancels in-flight `reader.read()` loops; every failure path returns a structured result (never throws). Error-body read capped at `ERROR_BODY_MAX_CHARS=4096`. Caller budget: `ukit doctor --gateway` → ≤ ~30 s. Cleared.
- `src/core/output/index.js:619,840`, `src/index/{queryIndex,relatedTests,verificationPlan,importResolution}.js` LRU trims — all bounded by `maxEntries`/input length. Cleared.
- `src/diagnostics/classifyHang.js` — pure function over an evidence bundle; no I/O, no loops beyond telemetry-array scan. Cleared.
- `.ukit/storage/cache/tee/` pruner seed — cache-dir ownership is lane B per SPEC §6 (`runtime/output-compression.mjs`, hooks). Not lane-C source; recorded for lane B.

## SPEC §1 lane-C seed verdicts (Test Case 1)

| Seed | Verdict |
|------|---------|
| `src/core/update.js` three `spawnSync` with no timeout | **confirmed** → BUG-LC-01 |
| `install.js` `promptYesNo` readline EOF behaviour | **confirmed** → BUG-LC-02 (hang + crash, repro evidence) |
| `route-task.mjs` / `src/index/*.js` spawn timeouts | `src/index` cleared (C19 verified-clean); `route-task.mjs` cleared; `provision-worktree.mjs` suspect → reassign lane B |
| `gatewayProbe` caller budgets | cleared — 30 s AbortController bound on both probes |

## Bug register rows (SPEC §7 shape, minus fix fields)

### BUG-LC-01 · `ukit update`/`install` spawnSync calls have no timeout — wedged npm hangs the CLI forever
- Status: confirmed
- Severity: high
- Lane: C
- Surface: `src/core/update.js:26`, `src/core/update.js:53`, `src/core/update.js:67`
- Symptom: hang (indefinite idle, no message)
- Root cause: `spawnSync` without a `timeout` option blocks the event loop until the child exits. A wedged `npm root -g`, `npm install -g`, or a hung credential/network helper during the post-update `ukit install` child never returns → `ukit update` (and any flow through `runInstallAfterUpdate`) sits silent forever. No outer deadline exists: `runUpdate` (`src/cli/commands/update.js`) calls these directly with no watchdog.
- Evidence: code-level proof — none of the three call sites passes `timeout` (grep-verified; contrast with `src/index/buildIndex.js:2040` which does). `spawnSync` default = no timeout. J3 journey violated.
- Fix spec (for fix lane): add explicit `timeout` per call consistent with a documented per-operation CLI budget (e.g. `npm root -g` ~15 s, `npm install -g` and install-child a larger documented bound), surface `result.error`/`ETIMEDOUT` as a printed actionable message.
- Regression test: `tests/core/*` — injected `spawnSync` stub / wedged fake npm → returns/throws with message inside bound.

### BUG-LC-02 · `promptYesNo` readline hangs forever on stdin EOF (and crashes on post-EOF re-question)
- Status: confirmed
- Severity: high
- Lane: C
- Surface: `src/cli/commands/install.js:84-102` (`promptYesNo`), `:154-161` (interface lifecycle)
- Symptom: hang (silent idle) + crash on a sibling EOF path
- Root cause: `readline/promises` `Interface.question()` does not settle when the input stream emits EOF without a pending newline — the returned promise stays pending after the interface `close` event (verified empirically, node v22.22.1). `promptYesNo`'s `while(true)` `await line.question(...)` therefore never returns on Ctrl+D/stream-end → `pruneDeselectedAdapters` never resolves → `runInstall` idles with zero output. The non-TTY guard (`:145`) only covers `!isTTY`; a TTY EOF (Ctrl+D) or a piped stream whose `isTTY` lied both reach the hang. Second mechanism, same site: after the interface closes, the next `line.question()` throws `ERR_USE_AFTER_CLOSE` — uncaught in `promptYesNo`, so an EOF mid-loop crashes the install instead of degrading.
- Evidence: repro on node v22.22.1 — PassThrough + `input.end()` → question promise unsettled after 3 s probe ("HANG: question never resolved after EOF"); `write('garbage\n'); end()` → q1 resolves, q2 rejects `ERR_USE_AFTER_CLOSE` at `node:internal/readline/interface:400`.
- Fix spec (for fix lane): race `question()` against the interface `close` event (or use `AbortSignal`/`ac`-style wrapper, or read `'line'`/`'close'` events directly); on EOF treat as the default answer (`n`/empty) and break; ensure `line.close()` in `finally` is idempotent.
- Regression test: `tests/cli/*` — `pruneDeselectedAdapters` with a TTY-flagged stream that ends without input resolves with retained paths inside a bound.

### (reassigned) `provision-worktree.mjs` git spawnSync ×2 without timeout
- Status: suspect — mechanism proven (no `timeout` at `templates/.claude/ukit/index/provision-worktree.mjs:89,112`), but file ownership is lane B per SPEC §6; handed to lane B's register for outer-deadline verification (is it invoked under a hook runner deadline?) before confirmation.

## Scope check (Test Case 4)

- No perf-only findings promoted to `confirmed`. The tee-cache growth seed and `.claude/ukit/.ukit/` nested-dir item are out of lane C (lane B / verified-convention per SPEC §1 respectively) and recorded as such, not as bugs.
- Read-only honoured: `git status --porcelain` shows only `docs/AI_HANDOFF/audit/lane-c-cli.md` (plus this task file's Executor Report appendix).

## Verification Output

```
$ grep -rn "spawnSync|execSync|execFileSync|spawn(|execFile(|exec(" bin/ukit src/
src/core/update.js:26  spawnSync('npm', ['root','-g'], {encoding:'utf8'})            ← no timeout
src/core/update.js:53  spawnSync(execPath, [binPath,'install'], {stdio:'inherit'})   ← no timeout
src/core/update.js:67  spawnSync('npm', ['install','-g',pkg], {stdio:'inherit'})     ← no timeout
src/index/buildIndex.js:2040  spawnSync('git', args, {timeout: Math.ceil(budgetMs)}) ← bounded

$ node (EOF repro, node v22.22.1)
input.end() before any line → "HANG: question never resolved after EOF" (3 s probe)
write('garbage\n'); end()   → q1="garbage", q2 → ERR_USE_AFTER_CLOSE (interface:400)

$ node --check bin/ukit src/cli/index.js src/cli/commands/install.js \
    src/cli/commands/update.js src/core/update.js src/core/gatewayProbe.js \
    src/core/fileOps.js src/index/buildIndex.js src/diagnostics/classifyHang.js
OK ×9

$ git status --porcelain
?? docs/AI_HANDOFF/audit/lane-c-cli.md
?? docs/AI_HANDOFF/tasks/TASK-051.md   (Executor Report appendix only)
```
