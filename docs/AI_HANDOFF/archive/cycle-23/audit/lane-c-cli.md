# Lane-C audit — CLI / source core / scripts (TASK-073)

Scope: `bin/ukit`, `src/cli/**`, `src/core/**`, `src/index/**`, `src/diagnostics/**`, `src/bug/**`, `scripts/**`. Read-only; evidence greps exclude `**/.ukit/backups/**` and `**/*.bak`. Base: branch `handoff/task-073` (2.6.4 tree).

## A. Async-caller census (converted async exports — `src/**` side only)

`src/core/compact/threshold.js` async exports — every `src/**` call site:

| Call site | Export | Verdict |
|---|---|---|
| `src/core/status.js:146` | `buildCompactPressureState` | `awaited` |
| `src/core/memory/retrieval.js:384` | `readCompactPressureState` | `awaited` |
| `src/core/compact/threshold.js` internal sites (:451, :511, :668, :717, :738, :759, :789, :811, :826, :842, :860, :895, :924-925, :1048, :1061-1075, :1090-1106) | all converted exports | `awaited` (verified by read) |
| downstream `src/cli/commands/status.js:4` → `buildStatusReport` | — | `awaited` |
| downstream `src/cli/commands/memory.js:177` → `getContextInjection` | — | `awaited` |

Other `src/**` importers of runtime `.mjs`: only `src/core/compact/threshold.js:8` imports `resolveContextCapTokens` from `templates/.claude/ukit/runtime/context-capacity.mjs` — that export is synchronous and used as a value correctly. No `await import(...)` of runtime `.mjs` with module-bottom side effects exists in `src/**`/`bin/`.

Result: **zero un-awaited or swallowed callers in `src/**`.** The src mirror `threshold.js` reads the capacity record ONCE (`readNegotiatedCapacity` :451) — no double-read in src.

## B. Spawn/exec census (shipped src/scripts/bin)

| Site | Call | Budget | Verdict |
|---|---|---|---|
| `src/core/update.js:49` | `spawnSync('npm root -g')` | `NPM_QUERY_TIMEOUT_MS` + `KILL_ON_TIMEOUT` | timeout+kill |
| `src/core/update.js:80` | `spawnSync(execPath, ukit install)` | `NPM_INSTALL_TIMEOUT_MS` + killSignal | timeout+kill |
| `src/core/update.js:96` | `spawnSync('npm install -g')` | `NPM_INSTALL_TIMEOUT_MS` + killSignal | timeout+kill |
| `src/index/buildIndex.js:2040` | `spawnSync('git', …)` | `timeout: Math.ceil(budgetMs)` from wall-clock discovery deadline | timeout (documented outer deadline) |
| `scripts/release/verify-release.mjs:82` | `spawn` via `spawnBounded` | watchdog `SIGKILL` on `-child.pid` process group (detached) | timeout+kill (C22-20 holds) |
| `scripts/bench/parallel-agents.mjs:79` | `spawn` per agent | `LEVEL_TIMEOUT_MS` deadline + tree SIGKILL | timeout+kill (C22-21 holds) |
| `scripts/index/*`, `scripts/bug/*`, `scripts/skill/audit-skill.mjs` | none | — | n/a |
| `bin/ukit` | none | — | n/a |

Result: **no unbounded spawn in shipped src/scripts/bin.**

## C. Seed verdicts

