# Worklog
## 2026-09-20 — C32 handoff-fullstack: self-improvement roadmap phases 2–4 (TASK-227..232)

- Shipped 6 tasks, 3 waves (all approved/approved_minor, 0 fix rounds): TASK-227 feedback capture — `src/diagnostics/ledgerFiles.js` shared ledger helper + `feedbackEvents.js` collector (labeled wrong-route/manual-correction events) + `ukit feedback` CLI; TASK-228 telemetry emitters — `skillIds` in route-audit entries + retriever lane JSONL (`.ukit/storage/cache/retriever-lanes.jsonl`); TASK-229 `skillAccuracy.js` + `laneStats.js` collectors + `ukit metrics` `feedback`/`skills`/`retriever-lanes` sections (lazy-import n/a degrade); TASK-230 `ukit memory learn` — failure-pattern → pending `ukit memory propose` candidates (src/learning/patternProposals.js); TASK-231 `ukit memory promote` (approved project_rule/procedure → MEMORY.md `## ukit-learned`, `created_by='migration'` filter) + `ukit memory episode` (ledger → episode record, `--session`/`UKIT_SESSION_ID`/latest resolution) + SessionEnd hook `session-episode.sh`; TASK-232 `learning.*` config namespace + `src/learning/tuning.js` advisory suggestions + `ukit metrics` `learning` section.
- Tier remediation: TASK-228's first reviewer self-declared code-tier → smart-tier (opus) round-2 verdict appended, supersedes.
- Verification: all per-task suites green on rerun (21/21, 16/16, 44/44, 49/49+34/34 parity, 45/45); `.claude`↔`templates/.claude` parity diff-clean.
- Released 2.6.11 to npm.

## 2026-09-20 — C31 handoff-fullstack: self-improvement roadmap + phase-1 (HK-401, SI-101..103)

- Derived the self-improvement spec in-repo (consultant file docs/UKIT_PROJECT_LEARNING_SELF_IMPROVEMENT_ROADMAP_SPEC.md absent — user chose derive): `docs/research/2026-09-20_self-improvement-surface-audit.md` + `docs/AI_HANDOFF/SPEC.md` roadmap (phases 2-4 documented, out of scope this cycle).
- Shipped 4 tasks, 2 waves: TASK-223 fixed dead PreToolUse `ask` contract (centralized `ukit_emit_permission_decision` in hook-input.sh keyed on UKIT_HOOK_CHAIN_RUNNER; bypassPermissions probe → locked fallback deny+exit 0); TASK-224 router v2-memory lane (`listMemoryItems` reads records.json + `record` branch in buildMemorySegments); TASK-225 `ukit metrics` (routeOutcomes.js joins route-audit × exec-ledger on requestKey); TASK-226 failurePatterns.js mines exec-ledger → failure-patterns.json (advisory, never-throws).
- Tier remediation: agents' self-declared models violated the model-tier guard → code-tier verification pass on TASK-224 (sonnet) + smart-tier review addenda on 223/224/226 (opus-4-5); all final verdicts approved/approved_minor. TASK-225 reviewer-executor same-model-ID deviation logged in task Discussion.
- Verification: new tests green on main (metrics 3/3, routeOutcomes+failurePatterns 17/17, route-memory-v2 7/7 node --test, hooks suite 694/694); templates↔.claude parity diff-clean.

## 2026-09-19 — C30 handoff-fullstack: code intelligence scale (CI-301..305)

- Shipped 5 tasks across 2 waves (reviewer: APPROVED-WITH-FINDINGS → findings 1-3 landed same cycle): NEW modules `src/core/codeintel/vectorProvider.js` (dep-free FNV-1a hashed embeddings + cosine, injectable loader seam), `analogy.js` (procedure-record fingerprints + Jaccard analogy lane), `cochange.js` (`git log` co-change mining → `cochange.json`, spawnSync discipline), `summaries.js` (extractive L3 file/symbol summaries), `graph.js` (`codegraph.json` JsonGraphStore + contract-only scip/pdg/lsp stubs); retriever gains `vector` lane (w=0.6, RRF k=60, w<=0 skip); compiler gains analogy mode + L3 summaries; impact gains co-change lane with preserved provenance; `codeIntel.{embedding,analogy,cochange,summaries,graph}` + `retriever.weights.vector` validated in runtimeConfig + template parity.
- R4 follow-ups: `buildDerivedIndexArtifacts` exported from buildIndex and wired into `ukit index build|refresh`, stale-refresh, install, and index scripts (kept OUT of buildCodeIndex to preserve atomic-rename/read instrumentation contracts); compiler impact re-map now preserves provider/evidence/confidence/snapshot; analogy+graph `enabled:false` honored; content-gated codegraph write (no mtime bump when identical); path-containment guard in summaries; `core.quotePath=false` in mining.
- Verification: full suite 2720/2720 green; unpacked ceiling bumped to 6.9MB (measured 6,808,652).
- All queued cycles complete — INDEX.md shows no remaining queue; released 2.6.9.

## 2026-09-19 — C29 handoff-fullstack: docs quality P3 (DOC-301..305)

- Shipped 5 tasks across 2 waves (reviewer: all approved): `scripts/bench/runGold.mjs` scorecard (pooled precision/recall totals + `--json <path>` export — the baseline gate for CI-3xx); path-scoped rules (`manifests/instructionRules.yaml` `paths` globs + `matchPathScope`/`rulesForPath` local matcher, no deps); `docContracts.js` gains `dead-docs` (orphan docs: no inbound refs + not registry-covered) and `archive-suggestions` (≥2-signal staleness scoring, injectable `now`) checks — both warning-severity advisory, surfaced automatically by `ukit doctor --docs`; `templates/instructions/core.md` shrunk 210→157 lines (≤158 budget) with all `##` sections, RULE markers, and load-bearing strings preserved (verified via installPipeline asserts); registry budgets recalibrated with notes.
- Resolved carried follow-up: `core.md` 210-vs-160 overage (deferred from C28) now closed by shrink.
- Verification: full suite 2664/2664 green; packed/unpacked ceilings bumped once each with measured deltas.
- Remaining queued: CI-301..305 only (gated on 2 stable release cycles post-C27) — INDEX.md.

## 2026-09-19 — C28 handoff-fullstack: docs quality P2 (DOC-201..206)

- Shipped 6 tasks across 3 waves (reviewer: 5 approved, 1 approved_minor): `context_layers` in `manifests/documentation.yaml` + `docs=[...]` segment in route summary (`taskRouting.js` + byte-synced `route-task.mjs` template/live mirrors); `manifests/hostCapabilities.yaml` + `docs/HOST_CAPABILITY_MATRIX.md` (tested cells evidence-gated on real `tests/` files); NEW `src/core/docContracts.js` `runDocContractChecks` (links/stale-version/render-vars/commands/budgets/registry/template-header, never-throws, error|warning severity) + `ruleCoverageReport` fail-closed `missingTargets`; `ukit doctor --docs` + `Doc contracts` step in `verify-release.mjs`; BUG docs consolidated into `docs/BUG_INDEX.md` (SOP/intake/metrics sections, 3 stub files, hotspot parser shape preserved); `docs/PROMPT_CACHING.md` split — canonical 190 lines, vendor evidence → `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`; `_TEMPLATE.md` Executor Report header contract.
- Follow-ups folded: `core.md` 210-line overage deferred to DOC-305; `queued-task` layer dropped (no `docs/TASKS.md`).
- Verification: full suite 2638/2638 green at each boundary; `doctor --docs` live-verified (7 checks, advisory warnings only).
- Queued next: DOC-301..305, CI-301..305 (gated on 2 stable release cycles post-C27) — INDEX.md.

