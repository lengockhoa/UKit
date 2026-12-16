# Changelog

All notable changes to UKit are documented here.

## 5.2.70 - 2026-12-17

### Batch 26: 60 more V5 requirements closed by independently audited behaviour tests; fixes found by them
- Stop loop breaker: the mission-progress input is computed once (`missionLoopProgress`) and passed on both the fresh and the watchdog-replay path, so alternating replayed Stop blocks trip the breaker. Mission progress now comes from the graph's last recorded event (`seq`/id) instead of the graph file's size and mtime, so a no-op TodoWrite that rewrites the file no longer counts as progress.
- Task watchdog: restored `describeSplitReason`/`describePause`, which an earlier cleanup removed while still in use; a task past its hard budget threw instead of producing its split/pause stop block.
- Mission: replay of an unreceipted mutation and a milestone update on a closed plan are refused; an owner STOP without an origin is still honoured; the closure report lists open intents; repeated Stop blocks are deduplicated. A repeated close-check reuses the stored plan fold byte for byte until a receipt arrives.
- `ukit mission normalize --file`: the reservation's controller generation binds only to an exact session match (session `abc` no longer adopts the reservation of `abc-def`).
- Sol advisor: findings the main agent does not address are reported as unmatched, and `--dismiss` requires `--note`.
- Changelog correction for 5.2.69: its "missing full stop" bullet was wrong; the core long-run rule actually gained the sentence that a textual handoff from another session/tool is a claim kept as an unverified hypothesis (`ukit mission handoff-context`).
- Ledger: 60 items closed; 91 stay partial with the exact gap (for example no dedupe of a re-delivered prompt). Done 5854 -> 5914 of 11789. Guard test `tests/release/v5Batch26Closures.test.js`.

## 5.2.69 - 2026-12-17

### Batch 25: 100 more V5 requirements closed by independently audited behaviour tests
- Sol advisor: the project-rules bundle now carries the project's own `AGENTS.md` beside `CLAUDE.md` and `PROJECT_IMPORTANT.md`. Each rule file gets its own 4500-byte budget, and `AGENTS.md` lines are deduplicated only against the `CLAUDE.md` excerpt actually sent, so rules cut from one file still reach Sol through the other.
- Handoff context: source paths are contained by real path and path segment (a symlink or `..` cannot escape the project), truncation is reported honestly, and the help text and core instructions mention it. Mission command, owner and status receipts are kept; `--session` is recorded on receipts and the release candidate records its owning session; restore carries approvals.
- Paths compare using the on-disk case; the `verify.run` invocation is redacted before it is journalled.
- Install journal: the `UKIT_TEST_FAULT_AT` test seam only fires inside a disposable consumer under the OS temp dir, so an exported variable can never interrupt a real install or update.
- Instructions: missing full stop in the core long-run rule.
- Ledger: 100 items closed (142 planned). 41 stay partial with the exact gap, including the 15 publish-obligation items: on Sol's advice, prose regex/LLM must not gate Stop until a structured agent-owned publish obligation exists. 1 is rejected by the audit. Done 5754 -> 5854 of 11789. Guard test `tests/release/v5Batch25Closures.test.js`.

## 5.2.68 - 2026-12-16

### Batch 24: 136 more V5 requirements closed by independently audited behaviour tests
- Mission control: taking the controller lease can now be fenced by a task/project/worktree claim (`ukit mission controller acquire --task/--project/--worktree`); a mismatched claim is refused before the lease is read or written. Paths compare case-insensitively and separator-insensitively on Windows.
- Mission jobs: a job records its launch command; `plan job end --owner/--command` records a success whose owner or command does not match the job as a failure (`ownerMismatch`/`commandMismatch`).
- `ukit mission verify --run` now journals every executed run (pass or fail) as a `verify.run` event with environment, invocation, expected (acceptance ids and text), observed (exit code, timeout, output hash) and status. A failed run is still never evidence.
- Ledger: 136 items closed (158 planned; 22 stay partial with the exact gap — e.g. no queued/cancelling dispatch state, no landing gate before dependent dispatch, no permission grant check on mutation intents, owner preference vs a clear recommendation, Stop continuation not fenced to the lease holder). Guard test `tests/release/v5Batch24Closures.test.js`.

## 5.2.67 - 2026-12-16

### Batch 23: rewritten proofs for the 60 audit-rejected items; owner-class items decided item by item
- UVE evidence integrity is now an HMAC keyed by a per-install key (`~/.ukit/uve-integrity.key`, mode 0600, created on first signing). A store-only writer can no longer re-forge a record; legacy unkeyed records are rejected and re-run, never re-signed. The values (hashed) of allow-listed environment variables are part of the evidence key. The threat model (`docs/release/uve-threat-model.md`) states the boundary. Because `uve.mjs` changed, earlier recorded shadow evidence no longer counts toward the gate until re-recorded (fails safe: the full suite runs).
- UVE runner: worker reuse requires an adapter manifest that declares `reuseSafe` with a reason; `history.json` carries a schema number and an unknown schema is read as cold.
- Release report: a native target is reported verified only with a passing evidence record; an empty, FAIL or missed record leaves it unverified with the reason.
- Mission: a recorded decision goes stale when its task is revised or cancelled (`decisionValidity`), and the closure report names what must be re-verified with recovery details. The dispatch hook records an assignment packet derived from mission state (live requirements, Playbook, unverified acceptance) when the dispatcher supplies none; declared write paths that escape the project (judged on real paths, so a symlinked root alias is not flagged) are warned; writers in different claimed worktrees no longer conflict; evidence carries its requirement id and evidence naming another requirement is rejected. A project file whose name starts with `..` (e.g. `..foo`) counts as inside the project for both the path warning and the dirty-edit check.
- Handback gate blocks needless permission questions (English and Vietnamese) while necessary questions still reach the owner; Sol advisor labels live observations and cached replays differently.
- Install/update: owner-edited managed files that were replaced are listed in full on their own line with their backup location; unedited replacements are summarised.
- Evidence: of the 60 items rejected in batches 21-22, 48 now close through rewritten tests accepted by an independent audit (11 after a fix round and re-audit); 12 stay partial with the precise remaining gap. The 1256 owner-class items were judged against their master sentence: 59 are n/a (33 crosswalk/reference headings, 13 build-run-only steps, 13 owner-publication-approval items superseded by PROJECT_IMPORTANT §4.4), each confirmed by a second independent reviewer; the other 1197 stay open with the artifact or product proof they need. Ledger: done 5570 -> 5618, n/a 10 -> 69 of 11789. Guard test `v5Batch23Closures`.