| Seed | Verdict | Evidence |
|---|---|---|
| Async-export vs sync-caller (src side) | **cleared** — census above, all awaited | §A |
| `buildCompactThresholds` double capacity read | **confirmed** (runtime `.mjs` — see C23-C1) | `templates/.claude/ukit/runtime/compact-threshold.mjs:491-492` → `:477-478` |
| `.claude/ukit/.ukit/backups/` pruner engagement on next install | **cleared** — `pruneOldBackups` runs inside `runInstallPipeline` at `src/core/runInstallPipeline.js:317` on every non-dry-run install; `collectBackupFiles` capped by `BACKUP_SCAN_LIMIT=5000` (`applyPlan.js:29`), failures advisory-announced (`:319`); 239-file backlog < scanLimit → first sweep removes down to `BACKUP_MAX_FILES=100`/30d in one pass | `applyPlan.js:22-29,52-83` |
| Install-pipeline partial-apply recovery | **cleared — converges on reinstall** | per-file atomic writes (`writeFileAtomic`), `install.json` metadata written LAST (`runInstallPipeline.js:358`); interrupted run → next install re-diffs (`diffInstallPlan` :302) and rewrites every diverged file; interrupted FIRST install (no metadata) → treated as fresh, `overwrite_with_backup` still converges. No half-generation wedge. |
| `bin/ukit` entry budgets | **confirmed (low)** — see C23-C2 | `bin/ukit:17-24`, `src/cli/index.js` — no overall deadline around `runCli` |
| doctor/uninstall/repairBrokenHooks spawn budgets | **cleared** — zero spawns, zero stdin reads in `src/cli/commands/doctor.js`, `src/cli/commands/uninstall.js`, `src/core/uninstall.js`, `src/core/repairBrokenHooks.js` (grep-verified); pure bounded fs checks | grep census §B |
| Watch/long-running index processes | **cleared** — no watch mode, no `setInterval`, no `while(true)` without bound in `src/index/**`; `discoverProjectFiles` runs under one wall-clock `DEFAULT_DISCOVERY_DEADLINE_MS` deadline (`buildIndex.js:1911-1939`), git enumeration bounded by `runGit` timeout | `buildIndex.js:91-101,1922-1971` |
| `while(true)` loops elsewhere | **cleared** — `install.js:114` promptYesNo exits on EOF/`line.closed` (C21-13); `importResolution.js:320` walks to fs root (`parentDir===currentDir` → null); `gatewayProbe.js:332,440` reader loops sit inside `AbortController`+`timeoutMs` (`:292-300,:403-410`) | file:line above |
| `scripts/skill/audit-skill.mjs:35` stdin | **cleared with note** — `record` reads stdin-to-EOF; intended piped-stdin CLI contract (maintainer script); on TTY it waits like `cat` — not a silent-abandon class | `audit-skill.mjs:23,35` |
| C22-17 fileOps lock-spin regression | **holds** — `withFileLock` stat-error path now breaks on `maxWaitMs` and backs off (`fileOps.js:257-269`); no bare-continue busy-spin | `fileOps.js:223-272` |
| C22-19 backup pruner regression | **holds** — see pruner row | `runInstallPipeline.js:317` |
| C22-20/21 spawn timeouts regression | **holds** — `spawnBounded` SIGKILL-tree watchdog intact; parallel-agents deadline intact | `verify-release.mjs:82-93` |

## D. Confirmed findings

### BUG-C23-C1 · double capacity read on hardcap hot path (runtime twin)
- Status: confirmed
- Severity: medium
- Lane: B (file owner) — reported by lane C per seed ownership
- Source: new (planner seed)
- Surface: `templates/.claude/ukit/runtime/compact-threshold.mjs:491-492` (→ `:477-484`, `:462-472`)
- Symptom: hang-exposure (double serial `.ukit`-volume read inside an armed deadline window)
- Root cause: `buildCompactThresholds` awaits `readContextCapacityRecord` at :491, then calls `resolveCompactCapacity` which awaits `readContextCapacityRecord` AGAIN internally at :478 — two serial `fs.readFile` calls on the same file per gate pass; each is a stall window on a stalled mount, and the second is pure waste.
- Evidence: file:line above (read in worktree). Src mirror `src/core/compact/threshold.js:451-457` does NOT share the defect (single read via `readNegotiatedCapacity`).
- Fix spec: pass the already-read `record` into `resolveCompactCapacity` (new optional param) or inline `resolveContextCapTokens` on the local record, preserving `negotiated=null` semantics when no record exists.
- Regression test: assert single `readContextCapacityRecord` call per `buildCompactThresholds` (mock/spy), incl. `negotiated=null` path.

### BUG-C23-C2 · no overall deadline on `runCli` — wedged fs/prompt stalls silently forever
- Status: confirmed
- Severity: low
- Lane: C
- Source: new
- Surface: `bin/ukit:17-24` → `src/cli/index.js:12` (`runCli` dispatched commands have no wall-clock bound)
- Symptom: idle / silent-hang
- Root cause: `main()` awaits `runCli` with no deadline/watchdog; every command's `fsp`/readline awaits are individually unbounded. Spawn paths are bounded (§B) and the install prompt is EOF-guarded (C21-13), but a stalled `.ukit`/external mount mid-`status`/`diff`/`doctor`/`memory`/`index` parks the process forever with no message — the same class C21/C22 fixed inside hooks, still open at the CLI boundary (J3).
- Evidence: `bin/ukit` source (30 lines, no deadline), `src/cli/index.js` dispatch table (no deadline wrapper); only per-subprocess timeouts exist (`update.js`, `buildIndex.js:2040`).
- Fix spec: wrap `runCli` in a watchdog (e.g. `UKIT_CLI_DEADLINE_MS` default ~120s, unref'd timer → on expiry print `[UKit] timed out after Nms — likely wedged filesystem; retry` + `process.exit(1)`); exempt/reset around interactive prompts is unnecessary since EOF guard already terminates those.
- Regression test: fake a never-resolving fs read via injected dependency; assert bounded exit + message.

## E. Cleared / holds summary

- Async-caller census (src): complete — 0 un-awaited, 0 swallowed.
- Spawn census: complete — 0 unbounded.
- Install partial-apply: converges on reinstall (mechanism documented §C).
- `.ukit/backups` pruner: engages every install, bounded scan, announces.
- C22-17/19/20/21: verified holding, no regression evidence.

## F. Suspects (below proof bar — do not fix)

- `skill:audit record` TTY stdin wait — judged intended CLI contract, not a defect class per §8; recorded for completeness only.
