# CHANGELOG archive — 5.2.53–5.2.64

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
