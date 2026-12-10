# Changelog

All notable changes to UKit are documented here.

## 5.2.36 - 2026-12-10

### Gap-closing waves 2-4 (about 950 more requirements proven against their sentence)
- Mission control (V5-08/09/10): receipts carry their origin (task, job, worktree, revision) and a receipt from another task is refused with the rejected association kept; evidence records the producing session and controller generation, so takeover fencing refuses an old controller's dispatch or result; a job end reporting a different executed scope than requested is recorded as a failure with both scopes; a concurrent `jobStart` that loses the dedupe race no longer starts a second plan job; a late worker result after STOP is kept next to the stopped disposition (`--reported`); closure names each blocker's cause and resume trigger; a historic release mention is recorded as inapplicable instead of opening a publish obligation.
- Release guard: `pnpm --filter x publish` and other publish forms with valued flags are gated; the publish decision records package, channel, effect and git source.
- Safety: safe-patch refuses writes through symlinks that escape the project root; prune refuses non-canonical ledger paths outside the retirement scope.
- Rust/Cargo (V5-16): Cargo.lock and toolchain files key the cached verification plan; vendored or excluded crates use `--manifest-path`; workspace-inherited and table path dependents are planned; the cargo batch report attributes failures to real files; a long verification fingerprint is stored as a digest so resumable records stay valid.
- Memory (V5-17): hits carry trust tier and authority (verified = governing, legacy = unendorsed); recall is restricted to the task scope; recall diagnosis shows supersession reason and replacement.
- Sol advisor (V5-07): each call records its packet revision and prompt revisions and stores a scrubbed question; resolved findings reopen when the requirement changes, with per-finding history.
- Routing (V5-05): `orchestration.routeFallback` route classes, reasons and provider references are validated; the role flow records why a role was reordered. Decisions: a rejected option is never selected.
- Index (V5-18): deleting a code file no longer leaves stale symbols after a full rebuild. Observability (V5-19): audit-only route rows no longer claim `telemetry_complete`.
- Review follow-ups: a job success that omits its executed scope when one was requested is kept with `executedScope: unknown`; safe-patch re-checks the real path right before writing (a symlink swapped in meanwhile is refused); a Cargo plan names dependent crates beyond its bound instead of dropping them; a reply opening with a stand-alone refusal ("no, GCS") stays ambiguous instead of selecting the named option.
- CHANGELOG 5.2.26-5.2.35 moved to `docs/archive/CHANGELOG-5.2.26-5.2.35.md`.
- Ledger: 2126 done, 9595 partial, 58 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

### Per-requirement trace for the remaining 14 V5 rows, audited; first gap-closing batch
- V5-05..V5-11 and V5-13..V5-19 are now mapped requirement by requirement from the combined master (`UKit-v5-ALL-PROMPTS.txt`) instead of row-wide seeds. Every `done` claim was then audited against the cited test body; 241 of 646 (37%) were downgraded to `partial` with a per-item reason (only part of the sentence covered, a nearby concept, a test that supplies the outcome itself, or a condition never exercised).
- Rust/Cargo (V5-16): an interface change in a library crate now also plans `cargo test -p <dependent>` for workspace crates that depend on it by path; a missing cargo/rustup toolchain is reported as "cargo toolchain unavailable" with the next step instead of a run with zero failures. New decision record `docs/release/v5-16-native-boundary.md` compares a prebuilt CLI with a Node-API binding and states that no head-to-head benchmark was run.
- Memory (V5-17): recall diagnosis redacts the echoed query, so a secret typed into it never appears in the output.
- Decisions (V5-14): owner confirmations can offer 2-6 options and bind the reply to the selected option id (a refusal declines the whole choice; naming none or several stays ambiguous); options excluded under actual constraints never enter the comparison; the choice and its receipt record the score difference; `explainMissing()` states why a new grant is needed (superseded candidate, other version).
- Routing (V5-05): an owner-preferred substitute (`orchestration.routeFallback.substitute`) is honoured when the tier is allowed and available. Rust skill (V5-06) gains review/compatibility guidance (semver, MSRV, features, `--locked`) and defers `cargo publish` to the release authority path.
- Mission intake: a do-not-run pronoun ("this", "these", "it", "them") points at the next fenced block only when nothing but punctuation follows it, so "Do not run these tests in CI:" keeps the fenced requirements.
- Release/control (V5-08..11): the staged-release publish intent records channel and integrity, and a differing integrity at an existing version is reported as a precise conflict (no publish); a disagreeing duplicate job result is reported as `conflict: {recorded, received}` and never applied. New tests cover controller takeover fencing, owner STOP across sessions, late results after STOP and resume re-evaluation, plus prebuilt recovery and pending-confirmation persistence.
- Sol advisor (V5-07): the advice packet binds the worktree path and the advisor configuration, states the English working language, and the rendered advice is labelled as optional critique, not the required review or completion gate. New tests cover routing presets/tier keys and Rust detection from real manifests (V5-05, V5-06).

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