## 5.2.66 - 2026-12-16

### Batch 22: UVE (verification engine) behaviour tests mapped item by item; fixes found by them
- UVE preflight: the environment check now also reports unrendered project-name tokens in managed configuration (`.json`, `.yml`, `.toml` under `.claude`, skipping `.claude/worktrees`), a half-built index (missing `meta.json`, `imports.json` or `files.json` under `.cache/index`), and a nested copy of the source tree made with its absolute path (the remedy asks the owner to confirm before anything is removed). A one-segment root such as `/app` re-created under itself is an ordinary folder and is not reported.
- UVE rank benchmark: `scripts/bench/uve-rank-eval.mjs` no longer crashes printing the summary when no fix commit was evaluated (prints `n/a`).
- Evidence: trace tests for UVE evidence reuse, planning, worker scheduling, environment classes and reporting, plus V5-01/V5-04/V5-09 items. Every item was checked by an independent read-only audit (the lane 5 preflight fix was re-audited after the required change); the ledger closes only accepted items: 132 newly done (5438 -> 5570 of 11789), 24 rejected with reasons. A closure guard test checks that each closed item cites its own behaviour test.

## 5.2.65 - 2026-12-16

### Batch 21: behaviour tests mapped item by item to V5-01..V5-20; fixes found by them
- Verification plan (Rust): crates that depend on a library only through a target-specific table (`[target.'cfg(unix)'.dependencies]`, `[target."cfg(windows)".dev-dependencies]`) now count as dependents, so an interface change verifies them too.
- Mission delays (V5-19): `ukit mission delay start` accepts `provider`, `worktree`, `resource` and `verification` reasons, so these waits keep their own reason instead of falling into `other`.
- Sol advisor: the git HEAD is part of the advice cache key, so a new commit with a clean tree never replays the answer given for the previous commit.
- Index ranking: a dedicated regression test pins the 5.2.64 importer-boost anchor (a weak incidental match lends no `imports_match:` boost).
- Evidence: trace tests for STOP/cancel fences, controller authority, ownership, worker limits, steering, Sol advice re-runs, update customization, memory guidance and owner delivery. Every item was checked by an independent read-only audit; the ledger closes only accepted items: 107 newly done (5331 -> 5438 of 11789), 36 rejected with reasons. A closure guard test checks that each closed item cites its own behaviour test.

## 5.2.64 - 2026-12-16

### Batch 20: installed-project scenarios for telemetry, update, memory, goal, STOP, Lean Code and Rust; fixes found by them
- Telemetry: a completed dispatch is no longer counted as a failure, the dispatch span carries its `toolUseId`, and the timeline counts a Sol `done` span as success.
- Update: the runtime cache is seed-once and ledger-tracked (`ownedSeed`), so `ukit update` no longer resets live hook state and uninstall removes the cache.
- Index: JS class method rows carry their parent class, so same-named methods of two classes stay distinct (index schema v14).
- Safe Patch: concurrent writers on one file are serialized with a cross-process lock (no lost update under parallel patches).
- Memory: a v2 promote of an unreviewed candidate upgrades its trust so recall can return it. Registry consumer evidence redacts temp roots and home paths.
- Goal and STOP: a goal that stays stopped after a refused resume still fences new dispatch; a dispatch end from another session is diagnosed as foreign; STOP wording names the task scope; an omp batch notification frees its own indexed dispatches even when another session holds the same bare id.
- Lean Code: "consolidate duplicates" / "delete dead code" orders route the refactor playbook; a defect, create, question, performance or read-only ask does not.
- Sol advisor/review: the secret-path filter is now a superset of the index's sensitive-path rules (`.pypirc`, `.jks`/`.keystore`, credential files, `.ssh`/`.aws`/`.gnupg`, any `.env*`).
- Rust: triage recommends the crate's `cargo test` command (falls back to the package-manager command if the cargo helper fails, and never reuses a cached cargo command after `Cargo.lock`/toolchain changes); bin/example/bench targets get `--bin`/`--example`/`--bench`; manifest paths and test names are shell-quoted; unsafe toolchain channels are dropped; only a cargo build `target/` dir is skipped. A prompt naming a `.rs` file (including `./`, `../`, `~/`, `/`, `C:/` paths) routes the rust skill; `.rs` hosts and URLs (`api.shop.rs`, `https://www.b92.rs/page`, `docs.rs`) do not.
- Index ranking: only strong direct matches (at least half the best direct score) lend importer boosts, so a weak incidental hit in a shared helper no longer lifts every script importing it above the real owner (gold natural-en top1 0.73 -> 0.82, error-string 0.9 -> 1).
- Package: the dev-only `scripts/e2e/v5-*-installed.mjs` evidence harnesses are excluded from the npm package; the Sol filter also withholds `id_*.pub`.
- Index core loads `verification-plan.mjs` lazily, so staged index mirrors without it stay loadable.
- Evidence (repo-only harnesses, packed candidate installed in an isolated HOME): S23 update, S26 telemetry, S28 index/safe-patch, S30 goal, S33 memory, S34 STOP, S35 Rust, S36 Lean Code; plus existing behaviour tests mapped item by item. Every item was checked by an independent audit; the ledger closes only accepted items: 78 newly done (5253 -> 5331 of 11789).
- Still open: four uve-evidence files contain temp/home paths; route-state caches keep a verbatim `password=` prompt; `memory search` ignores `enabled=false`; a bare dotted `parser.test.rs` (no directory) does not route rust.

## 5.2.63 - 2026-12-16

