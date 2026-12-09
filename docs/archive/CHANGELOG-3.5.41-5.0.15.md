# Changelog archive: 3.5.41 through 5.0.15

Moved out of CHANGELOG.md to keep the npm package under its size ceiling. Not shipped in the npm package.

## 5.0.15 - 2026-12-07

- Ships 5.0.14 as well: 5.0.14 was committed and tagged locally but never pushed or published.
- Instruction audit path: the `skill-evaluation` playbook gains an "Instruction audit" branch (inventory → classify → land the check → pre-register A/B/C → apply the rule), kept under the 2400-char injection cap; details live in `docs/INSTRUCTION_AUDIT.md`.
- Routing: English and Vietnamese requests to audit AGENTS.md/CLAUDE.md/skills/playbooks/agent rules/instruction context select `skill-evaluation`; bug-fix, verification, release, session resume and incidental skill mentions keep their routes (`tests/index/playbookInstructionAuditRouting.test.js`, owner prompt as fixture).
- `yarn audit:instructions inventory|scorecard`: inventory of the agent-facing surface (bytes, labelled token estimate, origin/mirror, owner, delivery) and the registered pruning rule (`src/core/experiments/scorecard.js`: per-task winner, failed probe never compensated by score, inconclusive propagates).
- Checks replacing prose: playbook delivery budget (every built-in playbook body fits the injection cap, so steps and Reply are actually delivered) and playbook reference lint (referenced files/commands exist). `autonomous-run.md` tail that was being truncated and a stale `deliberation.js` reference fixed.
- Audit report `docs/audits/instruction-audit-2026-12-07.md`: 18-run blinded A/B/C evaluation (2 tasks × 3 arms × 3 reps). Registered rule → overall inconclusive (T1 no eligible arm; T2 minimal arm sufficient), so no bundle-level guidance removal.

## 5.0.14 - 2026-12-07

- Bare `/sol-review` now works in Claude Code: install writes `.claude/commands/sol-review.md` (same template as `/ukit:sol-review`); typing `/sol-review` previously gave "Unknown command" (V5-01).
- Playbook selection: tiny-fix lane gets no playbook; a concrete change order nobody claims falls back to the lane's playbook (local-fix → bug-fix, local-build create → small-feature, shared-edit → feature-implementation, map-impact → migration/investigation); wider investigation/forensics triggers; questions and pre-release checks never route to `release`. Owner-reviewed held-out corpus: playbook 46.7% → 83.3%, lane 91.7% unchanged (V5-03/V5-14). Caveat: the 46.7% → 83.3% figure was measured after tuning against that set, so it is not an untouched estimate; a fresh held-out set is needed. After the review fixes (local-fix fallback now requires a defect signal) the same set scores 80.0%.
- Held-out route labels reviewed by the owner (49 confirmed, 11 corrected) (V5-03/V5-14).
- omp: background bash jobs end from the observed `async-result` completion notice (`message_end`, `details.jobs[]`) (V5-08).
- Decision registry: every advisory-only key carries an `advisoryReason`; the registry validator rejects one without it (V5-03).
- Native prebuilds rebuilt for all 8 targets from current source with a local Rust toolchain (fmt/clippy clean, `cargo test` 18/18; macOS + Linux binaries handshake-verified; Windows built, not executed) (V5-16).
- Test hardening: router latency retry is counted and bounded.

## 5.0.13 - 2026-12-07

- `/ukit:sol-review`: a bare `@word` (scoped package, decorator, handle) that is not a project file stays goal text; only an explicit `--master` path blocks when unreadable. Bash commit-credit scope uses the payload `cwd` binding too (omp); in-root `..name` files are no longer refused (V5-01, V5-15).
- Requirement source spans can cover 2–3 adjacent master sentences when a rewording spans them (V5-01).
- Worktree binding follows the hook payload `cwd` (Claude Code, omp bridge) before `process.cwd()`; fixes omp where hooks run from the project root (V5-15).
- Memory bench gold set gains 8 stale cases (supersede, forget, re-learn, edit): superseded/forgotten/edited entries never resurface; persisted index equals full rebuild (V5-17).
- Sol `runReview` calls are traced as `sol:plan|final|review` spans; background dispatch end span is locked by tests (V5-19).
- End-to-end test: owner STOP survives bare acknowledgements through the real router + gate; explicit resume lifts it (V5-09).
- Sol advise and review paths report a distinct `unavailable` status with `unavailableReason` (timeout / quota / auth / no-cli / error) instead of `failed`; exit code 3 and "NOT approval" unchanged (V5-07).
- Mission evidence without file hashes now goes stale when the candidate changes, but stays fresh when the verified diff is committed unchanged (content compare against the recorded HEAD); closure reports `candidate-changed` (V5-08).
- omp `bash` with `async: true` attaches as a mission job even when only the text ack (`Backgrounded as job bg_N`) is returned (V5-08).
- `/ukit:sol-review` accepts a master file (`--master <path>` / `@path`, confined to the project root) and journals the full text through the mission capture path; reworded requirements get an approximate source span (`kind:'approx'`, token overlap ≥ 0.6) (V5-01).
- Mid-sentence advisory clauses are attached to their requirement as suggestions instead of becoming binding (V5-01 / V5-06).
- Dispatch start writes goal activation + dispatch (+ end) as one batch: one fsync and one meta write (V5-12).
- `scripts/audit/dead-modules.mjs`: import graph from shipped entries; 0 unreachable modules (V5-13).
- Native: `cargo fmt` clean, clippy zero warnings, `cargo test` 18/18 on a real toolchain; source-index schema 12 → 13 so old Rust caches rebuild with const/macro rows (V5-16).
- Telemetry: agent dispatches and Sol advise calls are recorded as `work` spans on the session+goal trace (kept out of hook p50/p95); running dispatches are listed as pending (V5-19).
- A session running inside a linked git worktree with no handoff allocation binds writes to its own worktree (sibling writes refused, sibling commits not credited); main-checkout sessions unchanged (V5-15).
- Test hardening: Windows abnormal-termination (0x80000004) spawn retry in the sensitive-data guard test.

## 5.0.12 - 2026-12-07

- Faster subagent dispatch: the Agent PreToolUse lane lookup now asks the router for the execution mode only (`routeTask({modeOnly:true})`), skipping the code-index freshness check and the pasted-image probe it never used; dispatch stage p50 ~480 → ~135 ms on the bench (V5-12).
- omp background Bash jobs now attach to the active mission (start and end by host job id), and mission capture accepts omp payload shapes and `PostToolUseFailure` (V5-08).
- Sol candidate revision is content-based (untracked files hashed, not mtime); findings without a bound revision are re-checked instead of silently trusted (V5-07).
- Ad-hoc worktrees bind to the active mission when ownership is provable; otherwise they stay unbound with an explicit reason (V5-15).
- Direct (non-chain) hooks join the session + goal telemetry trace (V5-19).
- `yarn dead-code` (repo-only import-graph scan); removed the test-only `agentRuntime/completionGate.js` (V5-13).
- Same-turn accept: an explicit gateway abstain is cached so the detached pass does not ask twice; the detached refresh reuses the shared batch builder (V5-03 / V5-14).
- `scripts/native/build-all-local.mjs`: build all 8 native targets on one macOS dev machine (zigbuild for Linux, cargo-xwin for Windows) and stage them for `collect-prebuilds.mjs` (V5-16).

## 5.0.11 - 2026-12-07

- The Claude Code / omp hook path (`skill-router.sh`) now applies the accepted `route.intent-kind.v1` decision in the same turn. On a cache miss it asks the gateway inline through an async child, bounded by what is left of the hook deadline (minus a publish reserve) and by `decisionPlane.accept.hookInlineMs` (default 1500 ms); the child is killed at the deadline. A timely answer changes this route and is cached; a slow or failed one keeps the deterministic value, and the detached `--decision-shadow` pass fills the cache as before (it no longer asks a second time when the hook already cached an answer). `decisionPlane.accept.inline: false` restores cache-only. Default config (accept off) is unchanged (V5-03 / V5-14).

## 5.0.10 - 2026-12-07

- The last reply of a session is now checked against the active playbook's Reply contract: `mission-capture.mjs` runs on Claude Code `SessionEnd` and omp `session_stop`, records the same advisory `playbook-reply` evidence the next-prompt check records, emits nothing and never blocks; the check still runs once per reply, and a subagent's stop (omp) does not consume the parent's check. Codex has no hooks, so `ukit mission reply-check [--playbook <id>] --file <reply.md> | "<text>"` does the same check from the CLI (exit 1 when items are missing). The transcript reader now also understands omp session files and Codex rollout files (V5-06).

## 5.0.9 - 2026-12-07

- `ukit mission normalize` now fills `mapping[]` without an LLM call: the source master and its English representation are split into blocks (blank lines, headings, numbered items, fenced code kept whole), sections aligned by heading sequence (an added or dropped English heading does not shift later sections), blocks paired by label within their aligned section (lists restarting `1. 2. 3.` under each heading stay in place), then by labels unique in both texts, then by order, with exact line ranges. Each source block lists the literals (backticked code, paths, versions, ids, flags) missing from its paired English block (token-boundary match; bounded regex, ~50 ms on a 200 KB token), and the CLI reports coverage plus the first gaps. An explicit mapping still wins; the budget stays 1 normalization per source (V5-20).

## 5.0.8 - 2026-12-07

- Mission graph writes are now optimistic: `mutateGraph` loads, applies, and persists only if no other graph event landed since the load (checked under the mission lock, tail-only read), otherwise reloads and redoes the change (3 attempts, then the old unconditional write). Two prompts captured at the same moment no longer mint the same R-/T-/AC- ids and silently drop one requirement. Used by prompt capture, the todo/task mirror and `ukit mission verify`; captureStep p50 unchanged within noise (~45 ms on a small mission).
- Graph event dedupe keys now carry a per-writer nonce. Before, a writer that loaded between another writer's event append and its `graph.json` write reused the same keys, the store dropped its events as duplicates, and its requirement was silently lost (reported `ok`). The final unconditional attempt after repeated conflicts now reports `persisted.forced`.

## 5.0.7 - 2026-12-07

- New `ukit mission verify <AC-n|T-n|all> <receipt|test|commit|review> <ref> [--files a,b]` records evidence that verifies acceptance criteria from the CLI. Codex has no hooks, so this is its route to a closable mission; it uses the same graph rules as the hooks (foreign-mission evidence refused, replay credited once, unknown kinds refused) (V5-02 / V5-10).
- The plan fold cache never trusts a tail with a seq gap and never persists a fold read across a segment rotation (5.0.6 review follow-up).

## 5.0.6 - 2026-12-07

