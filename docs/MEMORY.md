# Project Memory

Capped core (150 lines / 12 KB, enforced by `ukit memory check`): one line per item, detail in `docs/memory/`. Over cap: merge items or move detail, never grow this file.

## Protocol

- **Source code is ground truth.** If this file contradicts source → source wins, update this file.
- Update after: architecture decisions made, bug root causes found, new constraints discovered.
- One line per item here, with a pointer to its detail file under `docs/memory/`; name the file paths the note is about.
- To replace a note tag the new one `[supersedes: <slug>]` and the old one `[id: <slug>]`; do not leave both live.
- Do NOT record temporary session notes here. Only durable knowledge.

## Architecture Decisions

- [2026-11-29] Index vector lane: `src/index/semanticLane.js` ≡ `index/lib/semantic-lane.mjs`. Endpoint: `UKIT_INDEX_EMBED_URL` ('off' disables), else the explicit unic-decision gateway (`UKIT_DECISION_*`/`gatewayDecision.json`). Sends a repo only after per-repo opt-in; vectors are tied to an embedding contract and stored as generations (spec §23, `docs/pstack/DECISION_EMBEDDING_AUDIT.md`).
- [2026-11-15] Managed templates 3.5.6: `docs/AI_HANDOFF/RULES.md` and `queued/README.md` merge by `## ` section (`src/core/managedTemplateMerge.js`); never reintroduce `.ukit-new` sidecar files.
- [2026-11-15] Module pages and index vocabulary 3.5.5: `src/core/memory/topicPages.js` has a byte-identical mirror `template_project/.claude/ukit/runtime/memory-topics.mjs`; natural-language index changes are judged on the sealed `scripts/bench/indexBlind.json`, never tuned against it. Detail: `docs/memory/memory-system.md`.
- [2026-11-15] Memory write gate and capped core 3.5.4: `src/core/memory/writeGate.js` gates CLI writes only (no project `memory add` exists); core cap checked by `src/core/memory/memoryCheck.js`; episodes need half the query's IDF mass in `src/core/memory/recallEngine.js`. Detail: `docs/memory/memory-system.md`.
- [2026-11-15] Index symbol coverage and content lane 3.5.4: `src/index/buildIndex.js` indexes non-exported symbols; error text goes through the deterministic content lane in `src/index/queryIndex.js`, never on the hook path. Detail: `docs/memory/memory-system.md`.
- [2026-11-15] Index ranking and note validity 3.5.3: scoring in `src/index/queryIndex.js` and `template_project/.claude/ukit/index/lib/index-core.mjs` stays equivalent, judged on `scripts/bench/index-gold.mjs`; validity sidecar `template_project/.claude/ukit/runtime/memory-validity.mjs`; mild demotion only. Detail: `docs/memory/memory-system.md`.
- [2026-11-15] Edit graph 3.5.2: `template_project/.claude/ukit/index/edit-graph.mjs` + `template_project/.claude/hooks/edit-hint.mjs` attach notes by the paths a note names; bench `scripts/bench/edit-hint-history.mjs`. Detail: `docs/memory/memory-system.md`.
- [2026-11-14] Memory recall 3.5.1: markdown is source of truth, one BM25 engine `src/core/memory/recallEngine.js` with byte-identical mirror `template_project/.claude/ukit/runtime/memory-recall.mjs`; gold `scripts/bench/memory-gold.mjs`. Detail: `docs/memory/memory-system.md`.
- [2026-10-25] Async-lock cancellation after owner stamping returns inside the release try/finally (`template_project/.claude/ukit/runtime/async-lock.mjs`). Detail: `docs/memory/runtime-hooks.md`.
- [2026-10-21] Verification exit-proof audit: runner presence plus wrapper exit 0 is not proof the runner passed (3.4.49 false receipts). Detail: `docs/memory/workflow-docs.md`.
- [2026-12-05] Owner: `unic-decision` is an LLM-based decision service (Luna via UNIC gateway; observed `gpt-6-luna`); the 2026-09-24 local Lava/JEV note is historical. See `src/decision/client.js`.
- [2026-09-26] Decision plane covers `review.*` and `workflow.*` families, all `rolloutStage: 'off'`; fallbacks stay authoritative. Detail: `docs/memory/models-routing.md`.
- [2026-09-22] Removed the UKit-side advisor config surface and post-edit sidecar diff review (omp has a native advisor). Superseded: an advisor is back via `ukit advisor` / `solReview.advisor`. Detail: `docs/memory/workflow-docs.md`.
- [2026-09-19] No sync fs inside an armed hook deadline, ever (cycle-C22 liveness). Detail: `docs/memory/runtime-hooks.md`.
- [2026-09-18] `PROJECT_IMPORTANT.md` is seeded once (`mergeStrategy: skip`) then owner property. Detail: `docs/memory/install-security.md`.
- [2026-09-18] Uninstall backs up `PROJECT_IMPORTANT.md` to a root sibling `.ukit-backup[.n]`. Detail: `docs/memory/install-security.md`.
- [2026-09-18] Mandate injection is once per context epoch; deterministic bytes, no cache-hit claims. Detail: `docs/memory/runtime-hooks.md`.
- [2026-09-09] Waiting-on-user stops are loud (first line `ĐANG CHỜ BẠN`) and self-resuming. Detail: `docs/memory/workflow-docs.md`.
- [2026-09-08] Sensitive-data gate is fail-closed, default-ON (`security.sensitiveDataGate`, `sensitive-data-guard.sh`). Detail: `docs/memory/install-security.md`.
- [2026-09-08] Execution contracts have one canonical source `src/core/executionContracts.js`; since 2026-12-06 the shipped `execution-contracts.mjs` is the hand-written source; `src/core/executionContracts.js` re-exports it and skill-router.sh embeds it as a generated block (`scripts/install/generate-semantic-engine.mjs --check`). Detail: `docs/memory/models-routing.md`.
- [2026-09-08] Contract tiers surface as a `tierLane` hand-off in route state; `compactRouteSummary` is a whitelist. Detail: `docs/memory/models-routing.md`.
- [2026-09-07] Exactly three cost/reasoning layers: `unic-lite`, `unic-code`, `unic-smart`; `unic-vision` is orthogonal. Detail: `docs/memory/models-routing.md`.
- [2026-09-07] `unic-vision` routing is task-aware, non-blocking, low-noise (`ukit-vision-analyst`). Detail: `docs/memory/models-routing.md`.
- [2026-09-07] Configured model names are gateway mappings; never branch on provider identity. Detail: `docs/memory/models-routing.md`.
- [2026-08-19] Docs point at a config key, never restate its value (`tests/consistency/configDocsSync.test.js`). Detail: `docs/memory/workflow-docs.md`.
- [2026-09-07] Deleted unwired v1.1.0 router/validator modules and their tests. Detail: `docs/memory/workflow-docs.md`.
- [2026-08-10] v2.0 plan prior-art check: no net-new duplication; `hygiene.js` reused. Detail: `docs/memory/workflow-docs.md`.
- [2026-05-10] Execute-first by default when one safe path is clear. Detail: `docs/memory/workflow-docs.md`.
- [2026-05-10] Quality-first execution-contract ladder (tiny-fix → review-release). Detail: `docs/memory/workflow-docs.md`.
- [2026-05-05] `docs/STATUS.md` living state, `MEMORY.md` durable decisions, `WORKLOG.md` history. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-23] Hidden `.ukit/` for shared runtime. Detail: `docs/memory/install-security.md`.
- [2026-04-23] `@ngockhoale/ukit` scoped as a clean patch release. Detail: `docs/memory/install-security.md`.
- [2026-04-23] Recovery-safe output compaction extends the output-history + prompt-cache lane. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-22] Compaction is pressure-based and task-aware, not blind truncation. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-22] Release verification stays local-first. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-21] Former host adapter decision, superseded 2026-09-20 (history only). Detail: `docs/memory/workflow-docs.md`.
- [2026-04-15] `docs-quality` is the default docs skill. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-15] Subagent usage automatic but narrow. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-15] Auto-activate project-local skills from prompt + tool evidence. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-15] Route-catalog drift guard keeps source and installed routing aligned. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-16] Index freshness is source-aware, not age-only. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-17] Skip-strategy bootstrap files are user-owned after creation. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-17] Single-segment baseUrl imports must resolve. Detail: `docs/memory/workflow-docs.md`.
- [2026-04-17] Root `specs/`/`test/`/`__tests__/` dirs are test lanes. Detail: `docs/memory/workflow-docs.md`.