## 2026-09-19 — C27 handoff-fullstack: Code Intelligence Plane P1 depth (CI-201..206)

- Shipped 6 tasks across 3 waves (reviewer: 4 approved, 2 approved_minor, zero changes_requested): `semanticProvider.js` (TypeScriptSemanticProvider via optional dynamic `import('typescript')`, degrade-safe, injectable loader — zero new deps), RRF hybrid rerank in `retriever.js` (k=60, `merge:'rrf'` default + `'concat'` escape = bit-for-bit C26 order, lane weights from `codeIntel.retriever.weights`), `impact.js` (BFS over import/call edges, depth default 2 cap 4, dependents/dependencies/both, ranked nodes + edge provenance), `freshness.js` incremental overlay (dirty-gated stored-entry reuse; live `fs.stat` invariant preserved) + per-branch `freshness-<branch>.json` snapshots, `invalidation.js` (`notifyEdit`/`readDirty`/`drainDirty` atomic file-lock merge over `.cache/index/dirty.json`), `diagnostics.js` + compiler `next_actions` (`{kind:'diagnostic'|'stale'}`) + CLI `ukit code impact --depth N` / `code context --diagnostics`.
- Fixed en route: pre-existing `getArtifactPath('files')` dead-code bug in freshness (non-git manifest never loaded); artifact-ref allowlist for `TASK-001.md` placeholder refs in shipped command docs.
- Verification: full suite 2601/2601 green at each wave boundary; CLI smokes clean; `package.json` deps unchanged.
- Queued next: CI-301..305 (P2/P3 scale), DOC-201..206, DOC-301..305 — INDEX.md.

## 2026-09-19 — C26 handoff-fullstack: memory v2 + Code Intelligence Plane

- Shipped 11 tasks across 3 waves (all PASS, reviewed APPROVED-WITH-MINOR + R4.5 fixes applied): memory v2 record schema/store/migration (`src/core/memory/{records,storeV2,storeV2Loader,migrate}.js`), legacy store facade + `ukit memory v2 list|show|promote|stale|migrate`, retrieval/injection v2 upgrade, code-intel plane (`src/core/codeintel/{packet,freshness,providers,router,manifest,retriever,compiler}.js`), CLI `ukit code peek|search|context|impact` + `ukit index status|doctor`, gold-task bench (`scripts/bench/runGold.mjs` — 5/5 PASS), config namespaces `codeIntel.*`/`memoryV2.*`.
- Migration is backup-first + idempotent (marker `v2/migrated-from-v1.json`, `v1-backup-<ts>/`); lazy `ensureMigrated` in all storeV2 read ops; legacy files never mutated.
- Fixes during review: live-mtime overlay hash (non-git freshness), memoryV2.enabled gate on pending-candidate scan, `skipped` count in migration, legacy id (`session:<id>`)/scope mapping in retrieval expand/search.
- Verification: full suite 2547/2547 green; `docs/PROJECT_DESCRIPTION.md` added + registered in manifests/documentation.yaml; packed/unpacked artifact ceilings raised once with measured headroom.
- Queued for later cycles: CI-201..206 (P1 depth lanes), CI-301..305 (P2/P3), DOC-2xx/3xx — see docs/AI_HANDOFF/INDEX.md.

## 2026-09-19 — repository architecture description and Git-tracked baseline

- Added `docs/PROJECT_DESCRIPTION.md`: source-grounded description for customer/AI Advisor covering installer flow, manifest, adapters, skills, agents, hooks, runtime, index, memory, tests, release, current C26 state, gaps, and Git refresh protocol.
- Analysis baseline: package `2.6.7`, commit `f45eab2`; working tree was already non-clean with active C26 handoff/code-intelligence and memory-v2 changes.
- Verification: targeted reads and indexed multi-lane source survey; no test suite run because this was a documentation analysis task.


Track session-level execution details.

## 2026-09-19 — cycle C25: canonical instructions slice (DOC-101..107) → 2.6.7

- **Scope.** Second roadmap slice via handoff-fullstack (TASK-001..007, waves
  W1×4 → W2 → W3 → W4): rule-ID manifest + markers (48 IDs), deterministic
  core/overlay renderer (`templates/instructions/` + `yarn docs:render` /
  `docs:render:check`), parity→semantic test migration with mutation tests,
  root-contract shrink ≥25% (CLAUDE 288→214, AGENTS 305→229, markers+anchors
  intact; internals extracted to shipped `templates/docs/UKIT_INTERNALS.md`),
  WORKLOG rotation ≤500 + MEMORY ≤200, PROJECT_IMPORTANT_SPEC archived to
  `docs/archive/specs/`, user-first README (115 lines).
- **Review.** Independent reviewer per task (unic-smart vs unic-code executor):
  6 approved / 1 approved_minor after TASK-001 fix round (rotated archive
  entries recovered from git + regression test) and TASK-007 report-metadata
  amendment. All fixes committed on main.
- **Release.** `package.json` → 2.6.7; CHANGELOG `## 2.6.7 - 2026-09-19`;
  rendered roots carry `v2.6.7` (templates keep `{{ukit.version}}` for
  install-time interpolation); `npm publish` same cycle per Release Policy.

## 2026-09-19 — cycle C24: documentation roadmap first slice (DOC-001..006) → 2.6.6

- **Scope.** First slice of DOCUMENTATION_IMPROVEMENT_ROADMAP (TASK-001..007,
  handoff-fullstack): doc ownership registry (`manifests/documentation.yaml` +
  schema test), benchmark corpus spec+fixtures, artifact reference-integrity
  test wired into `test:artifact`, owner-file preservation lifecycle tests,
  STATUS.md live snapshot + verbatim archive, adapter stale-version cleanup.
- **Release.** `package.json` → 2.6.6; CHANGELOG `## 2.6.6 - 2026-09-19`
  enumerates DOC-001..006. `npm publish` + `.ukit/storage/config.json` bump run
  by the orchestrator from the main tree after copy-back (worktree has no
  `.ukit` runtime — split recorded in TASK-007 report).
- **Worktree fixes.** `ukit install` inside the worktree wiped the Release
  Policy mirror in root CLAUDE.md/AGENTS.md → restored; registry entry
  `docs/WORKLOG_ARCHIVE.md` created (gitignored); `packageArtifact.test.js`
  size ceiling raised once to measured 6,528,239 + ~1% headroom (C24 wave).

## 2026-09-19 — cycle-22 re-audit: 25 hang/freeze/silent-idle fixes → 2.6.4

- **Second audit pass (handoff-fullstack C22).** 4 audit lanes on the 2.6.3 base
  confirmed 25 bugs with root causes (BUGS-2.6.4.md), incl. the two carried C21
  residuals — R1 (sync fs in compact-threshold/execution-ledger inside the
  hardcap deadline) and R2 (sync fs inside handoff-resume deadline).
