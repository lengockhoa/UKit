# Changelog

All notable changes to UKit are documented here.

## 5.2.36 - 2026-12-10

### Per-requirement trace for the remaining 14 V5 rows, audited; first gap-closing batch
- V5-05..V5-11 and V5-13..V5-19 are now mapped requirement by requirement from the combined master (`UKit-v5-ALL-PROMPTS.txt`) instead of row-wide seeds. Every `done` claim was then audited against the cited test body; 241 of 646 (37%) were downgraded to `partial` with a per-item reason (only part of the sentence covered, a nearby concept, a test that supplies the outcome itself, or a condition never exercised).
- Rust/Cargo (V5-16): an interface change in a library crate now also plans `cargo test -p <dependent>` for workspace crates that depend on it by path; a missing cargo/rustup toolchain is reported as "cargo toolchain unavailable" with the next step instead of a run with zero failures. New decision record `docs/release/v5-16-native-boundary.md` compares a prebuilt CLI with a Node-API binding and states that no head-to-head benchmark was run.
- Memory (V5-17): recall diagnosis redacts the echoed query, so a secret typed into it never appears in the output.
- Decisions (V5-14): owner confirmations can offer 2-6 options and bind the reply to the selected option id (a refusal declines the whole choice; naming none or several stays ambiguous); options excluded under actual constraints never enter the comparison; the choice and its receipt record the score difference; `explainMissing()` states why a new grant is needed (superseded candidate, other version).
- Routing (V5-05): an owner-preferred substitute (`orchestration.routeFallback.substitute`) is honoured when the tier is allowed and available. Rust skill (V5-06) gains review/compatibility guidance (semver, MSRV, features, `--locked`) and defers `cargo publish` to the release authority path.
- Mission intake: a do-not-run pronoun ("this", "these", "it", "them") points at the next fenced block only when nothing but punctuation follows it, so "Do not run these tests in CI:" keeps the fenced requirements.
- Release/control (V5-08..11): the staged-release publish intent records channel and integrity, and a differing integrity at an existing version is reported as a precise conflict (no publish); a disagreeing duplicate job result is reported as `conflict: {recorded, received}` and never applied. New tests cover controller takeover fencing, owner STOP across sessions, late results after STOP and resume re-evaluation, plus prebuilt recovery and pending-confirmation persistence.
- Sol advisor (V5-07): the advice packet binds the worktree path and the advisor configuration, states the English working language, and the rendered advice is labelled as optional critique, not the required review or completion gate. New tests cover routing presets/tier keys and Rust detection from real manifests (V5-05, V5-06).
- Ledger: 1177 done, 10543 partial, 59 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.35 - 2026-12-10

### Mission intake and normalization: 10 open V5 requirements built (V5-01, V5-20)
- Normalized (English) prompt representations are now requested through a reservation: `requestNormalized` writes an exclusive intent file before invoking the producer, so concurrent workers make one call and all receive the same accepted result (or wait on it); a reservation without a result stays `pending` until stale instead of triggering a blind second call, and a stale reservation is taken over by exactly one requester (per-generation takeover lock; verified with 5 racing processes); an accepted result whose acknowledgment was lost is reused on retry (V5-20 283/284/285/364). Cached results carry their mission id and are refused for any other mission, even with the same digest (V5-20 386).
- Agent-side translation follows the same rule: `ukit mission normalize --prompt P-n --reserve` elects one translator; other workers are told it is pending or already stored and must not translate again; storing with `--file` releases the reservation. The CLI reservation is taken over only after 30 minutes (a long master can take minutes to translate); stored results are written via temp file + link, so a reader never sees a partial record (volumes without hard links fall back to an exclusive write). The subagent brief now reserves first. Works the same on Claude Code, Codex and omp (CLI + plan state, no new hook).
- A stored master is read only by its own mission: presenting another mission's record or digest is refused (V5-01 265). A closed fenced block that is an example (a code/shell language tag, or the line just before it is an example label such as "Example:", "E.g.:", "Ví dụ:" or a do-not-run instruction that points at the block, such as "Do not run this:" or "Đừng chạy lệnh sau:"; ordinary words like "theo mẫu sau:" and unrelated clauses like "but do not run migrations in prod:" are not cues) no longer becomes requirements or tasks, and a bare label line before it is dropped too; a plain or `text` fence (often the pasted master itself) keeps every requirement and only the fence markers are dropped (V5-01 305). A retry after a crash between the long-prompt side-file write and the journal append reuses the persisted source instead of duplicating it (V5-01 345, partial: dispatch-time interruption not covered).
- An appendix/attachment referenced by a master but unreadable at intake is recorded as missing material on the same mission; when it appears, the next capture ingests it into the same mission and goal, linked under the requirement that referenced it (same workstream, `extends`), and records which requirements and tasks it unlocked (`material.available` event) (V5-01 302/304/307). An appendix whose ingestion fails stays missing and is retried; project config/lock/dot files, secret/credential names and key files are never adopted as material.
- Ledger: 811 done, 10950 partial, 23 open, 5 n/a; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.34 - 2026-12-10