## Active Constraints

- [2026-11-16] Owner rule, NO BUG: a bug found is fixed at once, at its cause — never re-run until green, never change a test only so it passes. A failing or flaky test is a finding: capture the assertion, prove what the test measures, then fix product or measurement. UKit supports the owner's other products.
- [2026-12-06] Owner rule, JOB HYGIENE: as soon as a background agent/shell result is ingested, stop it (TaskStop); after every compaction reconcile ListAgents + host tasks and stop finished ones. Never leave completed agents "waiting on shell" — the owner reads that as active work and waits.
- Bugfix: run index triage first; escalate only after 2 failed 15-min loops or flaky/race signals.
- Subagent: stay direct for trivial/simple/1-3 file work; delegate for noisy lanes, bounded loops, or 3+ independent lanes.
- Delegation-hint: advisory memory on top of index-first steps; delegation must not outrank source-code index.
- Compaction: reinject must surface `delegate=<lane>` explicitly so AI doesn't lose planned lane.
- Route-consumer: print dedicated `delegate: <lane>` line when hint exists.
- Skill-routing: auto-activate from prompt + tool evidence; prefer stronger evidence over weaker.
- Context-routing: prefer `resolve-context` bundle over manual widening.
- Verification: prefer related tests first, widen only when scope/risk demands; ask before blanket broad runs.
- Verification-guard: enforced policy — don't bypass blindly; use indexed targeted lane first.
- Codex: prefer installed `route-task` helper for complex routing.
- Route-cache: reuse when prompt/tool/skills/adapter/index unchanged.
- Shared-state: compact form only — `routeSummary`, compact commands, minimal next action.
- Freshness: source-aware, single `generatedAt` read on fresh path.
- Helper caches: reuse across resolve-context/verify-context/route-task for same request.
- Index build: parallelize changed-file parse in bounded batches; preserve deterministic order.
- Alias cache: validate config-chain snapshot before reuse; skip loading for pure relative imports.
- Tests-map reuse: content-only edits OK; identity changes force rebuild.
- Hidden skills: DuraOne auto-installs from project markers; Docker auto-routes from signals.
- Handoff: folder-based at `docs/AI_HANDOFF/`; token budget 200 lines/request, 80 lines/file auto-compact.

## Known Bugs & Root Causes

- [2026-09-16] Liveness class: `INPUT=$(cat)` shell wrappers and sync fs defeat Node self-watchdogs. Detail: `docs/memory/bugs.md`.
- [2026-09-16] Index hang class: repeated Git discovery plus unbounded symlink-following fallback. Detail: `docs/memory/bugs.md`.
- [2026-09-16] Stop/state race class: unserialized read-modify-write, 16 watchdog increments persisted as 1. Detail: `docs/memory/bugs.md`.
- [2026-06-05] (resolved: the template now uses `{{ukit.version}}`) `ukit install` did not update the version in `.ukit/storage/config.json` (was hardcoded in template). Detail: `docs/memory/bugs.md`.
- [2026-04-17] Prompt-only hybrid routes could skip indexed context (`shouldUseIndexedContext()`). Detail: `docs/memory/bugs.md`.
- [2026-04-17] Stray `install.json` could make UKit delete user files; trust only `tool === 'ukit'`. Detail: `docs/memory/bugs.md`.

## Open Risks

(None currently tracked.)

## Release History

Release history lives in CHANGELOG.md and docs/archive/releases/.
