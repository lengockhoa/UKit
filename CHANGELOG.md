# Changelog

All notable changes to UKit are documented here.

## 5.2.85 - 2026-12-24

### Security
- **Native engine without known advisories**: the Rust engine is rebuilt with a `serde_json` that no longer carries RUSTSEC-2026-0649, -0650 and -0659.
- **Release check**: `yarn release:verify` looks up every shipped npm and Rust dependency for known advisories and reads every packed file for credentials. A credential, a high or critical npm advisory, any Rust advisory or an unreachable advisory source refuses the release; lower npm advisories are listed.
- **Secret files on omp**: reading a secret file is refused there as on Claude Code.

### Owner orders
- **"Do not publish / push / tag / commit" holds without the word STOP**: on Claude Code and omp the matching command is refused before it runs; on Codex `ukit mission guard` gives the same answer. It holds in later sessions of the project too, until a later message asks for it or you say yes to a question about it. A message that talks about a commit or a release without asking for it changes nothing; a short order such as "release this" allows it again.
- **Two installs that meet after a killed one** no longer run at the same time.
- **An owner STOP holds for the whole task**, also for a session that joins later; a running job that cannot be identified is named "MAY STILL RUN" instead of being counted as stopped.
- `mission close-check` names each owner restriction that still lacks proof.

### Fixes
- **Code search**: a file that only forwards a name (`export { x } from './y'`) no longer ranks above the file that defines it; the index is rebuilt once after the update.
- **Python, Rust and Go tests**: a test is checked again when the version of a package it imports changes in `pyproject.toml`, `Cargo.toml` or `go.mod`, not only for `package.json`.
- **omp prompt hook**: the skill router's time limit could be passed on long prompts; it is kept now.
- **Windows**: the worktree index is copied for paths with non-ASCII characters, and the snapshot of a test run works for paths longer than 260 characters.
- **Hung-shell notice**: only processes that work in this project are reported or cleaned up; a test run of another project on the same machine is left alone.
- **Closing a task without a worker**: a verified `mission close-check` is recorded once, so `mission metrics` counts the task as completed.
- **Test batches**: two runs started in the same millisecond no longer share a run folder; a batch that ran out of time confirms that its process tree is gone; the kept output of a failed check still shows the counts and the first failing test.
- **Vitest 4**: test batches with more than one worker start again there (two options that version dropped are no longer passed), and a runner that refuses to start is quoted in the report.
- **Safe patch**: a small edit in a very large shared file is counted exactly instead of being refused as a broad rewrite.
- **Same request in two sessions**: repeating a prompt in a second session no longer changes the task of the first one or leaves a replaced request open.
- **Long failure lines**: a very long error line is cut to the output budget instead of being passed on whole.
- **Inline-script edits**: a shell command that edits files through an inline script counts as an edit.
- **Projects without the native engine**: the test suggestion after an edit names the related tests again; it could come back empty there.
- **Triage** never suggests test fixtures, mocks or helpers as the cause.
- **Workers**: a start reads the host's own subagent limit.
- **CI check report**: `/ukit:ci-check` counts the tests of each platform again; it said "tests n/a" and a total of 0.
- **Sessions**: a new session told only to go on takes the open Sol task along, and Sol gets the original prompt; mission commands know the session of the host; the same text sent in two sessions counts once per session.
- **Sol advisor**: a refused `/ukit:sol-review` says in plain text why and what to do.
- **Workers**: a worker of an ended host frees its slot and files when the host reconnects; job liveness works on Alpine.
- **Install and update**: an update killed inside a container no longer blocks the next one; an interrupted update says what to do next; a refused install leaves no empty folders; retired worker presets are removed.
- **Routing**: migrations get their playbook, and a plain "explain" gets none.

### Verification engine
- **Faster plan in large repositories**: a file that many tests share is examined once per plan instead of once per test. In this repository (2753 test files) the processor time of one plan fell from 20.8 s to 2.8 s.
- The test index is kept between runs, damaged index files are rebuilt, the test list is read once per run, and the native engine is chosen by project size. Go, JUnit (Maven, Gradle) and Playwright projects have their own adapter. Waiting for memory has a limit (`lowMemWaitMs`).
- **Selection in the native engine**: which tests a change reaches, and which stored passes may be reused, is decided by the Rust program; without it nothing is skipped or reused. Worktrees of one repository share their stored passes, and a test runs again when an environment variable it reads has changed.
- **The native engine also starts and supervises the test batches**: time limits, cancelling and ending the whole process tree on macOS, Linux and Windows. It follows the imports that decide which stored pass is still valid, and counts the word matches of the edit graph. The JavaScript runner is used where no native program fits; without one, no test is skipped.
- The dependency graph of a project is kept between runs; the index is rebuilt once after the update. Reading and hashing files in the background uses at most a quarter of the processors.
- **Restricted file access (opt-in)**: tests can be run so that they cannot read or change files in home folders and on other disks (macOS sandbox, Linux bubblewrap).
- **Background calibration (opt-in, `autoCalibrate`)** after a green selective run.
- `ukit mission results` lists the test, review and build results of the present code state and marks those of an older one.