### Per-requirement re-map of V5-01..04, V5-12, V5-20 (ledger only, no runtime change)
- The six rows rewritten by the owner's combined master (`UKit-v5-ALL-PROMPTS.txt`) were re-mapped requirement by requirement instead of one row-wide `partial` seed: each requirement now cites a commit or a named test when `done`; `partial`/`open` items carry a gap (the missing behaviour, the audit reason, or — for 33 V5-03 items — that no specific test exists for the named topic).
- Every `done` claim was then audited independently against the cited test or commit. Claims whose evidence covers only part of the requirement, would still pass with the feature broken, cite a nearby concept, or are process instructions without product evidence were downgraded (about 31-44% of claims per row). Each downgraded item carries the auditor's specific reason as its gap; a release review then sampled ~75 remaining done claims and downgraded 6 more (V5-03/117, V5-04/322, V5-04/408, V5-12/309, V5-12/409, V5-12/449). Partial items without any specific evidence say so and name their topic.
- Result (done/partial/open): V5-01 35/453/12, V5-02 44/447/9, V5-03 113/387/0, V5-04 57/442/1, V5-12 26/474/0, V5-20 17/473/10. Ledger total 801 done, 10949 partial, 34 open, 5 n/a; `trace-master verify` PASS (every ref resolves).
- CHANGELOG 5.2.16-5.2.20 moved to `docs/archive/` (package size budget).
- Not all conditions pass: open items are features that are not built yet, and partial items still lack per-requirement proof or live multi-host runs.

## 5.2.33 - 2026-12-10

### Next-step trace (Goal 22 H019)
- The mission plan now keeps a trace that links each recorded Next step to the action actually executed and its result: `ukit mission plan next "<new next>" --verified "<what ran>" [--result ok|fail]` appends `{next, executed, result}` to `st.trace` (newest 20 kept). `ukit mission plan trace` prints it; `plan show` and the restore PLAN section show the last step. No hook is added; it works the same on Claude Code, Codex and omp because it is plan state written through the CLI.
- The plan fold cache version is bumped so an existing snapshot is rebuilt once and earlier steps are not lost. An unknown `--result` value, a bare `--result`, or `--result` without `--verified` is refused (`invalid-result`) without writing anything. Steps recorded by 5.2.32 (no result field) are shown as `unknown`, never assumed `ok`. A recorded Next is linked to at most one executed step; a later step without a new Next is traced as having no recorded next.
- Ledger: G22-H019 is now done (Goal 22: 293 done, 5 n/a).

## 5.2.32 - 2026-12-10

### UKit update reminder
- When the project's installed UKit (`.claude/ukit/.ukit/install.json`) is older than the npm `latest` of `@ngockhoale/ukit`, the agent gets a `[ukit-update]` line naming both versions and asking the user to run `ukit update`. The agent copies that line to the end of its final report. It only reminds and never updates anything itself.
- Cheap by design: the prompt path only reads two small cached JSON files (about 2 ms). The npm lookup is one GET to the registry, done by a detached background child at most once per `updateCheck.intervalHours` (default 24) per machine, with a 5 s timeout. The result is cached in `~/.ukit/cache/update-check.json`. When offline it stays silent and retries after an hour. It is skipped under CI and the test runner.
- The reminder is shown once per session. Delivery: Claude Code via the existing `shell-watch` UserPromptSubmit step, omp via the same step on `before_agent_start`, Codex via `ukit mission restore`. No new hook registration. The prompt-injection cap never trims the line. Disable with `updateCheck.enabled: false` or `UKIT_UPDATE_CHECK=0`.