### Batch 19: fix the installed-project contradictions found in batch 18, then observe again
- Director and model: dispatch now reads the Director binding and records it on the dispatch event. `ukit status` shows the host model actually in force (`Director: … host default (settings.json: <model>)`); the old `Model:` line is now `Router model: …` and says it is a router setting, not the Director model.
- Tier model on Claude Code: when the router escalates a worker to a higher tier, the PreToolUse hook applies that model to the Agent/Task call (`updatedInput.model`). It does this only when the caller set no model, the permission mode is known and not plan, and no Agent/Task `permissions.ask` or `permissions.deny` rule exists in any settings layer, including managed policy (an unreadable layer counts as a deny). Every dispatch records `modelApplied` (`applied-host-input` or `advisory` with the reason). A model below the lane's tier is never overridden; it is recorded as advisory `model-below-lane`. Codex and omp stay advisory (no hook can rewrite the call there).
- Agent presets (`.claude/agents`, `.omp/agents`) are now managed templates: `ukit update` refreshes an unedited preset, and keeps a preset the user edited. Older installs migrate on the next update.
- Custom skills in `.claude/skills/<name>/SKILL.md` become routable when their frontmatter declares `triggers:`; a description alone never routes. The folder name also routes, but only when it is compound (`acme-billing`); a single word like `api` does not. Reads are bounded.
- Evidence records no longer contain per-machine temp paths (uid, macOS temp-dir token), including the host's dash-encoded form; the redactor and the privacy test cover them.
- The Rust route no longer fires on a bare "crate"; it needs `crates.io`, `rust crate`, `cargo crate` or `crate feature/dependency/version`.
- A prompt that activates no skill still gets its playbook injected (for example the release playbook for a publish prompt); greetings, informational and delivery-only prompts get none.
- After compaction, the restored context names the active playbook and its file.
- `ukit mission verify <id> test <ref>` now needs proof that the check ran: a passing execution receipt for the same command, recorded within the last 2 hours and after the current HEAD commit, or `--run`, which executes the command and stores its exit code. A bare command string is refused. Instructions updated for all engines.
- `uve-preflight.mjs` no longer contains a template token literal; a new consistency test fails if a placeholder survives in shipped template code.
- Installed observation on the packed 5.2.63 candidate (repo-only harness, now with an explicit item map, live gates, `--tarball` and a local registry proxy so `ukit update` resolves the candidate): `docs/release/evidence/v5-05-06-installed-live-2026-12-16.json`. 178 of 224 observed items proved; an independent audit accepted 127 and rejected 51. The ledger closes the 127 (84 newly), and reopens 8 items that rested only on the 2026-12-15 record and are not supported by the newer run. v5 trace: 5253 of 11789 done.
- Still open, recorded as contradictions: dispatch admits a dispatch under an invalid model-tier config; `mission guard` allows a publish when no mission plan exists; the Bash hook does not enforce the release gate on `npm publish`.

## 5.2.62 - 2026-12-15

