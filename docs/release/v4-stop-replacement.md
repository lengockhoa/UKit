# UKit v4 — Stop subsystem replacement

Owner decision 2026-12-06. This note covers the contract, how projects migrate, what was deleted, the file-guard coverage, and how this was tested.

## Contract

1. **Ending a turn is allowed.** It does not certify the task is complete. UKit registers no hook on `Stop`, `SubagentStop`, `TaskCompleted` or `TeammateIdle`. The OMP `session_stop` adapter only observes: it returns `undefined`, never queues a message, and swallows its own errors.
2. **Owner STOP is enforced at the point of execution.** The `owner-stop-gate` PreToolUse step refuses any new tool start for the stopped session and its subagents. Inside the mission plan, `nextStep` returns `stopped` and `publishDecision` returns `stopped`.
   - A STOP stays in force until the owner gives a new work order. A status question or a pure prohibition does not lift it (`standingOwnerStop`).
3. **Automatic progress runs through the executor.** When step A is done, `nextStep` names step B. An intermediate release does not complete the parent goal. There is no generic loop that keeps saying "continue".
4. **Concrete dangerous mutations are refused per operation** by `protect-files` (see coverage below). A refusal stops only that one operation and does not lock the session.
5. **Model-tier mismatches are advisory.** `handoff-model-guard` no longer blocks a write or a push because a PLANNER/EXECUTOR/REVIEWER_MODEL entry is missing or on the wrong tier. It prints a `systemMessage` note and lets the operation proceed.
   - Dispatch, claim and ownership violations still block, because they concern operations that are actually happening.
6. **Release checks belong to an explicit release.** They live in `yarn release:verify`, `scripts/release/verify-release.mjs` and the mission plan's `publishDecision`. They are never triggered by Stop.

## Migration (`ukit update` / `ukit install`)

**`.claude/settings.json`** is migrated by a template merge (`diffPlan.mergeHooks`):
- UKit-managed entries are replaced by the current template. An entry counts as UKit-managed when it uses `hook-chain-runner.mjs`, names a current template script, or names a retired script (`completion-gate.sh`, `task-watchdog.sh`).
- Non-UKit hooks are kept for every event and group.
- A user hook that sits inside a UKit Stop group is kept, and the UKit entries are dropped.
- Running the merge again gives the same result.

**`.claude/settings.local.json` and the user-global `~/.claude/settings.json`** are handled by `retireLegacyStopHooks`:
- It removes only `completion-gate.sh` entries under `.claude/hooks/`, plus `task-watchdog.sh` entries on Stop-family events.
- It writes a backup to `<file>.ukit-v4-backup`; hosts never load that file name.
- It leaves malformed files alone.
- Running it again finds nothing to remove.

**Retired runtime files** (`stop-coordinator.mjs`, `loop-state.mjs`, `usage-capture.mjs`, `uiux/stop-reminder.mjs`) are in `AUTO_PRUNE_OBSOLETE_PATHS`.

**Compatibility shim:** `completion-gate.sh` remains as `exit 0`. It reads nothing and imports nothing. Remove it once a stable v4 has shipped the cleanup for one minor version.

**Limits:**
- A project that never runs `ukit update` keeps its old copied hooks.
- A global npm upgrade does not rewrite dormant projects.
- UKit does not scan the machine for them.

## Deletion ledger

- **Runtime:**
  - `stop-coordinator.mjs`: completion evaluator, continuation cap, loop breakers, playbook and release demands on Stop.
  - `loop-state.mjs`: lifetime and consecutive counters (D3).
  - `usage-capture.mjs`: the Stop-time shadow capture.
  - `uiux/stop-reminder.mjs`.
  - `block-breaker.mjs`: Stop-release readers (`denialMatchesStopReason`, `denialCauseMatchesStopReason`, `readActiveExhaustedBreaker`).
  - `execution-ledger --evaluate-stop`: now a no-op.
  - `delegation-gate.mjs`: completion-derived vetoes removed (only `Worktree-Policy: existing-only` remains).
  - `task-watchdog.sh`: Stop branch (now exits 0).
  - OMP `runSessionStop`: the coordinator call.
- **Kept and still in use:**
  - The queue and task-status readers of `stop-coordinator.mjs`. The copy that v4 extracted into `handoff-queue.mjs` was removed once `stop-coordinator.mjs` came back with the same functions.
  - `evaluateCompletion`: it reports, it does not gate.
  - Mission plan `nextStep`, `publishDecision` and `reconcile`.
  - D4: `confirmMutation` on an unknown ID → `{ok:false, reason:'unknown-mutation'}`, and the CLI exits 1.
  - D1: the runner exit status passes through `set -o pipefail; … ; echo "EXIT=$?"`. Without pipefail, or with a literal `EXIT=0`, the status is unproven.