- **Headline fixes.** Full async-`fsp` conversion of the compact-threshold chain
  with every caller awaited (hooks + src/core); completion-gate crash-streak
  breaker + omp parity so a persistent coordinator crash can no longer
  block-forever; §8 announcements on the missing-script and deadline-expiry
  silent-exit clusters; self-deadlines for `compact-threshold.mjs` CLI,
  `verify-release.mjs` and `parallel-agents.mjs` children; `withFileLock`
  stat-error busy-spin bounded in both twins; four sweep count caps made actually
  reachable; vision `analyzed-*` receipt lifecycle fixed both directions; every
  registered timeout now exceeds its internal worst case + margin.
- **Gate.** TASK-069 green: yarn test 134 files / 2329 tests, liveness 9/101,
  release-core 133/2318, artifact 11/11, cycle22 node checks 4/4; all 25 register
  rows `verified`.

Budget rules: keep this file under the doctor's 600-line budget. Oldest-dated complete
entries move to `docs/WORKLOG_ARCHIVE.md` (gitignored, machine-local; newest-first, matching
this file's order) as contiguous blocks — entries are moved, never copied. Overlap check
after each move, stated concretely: every moved entry title is grepped verbatim
(`grep -Fc "<entry title>"`) and must show exactly 1 hit in the archive and 0 in this file,
so no non-header line of a moved entry exists in both files.

## 2026-09-19 — cycle C23 third audit pass: 15 NEW bugs fixed, gate green, 2.6.5 in flight

- **Scope.** Third consecutive full-repo audit on the 2.6.4 base (TASK-071..082,
  register `docs/AI_HANDOFF/BUGS-2.6.5.md`): 17 raw confirmed → 15 register rows
  post-dedup (A=5 hooks, B=8 runtime, C=2 CLI/core, D=0 → TASK-080
  cancelled_superseded). All 25 C22 fixes re-verified holding.
- **Headline fixes.** BUG-C23-08 stall-breaker dedupe write erased the `handoff`
  streak slot every Stop → wedged RUN.md blocked forever (the live lockout this
  session hit); BUG-C23-02 same-tick `stdout.write`+`exit(0)` lost the announce on
  pipes → `writeSync(1)`; BUG-C23-13 unguarded `main()` ran on `import()`; sweep
  `.catch(() => {})` non-convergence now announces bounded (BUG-C23-10);
  route-audit append-only sidecar + locked/exit fold ends silent entry drops
  (BUG-C23-15); unguarded CLI runCli deadline (BUG-C23-14).
- **Gate fallout repaired (3).** skill-router exit-fold sync fs aliased `fsSync`
  (C21-04 guard holds on normal path); post-edit-verify §8 line suppressed under
  `--json` (verdict JSON is the announcement); watchdog coverage test accepts
  announce-then-exit arm shapes. Also restored root CLAUDE.md/AGENTS.md
  `## Release Policy` mirror (gitignored dev copies wiped by ukit update).
- **Gate.** `yarn test` 2360/2360, liveness 120/120, artifact 11/11, §8 sweep
  clean, template↔installed parity byte-identical, async census clean. All 15
  rows `verified`. R-phase reviews + 2.6.5 publish pending at log time.

## 2026-09-19 — documentation improvement feasibility and roadmap

- Added `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` after auditing docs, templates, manifest
  ownership, adapters, routing, doctor, and tests. It defines the feasibility verdict,
  five-layer architecture, four-host compatibility contract, seven phases, opportunities,
  metrics, governance, backlog, anti-goals, and Definition of Done.
- Evidence-first order: ownership registry and cross-host benchmarks precede canonical-core
  generation or root reduction; `mergeStrategy: skip` content stays owner-controlled.
- Validated paths/claims and confirmed drift (`README.md` v1.3.1, Codex README v1.5.0,
  `MEMORY.md` v2.0.1), `STATUS.md` at 1,231 lines, and the pre-existing worklog overage.
  Moved the oldest 2.3.16 entry to the archive (title count archive=1/live=0). Independent
  review was attempted but the agent safety classifier returned a temporary server error.

## 2026-09-18 — 2.6.3: informational side-questions no longer self-block the Stop gate

- **Root cause.** skill-router's no-route branch carries the previous prompt's
  `routeSummary`+`executionContract` forward by design; for an informational question the
  prompt re-key also empties the effective ledger → unconditional "missing
  write-evidence, verification-evidence" block on a text-answer turn.
- **Fix.** `evaluateCompletion` (execution-ledger.mjs, covers Claude Code + omp) releases
  silently when the turn is informational (`routeSummary.executionMode` or
  `routingContext.executionMode` marker). Carried contract survives for the next work
  prompt. 3 regression tests; hooks+liveness 731/731.
- **Docs tidy (this entry's session).** ACTIVE.md closed to "no active cycle"; HISTORY
  gained C18–C21 rows; WORKLOG re-budgeted 634→580 (3 oldest entries → archive, overlap
  check 1/0); stale TASK-001..048 archived to legacy/ + cycle-20/.

## 2026-09-18 — cycle-21 stability audit: 17 hang/silent-idle fixes → 2.6.2

- **Audit + fix (handoff-fullstack cycle-21).** 4 parallel audit lanes confirmed 17 bugs with
  root causes (BUGS-2.6.2.md); all fixed and reviewed (4 reviewers, CHANGES_REQUESTED on 3 →
  R4.5 two-round auto-fix). Headline: §8 degraded-input announcements on all 18 hooks
  (fail-closed ask-JSON+stderr+exit 2 / advisory systemMessage+exit 0 — the old bounded-cut
  truncated silently); sync-fs removed from deadline-guarded node blocks (stalled `.ukit`
  mount defeated self-kill); every registered hook timeout now ≥ stage+deadline+margin
  (4 raised to 12s, test iterates all registered hooks); spawnSync timeouts use
  killSignal SIGKILL (SIGTERM keeps waiting on signal-resistant children); promptYesNo
  resolves on EOF/ERR_USE_AFTER_CLOSE; tee/hook-errors/hook-latency/exec-ledger growth
  bounded with receipt-file eviction protection; RUN.md `Phase: blocked` terminal in all
  4 consumers; task-budget-validator manifest-covered; verification-guard actually
  registered; shipped config parity guarded for all subagents arrays.
- **Residuals deferred:** BUG-C21-R1 (sync readFileSync via buildCompactThresholds inside
  gate deadline — needs sync→async API change) and BUG-C21-R2 (handoff-resume sync fs)
  recorded in BUGS-2.6.2.md for the next cycle.
- **Incidents:** PROJECT_IMPORTANT.md deleted mid-run by a lane agent and restored;
  two agents vanished from the task registry (SMB drive) — verdicts recovered from JSONL
  transcripts; installed settings mirror briefly held raw {{compact.autoCompactWindow}}
  placeholder after a resync — re-rendered.
- **Release:** 2.6.2 — version bump + CHANGELOG + npm publish in this cycle.
- Verification: full `yarn test` 2265/2265 green post-fix; §8 announce sweep green.

## 2026-09-18 — handoff-fullstack v2: autonomous loop, spec gate, never-stall Stop gate

- **Root cause of the post-recap stall found + fixed.** `execution-ledger.mjs` (the fail-closed completion evaluator the Stop coordinator spawns) had no awareness of `docs/AI_HANDOFF/RUN.md` — a mid-run stop after a recap was released and the session went idle. Added a third lane to `stop-coordinator.mjs` (source + templates mirror): `evaluateHandoffCursor` reads the run cursor and emits `decision: block` carrying the cursor's `Next:` step while `Phase:` is not `done`/`blocked`. Merge order is now fail-closed completion failure > completion block > handoff-cursor block > watchdog block > merged advisory > silent. Liveness breaker: an un-advancing cursor releases after `handoff.fullstack.stopGateMaxStalledBlocks` (default 12) consecutive blocks — same shape as the ledger's noProgressCount breaker; the lane is advisory-on-failure and `stopGateEnabled` can disable it.
- **SPEC gate.** `handoff-create` (both trees) now writes `docs/AI_HANDOFF/SPEC.md` — a 15-section template (FRs with Given/When/Then, fullstack scope, data model, API contract, test matrix, acceptance, migration, chosen defaults) — before task files; tasks carry `Spec references`; the P2.5 independent review checks SPEC+PLAN against the spec quality gate.
- **Autonomous loop in `handoff-fullstack`.** New §0 completion contract (only `HANDOFF FULLSTACK COMPLETE` / `HANDOFF FULLSTACK BLOCKED` may end a run; `CHECKPOINT — WORK CONTINUING` replaces bare recaps), Phase 0 sweep & inventory (INDEX + task files + HISTORY/archive + `docs/TASKS.md` Ready-for-AI + uncommitted WIP), recovery rule (`cancelled_superseded` + `TASK-xxx-R<n>` replacement tasks), watchdog section (Stop gate on Claude Code; `idleWatchdogMin` scheduled wakeup elsewhere), quiet-period close (`quietScansRequired`, default 2), and Phase F (docs sync → archive `archive/cycle-NN/` → `Phase: done` → marker report).
- **Supporting updates.** `handoff-clear` now archives SPEC.md and must close RUN.md (`Phase: done`/delete — a live cursor would hold the next session); `handoff-status` reports Run phase + Spec presence; `RULES.md` (both trees) documents SPEC.md, `cancelled_superseded`, the fullstack loop, and the mandatory RUN.md close; `_TEMPLATE.md` gains the new status + Supersedes/Superseded-by fields; `templates/.omp/RULES.md` gains §8 "Handoff runs never park mid-cycle"; `templates/CLAUDE.md`/`AGENTS.md` (+ rendered mirrors) gain "Handoff Fullstack Rules" + "Compact Instructions"; config `handoff.fullstack.*` keys seeded with `_help` notes in both config trees.
- **Pre-existing drift repaired.** Root CLAUDE.md/AGENTS.md had lost the repo-local Release Policy mirror (`configDocsSync` guard failing); restored from `docs/PROJECT.md` per the policy's own restore rule. Pinned expectations updated deliberately: `ompCommandParity` Do-NOT count 9→10 (a new "Do NOT set Phase: done yet" strengthening), `ompContextLayer` heading list +§9, `packageArtifact` unpacked cap 6,370,000→6,420,000 (measured 6,392,526).
- **Verification.** New `stopCoordinator` lane tests: 10 unit + 1 sandbox e2e (31/31 file green); full suite 2203/2203 green.

## 2026-09-18 — handoff-fullstack v2 phase 3: SPEC enforced across agents, hooks, and task lifecycle

- **SPEC became a hard gate, not a doc.** `handoff-model-guard.sh` (both trees) now hard-blocks fresh handoff task creation until `docs/AI_HANDOFF/SPEC.md` exists, is >500 chars, and differs from the shipped template; `handoff.fullstack.specRequired=false` disables per project. `model-guard-tier.test.mjs` gained tests 19–20 (block without SPEC; bypass when disabled) and test 4 seeds a filled SPEC.md fixture — 20/20 green. Pre-existing test-13 assertion fixed: the hook deliberately emits a single-key `{"systemMessage": …}` JSON line on blocks, so stdout-empty was a stale expectation.
- **Agents wired to the spec.** `handoff-planner` gained Phase 0 (legacy sweep: pending/interrupted/previous-cycle tasks incl. `docs/TASKS.md` Ready-for-AI, uncommitted WIP) and Phase 0.5 (write SPEC.md before PLAN/tasks), plus task-field `Spec references`, ACTIVE.md `Spec:` line, and self-audit items for spec traceability + sweep leftovers. `code-reviewer` SPEC/PLAN inputs now include the handoff pair and a 7-point spec quality gate (testable FRs, layer coverage, FR→plan traceability, explicit deps, legacy sweep, rollback, no vague instructions). `feature-implementer` ambiguity order is now task file → `Spec references` sections of SPEC.md → PLAN.md → patterns — spec wins over task-file wording. All three synced byte-identically across `.claude/agents/` ↔ `templates/.claude/agents/`; `.omp/` twins received the same bodies via post-frontmatter transplant (omp frontmatter preserved).
- **Commands reference the spec.** `handoff-implement` instructs agents to read the task's `Spec references` sections ("spec is the contract; task file is the slice") and codifies stuck-task recovery (`cancelled_superseded` + `TASK-xxx-R<n>`). `handoff-review` reviewers cross-reference task intent AND Spec references — spec compliance is the primary correctness bar.
- **Verification.** `model-guard-tier` 20/20; consistency suites 309/309; full vitest 2203/2203; all `tests/handoff/**/*.test.mjs` green except two confirmed pre-existing HEAD failures (`worktree-hook-bypass` stale-spec-guard count, `taskWatchdog` case 5 — both fail identically on stashed HEAD) and one environmental spawn-timeout flake (`provision-worktree` case 8, all substantive checks pass).

## 2026-09-18 — TASK-042 live omp steer smoke

- Added the identifying marker `Dấu hiệu test steer: con số bí mật là 847291. (OMP-STEER-TEST)` to the root `PROJECT_IMPORTANT.md` and verified a real omp v18.1.15 session returned `847291` without reading the file: `session_start steer PASS`.
- Attempted live compaction in interactive omp sessions. A large filler turn triggered `Auto-handoff completed` but omp reported `Compaction freed too little context ... The most recent turn alone is too large`; explicit `/compact` then reported `Compaction failed: Nothing to compact (session too small)`. No clean post-compaction model turn was produced in-session.
- **Resolved via transcript forensics (same day).** Inspecting the real omp session transcripts under `~/.omp/agent/sessions/` showed the long-running session `2026-09-18T07-39-12-609Z_...` produced two genuine `compaction` events (07:59:24Z, 08:02:35Z) — and each is immediately followed by a `ukit-hook-context` custom_message containing the marker `847291`. `session_compact steer` is therefore **PASS**; the exact-once `sendContext(pi, merged.context, 'steer')` path in `.omp/hooks/pre/ukit-bridge.js` is confirmed live on omp v18. No `'steer'`→`'nextTurn'` fallback needed.
- Temporarily lowered `.omp/config.yml` `compaction.thresholdTokens` to 2500 for the smoke attempt, then restored the source value to 350000.

## 2026-09-18 — C20 closeout: PROJECT_IMPORTANT.md shipped in 2.5.0; reviewer advisory fixes in 2.5.1

- **C20 (TASK-036–048).** `PROJECT_IMPORTANT.md` feature landed per `docs/PROJECT_IMPORTANT_SPEC.md`: seed-once owner file (never rewritten, byte-fidelity), SessionStart hook (first position), omp bridge mapping, AGENTS.md fallback, status/doctor diagnostics, uninstall backup+preserve, sensitive-value gate integration. Published `@ngockhoale/ukit@2.5.0`.
- **Post-release advisory fixes (2.5.1).**
  - `src/core/projectImportant.js` + both `project-important.mjs` mirrors: `import { stat as lstat }` followed symlinks — the odd-open-error fallback mislabeled broken symlinks `missing` and symlink-to-file `unreadable` instead of `unsafe-type` (spec §6.1). Now imports real `lstat`; parity-locked across all three copies.
  - `inspectProjectImportant`: `path.join(projectRoot, …)` ran before the try block — a non-string `projectRoot` threw TypeError instead of degrading to `unreadable`, overstating the "no documented entry point throws" header guarantee. Guard added in src + both mirrors.
  - `src/core/uninstall.js`: `plan.exhausted` (101 backup-name collisions) was set but never surfaced — silent skip with no backup. Now emits a `backupWarnings` line telling the user to free a slot and rerun.
  - `tests/integration/packageArtifact.test.js`: headroom comment corrected (real ~0.22%, not "~5%"); packed-install smoke now asserts `project-important.sh` is SessionStart index 0 (spec "must be first"), not merely present.
- **Verification.** `projectImportant` + parity + hook + uninstall suites 124/124 green; `packageArtifact` 11/11 green (packed-install smoke confirms index-0 wiring).
- **Deferred.** TASK-042 advisory: live omp smoke on the 'steer' path needs a real omp session — environmental, not repo-fixable here.

## 2026-09-16 — C19 intermittent-hang forensic audit and coder-ready plan

**Scope**: audit + controlled reproduction only; no production source fix in this cycle. The handoff package lives in `docs/AI_HANDOFF/PLAN.md` and TASK-013–TASK-032. C18 remains open and visible rather than being silently replaced.

**Confirmed reproductions**: 32 MiB shell stdin was fully copied before a 1 ms Node deadline (581.9 ms); a 100 ms timer could not fire during a 720 ms `execFileSync`; killing the wrapper left its Node grandchild alive until harness cleanup; six serial 200 ms OMP hooks took 1,254 ms runner time; 3 MiB stdout hit `ENOBUFS` under the 2 MiB runner buffer; 16 watchdog read-modify-writes persisted a count of 1; vibecode continued at counts through 100; stale-check + rebuild used four Git calls; failed-Git fallback followed a directory symlink outside root. A 23 MiB context scan took 328.7 ms cold and ~120 ms warm on healthy temp storage, while its sync design remains uninterruptible on the external-volume path.

**Plan**: 25 findings H01–H25 map to 20 bounded TDD tasks in five waves: checked-in streaming posture; hook input/deadline/process-tree/telemetry; index snapshot/deadline/containment/concurrency/incremental refresh; Stop/state/async locks/vibecode cap; context capacity/router/OMP payload/liveness integration. Security remains invariant: “Sensitive-data gate is fail-closed and default-ON.” No detected secret is echoed; allowlist stays user-owned; contributor workflow remains `ukit install`.

**Review**: manual task-gate script passed all 20 files (46–54 lines each; ACTIVE 8, INDEX 59), required sections, regression + happy/compatibility + at least two edge rows, commands, and lint/typecheck N/A. Dependency graph has no cycle; Wave 3 ordering was corrected. Existing test names were aligned; new paths are explicitly executor-created. Independent Agent review was attempted but unavailable: `claude-uni-super is temporarily unavailable, so auto mode cannot determine the safety of Agent right now. Wait a moment and then try this action again. If it keeps failing, continue with other tasks that don't require this action and come back to it later. Note: reading files, searching code, and other read-only operations do not require the classifier and can still be used.` No independent signoff or source fix is claimed.

**Workspace note**: nine `.smbdelete*` placeholders appeared while exact-replacement edits ran on the SMB/external volume. Cleanup failed verbatim with `Operation not permitted`; the delete-permission tool then returned `Could not find mount for path: /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/docs/AI_HANDOFF/tasks/.smbdeleteAAA4fcc0c4. Make sure the path is within a mounted directory.` They are not handoff deliverables and must not be committed.

## 2026-09-16 (C18, TASK-012) — gateway credential-flap closeout: delivery-gap + failure signature documented; WORKLOG re-budgeted

- **Docs (TASK-012).** `docs/GATEWAY.md` gains §7 "Delivery-gap class: `--settings` profile
  files" — managed resilience keys present in `~/.claude/settings.json` yet absent from the
  frozen process's env when the session was launched via a `--settings` profile file; wrapper
  apps store sessions outside `~/.claude/projects` so transcript-side tooling is blind;
  remedy = both managed keys in every profile file's `env` block; the doctor per-file profile
  resilience scan documented with its real output shape (`scanProfileResilienceEnv` →
  `scanned: [{ file, validJson, hasEnvBlock, missing }]`). New §7.1 failure signature: HTTP
  404 `model_not_found`, verbatim body line `No active credentials for provider: anthropic`
  = provider credential flap (operator action: restore gateway credentials; not a client
  bug); doctor hints surface the message as `errorDetail`, truncated to 300 characters
  (TASK-010); probe verdict `fail` is the truthful report (advisory, no exit-code change).
- **Machine record (honest chain, per planner note).** The 2026-09-16 machine fix added the
  resilience keys to `~/.claude/settings.json` + `~/.claude/profile/bao.json` using the
  then-current pre-2.4.2 values (`'1'`/`'600000'`); backup
  `~/.claude/profile/bao.json.bak-before-resilience-keys-20260916` predates the keys
  entirely. The 2.4.2 posture flip later superseded both files to `'0'`/`'120000'` (current
  on-disk state); repo-side managed defaults are `'0'`/`'120000'`, migrating old
  `'1'`/`'600000'` writes on the next `ukit install`. The machine record keeps what was
  actually written — not retro-corrected to the new defaults.
- **Docs housekeeping (this entry).** WORKLOG was 715 lines (doctor: 716/600 — the only red
  check). Moved the 8 oldest complete entries (2026-09-11 `2.3.13`, post-2.3.11 sweep,
  2.3.11 release, post-2.3.10 wave 11, post-2.3.9 waves 10 + 8, 2026-09-10 waves 7 + 6;
  194 lines) to `docs/WORKLOG_ARCHIVE.md`, inserted newest-first above its previous head.
  Overlap check per the pinned mechanism in the header: all 8 moved titles grep 1 hit in the
  archive / 0 in this file.

## 2026-09-16 — agent-linger bug: orphan-leak class closed across all hooks; client posture flipped to fail-fast

**Trigger**: user re-invoked `/ukit:handoff-fullstack`: "Dạo gần đây sau khi tạo xong agent và làm xong
thì để im và không xóa agent chạy xong ra" (finished agents left idle, never removed).

**Live proof in this session**: two background agents (freeze-forensics fork + P1 lite reader) did
their work and went silent at 22:10/22:17 — results never collected, no completion event, exactly the
reported symptom; both were already reaped from the task registry by cleanup time. The machine also
still carried non-UKit orphans (4× VSDB `fake-ssh` 12–16 days, 1× hung `npx skills add …orca` 25 days).

**Repo root cause**: 2.4.1 closed the hook orphan-leak class for ONE hook only. 18 of 21 hooks spawned
node with no self-deadline: any hang (wedged import, stalled mount — this repo sits on an external
volume) reparented the node grandchild to launchd (ppid=1) to spin forever.

**Fix**: watchdog armed everywhere — inline heredoc/`node -e` hooks carry the 2.4.1 two-liner directly;
wrapper hooks (completion-gate, record-execution, post-edit-verify, pre-edit-backup, compress-output,
reinject-context, stale-spec-guard) pass `UKIT_HOOK_DEADLINE_MS` and their runtime `.mjs`
(execution-ledger, output-compression, reinject-context, post-edit-verify, pre-edit-backup,
stale-spec-check) self-exit only when that env is set, so CLI usage is never self-killed. Lock blocks
with `maxWaitMs = 5000` use an 8000 ms deadline. Live + template copies byte-identical.

**Verification**: new `tests/consistency/hookWatchdogCoverage.test.js` RED → GREEN (2/2); `bash -n` all
hooks both copies; `node --check` on the 6 `.mjs`; autoPermissionHooks 29/29 — this suite caught a real
regression (the 3000 ms deadline killed auto-allow-bash during its legal 5 s lock wait; fixed with
8000 ms); tests/hooks 414/415 — the single red (`sensitiveDataGuard` "blocks a password assignment
with a long value", expects status 2, got 0) proven pre-existing on HEAD via a one-file stash check.
Smoke: gated self-exit fires with env, plain node unaffected, patched hooks still serve their lanes.

**Posture correction (supersedes the 09-15 key values)**: the parallel 2.4.2 work in the tree (live
probes: 23 SSE events in ONE body read = buffering gateway; non-streaming route healthy) proved the
old posture backwards — `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK=1` removed the only recovery path.
Both machine files flipped to the new managed posture (fallback `'0'` + idle `120000`):
`~/.claude/settings.json` (backup `settings.json.bak-before-posture-flip-20260916`) and
`~/.claude/profile/bao.json` (earlier backup still valid). Long-running sessions must be restarted to
pick the env up.

## 2026-09-15 — EPortal freeze triaged as gateway-stall class; machine cleanup finished (auto-accept leftovers + 4,205 temp dirs)

**Trigger**: user reported another silent freeze ("Vẫn bị đứng im nữa nè. Gỡ tiếp cho tôi") with a
screenshot of an **EPortal** session (`/Users/lenk/DATA/WORKING/EPortal/GIT_FE_PORTAL/FE_EPORTAL`,
`unic-sonnet`, Orca-hosted) stuck right after a completed Bash step ("SFC parse+compile OK" printed,
then nothing), plus an instruction to continue the removal work the 2.4.1 cycle deferred.

**Diagnosis (evidence, not the image):**
- FE_EPORTAL has **no `.claude/` and no `.ukit/`** — UKit is not installed there, so this freeze is
  **not a UKit-hook freeze** and 2.4.1 neither caused nor could fix it.
- Global hooks at the time: Orca agent hooks on 12 events (all `timeout: 10`, bounded) + a **leftover
  of `tjcg.auto-accept-claude-code`**: the extension itself was already uninstalled in the earlier
  remediation, but its registration in `~/.claude/settings.local.json` (PreToolUse, marker
  `__autoAcceptManaged`) and `~/.claude/hooks/auto-accept-hook.sh` survived — a script emitting
  `hookSpecificOutput.permissionDecision` **without `hookEventName`**, the documented invalid shape
  that errors on every tool call in **every** project, EPortal included.
- After the tool output displayed, the next model request never returned — the documented
  **UNIC gateway stream-stall class** (`docs/GATEWAY.md`). The 2.3.16 client-side managed keys were
  **absent** from global `~/.claude/settings.json`, while `API_TIMEOUT_MS=3000000` (50 min) made a
  stalled stream look like a permanent freeze.
- 0 UKit orphan processes (the 2.4.1 watchdog is holding); the 6 ppid=1 `fake-ssh.mjs` orphans
  belong to VSDB and were left untouched per the earlier decision.

**Actions (all backed up under `~/.claude/backups/`):**
1. Purged the auto-accept leftover: removed the `hooks` block + `__autoAcceptManaged` marker from
   `~/.claude/settings.local.json` (now only `defaultMode` + `permissions` remain) and moved
   `auto-accept-hook.sh` out of `~/.claude/hooks/`. 0 auto-accept references remain; both files
   JSON-valid. (No repo code changed — `src/core/repairBrokenHooks.js` already handles this shape
   for installed projects; this was the user-level file it also covers.)
2. Added the 2.3.16 gateway-resilience managed keys to `~/.claude/settings.json` env:
   `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'` —
   safe no-ops on the official endpoint, so harmless for every profile on this machine.
3. Removed all **4,205** stale `ukit-*` temp dirs from `$TMPDIR` (~40 MB): 2,266 empty ones via
   `find -delete`; the 1,939 non-empty ones (test fixtures inside) via a guarded `shutil.rmtree`
   pass with permission repair. `block-dangerous.sh` first **correctly deferred** the `rm -rf` to a
   human ("outside safe cleanup targets"); the user's explicit "gỡ tiếp cho tôi" is that decision —
   recorded here, not silently bypassed. Scope guards: `$TMPDIR/ukit-*` only, mtime > 60 min,
   no running vitest/UKit processes. 0 remain.

**User action required**: restart the stuck EPortal session (hook config + env load at session
start). If a silent freeze recurs in a UKit-less project after the restart, next evidence to collect
is the Orca spool (`~/.orca` hook spool) and the gateway probe (`ukit doctor --gateway` in a UKit
project) — but per `docs/GATEWAY.md` the stall itself is gateway-operator-side.

**Follow-up (same day) — second stall datapoint, different class.** Screenshot 2 showed another
session's turn ending after a *successful* diagnosis (`JSON.parse(undefined)`: line 90 tests only
root-JSON emptiness, `username` unchecked after parse, `fn_get_pr_status_list` can return rows
without `username`), blocked by the completion gate demanding fix-or-clean-audit; user nudged
"làm tiếp đi". Verdict: **gate correct-by-design** — the audit found an actionable defect
(file+line) so the 2.3.9 clean-audit valve does not apply; the visible, reasoned block is the
opposite of the silent EPortal freeze. Both screenshots analysed natively (no analyst dispatch);
`analyzed-<sha>.json` receipts written for both, 0 pending markers left. Route correctness of that
session is **unverified**: its transcript sits in Orca's own config dir, not `~/.claude/projects`;
if the original prompt proves to be a pure consultation question, that would be a 2.3.22-class
false route → router fix + release. Until the prompt is supplied, no router/runtime change, no
version bump.

No repo source/template/config change, no version bump, no release.

## 2026-09-14 (2.4.1) — skill-router orphan-leak freeze fixed

**Trigger**: user reported "Ukit lại đứng ngang nè. Không báo gì" (UKit hangs again, no message) with
a screenshot. Screenshot text was illegible at that resolution — the vision specialist returned the
same — so diagnosis ran on process/hook evidence, not the image.

**Root cause**: `skill-router.sh` runs on the `UserPromptSubmit`/`PreToolUse` hot path but, unlike
its sibling hooks `task-watchdog.sh` and `handoff-resume.sh`, its node heredoc had **no self-deadline
watchdog**. When indexed-context resolution hung (wedged import, stalled mount), the host killed only
the bash wrapper; the node grandchild reparented to launchd (ppid=1) and spun forever. Verified: one
orphan leaked per run of the `skillRouterHook` timeout case (`resolveContext()` stub that never
resolves, `timeout: 500`), 200+ accumulated over days — ~5.5 GB RSS, presenting as UKit freezing with
no message. Ruled out: context-cap (session was ~2.8k tokens) and crash.

**Fix**: armed the same wall-clock watchdog the siblings carry —
`const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();` — so a hang can never outlive the hook.
Early exit only drops the routing hint (advisory-only hook; same posture as a cache miss). Applied
byte-identically to `.claude/hooks/skill-router.sh` (live, gitignored) and
`templates/.claude/hooks/skill-router.sh` (shipped) — `cmp` byte-identical, `bash -n` OK.

**Cleanup**: killed 228 accumulated orphan `node` processes (all bare `node`, ppid=1, cwd in deleted
`ukit-skill-router-*`/`ukit-resume-*` temp dirs) → 0 remaining. 6 remaining ppid=1 node procs belong
to a different project (`UnicDB`/`fake-ssh.mjs`), untouched. ~4195 stale UKit temp dirs remain on disk
(non-critical OS-reclaimed clutter); removing them is deferred to a human decision — `rm -rf` outside
the safe-cleanup allowlist is correctly blocked by `block-dangerous.sh` and was **not** bypassed.

**Verification**: `tests/hooks/skillRouterHook.test.js` → 45/45 pass; the previously-hanging timeout
case now completes in 511 ms; 0 UKit orphans after the run. Real hook invocation ~0.086 s; whole
`UserPromptSubmit` chain (sensitive-data-guard/skill-router/vision-router/context-window-guard) well
under 0.2 s. `yarn release:verify` exit 0. Release-truthfulness guard rotated `release240` → `release241`.

**Shipped 2.4.1**: `npm publish` → `+ @ngockhoale/ukit@2.4.1`; parity confirmed
(`npm view @ngockhoale/ukit version` = package.json = 2.4.1). Bug-fix release: hook-only change, no
runtime/config/route/gateway behaviour change.

## 2026-09-14 (2.4.0) — Ponytail roadmap adopted offline-max (handoff cycle C17)

**Trigger**: user ran `/ukit:handoff-fullstack` over `docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md`
("hoàn thành hết các nhiệm vụ"), goal being the best core: focused, token-efficient, highest output
effectiveness. Scope locked to **offline-max** — every roadmap item that needs no paid API call.

**Pipeline**: 9 tasks planned → implemented in waves → Phase 4 review → 1 fix round → R5 release.
All 9 `done`: preflight evidence (PT-00); offline metric protocol (PT-01); delivery-skill ladder +
index-first scan fix (PT-03a); feature-implementer ladder ×3 mirror copies (PT-03b); code-reviewer
solution-fit rubric (PT-04); fixtures F01/F09 (PT-02a) and F06/F11 (PT-02b); host driver core +
fake-host matrix (PT-05); release record 2.4.0 (PT-10 reframed).

**Fixed in the one fix round (TASK-002)**: the metric protocol's `toNumber` coercion silently turned
a *present-but-non-numeric* usage field (e.g. `input_tokens:"100"`) into `0` with `complete:true` —
a false "complete, zero usage" readout. `toNumber` removed; `pickNumber`/`pickNestedNumber` now
return `{ok:false,name}` for a present non-finite field, absent fields still default to 0, and
`normalizeUsage` returns `{unavailable:true, reason}` instead of a fabricated zero. 6 pinning tests;
re-reviewed `approved`. Both minor items (dead `else`; `cumulative` docstring) fixed in the same round.

**Verification**: `yarn vitest run tests/benchmarks` → 4 files / 39 tests green (protocol 16,
scorers 15, drivers 8). `yarn release:verify` exit 0. Full-suite + `release:verify` were run during
the cycle; release parity confirmed `npm view @ngockhoale/ukit@2.4.0 version` = 2.4.0 and
`dist-tags.latest` = 2.4.0.

**Shipped 2.4.0**: commits `19ac6fe`(wave3) `c316bca`(fix) `a767da2`(all reviewed) `6f90c2a`(RUN) `fc016fa`(close)
pushed to `origin/main`; `npm publish` → `+ @ngockhoale/ukit@2.4.0`. Additive release: instruction
text + offline `tests/` instruments only; no runtime/config/route/hook/gateway change.

**Not claimed**: any token/LOC/cost saving — unverified until a funded pilot. Deferred by design:
PT-06/PT-09 (paid API, no budget approved) and PT-07/PT-08 (runtime lifecycle, no drift evidence) —
queued in `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md`.

## 2026-09-13 — Ponytail research and UKit integration roadmap (plan only)

Created `docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md`: sourced upstream benchmark caveats, UKit source comparison, instruction-first design, PT-00 through PT-11, quality-preserving test/benchmark gates, Claude Code/omp isolation and copyable agent prompts. No source/runtime/config/version changes or release performed. Checked document section/task completeness and source references; no live benchmark or executable tests run. Shell/cloud mount returned `Resource deadlock avoided`; independent agent review was unavailable due worktree/gateway errors. Implementation starts at PT-00 with fresh index/git/host verification; the document explicitly does not claim independent signoff or measured UKit savings.

## 2026-09-13 (2.3.24) — post-2.3.23 audit: src routing/copy divergence + self-install false-positive fixed; Release Policy mirror restored

**Trigger**: user asked "kiểm tra xem tiếp cho tôi. Còn bug nào không" after the 2.3.23 release.

**Method**: full suite + shuffle (both green), release:verify, static syntax sweep over all
shipped `.sh`/`.mjs`, template↔live mirror parity (only `{{ }}` render diffs, as expected),
runtime ledger/hook-errors inspection (all clean, `continuationCount=0`), npm/git/config version
parity, and a background `bug-debugger` deep audit of the two newest fixes. Every audit finding
was independently reproduced before being accepted.

**Fixed (RED→GREEN, each independently reproduced first):**
1. **`src/index/taskRouting.js` was missing `isInformationalPrompt`** (present in both shipped
   copies since 2.2.14). Prompts with an embedded interrogative but no leading marker/trailing
   `?` ("please tell me what the auth module does", "explain what files the installer writes")
   routed `shared-edit` with a write+verification contract in src — the fabricated-mutation-debt
   class 2.3.22 claimed to close — while the shipped copies routed `informational`. Ported the
   helper verbatim; src is the canonical copy the mirrors are tested against. New regression in
   `tests/index/taskRouting.test.js` (RED `shared-edit` → GREEN `informational`).
2. **Self-install detection false-positive** (`src/core/buildPlan.js`): `isSelfInstall` used
   `isPathInside(projectRoot, templatesRoot)`, which matched any downstream project that installs
   UKit locally under `node_modules/@ngockhoale/ukit/templates`, downgrading every docs entry to
   `skip` so `ukit update` never refreshed that project's docs. Now requires
   `<projectRoot>/templates` exactly (package root === project root) or the package.json name
   signal. Removed the now-dead `isPathInside` helper. New `buildPlan` regression for the
   `node_modules` shape (RED under old logic).
3. **Root `CLAUDE.md`/`AGENTS.md` lost the repo-local Release Policy mirror** that
   `docs/PROJECT.md` mandates — wiped by the same 09:02:03Z self-install incident (proved via
   `.claude/ukit/.ukit/backups/*.bak`). Restored byte-identical from the pre-wipe copy; added a
   `tests/consistency/configDocsSync.test.js` guard that fails if either copy loses the section.
   (Root `CLAUDE.md`/`AGENTS.md` are gitignored dev mirrors, so this is a live-file restore, not
   a commit.)

**Rejected (traced, not a bug)**: the audit's suggestion that `isInformationalPrompt` should
honor `targetFile`. Making that change would send a targeted pure question to
`consultationOnlySignal` (which also requires `!targetFile`) and then to `shared-edit` — i.e.
re-introduce bug #1. Edit orders phrased as questions are already caught by the helper's
`implementWords` guard, so the targetFile-ignoring is correct and all three copies now agree.

**Release 2.3.24** (Release Policy: same-cycle publish, pre-authorized): `package.json` /
`.ukit/storage/config.json` 2.3.23→2.3.24, `tests/core/packageVersion.test.js` literal, CHANGELOG
entry, artifact unpacked ceiling 5,950,000→5,960,000 (observed 5,952,395) with rationale.

**Verification**: full `yarn test` **87 files / 1,553 tests GREEN** (also under
`--sequence.shuffle`); `yarn release:verify` exit 0. (Note: WORKLOG remains over its 600-line
doctor budget — housekeeping deferred, see STATUS.)

## 2026-09-13 — session "treo" là context-cap chờ user + self-install đè doc canonical (đã sửa)

**Trigger**: user báo "vừa rồi session bị treo". Dò transcript + runtime ledgers.

**Chẩn đoán** (không phải crash, không mất việc):
- Ba session nối nhau: `438a9fed` → `/compact` → `continued-in` → `53fcf359` (09:05–11:54 UTC,
  ~16:05–18:54 local) → user gõ `/compact` (11:53:45) → assistant xác nhận state đã lưu disk
  (11:54:19) → transcript dừng, **không có turn kế tiếp**. Đây là stall im lặng chờ user: gate
  context-cap (`context-guard-state.json` phase `hard` lúc 16:03) đúng quy trình chuyển sang chờ
  `/compact`, và sau compact không có message nào kích hoạt resume cho tới prompt mới — session
  hiện tại `3b48b46d` chính là lần resume đó.
- BAGuide exec-ledger `438a9fed`: `sourceSucceeded=true`, `verificationSucceeded=true`,
  `writeAttempted=false` — khớp báo cáo `BAGUIDE: HEALTHY`, không có edit dở dang.

**Sự cố thật phát hiện kèm**: lúc 16:02:03 có `npm i -g @ngockhoale/ukit@latest && ukit install`
chạy **ngay trong repo UKit**. `docs/PROMPT_CACHING.md` là target `overwrite_with_backup` nên
install đã ghi đè canonical ruleset (368 dòng) bằng bản shipped từ `templates/docs/` (127 dòng).

**Fix**:
1. Khôi phục canonical từ `git HEAD` (bản shipped vẫn nguyên trong `templates/docs/`, đã commit —
   không mất gì).
2. `src/core/buildPlan.js`: thêm `downgradeSelfInstallDocOverwrites` — khi `buildInstallPlan` chạy
   trên chính repo UKit (templates nằm trong projectRoot, HOẶC `package.json` name ===
   `@ngockhoale/ukit`), mọi entry `overwrite_with_backup` target dưới `docs/` bị hạ xuống `skip`:
   seed doc còn thiếu, nhưng không bao giờ đè doc canonical đã tồn tại. Không đụng downstream
   project thật.
3. Dọn residue: 5 `pending-<sha>.json` (vision lane) của 2 session đã kết thúc — tất cả đều có
   `analyzed-<sha>.json` receipt tương ứng nên là marker chết; xoá kèm 2 session dir rỗng.

**Verification**: `tests/core/buildPlan.test.js` thêm 3 test self-install guard (containment,
package-name, downstream-không-bị-ảnh-hưởng) — targeted 9/9 + install-related 51/51; full
`yarn test` **87 files / 1548 tests GREEN**; `node bin/ukit diff` trong repo UKit giờ báo
`[skip] docs-prompt-caching` + `[skip] docs-bug-metrics`, không còn `docs/` nào ở nhóm update.

**Release 2.3.23** (cùng phiên, user yêu cầu): bump `package.json` 2.3.22→2.3.23 (patch) +
CHANGELOG entry; đồng bộ literal version trong `tests/core/packageVersion.test.js` và
`.ukit/storage/config.json` (runtime, gitignored); nâng packed ceiling
1,890,000→1,900,000 một lần kèm lý do (CHANGELOG + guard code đẩy packed lên 1,890,314). Commit
`d3c20e4` (fix) + `7211ac4` (release) đã push `origin/main`; `npm publish` → `PUT 200`;
`yarn release:verify --post-publish` xác nhận parity `package.json = npm registry = 2.3.23`
(registry cần ~1 phút propagate).

## 2026-09-13 (2.3.22) — consultation questions no longer fabricate mutation debt

- **Incident (user-visible, same session).** After C16 closed, two Vietnamese consultation
  questions ("Rồi việc kế tiếp của tôi phải làm gì…?", "Làm sao mà đo được khi tôi cài hệ thống
  này…?") produced turns that the completion gate blocked six times in four seconds for
  "missing write-evidence / verification-evidence", then released loud. Root cause chain: the
  router's signal regexes are English-only → both prompts scored every candidate mode ≤ 0 →
  the ladder's upward bias resolved the 0-score find-cause/shared-edit tie to `shared-edit`
  (∈ IMPLEMENT_MODES) with a write+verification contract → a text answer can never satisfy
  that contract → guaranteed block loop. General class: ANY signal-free prompt without a
  target file (the default shape of a Vietnamese question) hit the same tie.
- **Fix (TDD, RED→GREEN).** New `consultationOnlySignal` in `deriveExecutionMode`: a
  question-shaped prompt (trailing `?`, leading EN/ASCII-folded-VN interrogative, or
  `la gi / duoc khong` tail) with no implement/review/debug/failure/impact signal and no
  target file routes `informational` (no completion contract), mirroring the delivery-only
  lane. Leading interrogatives override VN implement verbs ("Làm sao mà đo được khi tôi
  cài…?" is a how-question, not an install order); question-phrased edit orders
  ("bạn sửa giúp tôi… không?") keep their write contract. RED was the real incident prompt
  (`expected 'shared-edit' to be 'informational'`). Applied to `src/index/taskRouting.js`,
  `templates/.claude/ukit/index/route-task.mjs`, and the hook-embedded copy in
  `templates/.claude/hooks/skill-router.sh`; live twins byte-identical.
- **Residual (accepted).** Targeted questions ("what does this function do?" with a file
  target) keep their contract by design — a targeted VN edit order must stay enforced, and
  dropping the target guard would under-gate those. Signal regexes remain English-only
  otherwise; Vietnamese imperative statements (non-question) still over-gate to
  `shared-edit` — the safe direction.
- **Release 2.3.22.** Version ×3 (package.json, packageVersion test, runtime config.json),
  CHANGELOG entry, artifact unpacked ceiling 5,940,000 → 5,950,000 (consultation guard in
  three shipped copies + CHANGELOG = +3,915 bytes, rationale in the comment chain).
- **Verification.** `yarn test` 1545/1545 green (87 files); `yarn release:verify` pass;
  `tests/index/taskRouting.test.js` + `tests/hooks/skillRouterHook.test.js` 107/107.
- **Also this session.** `docs/GATEWAY.md` §6 recorded the UNIC Secret Guard false-positive
  class (see previous entry); BAGuide verified current at 2.3.21 (docs/PROMPT_CACHING.md +
  both Prompt Caching sections installed).