### Release tooling and evidence
- Goal 22 scenario 1 (update on Windows) is now proven on real Windows: the manual `registry-consumer.yml` workflow installs the previous version from the public npm registry, writes a user setting, runs `ukit update`, and checks that the upgraded CLI starts and still reads the setting. It runs a plain path and a spaced Vietnamese path (`Người dùng UKit`, `Dự án thử`) on win32-x64, win32-arm64 and linux-x64 (run 48487315874, 17/17 checks each).
- `trace-master.mjs` reads the Goal 22 checklist format (`- [ ] G22-NNN · …`, hook appendix `G22-HNNN`) and adds an `na` status that requires a written reason. The owner report labels it KHÔNG ÁP DỤNG. The ledger carries all 298 Goal 22 items: 292 done, 1 partial (H019), 5 n/a (246-250).
- UVE measured on a green run with the gate open (darwin-arm64, `uve-evidence/measured-run-2026-12-10.json`): after a one-line edit to a leaf module, native impact proved 325 of 1242 test files unaffected and skipped them. 917 files ran, all PASS, and wall time went from 1829 s to 1464 s (-19.9%) against the full run just before. This is one sample on one host. Cached reuse was 0, because tests that start a child process or use a non-literal dynamic load are never cacheable. Ledger UVE 484 is now done; 500 and 800 stay open.
- Review follow-ups: a checklist-only Goal 22 extract with fewer than 50 items still parses as checklist ids; `registry-consumer.mjs` checks `git init`; G22-H046 also cites the failure-path test; `uve.md` now says the gate opened in 9ea9fa16 and 5.2.32 is the first release that ships it open. CHANGELOG 5.2.11-5.2.15 moved to `docs/archive/`.
- `worktreePreflight` test teardown no longer flakes with ENOTEMPTY: removal is retried with a deadline, the test children do not start the background embedding writer, and every spawned process has a timeout.

## 5.2.31 - 2026-12-10

### Goal 22 — finish the user's prompt instead of handing work back
- Balanced/free-run/vibecode autonomy no longer turns a risky task whose only verification is a broad run into `next: ask-user-confirmation`; Claude runs it itself (once, batched) and reports. Conservative autonomy keeps confirm-first, on every engine: the `route-task.mjs` CLI used by Codex/omp now reads `autonomy.level` from the project config, and its cached route and verification plan are keyed by that level. The managed instruction now says a broad run you need is yours to run; ask only for missing access or a choice with a material consequence.
- An order to make something faster ("làm test chạy nhanh hơn", "giảm thời gian test", "speed up the build") routes to the performance playbook even before a number is stated; step 1 builds the baseline. Questions ("tại sao chậm?") and vague reports still route to investigation. "Faster" that describes a deliverable ("add a faster CSV export", "migrate to vite for faster builds", a README note about the faster build) or a config time ("token expiry time") keeps its previous route. The playbook now splits test-suite time (setup, worker startup, slow batches, limits), keeps a selected/cached run's own denominator, and requires recommendations to name the measured bottleneck, gain, tradeoff and next discriminating measurement.
- Owner STOP phrasing: "STOP, dừng lại ngay", "stop, don't continue" and "dừng lại, đừng tiếp tục" are recognised as STOP (missed since 3.9.2); "stop, don't continue the release but fix a.js" stays a task.
- Mission restore: the dedupe pointer that a same-id resume or a compact without a new checkpoint receives still names a standing owner STOP and the durable plan's next step, so a fresh context window does not lose them.
- Short prompts (the laptop flow: one task per prompt, follow-ups as new prompts): a short Vietnamese prompt (≤500 chars, ≤3 lines) is read directly instead of asking for a `ukit mission normalize` round-trip, and is told to complete its task this turn. The Vietnamese final-report line adds: a detail the prompt leaves out but the code, docs or conventions imply is filled with a sensible default stated in one line, not handed back. Long multi-part masters keep the one-shot normalization.
- No hook was added: the installed chain keeps the same 23 registrations as 5.2.28 and the retired Stop coordinator is not recreated. Evidence: `docs/release/goal22/results.md`.

## 5.2.30 - 2026-12-10

### Release tooling
- UVE gate supersede rule `fixed-and-cleared-v1`. A confirmed shadow miss is never deleted from the ledger. It stops closing the gate only when all three hold: a reviewed `uve-evidence/supersede-*.json` declaration (platform, evidence id, mutation, missed tests, fix commit, cause), git proof that the miss predates the fix, and a clean rerun of the identical mutation on the same platform at a commit that contains the fix. Anything it cannot prove keeps the miss counted. `gate.json` records each retired miss with its proof.
- The shadow harness records a `mutationDigest` (sha256 of what each mutation changes) on every result, so a redefined mutation can never clear an old miss.
- Editing `uve.mjs` changes the gate `rulesHash`, so all earlier shadow evidence (runs 48440246895 and 48447047988) no longer counts; the gate stays closed until a new `isolation-rerun-v3` shadow run under this rule.

## 5.2.29 - 2026-12-10

### Fixes
- Windows: a lock directory that another process is still deleting makes `mkdir` fail with EPERM/EACCES instead of EEXIST. `withAsyncLock` now treats that as lock contention and waits, so concurrent state updates are no longer lost on win32 (found by the UVE shadow run). Other platforms still throw on EPERM.

### Release tooling
- UVE shadow miss rule `isolation-rerun-v3`: baseline and mutated reruns are interleaved and every rerun records its failing cases; the gate counts only evidence produced under the current rule.
- `trace-master.mjs report` writes an owner report that copies the combined master and adds a status line under every requirement. Trace seeds are bound to the master capture they were written for.

