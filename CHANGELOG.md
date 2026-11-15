# Changelog

All notable changes to UKit are documented here.

## 3.5.6 - 2026-11-15

Cleanup release: unused modules and flags removed, the `.ukit-new` files are gone, most design fonts moved out of the package, the two learning ideas rebuilt as one small, measured step, and an opt-in vector lane for index search. Every number below was measured on this repository only. No host (Claude Code, Codex, omp) was run live and nothing was run on Windows.

- **No more `.ukit-new` files.** `docs/AI_HANDOFF/RULES.md` and `docs/AI_HANDOFF/queued/README.md` used to get a `<file>.ukit-new` copy on every install once you had edited them. They are now merged in place, section by section (`## ` headings): a section you never touched is updated to the new template, a section you edited or added is kept, and a new template section is added. Three limits: a new template section is not added when its exact heading line already appears anywhere in your file, even quoted inside a code block (this is what keeps the file from growing on repeated installs); on the first install after upgrading from 3.5.5 or older there is no record of what UKit wrote, so every section that differs from the current template is kept as if you had edited it (and reported whenever the template later changes that section); and a section whose heading was renamed is kept while the template's section under the other name is added beside it — whether you renamed it or UKit did in an earlier version. The known case is `docs/AI_HANDOFF/queued/README.md`: 3.4.66 renamed "Deliberate-future queue" to "Deliberate-future queue (backlog)" and "Mandatory overflow (consumable, not backlog)" to "Mandatory overflow (consumable)", so a copy older than 3.4.66 that you edited, or that has no recorded hash, ends up once with the old and the new version of those two sections side by side and no message printed; delete the two old sections by hand. When a section you edited also changed in the template, install prints one line naming it and keeps yours. The previous file is copied to the backup folder before any change. A leftover `.ukit-new` from an older version is removed only when its content is UKit's own (recorded hash, or identical to the shipped template); anything else is left and reported once. Checked in a temporary project: install, add a section to `RULES.md`, install twice — no `.ukit-new`, the section is kept, the later runs print nothing about the file.
- **Seven unused modules and nine flags removed.** `runtimeScheduler`, `runtimeFilter`, `deliberation`, `dynamicWorkflow`, `deltaOverlays`, `learningCandidates` and `resourcePolicy` had no production caller and are deleted with their tests. Their flags are gone from the default config: `decisionRuntime.scheduler`, `.context`, `.completion`, `.quality`, `.resourcePolicy`, `experiments.deliberation`, `experiments.dynamicWorkflow`, `learning.overlays`, `learning.candidates`. A config that still contains them loads without a warning; memory records written by the removed modules are still readable.
- **Fix: unapproved lesson proposals no longer appear in recall.** Proposals waiting for approval were stored as verified records and showed up in `ukit memory recall`. Recall now leaves them out until they are approved.
- **`ukit memory learn --git`: lessons from files that keep getting fixed.** Reads the commit history (it refuses a shallow clone), finds source files fixed repeatedly, and writes them as candidates only — nothing is promoted automatically, and a candidate expires after 90 days. `--dry-run` shows what would be written. Files that no longer exist are dropped. Back-test on this repository, where "the file was fixed again later" stands in for "the lesson was right" (small numbers): last 400 commits, threshold 2: 11 files flagged, 36% fixed again; threshold 3: 5 flagged, 80%; last 90 days, threshold 2: 2 flagged, both fixed again. Coverage is low (3–13% of the files fixed later). Reproduce with `node scripts/bench/learning-backtest.mjs` in the source repository. Retracting a lesson when its file changes was not tested.
- **`unic-decision` can screen borderline lesson candidates — off by default.** Registry key `learn.candidate-class.v1`, stage `decisionPlane.families.learn.stage` (`off` | `shadow` | on). It is asked one yes/no question per borderline candidate (at most 8, 2 s each) and can only downgrade one. Measured effect in the back-test: one question asked, one candidate dropped (36% → 40%). That is too little to turn it on by default.
- **Design fonts: five bundled, the rest on demand.** The `canvas-design` skill now ships five fonts (Instrument Serif, JetBrains Mono, Nothing You Could Do, Outfit, Tektur) with their licences. The others are fetched when wanted: `node .claude/skills/canvas-design/scripts/fetch-fonts.mjs --list`, then `<Family>` or `--all`. Files come from a pinned commit of `google/fonts` and are checked by SHA-256 before they are written. Fetched variable fonts are saved as `<Family>-Variable.ttf`. An existing install keeps the fonts it already has (read from the code, not run on an old install).
- **Index search: opt-in vector lane for plain-language questions.** Off unless you set `UKIT_INDEX_EMBED_URL` to an OpenAI-compatible embeddings endpoint (`…/v1` or `…/v1/embeddings`; optional `UKIT_INDEX_EMBED_MODEL`, `UKIT_INDEX_EMBED_KEY`). With no URL nothing runs and nothing leaves the machine. **Privacy:** building vectors sends one short descriptor per indexed file (path, symbol names, leading comment, at most 240 characters) to that endpoint, and each question sends the question text; the build command prints the endpoint host first, and `.env`, key and credential files are never sent. Build with `node .claude/ukit/index/embed-index.mjs` — an explicit command, never part of index build, refresh or any hook. Vectors are stored in `.cache/index/semantic.bin` (int8) and reused by content hash, so a rerun only embeds changed files. `ukit index query` and `query-index.mjs` use the lane only for plain-language questions (four words or more, no path, identifier or error text) whose keyword result is not already clear, wait at most 1.5 s for the endpoint, and fall back to the keyword result on any error. Files gone from the index are never returned. Measured with a local Qwen3-Embedding-4B endpoint (1,536 dimensions) on a sealed set of 39 questions never used for tuning (40 in 3.5.5; one Vietnamese question, `bv04`, was dropped because its only expected file, `resourcePolicy.js`, is deleted in this release; it was not a top-3 hit in 3.5.5. Without the lane, Vietnamese top 3 is 3/19 here against 4/20 in 3.5.5 because one other question moved from rank 3 to rank 4): answer in top 3 from 5 to 21, in top 10 from 9 to 32 (English 20 questions: top 3 2 → 11; Vietnamese 19 questions: top 3 3 → 10); top 1 from 3 to 11. Cost: about 655 ms per question against 59 ms without the lane (machine under load), a 3.7 MB cache for 2,424 files, and a first build of 666 s measured while the machine was short of memory; a later rerun embedded 14 changed files in 5 s. An earlier fusion setting scored higher on Vietnamese (top 3 13) and lower on English (top 3 4); the shipped one is the better total. Embedding file bodies instead of descriptors was tried and not shipped (over an hour to build on this endpoint). Tested against one endpoint and one model only; hooks never use the lane.