### Batch 18: real installed-project observation of V5-05 (Director lane/effort) and V5-06 (Playbooks/Skills)
- New repo-only harness `scripts/e2e/v5-director-playbook-live.mjs` (not shipped in the npm package). It installs the published 5.2.61 (and 5.2.60 / 4.0.1 as upgrade predecessors) into disposable git projects with an isolated HOME and runs 22 scenarios covering the 346 V5-05/06 items whose gap was "needs authentic installed/live observation". Nine real host turns were attempted (claude -p, codex exec, omp); 6 succeeded and 3 Claude turns ended with `error_max_turns`, recorded as not proved.
- Record: `docs/release/evidence/v5-05-06-installed-live-2026-12-15.json`. 122 items could not be proved by any installed observation (process/reporting duties, measurement, undefined cases). Of the 224 observed, the harness marked 103 proved; an independent read-only audit accepted 51 and rejected 52 (weak or mismatched checks). Only the 51 accepted items are closed in the ledger (5126 -> 5177 done); every other observed item now carries the observed reason as its gap.
- Contradictions observed in the installed 5.2.61 and recorded, not fixed in this release: dispatch never reads the Director binding (only `ukit status` does); `director.model` null vs `model: opus` in the installed `.claude/settings.json`; lane/effort are recorded but not enforced on the host call; a user-edited preset is overwritten on update; a custom skill survives update but is never routed; a prompt with "crate" activates the rust skill; `ukit mission verify` accepts a reference without anything having run; the release playbook chosen by route-task is not injected by the prompt hook; `{{ project.name }}` inside `uve-preflight.mjs` source text is rendered at install.
- The audit also lists 17 harness defects (in the record's `audit.harnessDefects`); they were not fixed before this record, so a harness "proved" verdict alone never closes an item.
- No product runtime change.

## 5.2.61 - 2026-12-15

### Batch 17: triage of the not-done v5 trace items (maintainer tooling only)
- New `scripts/release/trace-classify.mjs` (not shipped in the npm package). It puts each not-done, not-n/a requirement of `docs/release/v5-trace/*.json` into one evidence class, based on its recorded gap: owner decision, report/evidence record, UVE per-line test, repo test, live run, measurement, known limit, or unclassified. Words inside the quoted requirement text never decide the class. It writes `docs/release/v5-trace-classification.{json,md}`; `--check` fails when they are stale.
- Result over 6653 items (6648 partial, 5 open): owner 1277 · report 287 · uve 665 · test 1219 · live 1835 · measure 958 · limit 330 · unclassified 82. Items that share a reason are grouped, so one run or one owner decision can close a whole group.
- This is a planning aid, not evidence: no status changed (ledger still 5109 master / 5126 total done). The rules read gap text only. A 60-item manual sample found about 8% debatable placements, and some gaps predate later fixes, so each item is re-checked on current code before it is closed.
- No product runtime change.

## 5.2.60 - 2026-12-15

### Batch 16: V5-02 installed sol-review goal, V5-16 update hygiene + native trace, V5-17 memory diagnosis
- `ukit memory recall --explain` now names records of this project that were excluded for task scope, expiry, pending approval or provenance by id (never content), next to the existing counts. Forgotten, archived, other-project, unbound and user-scope records stay counts only, even when their reason is one of these (e.g. an expired record in a cloned store).
- `project-intel` reports Rust crate targets from each `Cargo.toml` at any depth: explicit `[lib]`/`[[bin]]` paths, else the default `src/lib.rs`, `src/main.rs` and `src/bin/*.rs` (honoring `autolib`/`autobins = false`). Before this fix, workspace members such as `crates/<name>/src/main.rs` were missed. TOML values in single quotes or with a trailing `# comment`, and section headers with a comment, are now read correctly (this also fixes Cargo dependency versions with a trailing comment).
- Registry consumer E2E checks two more things after `ukit update`: no hook command registered twice (Claude, Codex, omp configs; `settings.json` + `settings.local.json` of one engine count together) and no stale managed file left behind (`scripts/e2e/lib/update-hygiene.mjs`). A tombstone no longer excuses a retired path that still holds UKit's recorded bytes, and the check reports how many paths were retired/removed so a pass with nothing retired is visible. A real 5.2.58→5.2.59 update passed 20/20 on the earlier duplicate-hook check; the stale-file half of that run was vacuous and is re-run on 5.2.60.
- Managed retirement refuses to delete a proven-unchanged file when no backup root can be written.
- Evidence:
  - V5-02: a scoped sol-review task in a disposable installed consumer (`tests/e2e/w160SolReviewInstalledGoal.test.js`).
  - V5-17: a real `git clone` memory trace, plus time-to-diagnosis of `recall --explain` vs search/expand/export. Measured: 1 call / 579 B vs 4 calls / 6374 B; human time UNKNOWN (`docs/release/evidence/v5-17-memory-diagnosis-2026-12-15.json`).
  - V5-16: Rust entry points traced on real cargo fixtures, and a CPU profile taken before the native decision. No new native op was selected (`docs/release/v5-16-native-speed.md`).
- Trace: V5-16 #144, #407 and #500; V5-17 #405 and #500 are done. V5-02 #243 and V5-16 #346 stay partial (no real host sol-review run; no real registry update that retires a path yet).

## 5.2.59 - 2026-12-15

### Batch 15: V5-02 native Goal adapter
- New `mission/native-goal.mjs`: UKit reads the host's own Goal state and never sets, changes or clears it.
  - Claude Code: session transcript `goal_status` / `/goal` records. The scan goes backward in chunks and is bounded at 8 MiB; "no goal" is reported only after a whole-file scan.
  - Codex: `codex app-server` `thread/goal/get`, bounded at 3 s.
  - omp: recorded as unobservable.
- Goal activation (first Agent/Task dispatch) reads the native state before the goal attaches. It records host, adapter version, operation, native version and state, binding, `continuationOwner` and limits on `goal.activate`. Native mode is recorded only when the host goal was read as active; otherwise the fallback reason is named.
- Each Claude Stop records the one continuation owner as a `goal.continuation` mission event (`ukit-stop-gate` / `host-native-goal` / `none`), with every other signal kept as an input. A native "met" is marked as not UKit closure. The stop decision is unchanged.
- Codex `ukit mission dispatch start` reads the goal of `CODEX_THREAD_ID` and passes it to the activation.
- New `ukit mission goal native [--engine claude|codex|omp]` and `ukit mission goal condition`. The condition command proposes a compact English condition tied to the closure predicate; the owner authorizes it by setting it.
- Live probe (`scripts/bench/native-goal-probe.mjs`) against Claude Code 2.1.332, codex-cli 0.172.0 and omp 18.20.0: `docs/release/evidence/v5-02-native-goal-2026-12-15.json`, described in `docs/release/v5-02-native-goal.md`.
- Trace: V5-02 #082, #083, #086, #092, #102, #282, #284 and #287 are done.

## 5.2.58 - 2026-12-14

### Batch 14: V5-20 measured intake + release tooling follow-ups
- `scripts/bench/language-intake-ab.mjs`: baseline-vs-candidate measurement of the language intake through installed registry packages (baseline 4.0.1, before V5-20; candidate = registry latest). Matched English/Vietnamese masters (24 requirements, same literals), a fresh `ukit install --tools=all` project per measurement, interleaved runs. It measures ingress latency and injected context of the production UserPromptSubmit hook, the Codex `mission capture` path, `mission restore`, storage growth and normalization calls, plus a with-normalization arm and a duplicate-work check. Evidence: `docs/release/evidence/v5-20-language-intake-ab-2026-12-14.json`; summary: `docs/release/v5-20-language-intake.md`.
- Staged release: a stop recorded by an earlier attempt moves to `priorFailure` when the command is re-run, so the Vietnamese report no longer prints a stale "Dừng tại …" line after a resumed run completes.
- `yarn release:staged` / `yarn release:verify`: npm calls drop yarn v1's injected `npm_config_registry=https://registry.yarnpkg.com` (5.2.57 hit ENEEDAUTH this way); an explicitly configured other registry is kept.
- `verify-release`: registry and git readers resolve on `close` (stdout fully drained) instead of `exit`.
- Registry consumer evidence for 5.2.57 (fresh 15/15, update 5.2.56→5.2.57 18/18, simple and spaced paths, darwin-arm64).

## 5.2.57 - 2026-12-14

### Batch 13: npm / release channel
- `verify-release --post-publish --source-parity` also checks the git tag `v<version>`: it must be HEAD (the tree whose pack is compared with npm) with no packaged file modified, exist on origin at the same commit, and GitHub's Latest release must be that tag (not a draft or prerelease). It fails closed when git or gh cannot be read. `yarn release:staged` runs it after promoting to `latest`.
- `scripts/e2e/registry-consumer.mjs --fresh[=<version>]`: a first-time user installs straight from the public registry into a clean isolated prefix, then runs `ukit install --tools=all` and `doctor`, and checks that the installed native binary is byte-identical (sha256) to the published prebuild manifest.
- Real-ship delivery record for 5.2.56: `docs/release/evidence/v5-delivery-5.2.56-2026-12-14.json`. It contains the publish receipt, release:verify, the review receipt, registry plus tag/GitHub parity, a fresh registry install (15/15, simple and spaced paths) and `ukit update` 5.2.55 → 5.2.56 (18/18, both layouts), all on darwin-arm64.
- Trace: the V5 standard delivery block (463–468, 472–480, 496) is closed in every V5 row where it was still partial or open (261 requirements).
- This release is shipped through `yarn release:staged` (next → isolated install → latest).

## 5.2.56 - 2026-12-14

### Batch 12: Windows / native / prebuild
- Fix (Windows): the in-process handoff model guard spawned `handoff-model-guard.sh` directly, so every Windows transcript path hit `spawn EFTYPE` and the fail-closed guard blocked every Edit/Write/Bash. It now launches through the resolved Git Bash (`UKIT_BASH_BIN`, `CLAUDE_CODE_GIT_BASH_PATH`, standard install paths, PATH) and still fails closed when no Bash can start.
- The packed-artifact smoke test now checks the installed native binary from the clean consumer: target, manifest digest and size, the binary's sha256, `source: installed` resolution through the consumer's own loader, and the handshake.
- Cross-platform CI run 49291246555 on 81cdce9c: windows-latest, windows-11-arm (native arm64 Node), ubuntu x64/arm64 and macOS arm64 all pass. Evidence: `docs/release/evidence/w21-windows-native-ci.json`. Trace: UVE #065 done, V5-16 #362 open → partial (5 of 8 cells), UVE #074 stays partial. Node 24 and the darwin-x64/musl cells are not executed.

## 5.2.55 - 2026-12-14

### Batch 11: installed host journeys
- Record noninteractive Claude Code, Codex and omp fee-fix journeys on npm 5.2.54 (Darwin arm64) and six provider-free regression replays. The initial Codex login shell found global CLI 5.2.42; a separate directed run verified the pinned 5.2.54 CLI and installed bug-fix route.
- Add evidence for V5-03 #428 and V5-06 #424/#428. No runtime change, new platform validation or claim of live host execution on 5.2.55.

## 5.2.54 - 2026-12-14

### Batch 10: UVE-P2 receipt safety
- Changed-run receipts now require at least one passing result and an explicit zero exit per selected file. Invalid files cannot qualify for a passing checkpoint.
- Add 17 cases for receipts, injected semantic decisions and evidence recovery. UVE-P2: 17 of 691 lines verified, 674 partial. No live model or cross-platform performance claims.

## 5.2.53 - 2026-12-14

### Batch 9: corrected UVE evidence
- Supersedes the GitHub-only 5.2.52 candidate. Adds regression tests for selection, reuse, worker contracts, scheduling and distribution of eight prebuilds, not execution on eight hosts. No production policy change.
- Correct UVE #700 to partial: the fallback memory estimate applies to a suite, not each new test. Net gain versus 5.2.51: 27 requirements, 151 of 800 proven, 647 partial and 2 open. Clarify the deleted evidence file test.

## 5.2.52 - 2026-12-14

### Batch 9: UVE verification contracts
- Add regression coverage for conservative selection, semantic additions, ranking, evidence reuse, worker responses, cleanup and resource scheduling. No production execution policy changes.
- Verify native installer selection, CPU, format and checksums across eight prebuilds alongside the existing packed-artifact checks. This is not execution on eight target hosts.
- Trace 28 additional UVE requirements (152 of 800 proven). The opt-in reuse gate checks thresholds between batches; worker replacement and counter reset remain unproven. Protocol-only checks and helper paths without production callers remain partial. No new benchmark or end-to-end platform readiness claim; UVE #500 and #800 remain open.

## 5.2.51 - 2026-12-12

### Batch 8: V5-06 / V5-08 (5 more requirements proven against their sentence)
- `resetVerificationPlanCache()` exported from the verification-plan engine so callers and tests can drop the module-level plan cache deterministically.
- Ledger: 5 claims accepted by independent review (V5-06 #152 managed-template merge trigger through `diffInstallPlan`; V5-08 #2 task identity, state, pending operations and evidence recovered across compaction/resume/clear with duplicate job start and replayed publish intent refused; V5-08 #219/#220 v4.0.0 predecessor state continued with evidence reused and requirement/scope refs retained; V5-08 #42 one capture traced through journal, event log, graph and session binding, same mission via hook and Codex CLI). 9 claims rejected (generic or circular tests, missing clauses, uncalled internal API) stay partial.
- Tests: w171CargoReuse, w171CargoEngineSingle, w171CargoWorkflowImpact, w171ManagedMergeContract, w171CargoEvidenceInvalidation, w172GraphScope, w172SessionRecovery, w172PredecessorUpgrade.

## 5.2.50 - 2026-12-12

### Batch 7: V5-09 / V5-20 / V5-05 (39 more requirements proven against their sentence)
- Stop gate: persisting the SUSPENDED state no longer re-arms two false plan-gate blocks; the exhausted counter is carried only while the plan is still the suspend's own state, so a real plan event re-arms the gate.
- `ukit mission restore`: the reconcile line names an active controller lease held by another session, with its generation.
- `ukit mission plan`: an external blocker that parks only one milestone is shown as a `waiting (external, parks only its milestone)` line with its prerequisite (not duplicated when the next step is itself blocked).
- `ukit status --vi`: Vietnamese routing report (hosts, presets, Director binding, route fallback, config errors, safe diagnosis); preset validity checks the seven canonical UKit presets only (custom agents are never flagged as invalid; a custom file that re-declares a canonical name is reported as a duplicate; quoted names accepted).
- Ledger: 39 claims accepted by independent review (V5-09 x6, V5-20 x15, V5-05 x18; one more was already done; V5-05 #229 withdrawn at final review — no performance-comparison scope test); 29 rejected claims stay partial with the reviewer's reason (inputs read back as provenance, in-process tests standing in for the installed path, untested clauses such as environment change, roles, review or host probes, static fields instead of observed QC runs).
- Tests: w161ReleaseScope, w161OperatorAuthority, w161FalseLoops, w161ParallelAssign, w161RestoreCompare, w161ExternalWait, w162FidelityAdmission, w162FailureReuse, w162SteeringReport, w162EnglishArtifacts, w162InstalledBilingualA/B/C, w163StatusVi, w163DeliveryReport, w163InstalledRouting, w163RouteSchemaDispatch, w163RoleFlowQc.

## 5.2.49 - 2026-12-12

### Batch 6: V5-14 / V5-10 / V5-04 (32 more requirements proven against their sentence)
- Playbook runs: `sanitizeHandback` keeps the explicit `[ukit-task ...]` marker (`markerTaskId`) when a handback is stored in the run, so the task reference survives.
- Mission dispatch: `dispatchStart` records `resources` only when the caller supplies them; the CLI hook path samples the controller host and labels it `source: 'controller-host'` (on Codex it never claims to describe the worker). `scheduleEvidence().peak.resources` reports the observed peak.
- Dispatch: write-capable dispatch records user-owned dirty files it would touch (`userOwnedDirty`); paths are normalised to repo-root-relative (absolute paths and a sub-directory project root match), rename entries in `git status -z` parse correctly.
- `nextDispatchable` orders ready tasks by critical path; dependency cycles no longer cache a cut-short depth.
- Bench: `compareLevels()` in `scripts/bench/parallel-agents.mjs` compares concurrency levels and refuses equivalence when a run recorded no trigger command.
- Ledger: 32 claims accepted by independent review (V5-14 x19, V5-10 x8, V5-04 x5); 29 rejected claims stay partial with the reviewer's reason (installed outcome checked by version only, self-written evidence, values read back as carried forward, static capability tables with no product caller, hand-made inputs instead of observed runs, missing clauses such as provider, policy/source or check scope).
- Tests: w151StagedDelivery, w151GuardDelivery, w151VerifierRecord, w151GoalPlanCarry, w151InstalledConsumer, w151InstalledConsent, w152ReleaseClosure, w152EfficiencyEquivalence, w152VerifierScope, w152ReceiptCurrent, w152HostIdentity, w152ReceiptProvenance, w152PlaybookScope, w153Admission, w153ReadyDirty, w153LaneOutput, w153LandVerify, w153BatchRam, w153ParallelLevels.

## 5.2.48 - 2026-12-11

### Batch 5: V5-16 / V5-03 (31 more requirements proven against their sentence)
- Native bench: `scripts/native/bench-e2e.mjs` resolves the shipped prebuild through `prebuildKeyFor()` (Linux keys carry `-gnu`/`-musl`), so the fallback finds the real binary on Linux instead of a non-existent `linux-x64` folder.
- Ledger: 31 claims accepted by independent review (V5-16 x6, V5-03 x25); 13 rejected claims stay partial with the reviewer's reason (an always-true speedup assertion, a test-only scheduling simulator standing in for the product, input values read back as "preserved", missing clauses such as managed retirement, Cargo workflow, observed counts or the platform boundary).
- Tests: w141NativeBench (asserts the reported speedup equals the measured JS/native median ratio), w141NativeCaller, w141CandidateScope, w142GoalIdentityParallel, w142DecisionSeamInputReady, w142TestPlanDuplication, w142ScopeUserWork, w142PrecedenceInvocationValidation, w143IntakePlaybook, w143RouteAdapters, w143LaneDependency, w143AcceptPromptPermission, w143StaleDecisionRecovery, w143VerificationProof, w143DeliveryProvenance.

## 5.2.47 - 2026-12-11

### Batch 4: V5-07 / V5-15 (29 more requirements proven against their sentence)
- Sol review: a final/plan review result rejected as stale (candidate changed mid-run) now returns the exact recovery ("rerun the same phase on the current candidate"); `sol-review.mjs status` reports per-adapter capabilities (advisor on every engine; plan/final review, task binding and timing scope only on Claude Code, with the reason on Codex/omp). An unidentified host (no `UKIT_HARNESS`, no host session id, no Claude Code marker) is reported as undetermined instead of being assumed to be Claude Code; so is an ambiguous host (two host session ids and no `UKIT_HARNESS`), even when `CLAUDECODE=1` is inherited.
- Sol timing: `computeSolTiming.missing[]` lists each unobserved round or remediation with the exact prerequisite to observe it; totals sum only observed values, never a gap as 0.
- Sol advisor: findings keep the model-cited `evidence` and `fix` (clipped to 300 bytes, secret-scrubbed).
- Ledger: 29 claims accepted by independent review (V5-07 x12, V5-15 x17); 30 rejected claims stay partial with the reviewer's reason (local pack integrity presented as registry integrity, hand-written evidence, generic job/decision attribution reused across sentences, values read back, missing clauses; one blocker test or one free-form Next trace cited for several unrelated subjects).
- Tests: w134SolRecoveryStatus, w135PlanAuthority, w135PlanCarry, w135StagedCli, w136ScorecardCost, w136SpeedBottleneck, w136EvidenceBinding, w136OwnerReport, w136PlanHandoff, w136ScopeProvenance, w136SafePatchSemantics.

## 5.2.46 - 2026-12-11

### Batch 3: V5-01 / V5-12 / V5-13 (47 more requirements proven against their sentence)
- Mission efficiency compare: `continuationEfficiency` records a workload identity (`workload: {requirements, hash}` of the mission's non-cancelled requirement texts). `compareEfficiency` / `ukit mission metrics --compare` call a delta like-for-like only when both runs recorded the same workload and reached the same acceptance (closed vs not); otherwise it lists `workload-unrecorded` / `workload-differs` / `acceptance-differs`. Turn count is an outcome, never the workload.
- Hook stdin boundary: `readHookInput` returns an `observed` report (received/delivered bytes, completeness, UKit's own byte truncation) and states `hostTransformations: 'not-observable'` instead of claiming the host changed nothing; `completePayloadPath` is only a real temp file holding every received byte. The CLI JSON line now includes it.
- Bench record: `scripts/bench/parallel-agents.mjs` writes the run environment (commit, package, host/OS/node, config, CPU/RAM/storage, allowed compute) and the exact workload; `--test-scope` / `--input-fixture` / `--provider` / `--quota` are taken from the invocation, undeclared ones are recorded as `UNKNOWN` (listed in `undeclared`), a declared-but-blank scope is refused before any agent starts.
- Worktree snapshot carries the branch (null for a detached HEAD).
- Ledger: 47 claims accepted by independent review (V5-01 x34, V5-12 x8, V5-13 x5); 26 rejected claims stay partial with the reviewer's reason (fixed labels, turns used as workload, test-injected quality values, no-op update path, generic closure checks).
- Tests: w131HostPayloadBoundary, w131SolPacketObligations, w131SolRecoveryRefs, w131AdmissionAttribution, w131ClosureInventory, w132SolCandidateBinding, w132ClosureCli, w132DispatchStatus, w132EfficiencyCompare, w132EvidenceAudit, w132Reevaluation, w132ResumeRecovery, w132WorktreeIdentity, w132DeliveryClosure, w132RunRecord, w133LeanDeletionProof, w133TestPortfolio, w133BenchRunRecord, w133ComparatorDecisions, w133ConcurrencyLevels, w133CompilerFreeConsumer.

## 5.2.45 - 2026-12-11

### Batch 2: V5-17 / V5-18 / V5-19 (24 more requirements proven against their sentence)
- Memory access limits: `expand` never hands a record across a project binding (aliases honoured) or to another task's scope, and never serves a forgotten record; superseded history stays readable. `ukit memory expand <id> --task <id>` applies the task limit from the CLI.
- `forget` now marks records with reason `forgotten` (new record reason), so forgetting an already-superseded record also closes `expand`; forgetting an already-forgotten record stays a no-op.
- Ledger: 24 claims accepted by independent review (V5-17 x19, V5-18 x4, V5-19 x1); 15 rejected claims stay partial with the reviewer's reason (circular identity checks, values set by the test and read back, unproven dependency gating).
- Known limits: a superseded record forgotten before 5.2.45 has no `forgotten` marker - run `ukit memory forget <id>` again to close it (now re-marks it); a downgrade to 5.2.44 reads `forgotten` as `manual`; the task limit applies when a task id is given (`--task`); with memory v2 disabled the legacy `expand` path keeps its old behaviour.
- Tests: `w121MemoryAccess`, `w121MemoryUpgrade`, `w122ParallelIndependent`, `w122HostIdentity`, `w122RoutineDefaults`, `w122RestoreIdentityAxes`, `w122VerifierProvenance`, `w123PlanOutcomes`, `w123MemoryControl`, `w123InterruptedUpdate`, `w123InstalledConsumer`.

## 5.2.44 - 2026-12-11

### V3.9 working behaviour restored (owner direction)
- Stop completion gate is back "full như V3.9": `.claude/settings.json` registers Stop again (`hook-chain-runner.mjs` -> `completion-gate.sh` -> `stop-coordinator.mjs --evaluate-stop`). A turn that claims or implies completion of an implementation/mutating/operational task without its required evidence (write, verification, repro, release publication, playbook evidence) is sent back to continue; it releases on owner STOP, read-only/question/trivial tasks, real external blockers, genuine owner-only needs, the continuation cap with a state-fingerprint hand-back, and on any gate crash (bounded breakers). New in v5: a final message that hands doable steps back to the owner ("bạn chạy…", "gửi tôi kết quả") is also sent back. omp coordinates through its bridge `session_stop`; Codex (no hooks) keeps the instruction rule plus `ukit mission close-check`. `ukit update` keeps/re-adds the gate and only retires the old `task-watchdog.sh` Stop entry.
- Clone / exact copy: "y chang", "giống hệt", "identical/exact copy", "replicate the <schema|module|page>", schema/data/env parity and env moves (QAS->PRD; dev/test->prod only with a migrate/deploy/sync/copy verb) are recognised as clone asks; bare "không sót", "identical to", "replicate function", "exact copy constructor", "docs in parity with", "dev to live" or a question about an env move without a change verb are not (a plain "làm giống trang X" stays a reference ask). They route non-trivial (project docs + code map load) and the router/playbook require a full source inventory (all files incl. migrations; DB tables, columns, indexes, functions, views, live when reachable), building all of it, diffing target vs source and closing every gap before replying.
- No translation step for Vietnamese prompts: the original is always read directly as the source of truth for requirements, project terms and names; internal work (thinking, plan, code, worker briefs) stays English; the owner report stays Vietnamese. A stored English note may only be used next to the original. Restore lines, worker briefs and Sol packets no longer demand `mission normalize` first.
- No hand-back: the final-report instruction forbids handing back steps the agent can run, read or check itself and stopping after one sub-step; the file-guard refusal now points at a safe alternative instead of telling the owner to make the change.
- Package ceilings raised for the restored gate code (packed 3.7 MB, unpacked 12.5 MB).
- Tests: `stopGateMatrix`, `stopHandbackDetect`, `parityCloneRouting`; Stop-retirement/contract/omp/journey tests rewritten to the restored semantics; language tests updated to the no-translation policy.

## 5.2.43 - 2026-12-11

### Opus is the default main model again (owner direction)
- The main session defaults to Opus (Tier 3): `.claude/settings.json` ships `model: "opus"`, and `orchestration.orchestratorModel` (runtime config, Codex adapter hint) is `claude-opus-5`. The main orchestrates and decides (plan, root cause, review verdict, acceptance); working models are chosen per lane automatically - coding lanes go to Tier 2 workers, lite chores to lite, small edits stay inline - and the main verifies each worker's diff and tests itself. omp already starts fresh sessions on the `slow` role; Codex cannot bind a model (unchanged).
- Instructions: the main also spots in-scope follow-up the task needs (missed callers/mirrors, docs, tests, an exposed regression) and does it in the same cycle, without asking and without growing scope.
- Update migration `orchestrator-opus-v3`: a UKit-managed `settings.json` still on the shipped v2 pair (`sonnet` + effort `medium`) moves to `opus`; any other value (changed effort, custom model) and anything in `settings.local.json` is left alone. To keep Sonnet, pin it in `.claude/settings.local.json`.
- Tests: `opusDefaultMain` (shipped defaults on every surface, Opus main resolves to smart, owner pin wins, coding lanes delegated with main verification, escalation keeps analysis on the main); migration tests rewritten for v3.

## 5.2.42 - 2026-12-11

### Gap-closing wave 11 (8 more V5 requirements proven against their sentence)
- Product fixes (mission goal): the goal activation event records the host's goal support level (`ukit-continuation` today; a native goal probe is a documented seam that no caller uses yet, and the continuation still runs through UKit) with the adapter version and lifecycle limits that follow the fallback reason; the `goalStatus()` API returns it (not yet printed by `ukit mission status`).
- Product fixes (mission schedule): dispatch rows carry their task id and task revision.
- Product fixes (release): the staged release update path fails closed when no candidate fingerprint is known (never verified from upgrade evidence alone).
- Tests: wave-11 suites for release evidence, prebuilt clean installs, staged updates, journal checkpoints, goal support, schedule binding and exact dirty paths with spaces.
- Ledger: 4592 done, 7139 partial, 48 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.41 - 2026-12-11

### Gap-closing wave 10 (189 more V5 requirements proven against their sentence)
- Product fixes (memory identity): resolving a project identity with minting stamps `.ukit/storage/project-identity.json` in that root; a moved repo recovers its memory by alias only when the stamp matches, every recorded root is gone and exactly one alias matches - otherwise it fails closed (a repo moved before this update has no stamp yet and is not recovered).
- Product fixes (mission): `plan next` respects `after` dependencies; worktree allocation records dirty paths (capped at 200, `dirtyTruncated`); schedule evidence names its host (UNKNOWN when missing); dispatch can carry an opt-in `packet` (anchors, playbook, proof) - no engine emits it by default; `mission cleanup` help states that nothing is removed today and every claimed worktree is reported as kept.
- Product fixes (acceptance evidence): proof is stamped with its platform and arch and goes stale with `environment-changed` when they differ (a runner-reported Node major is compared only when both sides carry one; the CLI's own Node is not stamped); re-recording the same check after an environment-only change records fresh proof; close-check reports every stale reason.
- Product fixes (release): the staged release report names the candidate fingerprint and a verified update path (labelled unverified without upgrade evidence for this exact candidate fingerprint); release verification records OS release, CPUs, memory and git HEAD.
- Tests: wave-10 suites for staged reports, stop provenance, plan readiness, closure acceptance, dispatch binding, recovery identity and memory provenance.
- Ledger: 4584 done, 7147 partial, 48 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.40 - 2026-12-11

### Gap-closing wave 9 (432 more V5 requirements proven against their sentence)
- Product fixes (mission/release safety): the Codex publish guard resolves the npm dist-tag a publish targets (literal `--tag`, else `publishConfig.tag`, else `npm config get tag`) and refuses with `channel-unverified` when the command cannot settle it - shell expansion, inline `npm_config_*` or `--userconfig/--globalconfig` overrides, conflicting or non-literal tags, or an untagged publish aimed at another package or folder (positional dir/tarball, workspace, prefix, `cd`); mutation intent/receipt is keyed by attempt with candidate and producer provenance; release recording no longer attributes an unrelated checkout HEAD; worktree cleanup removes nothing without proof the session created the worktree; `mission restore` shows every predecessor session goal with open work.
- Product fixes (language/advisor): `ukit mission raw <P-n>` (promised by the restore Recall line); English prompts take zero normalization calls on the CLI path; stored fidelity losses (literals, force) are surfaced to workers and Sol; the advisor packet carries the English working view; short Vietnamese prompts keep the direct-read policy; the owner report check reads "Can lam them" from its first heading; sol-review uses the canonical sensitive-path filter (`build.npmrc`-style suffixes withheld in review bundles too).
- Product fixes (memory/routing): with a v2 store, PreCompact recall and the router serve active migrated records and drop archived/forgotten ones in off/shadow modes, and PreCompact rebuilds context instead of replaying a cached line; `playbook show` names the routing file and skipped same-id files; test-batches exports the fastest-eligible reuse rule.
- Tests: installed-consumer journeys for owner STOP, Sol intake, memory, native prebuild, Rust skill route and index workload; budget headers for hook-spawning suites.
- Known open: moved-repo memory recovery (V5-17 #261) and the source resolver's name-only alias recovery are tracked as a separate identity task.
- Ledger: 4395 done, 7334 partial, 50 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.39 - 2026-12-11

### Gap-closing wave 8 (more V5 requirements proven against their sentence)
- Product fixes (mission/orchestration): dispatch slots carry an identity and respect per-host `hostSubagentLimits`, and the dispatch record keeps host, worktree, parent agent and the bound cap; decisions bind to task, requirement and candidate; a refused dispatch is not counted as duplicate work and a background job counts as running; a job end is matched across resumed sessions; `verify all` re-verifies stale acceptance criteria; prompt ids continue from the journal's highest `P-n`; `mission capture` reports that it recorded nothing when missions are disabled.
- Product fixes (routing/advisor): a blocked route records its next condition and `retryAt`, as does a Sol cooldown; `sol-review status` shows an advisor summary; Director routing leaves a trace; model tiers are validated and omp `@role` names classify to tiers; route-task caches are keyed on playbook tiers.
- Product fixes (language/reports): language records carry their producer and `normalize --release` exists; the owner report check flags "nothing left" sentences and accepts the English "Remaining" heading; worker excerpts include steering requirements; the journal falls back to the stored prefix when the full-text file is missing; the mission store resolves the repository root for moved trees; Cargo doc-test names with spaces are parsed.
- Tests: the installed-consumer e2e journey is split into five budgeted files; long fixed sleeps replaced by event-based waits (short ordering delays remain where only timestamp order matters).
- Ledger: 3963 done, 7765 partial, 51 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.38 - 2026-12-11

### Gap-closing wave 7 (66 more V5 requirements proven against their sentence)
- Product fixes: concurrent native prebuild installs each use a unique temp file, so two installs no longer race on the same path, and on Windows a rename refused while another install replaces the same file is retried (an identical verified file already in place counts as installed); the closure report and `mission restore` surface missing master-prompt material instead of passing over it; workers get the English view of a prompt next to the scoped original, and a replayed prompt no longer counts its normalization calls twice.
- Release tooling: a staged-release summary separates packaged, published and usable states, with a Vietnamese delivery report; a `twin-trace` audit tool; bench scripts record delegation traces, speed-evidence rules and independent CPU/RAM limits for heavy work.
- Evidence: V5-12 packed-artifact identity (every packed runtime file is byte-identical to source and the tarball matches its reported integrity), DAG gate equivalence, native old/new parity and fallback; V5-02 goal-first dispatch, races and job replay; V5-06 playbook refresh, rule-action proof and registry provenance; V5-15 slot concurrency, landing scope guard, user-owned work and English operating language.
- Ledger: 2868 done, 8857 partial, 54 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

## 5.2.37 - 2026-12-10

### Gap-closing waves 5-6 (about 680 more V5 requirements proven against their sentence)
- Product fixes: on Windows the UVE npx fallback runs `npx-cli.js` through node (spawning `npx.cmd` failed with EINVAL); the Cargo version probe is bounded to 30 s so a stuck rustup shim cannot stall test discovery; worker slots also respect free disk space (256 MB per worker); a dispatch records the observed and effective model tier and whether the route was transformed; a repeated STOP is one effect (`duplicate: true`); an assignment whose text says it is ambiguous or asks for an architecture decision routes to the smart tier, and a cross-module defect raises effort to high.
- Memory: forgotten records are pruned from the persisted BM25 index. Index: cached Cargo plans are keyed on nested crate manifests. Mission: worker task excerpts and resolver on bound dispatch, plan-less job.start replay dedupe, closure report links each requirement to its current verified results, steering revisions record predecessor, source prompt and new requirements.
- Fixes found during release gating: imperative "Defer/Postpone …" requirements are no longer classified as deferred (only explicit status labels such as `Deferred:` are); release:verify no longer leaks an inherited core queue dir into non-core phases; the impact checkpoint (JS and native) retries transient Windows rename failures and accepts an identical content-addressed segment placed by a concurrent writer instead of reporting `error`.
- Windows/Linux evidence: 27 UVE and V5-16 items proven by tests that ran on GitHub-hosted windows-latest, windows-11-arm, ubuntu-latest and ubuntu-24.04-arm (run 48568088771).
- Ledger: 2802 done, 8923 partial, 54 open, 10 n/a over 11789 requirements; `trace-master verify` PASS. Not all conditions pass yet.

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