- **Tests:** about 45 test files that only asserted the retired blocking behaviour were deleted. The new contract is covered by `tests/contract/v4StopReplacement.test.js` and `tests/core/stopRetirementMigration.test.js`.

## File-guard coverage (`protect-files`, PreToolUse)

| Rule | Category | Examples |
|---|---|---|
| FG-CRED-ENV | credential file | `.env`, `.env.production` (not `.env.example/.sample/.template/.dist`) |
| FG-CRED-KEY | private key | `id_rsa`, `id_ed25519`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, keystores |
| FG-CRED-STORE | credential store | `.netrc`, `.pgpass`, `.git-credentials`, `~/.ssh/`, `~/.gnupg/`, `~/.aws/credentials`, docker/kube config |
| FG-GIT-INTERNAL | Git internals | anything under `.git/` |
| FG-SYSTEM-PATH | protected system path | `/etc`, `/usr`, `/bin`, `/System`, `/Library`, `C:\Windows`, `C:\Program Files`, `/dev/*` except null/tty/std streams |
| FG-OWNER-ASSET | owner-protected asset | `.claude/settings.local.json`, `.ukit/storage/security/`, `fileGuard.protectedPaths` |

**What is covered:**
- Edit, Write, MultiEdit and NotebookEdit targets.
- Bash commands whose targets are literal:
  - redirects;
  - `tee`;
  - in-place `sed`/`perl`/`ruby`;
  - `cp`/`mv`/`install`/`ln`/`rsync`;
  - `rm`-family deletes;
  - `truncate`;
  - `dd of=`;
  - nested `bash -c` and `eval` (up to depth 2).
- Path handling:
  - paths are normalised, with ASCII case-folding for macOS and Windows;
  - symlinks are resolved to their physical target;
  - for a new file, the nearest existing ancestor is resolved.

**What is not covered:**
- Opaque scripts, subprocesses, interpreters (`node x.mjs`, `python -c`), computed paths and third-party MCP tools. Use host permissions or a sandbox for these.
- This is not filesystem confinement.
- An unrecognised command is allowed, not denied.

**Not protected, by design:** config files, lockfiles, CI files, security source, migrations, fixtures, `.env.example`, and `.claude/settings.json`. The last one is managed through the template merge.

## Hosts

- **Claude Code:** tested through installed paths in temporary projects:
  - a fresh install;
  - the published 3.10.4 upgraded to this tree. The hooks were byte-identical to a fresh install, and the retired runtime files were pruned;
  - a customised v3.10.4 settings file. The user Stop hook, the third-party PreToolUse hook and `model` were kept, and the `settings.local.json` gate was removed with a backup.
  - Every legacy Stop entry point exits 0 with empty stdout.
- **OMP:** `session_stop` → `runSessionStop` only observes (contract test). This was not tested against a live OMP binary.
- **Codex** (codex-cli 0.172.0):
  - the `hooks` feature is stable;
  - UKit installs no Codex hooks and no Stop policy (`.codex/` holds only settings and a README);
  - continuity uses `ukit mission capture`/`restore`.
- **Rust:** the Stop policy is not ported to Rust.

## Removed continuation-budget machinery

With the legacy Stop gate retired, the dead budget code in `execution-ledger.mjs` was removed. `evaluateCompletion` / `evaluateCompletionContract` stay as the live evidence verdict (PreCompact resume intent, SessionStart resume).

- Removed counters/fields: `continuationCount`, `noProgressCount`, `lastProgressDigest`, `continuationRequestKey`, `notified`, `lastBlockState`, `handback`, `stopProgressFingerprint`, `lastContinuationAt`; constants `MAX_CONTINUATIONS`, `VIBECODE_NO_PROGRESS_CAP`, `MAX_WAIT_RELEASES`.
- Removed ledger event types: `continuation`, `notified`, `stop-progress`, `handback`, `wait-released` (kept: `receipt`, `resumable-run`). The `.continuations.json` sidecar is gone; `readExecutionLedger` reads the ledger directly.
- Removed helpers: `phaseRelease`, `resolveStopPhase`, `playbookStopAdvisory`, the Sol `continue===true` reminder arm, the `task-watchdog.sh` Stop branch, and `describeSplitReason` / `describePause` / `pickLastGreen`.
- `--evaluate-stop` remains a no-op legacy shim.