## 5.2.28 - 2026-12-10

### Features
- `verify-release --post-publish` also checks the `latest` dist-tag and that the published tarball integrity equals a local pack of the candidate (V5-01/V5-02).
- Route failures: a bare `403` in test or log text is no longer read as `permission-denied`; only `403 Forbidden`, a JSON error code or an API-error context counts (V5-05).

### Tests
- Dispatch slot race + goalId (V5-04); accept lifecycle (V5-03); appendix closure (V5-02); `ukit update` keeps owner files byte-identical (UVE).

## 5.2.27 - 2026-12-10

### Features
- `schedule-report --evidence` shows the dispatch and heavy-job caps recorded on dispatch events; older journals read UNKNOWN (V5-04).
- Observed route failures: model-not-found records `missing-model`, a 403/permission refusal `permission-denied`; only quota/capacity opens a quota delay (V5-05).
- Release closure needs registry proof, plus consumer proof when a consumer/update test is required; a bare publish receipt no longer closes it, also for existing missions (record `--verified-ref`). `mission plan release --consumer-ref` (V5-10).
- A late `unic-decision` answer is refused (`controller-changed`) when the controller lease changed before accept (V5-03).
- Benches: mission intake timing (V5-01); per-agent failure class in the parallel-agents bench (V5-12).

### Tests
- A33 global update from 5.1.0, A38 proof kinds, accept fence, intake perf; store test deflaked.

## 5.2.26 - 2026-12-10

### Features
- Quota waits are recorded automatically: a dispatch that fails on quota or capacity opens a delay, and the next successful dispatch closes it. Works on the Claude hook and the Codex/omp CLI path (V5-19).
- Approval waits are recorded automatically on Claude Code through a Notification hook: a permission prompt opens the delay and the next tool call or prompt closes it. Codex has no such hook and stays manual (V5-19).
- A slow `unic-decision` answer that lands after the prompt was routed now applies at the next PreToolUse of the same prompt, from the cache only and through the same accept policy. A different prompt never receives it (V5-03).
- `ukit mission guard "<command>"` refuses `git commit/push/tag` and `npm/yarn/pnpm publish` while an owner STOP stands, and refuses a publish while the plan's release gates are unmet. Codex instructions now require it before those commands. It is instruction-enforced: nothing blocks a direct command (V5-09).
- Owner STOP names background jobs that are still alive (UKit cannot kill them) and settles jobs whose process is gone (V5-09).
- `ukit mission restore` lists every child dispatch with its state, task, revision, a STALE mark when the task was steered after launch, and the next action. A new session after compaction shows the mission goal from the previous session (V5-01).
- `ukit mission schedule-report --evidence [--json]`: per-dispatch lane, tier, heavy flag, declared files, start/end, outcome and denial, plus peak concurrency, heavy-cap hits, same-file denials, queue waits and idle gaps. Anything not recorded reads UNKNOWN (V5-04).
- `ukit mission metrics --compare <a> <b> [--json]` diffs two recorded runs (mission ids or saved `--json` files) as candidate minus baseline (V5-02).
- `ukit mission dispatch start` accepts `--task T-n`.
- The session controller lease now also fences every plan write and evidence writes (`ukit mission plan …`, `ukit mission verify`, playbook-reply evidence). It stays opt-in: with no lease nothing changes (V5-08).

### Fixes
- Codex recovery never records a sub-agent call made before the last goal close, even when a newer goal is active (it would hold a slot in that goal with its old start time).
- Evidence recorded as `UNKNOWN` or `unavailable` no longer verifies an acceptance criterion; `ukit mission verify` refuses it with the reason (V5-10 A38).
- Playbook routing: a negated release word ("do not publish") no longer adds the release playbook, and "update X to fix the crash" resolves to bug-fix instead of an ambiguous list (V5-06).
- Reply-contract checks match a section anchor only at a word start, so "unverified" no longer satisfies "verified" (V5-06).
- The dead-module audit follows string-referenced callers (`path.join`, template paths, hook entries) and the template runtime, so a module with a rare live caller is never reported as removable (V5-13 A23).

### Docs
- `docs/pstack/UNIC_DECISION_SPEC.md` §10.1 lists every advisory decision key with its reason; advisory keys never override STOP, permissions, safety or release gates.
- New scenario and journey tests: A02/A03 restore, A08 playbook, A14 Sol review, A20/A26 playbooks, A22 repeated failure, A23 removal candidate, A31 quota and approval delay, A33 memory survival across a real 5.2.24 → current update, A38 claim audit; held-out corpus overlap guard; UVE unused-export guard.
- V5 trace ledger updated with the new evidence; remaining gaps stay `partial`.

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