## 3.5.5 - 2026-11-15

Module pages for memory, symbols for eight more languages, and a Vietnamese-to-code vocabulary for index search. Every number below was measured on this repository only. Finding a file from an ordinary question is still weak, and this entry says so with numbers.

- **Module pages (`ukit memory topic build|list|show|check`).** `ukit memory topic build <dir>` writes `docs/memory/topics/<dir>.md`: the directory's key files, what they export and the memory notes that name them. Recall reads the pages (`memory.topics.recall`, default on) and labels a page whose directory changed since it was built; the edit hint names the page of the file being edited (`memory.topics.hint`, default on). Nothing happens until a page exists. An index refresh rebuilds existing pages that went stale (`UKIT_MEMORY_TOPICS=0` turns the feature off). Measured on 12 questions about a module: 0 answered in the top 3 without pages, 10 with pages; under the stricter scoring 7. The main memory gold set is unchanged (37/38 answered, 10/10 no-answer questions stay silent). Pages are never read or written through a symbolic link, a module directory that is a link or leaves the project is refused, and a page is written to a temporary file and renamed. The rebuild on index refresh is covered by tests and was not exercised through a real git hook.
- **Symbols for Python, Go, Java, C#, PHP, Ruby, Rust and Svelte.** Functions, classes, methods and types in these files are now indexed (line-based parsers, no new dependency), their test files are recognised (`_test.go`, `test_*.py`, `*Test.java`, `_spec.rb` and similar), and the error-text search reads them. Covered by unit tests on small fixtures; in this repository only Python files exist (219 symbols). No real project in the other languages was indexed. These parsers skip files over 512 KB and lines over 2,000 characters, so a hostile file cannot stall the build. Known limit: a C# method whose attribute is on the same line as its declaration (`[HttpGet] public Task<IActionResult> Get(…)`) is not indexed as a symbol; put the attribute on its own line, as most C# code does. Java annotations on the same line are indexed. The index schema version is now 11: the first build after the update re-parses every file once.
- **Fewer wrong `callable` symbols.** `const x = (…)` expressions that are not functions are no longer marked callable (465 → 16 by the build's own count), and about 50 real functions the old rule missed are now found.
- **Vietnamese questions map to code words.** About 60 Vietnamese phrases and words (diacritics optional) expand to the English terms used in code, and questions of five or more words also match word stems. On the 67-query gold set (floor now `scripts/bench/baselines/index-gold-3.5.5.json`): right file first 86.6% → 89.5%, top 3 unchanged at 92.5%; English sentence first 72.7 → 81.8, Vietnamese sentence first 50 → 60; no group lower.
- **Honest limit: ordinary questions still rarely find the file.** On a sealed set of 40 questions written by a separate agent and never shown to the people tuning the search (`scripts/bench/indexBlind.json`, 20 English + 20 Vietnamese), the right file is in the top 3 for English 3/20 in 3.5.4 → 2/20 now, for Vietnamese 2/20 → 4/20 (5/20 on an earlier state of this tree: one question sits at the edge of the top 3). The gold-set gain above is therefore partly fitted to its own questions. Searching by symbol name, path or error text is unaffected (100 / 100 / 90% first).
- **Built, measured, not shipped:** a per-file description text (leading comments) used to re-rank results changed nothing on the sealed set, and 144 ways of letting it propose files lowered the gold set — the code was removed. Adding symbol evidence to test hints moved recall from 0.072 to 0.079, which is noise — no change.
- **Shipped off by default, because the numbers did not rise:** index lane fusion (`index.fusion`, `UKIT_INDEX_FUSION=1`); a hashed vector lane for memory recall (`memory.recall.vector.enabled`; with it on, memory gold fell from 37/38 to 35/38); re-ranking recall with the local `unic-decision` model (`memory.recall.rerank.stage`, registry entry `memory.relevance.v1`; no change in results, measured in one live batch before the final recall code). No embedding endpoint is configured, so no real semantic lane was measured.
- **Recall understands a file name in the question.** A question that names a file only returns notes about that file, and camelCase words in a question are split. On 12 questions that name a file or symbol: 11 answered, and all 4 with no answer stay silent.
- Package: `manifests/instructionRules.yaml` (read only by tests) is no longer packed; 728 files, 3.46 MB packed, 11.22 MB unpacked (limits unchanged, about 80 KB of headroom).
- Engines: pages, recall and index code are shared runtime and CLI code used by Claude Code, omp (through the bridge) and Codex (through the CLI helpers). None of the three hosts was run live for this release, and nothing was run on Windows.

## 3.5.4 - 2026-11-15

The index now knows almost every function and can search file contents for error text; memory writes pass a gate and `docs/MEMORY.md` becomes a capped core. Every number below was measured on this repository only.

- **The index covers functions that are not exported.** Non-exported functions, arrow-function constants, class methods and TypeScript `interface` / `type` / `enum` declarations are now symbols. Function declarations under `src/` that the index knows: 745 of 2,289 (32.5%, the frozen 3.5.3 baseline) → 2,334 of 2,336 (99.9%). An unexported symbol weighs slightly less than an exported one, and the outline of a file now always shows the symbols the query matched.
- **Error text is searched in file contents.** When no symbol or path matches well and the query is three or more plain words, `query-index` scans source files for the text (at most 1,500 files, 512 KB per file, 5 s; a cut-off scan prints `content-lane: truncated (<reason>)`). The scan order is fixed, so the same query gives the same answer under load. Edit-time hooks do not run it.
- **Measured on the 67-query gold set** (`scripts/bench/index-gold.mjs`; before = 3.5.3, frozen in `scripts/bench/baselines/index-gold-3.5.3.json`; after frozen in `index-gold-3.5.4.json`, three identical runs): right file first 61.2% → 86.6%, in the top 3 65.7% → 92.5%, the right line 47.1% → 100% of the 34 queries that have one. Per group, first / top 3: unexported symbol 8.3 → 100 / 16.7 → 100; error string 40 → 90 / 50 → 100; English sentence 63.6 → 72.7 / 72.7 → 81.8; Vietnamese sentence 50 → 50 / 50 → 70; exported symbol and path stay 100 / 100. No group got worse. A mirror outranks its original in 2 of 12 queries (was 3). Median query 3.3 → 6.9 ms, p95 6 → 38 ms (the content scan); median result size 3,735 → 5,457 bytes. A test holds every group at these numbers.
- **Cost:** `symbols.json` for this repository grows from 1,062,577 to 2,319,331 bytes and a full index build went from 1.30 s to 1.45 s (one clean build each of the 3.5.3 tree and this tree in temporary copies, by the maintainer; not part of the frozen baselines).
- **`docs/MEMORY.md` is a capped core.** One line per decision, at most 150 lines and 12 KB, each line pointing at a detail file under `docs/memory/`. Recall reads the core and every `docs/memory/*.md` (`memory.sources`, default `docs/MEMORY.md` + `docs/memory/*.md`); when a core line and its detail both match, only the detail is returned. On this repository recall output got 14% smaller with the same gold result. Existing projects keep working unchanged: a `docs/MEMORY.md` over the cap is reported, never rewritten.
- **`ukit memory check`** reports a core over its cap, a `Detail:` pointer to a missing file, and notes that name no existing file (warning only). After an edit to a memory file the edit hint carries the same findings (Claude Code and omp; Codex runs the command).
- **A note can replace another:** tag the old bullet `[id: <slug>]` and the new one `[supersedes: <slug>]`; recall drops the old one.
- **Memory writes pass a gate** (`memory.writeGate`, default `strict`; `off` disables). `ukit memory --user add/update`, `ukit memory v2 promote/stale` and `ukit memory propose` reject text over 1,200 characters, text containing a secret, and a near-duplicate of an existing entry; project record changes also need evidence (an existing file, a commit, an episode). A rejection prints `[UKit] rejected: <code>: <reason> (to pass: <fix>)` and exits 1 — secret rejections included, which used to exit 0. Every write to the user store is gated while the gate is on, because that store is shared across projects; `off` disables the gate there too. Not gated: records written by hooks and generators, and other library callers (size cap only). There is no project-level `memory add` command; the agent's project write path is editing the markdown files, which `ukit memory check` covers.
- **Episodes are written during long sessions, not only at session end.** A session-start step (Claude Code: startup, resume, clear, compact; omp: session start and compact; Codex: on a routed prompt, at most every 10 minutes) records finished tasks' episodes in the background, at most 25 per run. Three causes of empty stores are fixed: episodes waited for SessionEnd, paths were dropped when the project root was spelled differently, and only the newest 25 ledgers were scanned. An episode without a real project file is not recorded. On this repository the first run recorded 11 episodes (37 with content in total).
- **A stale global `ukit` is refused for episode writes.** If the `ukit` on PATH is older than the installed runtime, the step does not use it and `ukit doctor` says why. On Windows the PATH lookup follows `PATHEXT` (`ukit.cmd`, `ukit.exe`); that path is covered by tests with an injected platform and was not run on Windows. A project deleted while the step runs is not recreated.
- **`ukit memory observe`** proposes observations from episodes (files written together, a repeated failing check, a follow-up task), each citing its episodes; an observation whose evidence is gone is labelled. Proposals only — nothing is written. With the default minimum of 3 supporting episodes it proposes nothing on this repository's 37 episodes; at 2 it proposes two pairs, both correct. It has no measured value yet.
- **A long episode no longer answers on common words alone.** An episode must cover at least half of the question's weighted words. Found when the new episodes made one no-answer question return unrelated release tasks. Memory gold: answer in the top 3 stays 37/38, no-answer questions that stay silent 10/10.
- **The npm package drops 26 unused modules (about 270 KB).** Modules under `src/` that nothing in the shipped runtime imports (kept in the repository for tests and benchmarks) are no longer packed; a new test fails if a packed file ever imports one of them. Package: 725 files, 3.42 MB packed.
- Engines: index, recall, gate and check are shared runtime and CLI code used by Claude Code, omp (through the bridge) and Codex (through the CLI helpers). None of the three hosts was run live for this release, including the new session-start step; coverage is the tests and benches above.
- Correction to the 3.5.3 entry below: its "752 of 2,299 (32.7%)" coverage, "3,788 bytes" median result and "3.8 ms" median query do not match the frozen 3.5.3 baseline file, which holds 745 of 2,289 (32.5%), 3,735 bytes and 3.3 ms. The baseline file is the measurement; the ranking percentages in that entry do match it.
- Still weak: Vietnamese sentences (right file first 50%); test hints per source file (unchanged); 403 of the index's 2,713 `callable` symbols are `const x = (…)` expressions, not functions (an older rule, not new here).

## 3.5.3 - 2026-11-15

Source index ranking, and memory that knows when the code it describes has changed. Every number below was measured on this repository only.

- **Index search ranks the right file first far more often.** `query-index` (and everything that uses it: routing, triage, `resolve-context`) has a new scoring formula. An exact symbol name dominates; one file can no longer fill the list with many weak symbol hits (the best symbol counts in full, further ones are discounted); rare query words weigh more than common ones; substring matching only applies to words of 3+ characters; a path query matches the exact path, then a path suffix, then the basename; an original file ranks above its mirror copy (`template_project/`, `.claude/`, `.codex/`, `.omp/`); import-graph, hotspot and archetype boosts are capped so they cannot outrank a direct match.
- **Measured on a new 67-query gold set** (`scripts/bench/index-gold.mjs`, `scripts/bench/indexGold.json`; before = 3.5.2 scoring, frozen in `scripts/bench/baselines/index-gold.json`): right file first 16.4% → 61.2%, in the top 3 32.8% → 65.7%. Per group, first / top 3: exported symbol 41.7 → 100 / 66.7 → 100; path 8.3 → 100 / 8.3 → 100; English sentence 18.2 → 63.6 / 45.5 → 72.7; Vietnamese sentence 0 → 50 / 40 → 50; error string 20 → 40 / 30 → 50; unexported symbol 8.3 → 8.3 / 8.3 → 16.7. No group got worse. Median result size 7,001 → 3,788 bytes; median query time 2.9 → 3.8 ms. A test holds the new numbers as a floor.
- **Still weak, not fixed here:** unexported symbols and error strings, because the index only knows 32.7% of the function declarations under `src/` (752 of 2,299) and has no content search. A mirror still outranks its original in 3 of 12 queries that have one. Both are scheduled for 3.5.4.
- **Notes whose source changed are labelled.** When a memory note names a file, UKit records that file's state at write time (and for existing notes, the first time the CLI recalls them). If the file later changes or disappears, recall shows the note with `[source changed since noted — verify]` and ranks it slightly below equally relevant notes that are still current; a note whose file is gone ranks last. `ukit memory v2 confirm <record-id | path:line>` marks a note as re-checked. State lives in `.ukit/storage/memory/v2/anchors.json`; hooks only read it. Off: `UKIT_MEMORY_VALIDITY=0`. On the 48-question memory gold set the label and the mild ranking keep 37/38 answers in the top 3 and 10/10 abstentions when 6 of the 12 notes that name a file (of 68 notes) are marked changed; a strict "changed notes last" ranking was tried, lost an answer (36/38) and was not kept as default.
- **A record that another record supersedes is no longer returned** (`supersedes` on memory records; markdown bullets have no such field yet).
- **Test hints after an edit use git history.** The edit graph now mines which files changed together (last 500 commits, at index build, about 70 ms) and uses it to rank the suggested tests. Replay of 148 commits, top 3: per commit recall 0.39 → 0.43, precision 0.18 → 0.21, at least one right test in 97 → 116 commits. Per source file, recall is 0.06 → 0.07 (the best possible with three suggestions is 0.24) — the target of a clear rise was not met; test hints remain a starting point.
- **"Often changed together" line: shipped off.** `memory.editHints.coChange: true` adds one line of files that historically changed with the edited file. Top-3 precision was 0.51 overall but 0.27 on the older half of the history and 0.60 on the newer half, and no threshold kept both halves above 0.5, so it is not on by default.
- **Tried and removed:** a recall lane that resolves file and symbol names in the question and fuses the notes attached to those files with the text ranking. On 12 new file-naming questions it raised answers in the top 3 from 9 to 11, but 2 of 4 new no-answer questions still returned unrelated notes (with or without the lane) and the hook got about 8–10 ms slower at the median and about 35 ms at p95. The code is not in the package; the questions stay in the gold file as a separate, non-gating block.
- **The user-level project registry prunes itself.** `~/.ukit/storage/projects/registry.json` kept an entry for every directory UKit was ever installed into, including deleted temp directories; on the maintainer's machine 48,075 of 48,101 entries were dead (19.7 MB; counted by the maintainer, not by the independent review). On a synthetic registry of 48,001 entries a project registration took 272 ms. An entry is now removed only when every root and git directory is provably gone, its drive or volume is mounted, and no user-level memory record points at it. It runs at most once a day once the registry has 500+ entries, within 1.5 s, or on demand: `ukit doctor --prune-registry [--dry-run]`. After pruning the synthetic registry, registration took 2 ms.
- Engines: the index and memory changes are shared runtime and CLI code, used by Claude Code, omp (through the bridge) and Codex (through the CLI helpers). None of the three hosts was run live for this release; coverage is the tests and benches above.
- Repository only: `CHANGELOG.md` entries 3.4.76–3.4.85 moved verbatim to `docs/archive/CHANGELOG-3.4.76-3.4.85.md`, and six modules used only by repository scripts and tests plus the repo-only instruction overlay are no longer packed, to keep the package inside its size budget (limits unchanged).

## 3.5.2 - 2026-11-15

Edit hints. After the agent edits a file, UKit now tells it what else usually has to change with that file, instead of leaving the agent to find the mirror copy or the test on its own.

- **A hint after each successful Edit or Write, once per file per task.** It lists the file's mirror copies, the tests most likely to cover it, and project notes (from `docs/MEMORY.md` and memory records) that name that file, its mirror, its tests or its directory. Mirrors are byte-identical twins found at index time, the pairs UKit already declares, and any pair you add under `memory.editHints.mirrors` in `.ukit/storage/config.json`. A pair that was a mirror and has since drifted is still listed, labelled as drifted. List a pair under `memory.editHints.ignoreMirrors` to silence it.
- **Delivery per engine.** Claude Code: PostToolUse `additionalContext`, which reaches the model with the tool result. omp: the bridge appends the hint as text to the tool result. Codex has no hooks, so `node .claude/ukit/index/resolve-context.mjs "<intent>" --target <file>` prints the same block, and the instructions tell the agent to run it before editing.
- **New index artifact `.cache/index/edit-graph.json`**, rebuilt with the index only when the index changed. On this repository it is 289 KB; the graph step adds about 218 ms to a one-file refresh, and a full index build with no graph took about 1.2 s (both figures are for this repository only). A per-file token cache was tried to cut the 218 ms and gave no measurable gain in total refresh time, so it was not kept.
- **`resolve-context` impact output now includes the graph's mirrors**, next to the mirror pairs it already declared.
- **Off switches:** `UKIT_EDIT_HINTS=0` in the environment, or `memory.editHints.enabled: false`.
- **Hook runner:** a context-only document (PostToolUse `hookSpecificOutput` with no `permissionDecision` and no top-level `decision`, `continue: false` or `stopReason`) no longer ends the chain's output; it is merged with the other steps' output, and plain-text lines printed alongside it are folded into its `additionalContext` so Claude Code still receives one valid JSON document. Everything else behaves as before.
- **Safe Patch OK line:** `post-edit-verify` now prints its `[ukit-safe-patch] OK: ...` line as a `systemMessage` JSON document on Claude Code (it was plain text, which made the merged hook output invalid JSON and lost the hint on Safe Patch-backed files). omp still gets the plain line.
- Measured by replaying this repository's last 400 commits against each commit's parent tree (`scripts/bench/edit-hint-history.mjs`; repository only): mirrors recall 34/34 and precision 34/35. Tests, top 3 per commit: recall 0.39, precision 0.18, and at least one right test in 97 of 148 commits; per source file, recall is 0.06. Test hints are a starting point, not a complete list. The replay does not use importing-test evidence, which the shipped ranking also uses.
- Memory attached to code is thin so far: in this repository 13 of 66 `docs/MEMORY.md` bullets name a file that exists, and 0 of 9 memory records do, so most hints carry mirrors and tests only.
- Limits: `MultiEdit` and `NotebookEdit` get no hint. A hint dropped by context compaction is not re-sent in the same task. The step has a 400 ms budget (250 ms of it for memory) and stays silent rather than delay the edit; measured 164-199 ms through the real hook runner on the maintainer's machine, with the hint delivered together with memory lines.
- Engines: observed live on Claude Code for Edit: editing `docs/STATUS.md` and `docs/MEMORY.md` in this repository put the hint into the model's context as PostToolUse additional context, once per file (a second edit of the same file produced none). Codex and omp were not run live; omp is covered through the real bridge function with the real runner, not the omp host. Coverage is otherwise the shared runtime's tests.
- The step keeps its per-task state small: once there are more than 64 state files it removes those older than 7 days, at most 32 per run.
- Repository only: `CHANGELOG.md` entries 3.4.51-3.4.75 moved verbatim to `docs/archive/CHANGELOG-3.4.51-3.4.75.md` to keep the package inside its size budget (limits unchanged).

## 3.5.1 - 2026-11-14

First release of the memory line (3.5.x). Recall now returns the project's written decisions instead of content-free session stubs. Design and evidence: `docs/research/2026-11-14_memory-system-research.md` (repository only).

- **Recall reads `docs/MEMORY.md`.** Each top-level bullet of the files listed in the new `memory.sources` setting (default `['docs/MEMORY.md']`; relative `.md` paths only, at most 8 files of 512 KB) is a read-only recall document cited as `path:line`. Nothing is copied into `records.json`, so the file stays the single source and cannot drift. A missing file contributes nothing.
- **One ranking engine.** `ukit memory recall`/`search`, the prompt-time lane (`route-task.mjs`), the compact reinjection lane (`reinject-context.mjs`) and `skill-router.sh` previously each had their own scorer; the `skill-router.sh` one read only the v1 store. All four now call one BM25 engine (`src/core/memory/recallEngine.js`, shipped byte-identical as `.claude/ukit/runtime/memory-recall.mjs`): IDF over the eligible set, length normalisation, a score floor, and an explicit empty result when nothing is relevant. Removed: the `created_at / now` term (always about 1), the additive type, evidence and recency bonuses, and the newest-20 cut that ran before scoring in the hook lanes. Curated record types keep a small multiplicative prior, which can reorder matches but never surface a non-match. Ties break on the record id, never on a timestamp, so a re-saved entry does not reorder injected context.
- **Episodes carry content.** A session episode is now `Task: <prompt, 240 chars>. Wrote: <files>. Verify: ok|fail|not-run via <command>. Unfinished: …`, with the files and command as evidence. A session with no successful write records nothing. Prompt text passes the shared secret redaction before it is stored, and absolute project paths are rewritten to relative ones.
- **One episode per task, not per session.** When a session moves to a new task, the outgoing task's episode inputs are spooled next to its ledger (`<ledger>.json.episodes`, at most 32 tasks, async and advisory: a spool failure never changes the ledger event). `ukit memory episode` and the idle-ledger backfill record each spooled task once (dedupe key: session + task id). A prompt is attached only to the task it started.
- **Old stub episodes are archived, not deleted.** `ukit install` moves pre-3.5.1 episodes of the form `Session <id>: writeOk, verify=ok, N receipts, last command …` to `.ukit/storage/memory/v2/episodes-archive.json` after taking a store backup. It is idempotent and never fails the install. `ukit memory archive-episodes [--dry-run|--restore]` runs or reverses it by hand.
- **Memory telemetry reaches disk.** Short-lived CLI runs queued `retrieval.query` / `memory.retrieved` / `memory.write` events and exited before any flush, and a fresh project had no observability directory to write to; no memory event had ever been recorded. The CLI now flushes pending recorders before exit (2 s bound), and the hook lanes emit one metadata-only `retrieval.query` event per recall (counts, abstention, top score, record refs; never prompt or record text).
- Measured on a 48-question gold set built from this repository's `docs/MEMORY.md` (`scripts/bench/memory-gold.mjs`, through the real CLI; repository only): answer in the top 3 went from 0/38 to 37/38, and no-answer questions returning nothing from 9/10 to 10/10. A regression test (`tests/bench/memoryGold.test.js`) holds the gate.
- Engines: Claude Code and omp use all lanes (omp through the Claude runtime bridge). Codex has no UKit hooks, so it gets the new recall through `ukit memory recall`, and its episodes are recorded by the idle-ledger backfill rather than at session end. Codex and omp were not run live for this release; coverage is the shared runtime's tests.
- Repository only: `CHANGELOG.md` entries 2.7.0–2.8.0 and 3.4.0–3.4.50 (except 3.4.14 and 3.4.22) moved verbatim to `docs/archive/` to keep the package inside its size budget (limits unchanged). The memory module inventory moved to `docs/design/memory-io-inventory.md`.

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

Entries for 3.4.76 through 3.4.85 are archived in the repository at `docs/archive/CHANGELOG-3.4.76-3.4.85.md`. Entries for 3.4.0 through 3.4.50 (except 3.4.14 and 3.4.22) are archived in the repository at `docs/archive/CHANGELOG-3.4.0-3.4.50.md`. Entries for 2.7.0 through 2.8.0 are archived in the repository at `docs/archive/CHANGELOG-2.7.0-2.8.0.md`. Entries for 2.5.1 through 2.6.11 are archived in the repository at `docs/archive/CHANGELOG-2.5.1-2.6.11.md`. Entries for 3.0.0 through 3.3.3 are archived in the repository at `docs/archive/CHANGELOG-3.0.0-3.3.3.md`. Entries for 2.1.0 through 2.2.16 (except 2.2.1) are archived in the repository at `docs/archive/CHANGELOG-2.1.0-2.2.16.md`; entries for 1.0.0 through 2.0.7 at `docs/archive/CHANGELOG-1.0.0-2.0.7.md` (neither is shipped in the npm package).