- `readPlan` keeps an incremental cached fold (`plan-fold.json`, validated against the event it was built from; any doubt rebuilds from the log). On a mission with ~8.2M events it drops from ~5.6 s to ~17 ms warm; the first read after an invalid cache still folds the whole log.
- Playbooks architecture-decision, feature-implementation and prototype now have steps that produce every item their Reply asks for; the catalog audit test requires zero issues (V5-06).

## 5.0.5 - 2026-12-07

- Mission closure now refuses to close a goal that is still stopped even when no owner STOP prompt is standing (V5-10).
- A subagent brief written in Vietnamese gets an advisory pointing at the cached English representation of the owner's prompt, or asking for the single normalization first (V5-20).

## 5.0.4 - 2026-12-07

- **A STOP sent during a dispatch now applies to that dispatch.** `dispatchStart` reads the standing owner STOP after it takes the mission lock (it was read before). A STOP that lands while the dispatch waits for the lock now refuses that start.
- **Installed projects classify verification risk more strictly (5.0.3 follow-up).** Since 5.0.3 one `verification-plan.mjs` serves both `verify-context` and `route-task`. In installed projects, shared-simple edits and edits with known impact now count as risky. Their verification falls back to the full test command with `confirm-then-broad`. Plans also carry `verdictKind` and `context`. In the repo CLI, `ukit index verify` now resolves context through the template `index-core` resolver.
- **Skill-router route-corpus test no longer flakes under load.** Both arms get the same 20 s hook deadline. Under suite load, the default 3 s deadline sometimes exited without printing a `Route:` line.
- Comment fixes: `readKeyedEvents` states when older segments are read; the `resolveEditTarget` JSDoc sits above its function again.

## 5.0.3 - 2026-12-06

- **The subagent cap no longer leaks slots on a large journal.** Ending a dispatch or a job used to parse the whole mission journal. On a 2.1 GB journal that ran out of heap, so `dispatch.end` was never written, and eight finished agents kept their slots: every new agent was then denied ("8 already running"). Ends now use a bounded keyed lookup that reads newest-first and stops at the segment with the opening event. Goal, plan and working-memory folds read only the event kinds they use. On the real 2.1 GB journal, `readPlan` went from out of heap (4 GB) to 5.9 s and 0.99 GB RSS.
- **Journal segments respect the 4 MiB cap during batch writes.** A requirement fan-out batch once wrote segments of up to 426 MB. Batches now rotate as each segment fills.
- **A task bound to a worktree stays in that worktree (V5-15).** While a handoff run is live and exactly one worktree is allocated for its cycle, edits to a sibling worktree of the same repo are refused, and a commit made in a sibling no longer counts as write evidence. A finished run, or an allocation left from an older cycle, no longer binds anything.
- **Owner STOP also denies new subagents at dispatch (V5-09).** The `vibecode` autonomy level skips the routine broad-verify question, as `free-run` does (V5-14).
- **Rust (V5-16):** nested crates get `cargo test --manifest-path <crate>/Cargo.toml`. The Cargo parser accepts single quotes, spacing and CRLF. Rust char literals, raw strings and lifetimes no longer shift brace depth in symbol extraction.
- **5.0.2 review follow-ups:**
  - `memory forget` with a legacy spelling (`project:<id>`, `session:<id>`, `user`) now scrubs the topic notes of every archived record.
  - A scrub that cannot rewrite a page now prints a warning instead of failing silently.
  - The topic Evidence `notes:` line keeps whole refs only.

## 5.0.2 - 2026-12-06

- **Forget reaches derived memory pages.** `ukit memory forget` / purge now removes the note from `docs/memory/topics/*` ("Notes naming this module" bullets and Evidence refs), so a forgotten note no longer survives in a generated page (V5-17).
- **Safe Patch refuses a race.** The file is read once, every check runs on that buffer, and the file is re-hashed just before writing; an edit made in between is refused with "Stale snapshot" and preserved. Results carry `sha256.before/after` for the next `expectSha` (V5-18).
- **Stalled-task diagnosis.** The support timeline lists running jobs past the stale threshold separately, with their age and a "check the host task before any retry" hint (V5-19).
- Async-launch detection only matches the start of the result text, so a foreground agent whose output quotes "Async agent launched" no longer holds its slot until the stale timeout.
- `dispatchAsync` reports `jobReason` (e.g. `owner-stop`) when the background job is refused.
- 5.0.1 note: when more than 5 requirements tie under a supersede cue, only the first 5 are marked conflict/linked; the rest stay live (bounded fan-out by design).

## 5.0.1 - 2026-12-06

- **Subagent cap holds on live Claude Code.** Claude Code launches agents asynchronously even without `run_in_background` and acks the launch with `{isAsync:true,status:'async_launched'}` ("Async agent launched"). That ack used to end the dispatch, so slots were freed seconds after launch and a 9th agent was never denied. The ack now marks the dispatch as background (`dispatch.async` event, plan job started), and only its `<task-notification>` frees the slot. Live check in this repo: 8 overlapping agents running, 9th denied ("8 subagents already running for this task"), all 8 slots freed by their notifications. omp and Codex paths are unchanged.
- **Mission journal no longer fans out on long prompts.** A long master that tied with many live requirements under a supersede cue produced one ambiguous target per tied requirement, and every new requirement re-marked every target as `conflict` (2 events per candidate × target, even when already in conflict). One live store reached ~8.1M events / 2.4 GB and `ukit mission plan` ran out of heap. Tie targets are now capped at 5 and conflict marks are idempotent (regression test: 300 marks before → ≤35 after).
- `ukit mission --session <key> <command>` now works with `--session` as the first argument.
- `scripts/release/migration-check.mjs` removes its temp directory when it finishes (`UKIT_MIGRATION_KEEP_TMP=1` keeps it).

## 5.0.0 - 2026-12-06

UKit v5: hand over one master prompt and UKit runs it as one main task, from intake to a verified result. Requirement status is in docs/release/v5-acceptance-matrix.md and measurements are in docs/release/v5-speed.md.