### Package
- Repo-only tools of the release evidence (live runs, cost records, final reports) are no longer shipped.

## 5.2.84 - 2026-12-22

### Temp folder hygiene
- **No temp garbage**: every session gets its own temp folder (`TMPDIR`/`TEMP`), deleted when the session ends on Claude Code and omp. Turn ends and session starts also sweep what killed sessions, UKit, `mktemp`, yarn and vitest left behind. Any other garbage in the temp folder, whichever program left it, goes after a day without use (git repositories after 10 days; other users' files, host and OS folders never). Files a running program uses are kept. Windows, macOS and Linux. Codex has no session-end event: it sweeps with `ukit mission capture|restore` and is told to run the script at the end.
- **Deleting temp garbage is not blocked**: the dangerous-command guard lets `rm -rf` through for named paths inside the temp folder; the folder itself, `/*`, host folders and the project stay refused.
- Script: `node .claude/ukit/runtime/tmp-clean.mjs status | clean [--idle <minutes>] [--any <hours>] | rm <path>...`. Switches: `tmpCleanup.enabled`, `sessionTmpdir`, `idleMinutes`, `anyIdleHours` in `.ukit/storage/config.json`.

### Fixes
- **Long one-line prompts no longer stall the prompt hook**: a 20k-character line (joined log, CSV, base64) took 18 s and could lose routing at the 20 s limit; routing it now takes about 1-4 s. A scan request that names another purpose near the verb (unused files, TODOs, performance) no longer loads the security skill, unless a security word is near it too; "near" means within about 300 characters.
- **Support re-export**: `ukit telemetry export-support` (and the automatic re-projection via rollout/schedule) no longer reaps a just-written empty `records.jsonl` that the manifest still lists — the re-projection now keeps the empty file so manifest and disk stay consistent on a same-dir re-export (`d7a23187`).
- **Backup pruning**: same-run backups are never pruned — the real v3-upgrade regression caught by the cross-platform CI run (backup mtimes made newest-first eviction arbitrary enough to reap a `.bak` created by the run in flight) now has an explicit protect-set for backups created by the run currently in flight (`90180082`).

- **Marker store migration**: on a Mac with many running programs the process list passed 1 MB, could not be read and the migration refused; it is now read in full.
- **Publish guard**: the pushed tag is bound to the exact commit and a draft GitHub Release is refused; an unreachable registry is reported as unknown, not as "version absent".
- **Memory**: recall masks stored secrets on the full text in every lane, before any snippet is cut.
- **Index**: a query that names a compound symbol exactly ranks the file declaring it first.
- **Safe patch**: independent patches on one file started at the same moment in one process take turns; before, the later one could be refused although nothing was wrong. A patch started from inside another one is still refused at once.
- **Owner requirements**: several sessions or processes steering one task at the same moment no longer lose a requirement in practice: a writer that is overtaken tries again up to 10 times (was 3) before it writes regardless.
- **Goals and roles**: approval waits close per session; the quality check stays on the integrated candidate; a slice's delivery scope comes from its own ledger rows.
- **Telemetry**: unchanged support evidence is reused, crash reports are counted, and waits and usage gaps carry an explanation.

### Package
- Four repo-only modules (including the bench comparison tool) are no longer shipped.

### Tests
- A killed test run no longer leaves its temp tree behind: the next run removes trees whose owner process is gone.
- Isolated test homes reuse the installed Rust toolchains; before, `rustup` downloaded a full toolchain (~1.3 GB) into each test home.

### Verification ledger
- An independent audit re-read the 1873 rows closed in the b35-b47 batches: 749 met the closure bar and 1124 were reopened with a precise gap. A full trace run then reopened the rows whose proof needed a tool that is not shipped or a release that had not happened yet. The current count is in `docs/release/v5-trace-summary.md`.

## 5.2.65 – 5.2.83

Archived in `docs/archive/CHANGELOG-5.2.65-5.2.83.md` (GitHub repository).

## 5.2.53 – 5.2.64

Archived in `docs/archive/CHANGELOG-5.2.53-5.2.64.md` (GitHub repository).

## 5.2.37 – 5.2.52

Archived in `docs/archive/CHANGELOG-5.2.37-5.2.52.md` (GitHub repository).

## 5.2.36
Archived in `docs/archive/CHANGELOG-5.2.36.md` (GitHub repository).

## 5.2.26 – 5.2.35
Archived in `docs/archive/CHANGELOG-5.2.26-5.2.35.md` (GitHub repository).

## 5.2.21 – 5.2.25
Archived in `docs/archive/CHANGELOG-5.2.21-5.2.25.md` (GitHub repository).

## 5.2.16 – 5.2.20
Archived in `docs/archive/CHANGELOG-5.2.16-5.2.20.md` (GitHub repository).

## 5.2.11 – 5.2.15

Archived in `docs/archive/CHANGELOG-5.2.11-5.2.15.md` (GitHub repository).

## 5.2.1 – 5.2.10

Archived in `docs/archive/CHANGELOG-5.2.1-5.2.10.md` (GitHub repository).

## 5.1.5 – 5.2.0

Archived in `docs/archive/CHANGELOG-5.1.5-5.2.0.md` (GitHub repository).

## 5.1.0 – 5.1.4

Archived in `docs/archive/CHANGELOG-5.1.0-5.1.4.md` (GitHub repository).

## 3.5.21 – 3.5.40

Archived in `docs/archive/CHANGELOG-3.5.21-3.5.40.md` (GitHub repository).

## 3.5.9 – 3.5.20

Archived in `docs/archive/CHANGELOG-3.5.9-3.5.20.md` (GitHub repository).

## 3.4.22 - 2026-10-07

**Windows: `.sh` hooks no longer deny every Edit/Write/Bash.**
- `.sh` hooks are now launched through Git for Windows bash: `UKIT_BASH_BIN` → `CLAUDE_CODE_GIT_BASH_PATH` →
  default Git install paths → absolute `PATH` entries. WSL's `bash.exe` and a cwd `bash.exe` are never used.
- On Windows a `.sh` hook whose bash cannot be found or started is reported as `spawn-unavailable` and warned
  instead of denying every Edit/Write/Bash. POSIX behaviour is unchanged; timeouts, real blocks, missing gate
  files and `block-dangerous.sh` stay fail-closed.
- `ukit doctor` flags Windows hook launch failures.
- `*.sh` is pinned to LF (repo `.gitattributes` and a shipped `.claude/.gitattributes`) so a CRLF checkout cannot
  break hook scripts. Troubleshooting added to `docs/INSTALL.md`.

## 3.4.14 - 2026-10-04

**New `advisor-plan` skill, a create-session write-scope guard, and a deliberate-future queue contract.**
`advisor-plan` turns an advisor opinion, reference document, roadmap or replan request
into a plan and nothing else (planning-only; it never implements). It builds a requirement
LEDGER where every row is dispositioned (`feasible`/`adapted`/`deferred`/`blocker`),
backed by feasibility evidence read from the current source and `git log`/`diff`/`status`;
drafts 2-3 candidate plans and scores them before picking one; gives every task detailed
TDD test cases (happy, edge, error) instead of "tests pass"; and applies a queue
threshold — at most 10 active tasks, the rest become queued blueprints. Ledger coverage
means rows dispositioned, not implemented.

- **Create write-scope guard.** While a session's latest handoff intent is `create`
  (`/ukit:handoff-create`), `handoff-model-guard.sh` (`createScopeVerdict`) allows docs
  and test files only and blocks source/config/hook/agent/skill/command/`AGENTS.md`
  writes. Claude Code is enforced through the PreToolUse `Edit|Write` and `Bash` chains;
  omp is enforced for the tools its bridge maps (`apply_patch`/`ast_edit` → `Edit`);
  Codex has no pre-tool hooks, so the scope is advisory only (instruction-mediated) and
  is not enforced. Patch-body edits (`*** Update File:`, unified-diff headers) are parsed
  for their targets. Known gaps: the shell check is a regex, not a parser, so writes via
  `node -e`, `python -c`, `ruby -e`, `wget -O`, `tar -x`, `unzip`, `git pull|switch|worktree add`, git aliases, `eval`/`bash -c` indirection and similar slip through, and a `>` or
  the word `install` in an argument can block a harmless command; a missing transcript
  fails open silently and an inconclusive intent scan fails open with a systemMessage.
  Kill switch: `handoff.createScopeGuard`.
- **Automatic routing.** A deterministic EN/VN classifier (`classifyAdvisorRequest`, three
  identical copies) force-loads `advisor-plan` into the first active-skill slot for advisor /
  reference / replan hand-offs and explicit "plan this task" requests; implementation orders
  that merely mention a plan or advisor do not load it. Known gap: `unic-decision` is not
  consulted for this recognition (its `route.intent-kind.v1` has no advisor value); wiring it
  in is queued follow-up work.
- **Deliberate-future queue.** Queued blueprints under `docs/AI_HANDOFF/queued/<slug>/`
  may carry `QueueIntent: deliberate-future`, `QueueOrder`, `QueueDrain` and
  `QueueSource` in their `HANDOFF.md` header. `/ukit:handoff-fullstack` reports them as
  `Backlog: <slug>` instead of folding them into the current cycle (an explicit slug
  drains one); blueprints without the header keep the legacy fold-in behaviour. No new
  INDEX status was added.
- **Route catalog.** `advisor-plan` (order 12.15) with a matching `advisor-plan-skill`
  manifest item. `classifyAdvisorRequest` stamps `advisorIntent` (`advisor` | `reference` |
  `replan`) on the route summary in English and Vietnamese (diacritics folded; "advisory
  lock", "legal advisor" and bug-fix-verb prompts stay null); mirrored in `taskRouting.js`,
  `route-task.mjs` and `skill-router.sh`.
- Docs: `docs/HOST_CAPABILITY_MATRIX.md` gains a per-host "Create write-scope guard
  (C94)" note; `STATUS.md`, `CODE_MAP.md` and `skill-audits/advisor-plan/` updated.
  Tests: `advisorPlanSkill`, `createScopeGuard`, `advisorReleaseDocs`, `advisorIntentRouting`,
  `advisorStatusDocs`, `routeCatalog`.

## 2.5.0 - 2026-09-18

C20 feature release (14 handoff tasks + 3-lane review): project-owner instructions via a
seeded root `PROJECT_IMPORTANT.md`, delivered once per context epoch on every supported
host.

- **`PROJECT_IMPORTANT.md` seed-once ownership**: `ukit install` creates the file only
  when missing (`mergeStrategy: skip`, exclusive `'wx'` create, `lstat`-based existence);
  it is never rewritten, merged, chmodded, tracked in `install.json.files`, or deleted —
  reinstalls preserve it byte-for-byte, and delete + reinstall re-seeds.
- **Once-per-epoch injection**: Claude Code `SessionStart` (including
  `source:'compact'` post-compact) and omp `session_start`/`session_compact` (steer only
  — exactly one copy per epoch) render the file into advisory context; Codex and OpenCode
  get a static read-the-file pointer in `AGENTS.md` (pointer, not runtime delivery).
- **Bounded deterministic render** (`src/core/projectImportant.js` + installed-runtime
  mirror): 6,000-Unicode-code-point limit with an explicit oversized warning, strict
  UTF-8 decode (malformed input is never injected), BOM excluded from count and body,
  `O_NOFOLLOW`/`O_NONBLOCK` open so symlinks/FIFOs/devices are never followed or hung on,
  and a byte-identical envelope (no volatile metadata) for identical input.
- **Fail-closed secret gate** (`src/core/sensitiveValueScanner.js`): the exact body to
  be injected is scanned for high-confidence secret shapes; blocks report labels only —
  never a value, excerpt, or hash.
- **Uninstall backup**: `ukit uninstall` backs the file up to a sibling
  `PROJECT_IMPORTANT.md.ukit-backup[.n]` at project root (`COPYFILE_EXCL`, bounded suffix
  walk, byte-identical reuse, dry-run plans only) and aborts before any managed deletion
  if the backup cannot be made.
- **Honest-status surface**: `ukit status`/`ukit doctor` report per-check remediation
  classes (`owner-action`/`install-repairable`/`advisory-host-limit`) and label local
  prompt-cache stats as `Local p-cache` — provider telemetry is reported `unknown`, never
  zero.

## 2.2.1 - 2026-08-22

UKit gains a fourth runtime and loses one. omp (Oh My Pi) reaches full parity with the Claude Code workspace — same agents, same skills, same hooks, same `/ukit:*` commands — and the Antigravity adapter, unused and unmaintained, is gone. The parity is deliberate rather than incidental: the port reuses the existing `.claude/` assets wherever omp's discovery can already reach them, so there is one source of truth per capability, not two that drift.

### Added

- **omp (Oh My Pi) adapter — `ukit install --tools=omp`** (alias `--tools=oh-my-pi`).
- **All six shared agents ported to omp's task-agent contract**: `bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`, `ukit-small-task-maintainer`, `ukit-vision-analyst`.
- **UNIC model names survive the port.** `.omp/config.yml` ships `modelRoles` with all four lanes intact:
- **Hook bridge — one source of truth, two runtimes.** `.omp/hooks/pre/ukit-bridge.js` is an omp hook factory (`export default function hook(pi)`) that translates omp's events into the Claude Code hook JSON shape and then executes the **existing** `.claude/hooks/*.sh` scripts. The 20 shell hooks are not duplicated, forked, or rewritten for omp; a fix to one fixes both runtimes.
- **Auto-compact parity.** `compact.agentContext.targets` gains an `omp` entry using `mode:
- **`agent-code-reviewer` manifest item.** `templates/.claude/agents/code-reviewer.md` had shipped as a template with no manifest item since it was introduced, and `autoDiscoverTemplates:

### Changed

- **`/ukit:*` commands are phrased for whichever runtime is reading them.** The command bodies no longer assume Claude Code's spawn mechanics;
- **`ukit status` reports `Oh My Pi (omp)`** and checks `.omp/config.yml`; the Antigravity row is gone.
- **`.omp/` is TCC-protected** (`applyPlan.js`) and **git-ignored** by the managed `.gitignore` block, alongside `.claude/` and `.codex/`.

### Removed

- **The Antigravity adapter.** `templates/.antigravity/`, `templates/adapter-presets/antigravity/`, the five `multi-antigravity-*` manifest items, its entry in `src/cli/adapters.js`, and every user-facing mention — in `README.md`, `QUICK_START.md`, `docs/PROJECT.md`, and in the installed workspace itself: `AGENTS.md`, `.codex/README.md` and the four `/ukit:handoff-*` command files all named Antigravity as a tool you could use. `--tools=antigravity` now fails fast with `Antigravity has been removed as a UKit adapter.` plus the list of adapters that do exist, rather than silently installing nothing.
- **Legacy cleanup is retained, not removed.** `ukit uninstall` still cleans `.antigravity/`, and `.antigravity/` keeps its TCC protection, because a stale pre-2.2.0 install still has the directory.

### Fixed

- **Deselecting omp no longer orphans its agents.** `OPTIONAL_ADAPTERS`' `managedPaths` listed `.omp/agents` as a single entry, copying the shape of Codex's `.codex/agents`.
- **The `--tools=antigravity` regression test was passing vacuously.** It asserted on a directory the install pipeline had never been pointed at, so the "no partial write" half would have held even if the error path did write. It now runs the real `bin/ukit`, and checks the exit code, the stderr text, the absence of a stack frame, and that not even the always-on `.claude/` adapter was written.

**Known gap:** omp was not installed on the machine this release was built on. Every omp assertion in the test suite is against the generated `.omp/` tree and the bridge module's shape — the packed-tarball test confirms `templates/.omp/**` actually publishes, but nothing here observes omp's runtime behaviour. The three open verification items (does omp emit `session_start` on a post-compact continuation; omp's real base-URL key; omp's real auto-compact-window key) are recorded in `docs/AI_HANDOFF/tasks/TASK-008.md`.

Entries for 3.5.41 through 5.0.15 are archived in the repository at `docs/archive/CHANGELOG-3.5.41-5.0.15.md`. Entries for 3.5.1 through 3.5.8 are archived in the repository at `docs/archive/CHANGELOG-3.5.1-3.5.8.md`. Entries for 3.4.76 through 3.4.85 are archived in the repository at `docs/archive/CHANGELOG-3.4.76-3.4.85.md`. Entries for 3.4.0 through 3.4.50 (except 3.4.14 and 3.4.22) are archived in the repository at `docs/archive/CHANGELOG-3.4.0-3.4.50.md`. Entries for 2.7.0 through 2.8.0 are archived in the repository at `docs/archive/CHANGELOG-2.7.0-2.8.0.md`. Entries for 2.5.1 through 2.6.11 are archived in the repository at `docs/archive/CHANGELOG-2.5.1-2.6.11.md`. Entries for 3.0.0 through 3.3.3 are archived in the repository at `docs/archive/CHANGELOG-3.0.0-3.3.3.md`. Entries for 2.1.0 through 2.2.16 (except 2.2.1) are archived in the repository at `docs/archive/CHANGELOG-2.1.0-2.2.16.md`; entries for 1.0.0 through 2.0.7 at `docs/archive/CHANGELOG-1.0.0-2.0.7.md` (neither is shipped in the npm package).