- **Long master intake.** The full redacted master is kept beside the mission journal, with its sha256 checked. Requirement extraction, recall and Sol read the whole text, so requirements near the end of a long prompt are no longer lost.
- **One Goal per main task.** On Claude Code and omp the Goal starts automatically at the first agent dispatch (tool hooks). Codex has no tool hooks: it uses `ukit mission capture` / `restore` / `close-check`, and the Goal is not activated automatically there. Background agents, background shell commands and Sol calls attach to it. Goal state is cached, so reading it takes 4–5 ms (was 79 ms).
- **Up to 8 subagents.** `orchestration.maxConcurrentSubagents` (default 8) caps concurrent subagents. A 9th dispatch is denied with a reason on Claude Code and omp; an omp `task` batch counts each `tasks[]` assignment. Codex has no hook, so the cap is guidance there. Each dispatch records the tier, effort and reason chosen for its assignment: read-only work → lite, implementation and tests → code, text-borne high risk (security, schema, destructive) → smart with High effort. This is advisory; the host still picks the model.
- **Auto Decision.** An eligible `unic-decision` recommendation is applied in the same turn. Keys that touch publish, auth, data loss or destructive actions stay advisory. Near-equal options produce a simple choice list. Every apply or choice is written to `decisions.tsv` with its reason.
- **STOP covers the whole task.** On Claude Code and omp an owner STOP records a checkpoint, marks the Goal stopped, denies further writes and lists the running subagents for the agent to stop (UKit cannot kill host-owned subagents itself). Only an explicit resume order lifts it; a question, a prohibition or a bare "ok" keeps it. On Codex the STOP is recorded through `ukit mission capture` and shown by `restore`, but no hook enforces it.
- **Language.** UKit works in English. A Vietnamese master is normalized to English once and the result is cached (`ukit mission normalize`). The final report is always in Vietnamese.
- **Playbooks as evidence.** The active playbook is recorded. The next reply is checked against its Reply contract, as advisory evidence that never blocks. The Reply section is now always included in the injected playbook text, even past the length cut.
- **Master from a file.** `ukit mission capture --master <file>` stores a file master exactly like a pasted one; requirements record their source span when the sentence is verbatim.
- **Closure check.** `ukit mission close-check [--json] [--close] [--session <key>]` checks every requirement of the master against verified ACs. It refuses requirements whose source text is incomplete or redacted, and reports running jobs, STOP and blockers. The Goal closes only when everything is closable.
- **Sol sees revisions.** Later prompts are labelled as steering. Each review bundle carries the candidate revision, and findings from an older revision are shown for re-check.
- **Memory index.** A persisted incremental BM25 index gives the same ranking as before. The ranking step is 7–9× faster. Set `UKIT_MEMORY_BM25_CACHE=0` to disable it.
- **Source index.** File discovery uses a single git spawn. A new basename-coverage signal ranks a file higher when the query contains every word of its name. Gold queries: top1 89.5%, p95 67.7 ms → 40 ms.
- **Rust.** Rust projects are verified with `cargo test -p <crate>` (a cargo adapter in test-batches). The Rust extractor also indexes `const`, `static` and `macro_rules!`. There is a manual cargo CI workflow, and native install reports a specific reason when it is skipped.
- **Telemetry.** Each hook-chain run is one trace with a span per hook, keyed by session and Goal. `ukit telemetry timeline` shows one task's hooks, latency and failures. The added cost is about 0.008 ms per hook.
- **Lean code.** Eight modules with no production caller were deleted (about 1,360 lines). Where a `src/` copy duplicated a shipped `.mjs` script, the shipped script is now the only copy.
- **Director binding.** `orchestration.director` defaults to `{engine: "claude-code", model: null}` (null = the host's default model). `ukit status` shows it. Config validation rejects an unknown engine, a non-string model, a `maxConcurrentSubagents` outside 1–8 and an unknown tier in `modelRoles`; the runtime then falls back to defaults. `ukit update` keeps saved values.
- **Suggestions stay suggestions.** Advisory wording ("Consider…", "You could optionally…", "Có thể cân nhắc…") is classified as a suggestion and kept as context without a task, unless it also says must/required. A later prompt that adopts it creates the requirement.
- **Evidence is bound.** Recorded evidence carries its mission, candidate revision and the hashes of the files it covers. Evidence from another mission is rejected, a replay credits once, and changing a covered file makes only that criterion stale.
- **Safe patch.** `safe-patch.mjs` accepts `--expect-sha` and refuses a patch when the file changed after it was read.
- **Memory.** A moved project keeps its memory (only when the old path no longer exists; a same-name copy stays separate). `ukit memory forget <id>` accepts the `mem_…` ids that `list` and `recall` print.
- **Telemetry timeline.** Shows `no_data` instead of 0 when nothing was measured, deduplicates replayed hook rows, and lists a Goal's running jobs as pending.
- **Update check.** `scripts/release/migration-check.mjs` installs the real predecessor from npm, updates it to the candidate, then rolls back. It checks that owner files, a custom skill and playbook, config edits, memory, an active mission and its STOP are preserved, that a second update changes nothing, and that an update interrupted mid-apply recovers on rerun with a single runtime.
- **Prompt context merges.** In the hook chain, a context-only `UserPromptSubmit` output (for example mission capture's per-prompt line) now merges with the skill router's route lines instead of replacing them.

## 4.0.1 - 2026-12-06

Patch release closing engineering gaps left open in the 4.0.0 acceptance matrix.

- **ExecutionPlan v2.** The plan now carries `goal` (the task classification), `routing` (skills, lane, playbook) and `decision` (the UNIC accept result, null when the plane is off). Readers accept plan versions 1 and 2. The task classifier has a single implementation (`publication-intent.mjs`); the router hook imports it instead of embedding a generated copy.
- **Per-worker observed model.** When a subagent returns, its own model is read from its transcript and written to the dispatch record. When it cannot be observed, the record says `UNKNOWN`; the main session's model is never copied in.
- **Safer `ukit update`.** After installing the new global package, update checks its name, version and (where npm records it) tarball integrity against the registry before running any new code. If the project refresh fails, the global CLI is rolled back to the previous published version as well as the project files (skipped for linked/dev installs).
- **Install fix.** The skill-tombstone router modules are now listed in the install manifest. Without this, a fresh install from the post-4.0.0 branch failed; 4.0.0 itself was not affected.
- **Journeys.** New end-to-end journeys run each native op (discover, hash, grep, strip) through the installed runtime, and drive Project Intelligence snapshot → change → compare through the installed helper.

## 4.0.0 - 2026-12-06

UKit v4 stable. Published on `latest`, so `ukit update` from v3 or a 4.0.0 RC moves here. Open items are listed in docs/release/v4-acceptance-matrix.md.

- **Windows migration verified.** On `windows-latest` and `windows-11-arm`, CI installs the real published v3, then the old v3 `ukit update` moves to the candidate. `ukit doctor` is clean after the update, and a second update is a no-op (cross-platform-ci run 47624021432, 5/5 runners). Doctor no longer reports the PROJECT_IMPORTANT hook as non-executable on Windows, which has no POSIX exec bit.
- **win32-arm64 prebuild executed.** The shipped binary passes the native hash/grep/strip parity suites on a real arm64 Windows runner. All 8 targets have now run.
- **Retired skills are tombstoned.** `pdf-processing`, `root-cause-tracing`, `testing-anti-patterns` and `frontend-design` are listed with their replacements. On update, an unedited copy is pruned. An edited copy is kept and reported with its replacement.
- **Superseded `.sh` hooks retired.** Seven hook scripts that have `.mjs` steps are no longer shipped. The omp bridge runs the `.mjs` steps, and update prunes the old scripts when their content hash is known (installs from 4.0.0-rc.3 on). Copies from a v3 install have no recorded hash, so they are kept with a "kept obsolete path" note. Nothing calls them any more.
- **Fewer duplicate implementations.** `routeResolver`, the decision protocol/checkpoint and 43 task-routing functions now re-export the shipped `.mjs` modules (−1.4k lines).
- **Decision probabilities validated.** `normalizeProbabilities` rejects values outside [0, 1] again.
- **Root CLAUDE.md/AGENTS.md keep owner sections.** Owner-added sections survive install/update in place, and the replaced file is also backed up.

## 4.0.0-rc.3 - 2026-12-06

v4 rollout prerelease (not stable v4). Native prebuilds now ship for all 8 targets, and this release closes the audited v4 gaps listed below. Remaining open v4 work is listed in docs/STATUS.md.

Published on the `next` dist-tag. `latest` stays on 4.0.0-rc.2, because `ukit update` follows `latest` and must not jump between prereleases. It moves only when 4.0.0 stable ships. Install with `npm i -g @ngockhoale/ukit@next`.

- **All 8 native prebuilds ship.** The 4 linux binaries (gnu, with symbols up to GLIBC_2.30, and musl) passed native parity tests in containers. darwin-x64 passed under Rosetta 2, and win32-x64 passed the hash, grep and strip parity suites on a real Windows CI runner. win32-arm64 is cross-compiled and checksum-verified, but has never been executed. A host whose binary fails the handshake uses the JavaScript backend. Native parity tests now run against the host's shipped prebuild, and the manual cross-platform CI requires them to pass on every runner OS.
- **One execution plan.** The router, resolver, ledger and reinject consumers all use `buildExecutionPlan`. The skill-router hook's contract table, mode order and risk profiles are a generated copy of `execution-contracts.mjs`, and a drift check enforces it. As a result, the hook's `local-build` contract now matches the CLI and asks for verification evidence as well as a write.
- **Observed model in the route audit.** `orchestration.effectiveModel` is the model the host transcript reports it served (the last non-synthetic assistant record). If the transcript reports none, it is `UNKNOWN`. It is never inferred from the requested tier.
- **Decision telemetry.** Decision results and eval receipts carry `contractVersion` and the model id the gateway reports, or `UNKNOWN`.
- **Seeded playbooks refresh.** On update, a `~/.ukit/playbooks` file you never edited is refreshed to the current template. An edited file is kept and reported. `~/.ukit/install.json` records a sha256 for each seeded file.
- **Safer managed prune.** `install.json` records a sha256 for each overwrite-managed file. An obsolete managed file is deleted only while it still matches that hash. An edited file is kept and reported in `prune.keptModified`. Files recorded by an older install have no hash, so the first update keeps any obsolete ones and prints a warning instead of deleting them. Remove them yourself if you no longer want them.
- **Release test-design audit.** `release:verify` runs `test-batches audit --changed --since last-tag` (`yarn test:audit-cycle`), so the cycle's new test files are checked even on a clean tree. It must run before the release is tagged.
- **Fewer hand-kept twins.** `src/index/{tierSelection,crossCheckMatrix,reviewPolicy,fixLoopEscalation}.js` re-export the shipped modules.

## 4.0.0-rc.2 - 2026-12-06

v4 rollout prerelease (not stable v4): native Rust batch capabilities (`discover`, `hash`, `grep`) ship as a darwin-arm64 prebuilt; every other platform keeps the JavaScript path until the manual `native-prebuilds` workflow builds them.

- **Native `grep` capability (protocol v1 unchanged).** `ukit-native` can probe an explicit file list for lower-cased literal needles in one request (per file `size`, matching `lines` capped by `maxMatchesPerFile`, per-file `reason`; same containment rules as `hash`). The `queryCodeIndex` content lane (`scanContentLane`, identical in `index-core.mjs` and `src/index/queryIndex.js`) fetches probes 240 files at a time when the binary reports `grep`; the JS read/lower-case/line scan stays the reference for every file native does not answer authoritatively and for any failure, so ranking, caps and `contentLaneTruncated` are unchanged. New `scripts/native/bench-grep.mjs`, darwin-arm64 prebuild rebuilt.
- **Native `hash` capability (protocol v1 unchanged).** `ukit-native` can content-hash an explicit file list under a root in one request (`size`, `mtimeMs`, `sha256|null`, per-file `reason`; traversal and root-escaping symlinks refused). Index builds use one batch in full discovery, incremental updates and style files when the binary reports `hash`; any failure or older binary falls back to the streamed JS `hashFileContent`, which remains the reference. New `scripts/native/bench-hash.mjs`, darwin-arm64 prebuild rebuilt.
- **Native prebuilds (not stable v4).** `prebuilds/<key>/ukit-native[.exe]` + `manifest.json` + `SHA256SUMS` ship in the npm package for 8 targets (darwin arm64/x64, linux x64/arm64 gnu and musl, win32 x64/arm64); `ukit install`/`update` copy only the host binary and a generated manifest into `.claude/ukit/native/`, skipping with a diagnostic (JS fallback) when absent or failing its checksum. Manual-only `native-prebuilds` workflow, `scripts/native/collect-prebuilds.mjs`, `scripts/native/bench-discover.mjs`. Only darwin-arm64 is built so far; see `docs/release/v4-native-prebuilds.md`.

## 4.0.0-rc.1 - 2026-12-06

UKit v4 rollout prerelease: the Stop subsystem is replaced. Ending a turn never blocks and never requests another model turn. This is a prerelease, not stable v4: the native backend still falls back to JavaScript because the prebuilt binaries are not shipped yet.

- **Stop never blocks.** UKit registers no hook on `Stop`, `SubagentStop`, `TaskCompleted` or `TeammateIdle`. Legacy entry points (`completion-gate.sh`, the `task-watchdog.sh` Stop branch, OMP `session_stop`) exit 0 with empty output. Ending a turn does not mark a task complete, failed or suspended.
- **Owner STOP is enforced where work starts.** The `owner-stop-gate` PreToolUse step refuses new tools for a stopped session, and the mission plan returns `stopped` for the next step and for publication. A status question does not lift a STOP; a new work order does.
- **Automatic progress runs through the executor.** When milestone A is done, the plan names milestone B. An intermediate release does not complete the parent goal.
- **File guard for concrete dangerous operations only.** `protect-files` refuses writes, moves and deletes of credentials, private keys, credential stores, `.git` internals, system paths and owner-protected assets. The refusal names the action, the category and the rule ID (`FG-*`) and blocks only that one operation. Config, lockfiles, CI files, migrations, fixtures and `.env.example` are no longer protected by name.
- **Retired vetoes.** Model-tier mismatches in `handoff-model-guard` are advisory; dispatch, claim and ownership violations still block. Completion-derived vetoes (playbook, receipt, reviewer, delegation) and the Stop counters are gone. Release checks run only in an explicit release (`yarn release:verify`, publish guard).
- **D1–D4.** The runner exit status is preserved with `pipefail`. Stop makes no publication demands. The counters are retired. A receipt for an unknown mutation fails with exit 1.
- **Migration.** `ukit update` replaces UKit-managed hook entries with the current template and keeps user and third-party hooks. It removes retired UKit Stop entries from `.claude/settings.local.json` and `~/.claude/settings.json`, with a `.ukit-v4-backup` copy, and prunes the retired runtime files. Tested on a fresh install, on v3.0.12, v3.5.3 and v3.10.4 layouts (one customized), and on a real npm 3.10.4 install upgraded in place. Projects that never run `ukit update` keep their old copies.
- **Deleted:** `stop-coordinator.mjs`, `loop-state.mjs`, `usage-capture.mjs`, `uiux/stop-reminder.mjs`, the Stop-release readers in `block-breaker.mjs`, and about 45 test files that only asserted the retired blocking behaviour. New contract tests: `tests/contract/v4StopReplacement.test.js`, `tests/core/stopRetirementMigration.test.js`.
- Details, coverage limits and host results: `docs/release/v4-stop-replacement.md`.

## 3.10.4 - 2026-12-05

Faster Edit/Write hooks, with unchanged behaviour.

- **Three more PreToolUse Edit|Write steps run in-process** in the hook-chain runner. Each gives the same verdict as its `.sh` (parity tests); the `.sh` files remain for hosts that spawn hooks directly. Median per-call time on macOS arm64:
  - `stale-spec-guard` (fail-closed): 68 → 29 ms;
  - `pre-edit-backup` (advisory): 66 → 28 ms; same backup files and manifest rows;
  - `protect-files` (fail-closed): 51 → 26 ms; the same protected paths; a truncated payload is judged only when the file path is provably complete, otherwise denied.
- The Edit|Write chain now has one remaining bash step (`skill-router`). A native (Rust) path is not justified for these steps: each costs 2–5 ms above the runner's fixed cost.

## 3.10.3 - 2026-12-05

Faster PreToolUse hooks, with unchanged behaviour.

- **Four PreToolUse steps run in-process** in the hook-chain runner instead of a bash wrapper plus a second node process. Each step produces the same verdict as its `.sh` (parity tests). The `.sh` files remain for hosts that spawn hooks directly. Median per-call time, measured on macOS arm64 over 30 runner runs:
  - `verification-guard`: 63 → 27 ms;
  - `context-hardcap-gate`: 69 → 32 ms; still fail-closed at the hard cap;
  - `auto-allow-bash`: 62 → 26 ms; uses the same settings lock, and a timeout abandons the step only before its write starts;
  - `handoff-model-guard`: 57 → 27 ms on ordinary calls. The full check still runs in the unchanged `.sh` whenever the fast-path markers match. If that script cannot be run, the call is blocked.
- **Project Intelligence.** `snapshot --out-dir` must resolve inside the project root. Relative escapes and symlinks that point outside (including dangling ones) are refused.
- **Benchmarks.** The routing benchmarks detect direct execution portably, so they also run on Windows.
- **Tests.** New regression test: upgrading a project that has the TDD skill enabled keeps owner-added files in the skill folder and prunes nothing.

## 3.10.2 - 2026-12-05

Faster PostToolUse hooks, and a mission-plan fix.

- **Bash output compression runs in-process.** The PostToolUse Bash chain now runs `hooks/compress-output.mjs` as an in-proc step of the hook-chain runner. It replaces the bash wrapper and its second node process. It produces the same output as `compress-output.sh` (parity tests), always exits 0 (advisory), honours the chain deadline, and announces a failed or late runtime instead of passing silently. Measured on darwin-arm64: one small call drops from 69 to 29 ms p50; the full PostToolUse Bash chain drops from 124 to 77 ms. A native implementation was evaluated for this path and not justified (the runner floor is ~26 ms). omp bridge mapping updated; `compress-output.sh` stays for hosts that spawn hooks directly.
- **Mission plan.** A failed or timed-out job that ended before a later post-publish-verified release no longer drives recovery as the next step.

## 3.10.1 - 2026-12-05

Durable plans for long, multi-step work, so it can resume and keep going without the owner watching.

- **Mission plan (`ukit mission plan`).** Substantial goals with milestones, background jobs or releases keep one canonical plan, stored as typed events in the existing mission store (`.ukit/storage/mission/<id>/events.jsonl`). It sits outside release-candidate inputs, so writing it never changes a frozen candidate fingerprint. Small and read-only tasks never create a plan. It records:
  - objective, scope, revision, and milestones with acceptance and status;
  - the current candidate and the evidence bound to it (a candidate change marks that evidence stale);
  - jobs with their host task id, an independence key and the next action they block;
  - side-effect intent and receipt for commit, tag and publish;
  - releases with their post-publish verification reference;
  - scoped decisions, including rejected experiments;
  - blockers with their cause, the exact prerequisite and an optional milestone scope;
  - the last verified action and the next eligible action.
- **Resume safety.** `plan reconcile` compares the stored plan with the real candidate, registry and live host jobs before any side effect.
  - A side effect with an intent but no receipt is UNKNOWN, so it is reconciled, never replayed. The intent records git HEAD, and reconcile flags a HEAD that moved since the intent (the mutation probably happened).
  - A job past its deadline is reconciled by host id before any retry, and a late result is applied once.
  - A version the registry already serves is never republished. It counts as delivered only once post-publish verification is recorded.
  - Owner STOP survives resume.
- **Automatic continuation.** On Claude Code, the Stop gate turns the plan's next step into a bounded continuation. It releases while a recorded job is still running, and releases with an advisory on a global blocker. When there is no progress, it records an honest SUSPENDED state instead of claiming that work is running. It says whether the suspend was actually persisted, and a worker past its deadline is reported as UNKNOWN, never as stopped. SessionStart/compact restore and the Codex `ukit mission restore` path show the plan. An intermediate release never completes the parent goal.
- Instructions (`CLAUDE.md`, `AGENTS.md`) gain the durable-plan rule in Long-Run Continuity. The omp `RULES.md` overlay has no Long-Run Continuity section and is unchanged.

## 3.10.0 - 2026-12-05

New Project Intelligence capability, plus cost-aware model orchestration and a leaner set of skills and playbooks.

- **Project Intelligence (new `project-intelligence` skill).** Ask in plain language, in English or Vietnamese, for full technical documentation of a project, a portable export for another AI, an update, a saved version, a comparison across versions, or an accuracy check. One skill composes the operations; no command or mode needs to be picked.
  - The deterministic helper `.claude/ukit/index/project-intel.mjs` (zero-dep, Node and git) provides `collect`, `snapshot`, `validate`, `compare` and `plan-update`.
  - **collect:** file inventory, languages, manifests and dependencies (npm, cargo, pypi, go), entry points, components (workspaces, `src` groups), tests, CI, VCS state and a source fingerprint. Credential files are never read, symlinks are never followed, and package scripts are recorded by name only.
  - **snapshot:** immutable files created with exclusive create. Each snapshot gets its own id, separate from the `content_sha256` checksum. Provenance covers commit, branch, dirty counts, scope, generator, methodology, evidence time and previous snapshot. A source change since collect marks the snapshot `inconsistent`. Secrets fail closed unless `--redact` is passed, and redaction leaves labels only.
  - **validate (read-only):** cited `path:line — symbol` references must exist, be in range and contain the named symbol. Bare basenames are resolved or flagged as ambiguous. It also reports uncovered components, cited files changed since the snapshot commit, integrity, the evidence-status vocabulary, secrets and absolute home paths.
  - **compare (documents only, no repo needed):** N snapshots, section hashes, a component identity chain (id, then declared rename, then path, then similarity, with an explicit uncertain list), dependency and metric diffs with incomparable values labelled, plus schema, scope and methodology caveats.
  - **plan-update:** maps changed files to affected sections and components through the index reverse-import closure. Manifest, lockfile, CI and config changes count as global triggers. A full analysis is required whenever the baseline cannot be trusted.
  - Snapshots go to `docs/project-intelligence/` by default. They are never committed, pushed, published or deleted by tooling.
- **Model orchestration.** The default main session is Tier 2 (Sonnet). On a non-smart main:
  - `tiny-fix` stays inline.
  - Smart lanes ask the new read-only `ukit-deep-reasoner` agent (or `code-reviewer` for review) for the verdict, and the main session implements it.
  - A provenance-guarded settings migration (`orchestrator-sonnet-v2`) moves only UKit-written Opus defaults. Owners pin Opus in `settings.local.json`.
  - Deterministic routing simulation (`scripts/bench/tier-routing-eval.mjs`, no LLM calls) on the 28-case route corpus: routine cases routed to Opus fell from 11/25 to 0/25, and all 3 review cases still get Tier 3 judgment. This checks the routing rules, not observed model behaviour.
- **Leaner skills and playbooks.**
  - `pdf-processing` was merged into `pdf-processing-pro`.
  - `root-cause-tracing` was merged into `systematic-debugging/references/`.
  - `testing-anti-patterns` was merged into `test-driven-development/references/`.
  - Playbooks `autopilot-stack`, `orchestrate`, `open-pr` and `babysit` were merged into `autopilot-full`, `autonomous-run` and `shipping`. `shipping` now stops at the phase the request names.
  - Existing user copies of retired playbooks are left untouched.
- **Decision-service docs.** `unic-decision` is documented as an LLM-based decision service (Luna through the UNIC gateway; a gateway probe showed model `gpt-6-luna`). The older local Lava/JEV wording is kept only as history. The code, contract and fallbacks are unchanged.

## 3.9.2 - 2026-12-05

Closes the two uiux gaps found in real `claude -p` runs on 3.9.1.

- **Verify reminder on Stop.** An agent that edited UI files and then stopped without running `uiux.mjs verify` gets one continuation, once per task: run verify against the running page, or name the concrete reason it cannot run.
  - Fires only when the uiux skill is installed, git shows UI files (route-catalog uiux file regex) changed since the task started, and no newer `.ukit/storage/uiux/evidence/*/evidence.json` exists.
  - Never overrides another block, a re-entrant stop, a loop-break, a quota pause or a handoff wait. Fail-open; `UKIT_UIUX_STOP_REMINDER=0` turns it off.
  - Claude Code (stop-coordinator) and omp (bridge Stop path) behave the same. Plain `.js` edits are not a UI signal.
- **Clipped table columns.** `verify` has a new `table-overflow` rule (warn, viewports ≥1024px): a table wider than its nearest scroll/clip container. The finding names the hidden width and the last header. Page-level overflow stays with `horizontal-overflow`.

## 3.9.1 - 2026-12-05

Follow-up to 3.9.0: this release closes the remaining uiux gaps.

- **Dead CSS.**
  - `uiux.mjs debt` has a new `unused-class` rule. It flags class selectors defined in project stylesheets or `<style>` blocks that are never referenced in any scanned markup or script file.
  - Names built at runtime are skipped (for example `btn-${kind}` or `'is-' + x`), as are token, vendor and utility files, `@extend`/`composes` targets and keyframes.
  - Each finding says "no reference found in scanned files" and names the scan limits.
  - Files over 64 KiB are marked INCOMPLETE, and the rule is skipped when the file cap is hit.
  - Output is capped at 30 findings. The rule is advisory: confirm before deleting.
- **Interaction latency.**
  - `verify` reports `perf.inpMs` after steps and keyboard runs. The value is the largest event-timing duration among interactions of 16 ms or more.
  - It is labelled as a lab INP proxy, not field INP. `null` means no qualifying event entry was captured.
- **Node 20.** `verify` and `capabilities` now restart themselves once with `--experimental-websocket` when the global WebSocket is missing (Node 20.10 and later). An environment marker prevents loops; without the flag, the limitation is stated as before.
- **Guidance.**
  - Dense tables stay one line per row. Frequent row actions stay inline and secondary actions go into one overflow menu, never a multi-row button grid.
  - Browser verification after UI edits is now explicitly required unless the final reply names a concrete reason. A `node --check` does not count.
  - The `frontend` and `frontend-vue` skills now point visual and UX work to `uiux`.
  - The uiux first-steps block injected on routing now carries the density and row-action rule, so it applies even when the agent does not open SKILL.md.
- **Routing.** A prompt that explicitly opts out of UI work ("no UI changes", "backend only", "do not touch the UI", "không đổi giao diện") no longer routes `uiux`, unless the rest of the prompt still asks for design work. Found in a real `claude -p` run.

## 3.9.0 - 2026-12-05

UI/UX design intelligence: one `uiux` capability replaces `frontend-design`. It works from ordinary prompts, so users never need to name it. Details are in `docs/UIUX_DESIGN_INTELLIGENCE.md`.

- **Automatic activation.**
  - The new `uiux` route entry routes from UI prompts in English and Vietnamese and from UI file evidence.
  - It stays silent for backend, migration, API, CLI and docs prompts.
  - It gives up its route slot to a non-visual domain skill (tests, Docker, PDF) unless the prompt also asks for design work.
  - It now also covers prompts about filter toolbars, CSS and component consolidation, the current design, AI chat and assistant workspaces, and an imperative "Design …" with "should" later in the prompt, which was previously misclassified as a question.
  - When `uiux` is routed, the router injects a short 6-step first-steps block: route, inventory, preserve features, verify in a browser, debt check, and report which visual checks ran.
- **Skill.** `.claude/skills/uiux/SKILL.md` loads 24 references only as needed. Topics:
  - four design lenses with one owner;
  - layers, tokens, CSS architecture, typography and density;
  - colour, including Radix scales, OKLCH and WCAG ratios by state;
  - spatial intelligence;
  - a 7-step reuse order and screen patterns;
  - stack modules for Vue/Nuxt, React and Bootstrap;
  - adaptive research policy, image craft, lab performance and a 10-perspective review.

  Provenance and licences are in `references/PROVENANCE.md`. Nothing is fetched or executed from upstream.
- **Zero-dependency helper `.claude/ukit/uiux/uiux.mjs`.**
  - Commands: `route`, `context`, `inventory`, `debt`, `memory` (design brief and dated research log), `capabilities`, `verify`, `review` and `critique`.
  - `verify` drives a local Chromium over CDP. It produces screenshots per viewport and theme, objective DOM findings, keyboard and behaviour steps, and lab performance for each viewport.
  - It allows only localhost and the project's own `file://` pages by default.
  - Without a browser it exits 2 with a stated limitation and never reports a pass.
  - Screenshots stay `pending-model` until a reviewer that can see images records a review.
- **`/ukit:uiux`** (Claude Code). The mode is inferred from the words used: improve, audit (read-only), polish, system or redesign.
- **Upgrade.** Installing or updating prunes `frontend-design`; a locally edited copy is backed up first. Skills the user owns are untouched.
- **A/B evaluation against npm 3.8.2** (n=1, `docs/research/UIUX_EVAL.md`).
  - New was better in 5 of 7 scenarios, tied 2 and worse in none.
  - After remediation, the re-run of A, D, F and G used the helper in 4/4 runs (0/7 before) and verified in a browser in 3/4.
- **Verifier fixes.**
  - Visually hidden (sr-only) text no longer counts as clipped.
  - The focus-style heuristic stays silent when a stylesheet cannot be read under `file://` or cross-origin.
- Unpacked package ceiling raised once, from 11,380,000 to 11,700,000 bytes.

## 3.8.3 - 2026-12-05

Bug-hunt rounds 10–12 fixed 95 defects: 85 from the hunt and 10 more found in independent review by Sol and a reviewer. Every fix has a regression test that passes in this release. Most of these tests fail on 3.8.2; a few only guard behaviour that was already correct, or check a fix made during this round. The focus was `/ukit:security`, followed by an overall review.

- **Security guard and batches (17).**
  - Protection rules, registry globs, manifest and lockfile names, and test-file detection were case-sensitive. On macOS and Windows a path like `.Claude/`, `.GIT/` or `SRC/Core/` got past protected-core.
  - A registry glob with a leading slash, or a `protected` value given as a string, now protects instead of matching nothing.
  - A new test file inside a protected tree stays protected.
  - `checkWrite` now fails closed when the batch record is malformed or its content no longer matches its approval hash, so a widened batch is no longer enforced.
  - `startBatch` refuses a corrupt active marker and rejects batch paths that escape the root.
  - Rollback never writes through a symlink planted at an owned path.
  - `completeBatch` refuses batches that are rolled back or already complete.
  - A `not-applicable` finding now needs evidence; a justification alone no longer counts.
  - `discovery:null` and a non-numeric `asvsLevel` are handled.
- **Intel and providers (14).**
  - The NVD API key is never forwarded on a cross-origin redirect: redirects are manual and same-origin only.
  - NVD pagination advances by the raw page size.
  - Pacing sleeps stop once the signal is aborted.
  - The latest advisory is chosen by instant, not by string order.
  - Severity is taken from the CVSS v3 vector when no other severity is given.
  - Alpine `3.2` no longer matches `3.20`.
  - Non-numeric versions are not evaluated against ranges.
  - RPM `^` ordering is correct.
  - Gitleaks `--redact` fingerprints are distinct.
  - CWE lists are normalized and deduplicated.
  - SARIF URIs are percent-decoded.
  - A file named `..cache` is no longer dropped.
  - Prototype names are not treated as tool ids.
  - A pre-aborted acquire is cancelled.
- **Import, findings and incidents (23).**
  - Percent-encoded traversal (`%2e%2e/`, `%2f`), `file:` URIs and control characters in imported paths are refused.
  - CSV quotes in the middle of a cell are now literal.
  - "Low (High confidence)" maps to low.
  - The CVE regex has word boundaries.
  - A null entry in an array no longer discards the whole report.
  - SARIF: `kind≠fail` and `baselineState:absent` results are skipped, `ruleIndex` is resolved, and result-level severity wins.
  - Line numbers must be integers.
  - A warning is shown when more than 50000 findings are truncated.
  - Fingerprints are stable and scoped to their target.
  - Original fields are redacted.
  - `verify` can no longer overwrite a `false-positive` or `accepted-risk` finding to `fixed`.
  - Newlines and backticks cannot inject into the markdown report.
  - Incidents:
    - "login failed" is not counted as a success.
    - The status is read from the HTTP status field.
    - A caller-supplied id cannot escape the incidents directory.
    - A large log is analysed from its tail.
    - Truncation keeps the most severe evidence.
    - Git rename paths are parsed correctly.
- **Inventory, discovery and CLI (12).**
  - npm and yarn aliases resolve to the real package, in package-lock v1/v3 and yarn berry.
  - Yarn classic git/ssh headers and pnpm v5 legacy keys are parsed.
  - `pom.xml` resolves `${project.version}` and reports version ranges as unresolved.
  - `requirements.txt` follows `-r` includes, bounded and cycle-safe, and never outside the root.
  - The `requirements/*.txt` layout is scanned.
  - Runtime version parsing is stricter.
  - `--changed` keeps non-ASCII paths and works from a subdirectory.
  - `gradle.lockfile` and `Gemfile.lock` widen the affected scope.
  - CLI: `--json=false`, `-h`, unknown flags (exit 4) and value flags with no value (exit 4) are now handled.
- **Runtime hooks (11).**
  - Secret redaction now covers Bearer/Basic tokens, URL userinfo and `secret_key`/`private_key` assignments. This applies in mission redact, rescue, shell-watch, sol-review and sol-advisor.
  - Reserved session ids (`__proto__`, `constructor`) no longer pollute or drop state in loop-state, block-breaker, mission and compact-threshold.
  - CLI entry works through symlinked install paths in sol-review, pending-confirmation, reinject-context, output-compression and compact-threshold.
  - A multibyte UTF-8 character split across stdin chunks is preserved.
- **Install, update and core (8).**
  - `ukit update` snapshot/restore, install pruning and link-target cleanup never delete or overwrite files outside the project through a symlinked parent.
  - `ukit update` honours the injected project root.
  - Doctor treats a prerelease `cli.json` as older than the release.
  - Prototype-key lookups are fixed in project identity, the verification map and the tuned overlay. Dotted `__proto__` keys in overrides can no longer pollute `Object.prototype`.

- **Independent review follow-ups (10).**
  - Rollback no longer writes through a planted symlink when removing it fails: the target is skipped and reported, and the batch is not marked rolled back.
  - `requirements/*.txt` files, and files pulled in through `-r`/`-c` includes from any requirements file in the repo, are manifests for the guard and for batch validation, matching inventory and discovery. Discovery has no depth limit. If the scan hits its size bound, every file is treated as a manifest (pip reads includes of any name), so the guard fails closed. A truncated scan is never unlocked by a declared dependency operation. Includes are parsed as pip does: quoted names, backslash continuations (not after a comment line), `file:` URLs and absolute in-repo paths are followed. Any form the scan cannot resolve exactly marks it truncated: an option before the include, an abbreviated or attached option, `${VAR}`, a symlinked requirements file, or non-UTF-8 or unreadable input.
  - omp `apply_patch` is checked during a batch: every `Update`, `Add`, `Delete` or `Move to` target, or unified-diff path, goes through `checkWrite`. An unparseable patch still fails closed.
  - NVD pacing and retry sleeps are interrupted by abort instead of running out the full delay.
  - Credentials inside JSON-escaped or double-encoded strings are fully redacted, including values that end in a backslash or are longer than the 4000-character scan cap.
  - shell-watch redaction now covers Basic tokens. Its keyword regexes run in linear time; 200KB of adversarial input previously took about 20 s.
  - `--changed` keeps file names with leading or trailing spaces.
  - The incident changed-file list no longer truncates names that contain ` -> ` (`git status -z`).
  - SARIF non-string tags no longer drop a valid CWE.
  - Package names and versions in the markdown report cannot break out of code spans.
- Before release, the same review also corrected these fixes made during the round:
  - `unprotected` globs match case-sensitively, so they never widen the allowlist.
  - `Tests?.php` / `Tests?.java` detection is case-sensitive, so `latest.php` is not a test file.
  - `verify` refuses only owner decisions; batch completion still verifies confirmed findings.
  - Bearer/Basic redaction requires a token-shaped value, so prose like "basic implementation" stays intact.
  - Session ids are stored as raw keys in null-prototype maps, not escaped, so `constructor`, `_constructor` and older 3.8.2 state never collide.
  - Percent-decoding applies only to URI fields.
  - Incident evidence reports absolute line numbers.
  - SARIF `ruleIndex` resolves against the original rules array.
  - Bearer redaction in shell-watch, sol-review and sol-advisor needs a token-shaped value ("the bearer of bad news" is kept).
  - An indented or oddly spaced `*** Add/Update/Delete/Move` line in an omp patch fails closed instead of being skipped.
- Repository only: `CHANGELOG.md` entries 3.5.1–3.5.8 moved verbatim to `docs/archive/CHANGELOG-3.5.1-3.5.8.md` to keep the package inside its size budget (limits unchanged).

## 3.8.2 - 2026-12-05

- **Security intel: runtime CVEs come from a generic CVE check.** Runtimes and products (PHP, Node.js, Python, Go, Ruby, nginx, PostgreSQL, MySQL, Redis, MongoDB, OpenJDK) used to go through per-runtime "behind latest release" branches, `PHP-PATCH-BEHIND` and `NODEJS-SECURITY`, which never named a CVE. Now every runtime version goes through one generic NVD CPE match on the exact version (`virtualMatchString`), and each returned CVE becomes a normal advisory. That advisory keeps its affected range and fixed version from NVD, and its platform precondition, for example "only with: microsoft windows". It then flows through the same matching, KEV and EPSS enrichment and gate as any dependency CVE. So PHP2Shell (CVE-2024-4577) on PHP 8.3.7 is reported by its CVE ID as critical, KEV-listed, fixed in 8.3.8, and PHP 8.3.8 is not matched for it. A failed NVD lookup marks the snapshot incomplete and never clean. NVD is paced at 6.5 s per request without `NVD_API_KEY`, results are cached for 24 h, and only the CPE and version leave the machine. The endoflife.date EOL check is unchanged.

## 3.8.1 - 2026-12-04

- **Security batch guard: symlinked project roots.** While a remediation batch was active, the PreToolUse guard denied every write when the project path went through a symlink, for example the macOS temp dir `/var` -> `/private/var`. The guard failed closed, so nothing unsafe was allowed, but allowlisted fixes could not be applied. `checkWrite` now compares real paths, resolving the deepest existing parent for new files. Protected-core and outside-root writes are still denied. This was found by the 3.8.0 post-publish consumer smoke test, and a regression test was added.

## 3.8.0 - 2026-12-04

New: `/ukit:security`, an independent security assurance capability. It works on Claude Code, Codex and omp. It does not use, invoke or replace Claude Code's native `/security-review`.

- **One command, read-only by default.** `/ukit:security` infers the mode from plain language: quick, scan, deep, fix, verify or incident ("quét bảo mật", "bị hack"). The helper is `.claude/ukit/security/security.mjs`: 15 zero-dependency modules covering discovery, inventory, intel, providers, findings, import, gate, batch, protect, incident and registry. A scan writes only under `.ukit/storage/security/`. Owner STOP exits 3 before any scan starts.
- **Live vulnerability intelligence, nothing hardcoded.** Sources are OSV (GHSA and ecosystem advisories), NVD, CISA KEV, FIRST EPSS, endoflife.date, and Node.js and PHP release feeds. Advisories are deduplicated by alias and kept with their modified date and withdrawn/disputed flags. Results are cached under `~/.ukit/cache/security-intel` with a 24 h freshness limit. If intel is offline, stale, failed or empty, the result is `SECURITY_INCOMPLETE`, never a pass. New disclosures are found without a UKit release. Live check: OSV returns CVE-2021-44228 for log4j-core 2.14.1 and CVE-2025-55182 for react-server-dom-webpack 19.0.0.
- **Coverage registry and providers.** Registry `2026.12.2` maps checks to ASVS (L2 baseline, L3 where it applies), OWASP Top 10, API and LLM Top 10, WSTG, MASVS, CWE, SSDF, CIS and SLSA. No certification is claimed. Built-in detectors run everywhere. External scanners are used only when present or acquired with a pinned version and sha256: Semgrep (local rules only), OSV-Scanner, Trivy, Grype, Syft, Gitleaks, Bandit, Checkov, Kubescape, Schemathesis and ZAP (on an authorized target only). Lynis and OpenSCAP need host authorization, and Garak and PyRIT need red-team authorization. Scanner output is untrusted: ANSI is stripped, parsing is capped, and secrets are masked with a hash.
- **Semantic Security Reviewer.** This is a UKit-owned provider. Its methodology is adapted, with MIT attribution, from `anthropics/claude-code-security-review` at 0c6a49f. It reviews the whole codebase, including pre-existing issues and low-severity, DoS and prompt-injection findings. Upstream exclusions are treated as hypotheses only. Its findings stay `suspected` until verified. Agreement or disagreement with scanners is shown, and neither side wins automatically.
- **Strict gate with separate outcomes.** The assessment result, gate (`SECURITY_PASS|FAIL|INCOMPLETE`), remediation, corporate state and `PRODUCTION_VERIFICATION_PENDING` are reported separately. Any open confirmed finding, including low or unknown severity, blocks a pass. A finding closes only as fixed-and-verified, or as not-affected or false-positive with evidence. The binding covers project, git head, dirty tree, scope, task, artifact, provider versions, intel snapshot and registry. Any change invalidates it.
- **Protected core and product integrity.** Protected-core registry. Remediation classes A–E. Batches are owner-approved and bound to a hash. A PreToolUse guard (Claude Code and omp, fail-closed) blocks writes outside an approved batch. On every host, `validate` diffs the whole tree against a start seal and rejects these changes:
  - protected or core writes, signature changes, suppressions, undeclared or major dependency changes;
  - removed features or endpoints, disabled features, weakened tests, removed integrations;
  - edits to user changes.

  `complete` needs both a security rescan and functional test evidence. Rollback preserves user edits. Temporary mitigations stay open. Non-security defects are reported as `NON_SECURITY_FINDINGS — NOT MODIFIED`.
- **Corporate reports and incidents.**
  - Import supports SARIF, Snyk, SonarQube, Burp XML, Qualys, Nessus/Tenable, Rapid7, Fortify FVDL, Checkmarx, CSV, and text extracted from PDFs. Original IDs and evidence are preserved.
  - Before/after comparison classifies discrepancies. Imports never auto-confirm.
  - A UKit fix never closes a corporate finding.
  - Incident mode is read-only and preserves evidence. It classifies on a ladder: automated-probing → detected-vulnerability → attempted-exploitation → suspected-compromise → confirmed-compromise.
- **Performance** (`scripts/bench/security-scan-bench.mjs`, offline, macOS):

  | Files | Cold | Warm (cache) | `--changed` |
  |---|---|---|---|
  | 50 | 3.1 s | 0.24 s | 0.27 s |
  | 800 | 3.7 s | 0.30 s | 0.31 s |
  | 6000 | 3.7 s / 242 MB RSS | 0.54 s | 0.54 s |
- **Final audit hardening** (cross-checked with an independent reviewer):
  - The gate no longer passes on missing evidence. Empty coverage, no providers or an incomplete evidence binding now gives INCOMPLETE. The evidence binding must carry the full candidate identity (incl. dirty hash and provider versions). A false positive closes only with a repro test that names the finding, bound to that finding. An imported finding never closes through internal triage. Production stays pending.
  - Corporate findings are reconciled only by a comparable independent after-report (same scanner and format, no parse warnings, asset still in scope). A UKit `verify` never closes them. Tenable JSON is detected.
  - Batches:
    - Restarting an active batch is refused.
    - Rollback keeps files created after validate.
    - Dependency ops must land on exactly the approved version, and the rest of `package.json` (scripts, exports) is frozen. A corrupt manifest is rejected.
    - In `package-lock.json`, direct packages move only per an approved op. Removals and newly added install scripts are rejected. Other lockfile formats are not parsed.
    - Rollback keeps a recoverable copy of every file it overwrites.
    - A registry-protected manifest stays protected.
    - Batch git calls have a 60 s timeout.
    - Snapshots hash in streams under a total byte budget. Going over the budget gives `snapshot-truncated`: `start` refuses and the batch is never certified.
  - Managed scanners store the executable hash. A swapped binary is not used.
  - Incidents: `confirmed-compromise` needs a successful request whose path matches the webshell's own repo path, so a same-named file elsewhere does not count. Unlinked indicators stay `suspected`. Incident reads require a contained regular file.
  - Findings:
    - The same location reported by two providers keeps one ID.
    - Structured fields, references, package identity, rule ids and triage evidence are redacted at intake.
    - Evidence reads require the real path to stay inside the repo.
  - Inventory:
    - Unreadable, symlinked or corrupt manifests and lockfiles are reported as gaps.
    - Lockfile and installed versions stay as separate observations. Declared dependencies missing from an npm lockfile are a gap.
    - An imported SBOM is `sbom`, not `deployed`, unless the owner attests it.
  - A project `.mcp.json` alone raises the AI tool-execution checks.
- **Tests.** 24 files and 378 cases in `tests/security/` (all within the per-file budget), using local fixtures and a local intel HTTP stub. The package's unpacked ceiling was raised once to 11,380,000 for the new 352 KB security runtime.

## 3.7.9 - 2026-12-03

PROJECT_IMPORTANT.md now reaches every agent that does project work, and is presented as mandatory.

- **Subagents get the owner rules (Claude Code).** SessionStart never fires for subagents, so every delegated worker (bug-debugger, feature-implementer, reviewers, ...) started without PROJECT_IMPORTANT.md. A real-host probe confirmed it: a subagent answered NOT_IN_CONTEXT. A new `SubagentStart` chain step (`project-important-subagent.mjs`) hands each subagent the same envelope as `additionalContext`. It is fail-open and never blocks a spawn. After the fix the probe subagent quoted the file verbatim.
- **Workers on omp and Codex.** Neither host can inject context into a subagent, so the AGENTS.md OWN-01 rule now also tells subagents and delegated workers on any engine to read the root file when no `<ukit_project_important>` block is in their context.
- **Mandatory wording.** The envelope header used to say "follow them unless they conflict with higher-priority host instructions". It now states that the rules are MANDATORY, carry the same authority as CLAUDE.md/AGENTS.md, override UKit defaults, routing and skill guidance, and apply to delegated work.
- **Oversized files.** Above 6,000 code points the warning now tells the agent that later rules are missing and that it must read the full file. Before, the warning only asked the owner to shorten the file.
- **Renderer upgrades re-inject.** The SessionStart fingerprint now includes the renderer checksum, so an updated header is not skipped as "unchanged".

## 3.7.8 - 2026-12-02

`/ukit:sol-review <goal>` becomes an end-to-end goal run: the main session (e.g. Opus) owns the goal and Sol is a direct read-only advisor with no gate.

- **No Sol gate.** Source edits no longer wait for ĐỒNG Ý, and completion no longer waits for ĐẠT, for a running Sol job, or at the round cap. PHẢN BIỆN, CẦN SỬA, exhausted rounds, timeout and reviewer errors are information only. `final` runs without an approved plan. Completion rests on the independent contract: required tests, acceptance criteria, `/goal`, Owner STOP and the release policy. If that contract already continues, Sol's open important findings are appended with their content.
- **Direct advice with content.** Sol is told it advises the owning agent. It reads the owner's verbatim prompts to catch requirements a plan summary dropped. Findings come back with issue, root cause, evidence, a concrete `verify` check and `raisedOn` (plan version or diff fingerprint). Points raised on an older version are re-checked on the current one. `--question` asks a specific question, including after the round cap. Identical reruns cost no Sol call.
- **Legacy tasks resume.** Tasks held by BLOCKED_WITH_EVIDENCE, DECISION_PENDING or missing approvals continue, with findings and history kept. Late, stale and post-STOP results still never change state, and an upgrade never restarts a STOPped task.
- **Sol and the main session share one context.** Sol's review bundle now carries the project rules and the test/command output (`--evidence-file`). New evidence counts as a material change, so Sol re-checks. The prompt tells Sol to work with the main agent: agree when the work is sound, turn what it cannot see into a concrete `verify` check instead of an objection, and challenge stated decisions only with contrary evidence. The first round gives every real blocker plus at most 5 suggestions. Before, Sol saw only the plan and diff, so it often raised by-design behaviour as defects or answered "not enough evidence". Secrets in evidence are withheld.
- **The task closes on real completion.** Because ĐẠT is optional, a Sol task now also closes when the independent completion gate reports the task complete (`completedAt`). Later unrelated prompts are no longer treated as continuations of that task.
- The command protocol, the Sol Advisor rule section and the design doc now describe the new contract. A new regression suite (`solReviewAdvisorContract`) covers the missed requirement, the disagreement settled by a check, a bug fixed and re-reviewed, a late answer, a timeout, STOP, a failing required test and the BAGuide plan-v4 state.

## 3.7.7 - 2026-12-02

Three more bug-hunt rounds: 98 concrete bugs, each reproduced by a focused test that fails on the pre-round tree and passes now. No test was removed or weakened.

- **Round 7 (45).** Session-reader secret rules kept a superset of the shared redaction rules; observability/privacy redaction, analytics summaries and anomaly detection; memory hygiene `sk-` keys, episode paths, freshness and write-gate realpath containment, write-guard provenance; agent-runtime promotion/evaluation/context and tech-intel degrade; codeintel manifest/impact/retriever; cron adapter, pending confirmations, task watchdog; `protect-files` path case, `block-dangerous` flat scan, auto-allow and delegation gates; mission, feedback, token/output compression and compaction; review verdicts, triage, tier selection, test-batches outcome severity; rescue recovery state and reconstruction, mission classification, usage capture, Sol advisor.
- **Round 8 (24).** `resolve-context`/`verify-context` no longer drop intents that start with `--`; `amend-guard` refuses paths outside the handoff root; index symbol extraction covers `export abstract/declare class`, `export declare function`, generator and function-expression exports; sensitive-data guard: uppercase allowlist hashes, more dump verbs, `.git-credentials`/`.pgpass`, Grep `glob`, `env -0`/`export`/`declare -x|-p` dumps, `/proc/*/environ`; execution ledger keeps request-scoped fields across re-keys; stop coordinator no longer releases `Phase: done` on pipe-less INDEX rows or an unreadable INDEX; CLI rejects bad `--limit`/`--budget`/`--depth`, unknown advisor flags and `--project --flag`, and honours the injected home for `memory list --pending`; model roles ignore prototype keys; decision client/preflight type safety; OMP approval keys YAML-quoted; Codex advisor block removal keeps line breaks; memory records honour `valid_from`.
- **Round 9 (29).** Worktree sweep with same-named tags, non-ASCII tracked `.claude` files, relative symlinks and reordered dependency maps on provision, `..name` receipts on land; hook input/process output never cut mid code point, invalid hook timeout env values, decomposition plans no longer drop files beyond the 4th group; memory recall path normalisation, multi-line comments, BOM, topic page aliases and module boundaries, prompt-cache key includes item text, repeated query words; risk floor for `dbutils.js`, plural prompts and `./` targets, `route-task --adapter --vision`, `.env.*` lanes, backticked ready-gate statuses; review verdict phantom buckets; `vm`/`telemetry`/`diff`/`self-improve`/`doctor --gateway` honour the injected home; mission redaction of quoted values with spaces and `pwd`/`passphrase`, prohibitions no longer reported as drift; decision-coverage trailing commas and `Object.freeze(new Set(...))`, field-telemetry JSON-quoted keys, c100 audit presence checks and sub-agent transcript drift.

## 3.7.6 - 2026-12-02

Three more bug-hunt rounds: 123 concrete bugs, each reproduced by a focused test that fails on the pre-round tree and passes now. No test was removed or weakened.

- **Round 4 (46).** Observability redaction of quoted `KEY="value"`, per-run forbidden promotion, `constructor`-safe manifest/cross-check lookups, completion gate null requirement, future-dated schedule stamps, anomaly id collisions; execution ledger no longer credits failed Edit/Read or exit-unproven runs, exact task-id/predecessor matching, `env -u`/`npm run-script` verifiers, read-only classifier (`env cp`, `ls & cp`, `sort -o`, `git diff --output`); resumable-run block cap and flag parsing, output-pressure defaults, playbook `..hidden` paths/negated pass claims/"No CRITICAL issues"; token `;`/`::` handling, `git -C`/`-c` verbatim output, null exit codes, project-root path stripping, `git commit -n`, `existing-only-never`, U+FFFD byte cursor; installer BOM JSON/frontmatter/settings, `approval: ask` coercion, 0600 mode kept, cmd.exe `^` escape, symlinked `.omp` on uninstall; ready-gate id case, test-batches case estimates, ci-check matrix fail-open cases.
- **Round 5 (39).** `ukit status` survives null/garbage compact-history rows; `ukit intel enable|disable` never overwrites a corrupt config.json, `--task --json` parsing; progress guard interval validation; skill frontmatter end delimiter; unattended doctor detail; lane stats keep newest rows; gateway env/source attribution; review panel takes the most severe VERDICT; protected-path denylist trims paths; sensitive-value allowlist honours the bare value; memory migration of decisions without `what` and ISO `startedAt`, home config honoured by merged load/backup restore, typed rejection on invalid update, null tombstones, corrupt episode archive preserved; `protect-files` covers `.env.*` variants and case variants, model guard empty-field lines, `nohup`/`setsid`/`caffeinate` never auto-allowed, `..a.js` project files, vision-router repeat false alarm; TS ESM `./foo.js` → `foo.ts` import resolution, overlapping alias patterns, verification-plan cache key, `embed-index --root`, `.git-credentials`, negated fix-loop outcomes; stop-coordinator/handoff empty `RunId:`/`Cycle:` lines, metadata-section reconciliation, dispatch lock fail-open, ledger scan past 64 entries, lowercase `paused:`.
- **Round 6 (38).** codeintel `$` symbols, out-of-root semantic reads, co-change key collisions, dangling impact edges, `.gitignore` `**`/`?`, BOM JSON diagnostics; task-budget `*`/`+` bullets and comment lines, permission doctor BOM configs, unreadable `.gitignore` never overwritten, deselected files no longer hide siblings, corrupt marker migration journal; `..`-prefixed OS-temp paths, apostrophes in block/loop reasons, surrogate-safe reinject cap, `--token value` redaction in shell-watch, "don't stop, run all tasks" is not a veto; rescue state for `..` mission ids, rescue/observability/Sol reason redaction, model usage records no longer dropped (`Set.includes`), severer Sol restatement kept; agentRuntime/schema `constructor` lookups, NaN TTL, terminal backfill with empty journal; field-telemetry keyword-first redaction, overlapping safe-patch matches (the strict C97 `..name` resolver refusal is kept), `impact-context --changed=`, audit phase validation, freeze with unparseable start, cost report without `ts`.

## 3.7.5 - 2026-12-01

Three bug-hunt rounds: 62 concrete bugs, each reproduced by a test that fails on 3.7.4 and passes now. No test was removed or weakened.

- **Round 1 (22).** Guard: `block-dangerous` caught `git clean` flag clusters/`--force`, `git push` `-f`/`--force*` after the remote and `+refspec`, `git checkout -- .`, quoted rm targets. Tech intel: symlinked `.asar.unpacked` denied, allowRoot refuses home ancestors, PE/fat Mach-O header slice, partial results not cached. Sol advisor: literal pathspec, realpath `--file` checks, word-bounded HTTP status, error-line reason. Install/update: UTF-8 BOM in gitignore/settings/config merge, snapshot restore reads the failed ledger first, `..`-prefixed names no longer treated as escapes. Runtime: `test-batches run` with an empty inventory is INCOMPLETE (was PASS), transcript-tail boundary, digit-separator token counts, watchdog date compare.
- **Round 2 (21).** Lowercase digests in the sensitive-value scanner; delegation-gate tokenizer handles `sed ''` and `<`/`<<`/`<<<` redirects; safe-patch line numbers on CR/CRLF; task-budget validator counts aligned `|:---|` separators (src + runtime twin); surrogate-safe truncation (compact, output, review verdict, state packet, gateway probe); `ukit feedback` keeps every word; memory recall NFC normalisation, whole-word decision categories, sibling-dir episode rewrite, one corrupt validity anchor no longer disables the rest; triage no longer reads "trace" as "race"; "no errors" outcomes are not failed fix-loop rounds; Windows `\\` test paths; `resolve-context` flags; hook chain denies malformed payloads under fail-closed scripts (was exit 1 = fail open); `dùng`/`Đừng` negation; block-breaker count scoped per task; orphaned staged payload cleanup.
- **Round 3 (19).** `refresh-index`/`triage`/`build-index`/`impact-context` no longer take the next `--flag` as a value; topic slugs no longer collide (`src/a-b` vs `src/a/b`), old pages are migrated with their agent notes; renderer keeps CRLF/trailing space on `##` headings; manifest rejects Windows-absolute paths on any host; empty `workspaces.packages` is not a monorepo; omp stall snapshot skips `null` JSON lines; codeintel last-word truncation and `constructor` file counts; observability drop totals ignore NaN/negatives and timestamps normalise to UTC; mission journal redacts `DB_PASSWORD=`/`"token":` values (linear-time lookbehind, 200 KB in <50 ms), Windows path overlap, `..` mission id, re-accepted decisions; handoff `Phase:`/`Paused:`/RUN cursor empty fields no longer swallow the next line, `Phase: done (note)` is terminal; publish guard version match is whole-token (`2.3.1` ≠ `2.3.10`); `run-core-batch` runs from paths with spaces/symlinks.

## 3.7.4 - 2026-12-01

Sol review is now a mutual-learning exchange; the primary agent always makes the final decision and the owner is never asked to break a tie.

- **Lesson from the last run.** A plan review ended BLOCKED_WITH_EVIDENCE at round 3 although the primary had ACCEPTED all 13 critical/major findings with concrete actions. Only evidenced rebuttals counted as decisions, so agreeing was penalised and arguing was rewarded, and the owner had to confirm by hand.
- **Agreement counts as a decision.** Plan phase: ACCEPTED / PARTIALLY_ACCEPTED / ALREADY_RESOLVED with an evidenced action, or an evidenced rebuttal. Final phase: ALREADY_RESOLVED with evidence (the code really changed), or an evidenced rebuttal.
- **No more owner dead end.** At the round cap the outcome is PRIMARY_DECISION when every open blocker has a recorded decision, otherwise DECISION_PENDING (never closed). A post-cap call with missing decisions returns `decision-required` with the ids and does not call Codex. An unchanged candidate records PRIMARY_DECISION without Codex. A changed candidate gets one more learning round. A legacy BLOCKED_WITH_EVIDENCE state on disk is treated as pending.
- **Stop gate continues instead of handing back.** DECISION_PENDING returns `continue: true` (`gateRelease: sol-review-decision-pending`) with the ids to decide. It hands back only at the continuation cap.
- **Prompts rewritten as collaboration.** Sol and the primary share knowledge, say what is good, learn from each other and aim for a result above the owner's expectations. The PRIMARY_DECISION result carries a per-id decision list (Sol's view, the primary's decision and reason) to report to the owner.

## 3.7.3 - 2026-12-01

Windows fix found by cross-platform CI.

- **Stop completion gate now runs on Windows.** `stop-coordinator.mjs` decided whether it was launched directly by comparing `new URL(import.meta.url).pathname` (`/C:/…`) with the argv path (`C:\…`). On Windows these never matched, so the coordinator exited 0 without evaluating and every Stop was silently allowed. It now uses `fileURLToPath`. macOS/Linux behaviour is unchanged.
- **Windows CI test harness fixes (no test removed or weakened).** npm is spawned through the product's `cmd.exe` invocation (`npm.cmd`); the realpath-missing harness keeps the MSYS `<root>/usr/bin` + `<root>/tmp` layout; packed-path comparisons use the native realpath (8.3 names); POSIX exec-bit assertions run on POSIX only (Windows has no exec bit; releases are packed on POSIX); the Round4 Stop replay prints the hook's output on failure.

## 3.7.2 - 2026-12-01

Fixes found by cross-platform CI (Windows/Linux).

- **block-dangerous hook on Windows.** Project-containment checks compared backslash paths against `root + '/'`, so allowlisted in-project targets were misjudged on Windows. Paths are now normalised to forward slashes on win32 before canonicalisation and comparison (no behaviour change on macOS/Linux).
- **docs-manager skill uses the real doc names.** `SKILL.md`, `conventions-and-examples.md` and `init-project-docs.sh` referred to `docs/project.md` / `docs/memory.md`; installs create `docs/PROJECT.md` / `docs/MEMORY.md`. Case-sensitive filesystems (Linux) missed them.
- **Windows-safe tests (no test removed or weakened).** Isolated test HOME sets USERPROFILE/APPDATA/LOCALAPPDATA; `.sh` hooks launch through the hook shell resolver; Git Bash MSYS paths are mapped with `cygpath`; CRLF output is handled; the installer isolation test has a budget covering its 180 s child and teardown retries on EBUSY; the realpath-missing harness copies only files from Git `usr/bin`.

## 3.7.1 - 2026-12-01

Routing fix found by a real-LLM A/B benchmark of 3.7.0.

- **Technical-intelligence routing covers compiled-binary questions.** Prompts such as "What exactly is bin/syncd? … the Go toolchain version it was built with" or "what is this binary" did not route to technical-intelligence in 3.7.0; they do now. Ordinary prompts ("fix the binary search in src/search.js", "what is the Go version in go.mod?") still do not route. Route catalog mirrors stay byte-identical; regression cases added.

## 3.7.0 - 2026-12-01

Lean Intelligence replaces the Full REA engine. 3.6.1 was never published; its Sol changes ship here.

- **Full REA removed.** UKit no longer installs, syncs, downloads or runs `rea-agents`: the managed provider, lock profile, self-test fixture, `ukit rea` command, install/update sync, `--no-rea`/`UKIT_SKIP_REA`, the REA upstream release check and the direct-REA hook rule are gone. No MCP server was ever registered by UKit.
- **Lean Intelligence (`ukit intel`).** Bounded, read-only recon in pure Node, with optional trusted system tools (absolute system paths only, never PATH/project): directories (incl. hidden `.webpack`/`.vite` bundles), `.asar` read in memory (no extraction, traversal rejected), Go build info, Mach-O/ELF/PE, wasm, SQLite (read-only, immutable), zip/apk/jar, Hermes, minified JS. Subcommands: `status`, `decide`, `recon`, `compare`, `evidence`, `brief`, `promote`, `runs`, `cache`, `allow`, `enable`, `disable`. Zero install.
- **Reused, not rebuilt.** Authorization roots, admission bounds, owner STOP, job lock, digest-keyed cache, the evidence envelope (6 KB untrusted-banner projection, redaction) and the knowledge/promote path now serve the lean provider.
- **Automatic routing on by default** (`techIntel.autoRoute`, default true) with tighter EN/VN triggers for built/minified/compiled artifacts; ordinary coding prompts do not route there.
- **Skill rewritten** from aicodeking/leanrea@09ba4aa (MIT, attribution and licence shipped): L0 source/knowledge → L1 `ukit intel recon` → at most 1–2 capped slices; runtime/attach/network capture only with owner authorization; no npx/brew/rm examples.
- **Legacy cleanup.** `ukit install`/`ukit update` remove the 3.6.x provider at `~/.ukit/providers/rea` — only when UKit's own marker files are present, never through a symlink, non-fatal.
- **Sol advisor is opt-in by uncertainty.** The core rule now says the default is not to call Sol. Call it only on real uncertainty: an unclear request, a non-obvious decision, a risky change, a twice-failed debugging attempt, or before claiming a risky task complete. Small or clear tasks never call it.
- **No automatic Sol nudges.** The per-prompt router hint suggesting a Sol advisor call is now opt-in (`solReview.advisor.autoHint`, default off). Sol is used when the owner asks (`/ukit:sol-review` or plain words).
- **Sol out of quota never stalls work.** When the `/ukit:sol-review` reviewer is unavailable (quota/rate limit, auth, timeout, connection), the phase is marked degraded — never approved — and the edit/completion gates stop waiting on it. The agent continues with its own verification and reports the gap. A later successful review clears the marker.

## 3.6.0 - 2026-12-01

Technical Intelligence layer: evidence-backed analysis of shipped artifacts through a managed REA provider.

- **Managed REA provider.** `rea-agents@6.7.0` is pinned and installed under `~/.ukit/providers/rea` with a lock profile (zod / isomorphic-git overrides). REA 6.8.0 to 7.0.0 are not adopted: they need Node `^22.23.4 || ^24.22.1 || >=26.12.1`.
- **Auto-install and verify.** `ukit install` and `ukit update` install/verify the provider with a self-test, rollback on failure, and warn+skip (never fatal). Supported Node: `^22.19.0 || ^24.11.0 || >=26.0.0`.
- **`ukit rea` commands.** status, setup, sync, enable/disable, allow, decide, analyze, compare, evidence, brief, promote, runs, cache. `analyze --force` re-runs; the `no-new-evidence` stop rule otherwise returns the previous evidence id for the same question + target digest.
- **Security.** Targets must be static and inside the project; anything else needs `ukit rea allow`. Admission checks, owner STOP, and TOCTOU re-hash apply on every run. Direct `rea` / `rea-agents` invocations are blocked by `block-dangerous`.
- **Evidence, projection, cache.** Envelopes, size-capped model projections, and an LRU/TTL result cache under `.ukit/storage/tech-intel/`.
- **Skill and routing.** New skill `technical-intelligence`; its route entry is gated by `techIntel.autoRoute` (default `false`).
- **Tooling.** `yarn bench:tech-intel` benchmark; `check-rea-upstream` release step reports upstream REA drift.

## 3.5.41 - 2026-11-30

Decision-plane measurement: live `unic-decision` quality can now be read from `decisions.tsv`.

- **Route shadow no longer scores impossible comparisons.** When the deterministic baseline is not one of the question's candidates (e.g. `resume.next-action` = `execute-current-milestone`), the question is skipped as `baseline-out-of-vocab` instead of being recorded as a disagreement. Live data had `resume.next-action` agreeing 2/40 for this reason alone.
- **Receipts can be joined to routes.** Per-question shadow rows carry `route=<16-char fingerprint>` after `batch=<id>` (helper path and hook path).
- **Gateway rejections keep their HTTP status.** `unic-decision` (runtime and `src/decision/client.js`, parity-tested) returns `httpStatus` on 4xx/5xx; receipts record `fallback=endpoint-rejected:400` and similar. `fallbackCode` values are unchanged.
- **Review verdict writes a receipt.** `review-verdict.mjs` appends one `review-verdict-{applied|fallback|shadow}` row (stage, outcome, keys, model-vs-deterministic agreement, no finding text). Best effort: a write failure never changes the verdict.
- **Observability reads `decisions.tsv`.** New ingest source `decision_receipts` (byte-offset cursor, rotation-safe; non-decision-plane rows are counted as rejected).
- **Eval on real findings.** `scripts/bench/decision-prompt-eval.mjs` gains a frozen `holdout3` split (36 Sol findings, draft labels pending owner review, `--build-holdout3` to regenerate) and a `reviewAppliedBySet` metric that scores the review bucket after the production safety floor. Results and the R10 decision: `docs/pstack/DECISION_EMBEDDING_AUDIT.md` §7.

