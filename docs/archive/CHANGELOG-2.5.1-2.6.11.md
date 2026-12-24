# Changelog archive — 2.5.0 through 2.6.11

Moved verbatim from the root `CHANGELOG.md` in 3.4.83 (repository only; not shipped in the npm package).

## 2.6.11 - 2026-09-20

Self-improvement roadmap phases 2–4 — cycle C32 (TASK-227..232).

- Feedback capture: `src/diagnostics/feedbackEvents.js` + shared
  `ledgerFiles.js` ledger helper record labeled wrong-route /
  manual-correction events; new `ukit feedback` CLI.
- Telemetry emitters: `skillIds` in route-audit entries
  (`route-task.mjs`); retriever lane stats appended to
  `.ukit/storage/cache/retriever-lanes.jsonl` (`retriever.js`).
- Metrics surfaces: `skillAccuracy.js` + `laneStats.js` collectors;
  `ukit metrics` gains `feedback`, `skills`, `retriever-lanes`, and
  `learning` sections (lazy-import, degrade to `n/a`).
- Memory promotion lanes: `ukit memory learn` mines failure-patterns into
  pending `ukit memory propose` candidates (`src/learning/patternProposals.js`);
  `ukit memory promote` writes approved project_rule/procedure records to
  MEMORY.md `## ukit-learned`; `ukit memory episode` writes a session-episode
  record (`--session`/`UKIT_SESSION_ID`/latest-ledger resolution) plus
  SessionEnd hook `session-episode.sh`.
- Tuning loop: `learning.*` config namespace (validated in runtimeConfig,
  template parity) + `src/learning/tuning.js` advisory lane-weight/threshold
  suggestions.
- Verification: per-task suites green on rerun; `.claude`↔`templates/.claude`
  parity diff-clean. 6/6 tasks approved, 0 fix rounds.

## 2.6.10 - 2026-09-20

Self-improvement roadmap phase 1 — cycle C31 (HK-401, SI-101..103).

- Hook contract fix: centralized `ukit_emit_permission_decision` in
  hook-input.sh (keyed on `UKIT_HOOK_CHAIN_RUNNER`); bypassPermissions probe
  replaced with locked fallback deny + exit 0 — dead `ask` path closed.
- Router v2-memory lane: `listMemoryItems` reads memory records.json;
  `record` branch added to buildMemorySegments.
- Outcome join: `routeOutcomes.js` joins route-audit × exec-ledger on
  requestKey; new `ukit metrics` command surfaces route accuracy.
- Failure mining: `failurePatterns.js` mines exec-ledger into
  failure-patterns.json (advisory, never-throws).
- Self-improvement surface audit + roadmap spec:
  `docs/research/2026-09-20_self-improvement-surface-audit.md`.

## 2.6.9 - 2026-09-19

Code Intelligence scale release — cycle C30 (CI-301..305, TASK-218..222).

- Vector lane: dep-free `vectorProvider.js` (FNV-1a feature-hashed embeddings,
  L2-normalized, cosine-ranked; injectable loader seam for real embeddings,
  degrade to hashed/null); wired as RRF lane w=0.6 between bm25 and semantic.
- Analogy lane: `analogy.js` fingerprints memory `procedure` records + index
  symbols/files; `analogy` compile mode ranks by Jaccard, hits land in
  packet.memory + L2 evidence.
- Co-change mining: `cochange.js` mines `git log --name-only` (spawnSync,
  bounded, core.quotePath=false) into `cochange.json`; impact sets gain a
  provenance-preserving co-change lane (kind:'cochange', confidence=count/10).
- L3 summaries: `summaries.js` extractive docblock/symbol summaries for
  deep_flow+analogy packets; `packetToText` renders `summary:` lines.
- Graph store: `graph.js` `codegraph.json` JsonGraphStore (imports+calls+
  cochange → nodes/edges, content-gated atomic write), contract-only
  scip/pdg/lsp stubs via `createGraphProvider`.
- Derived artifacts wired into `ukit index build|refresh`, stale-refresh,
  install, and index scripts via `buildDerivedIndexArtifacts` (config-gated,
  never fatal, outside the core build's atomic-rename contract).
- Config: `codeIntel.{embedding,analogy,cochange,summaries,graph}` +
  `retriever.weights.vector` validated in runtimeConfig with template parity;
  `enabled:false` honored for analogy/graph lanes.
- Verification: full suite 2720/2720 green; unpacked ceiling 6.9MB.

## 2.6.8 - 2026-09-19

Code Intelligence Plane + memory v2 release — cycles C26–C29
(TASK-001..011, CI-201..206, DOC-201..206, DOC-301..305).

- Memory v2: 4-type record model (`project_rule|derived_fact|episode|procedure`),
  atomic `records.json` store, backup-first idempotent migration from v1,
  `ukit memory v2` ops; legacy `.ukit/storage/memory/` layout and all
  `ukit memory *` subcommands stay compatible.
- Code Intelligence Plane: `compileContext` → Context Packet v1 with
  peek→expand→read levels and token budgets; Task Router v1; freshness
  identity (`HEAD + overlay + config`) with incremental dirty-gated reuse
  and per-branch snapshots; hybrid retriever (exact + symbol + BM25 + RRF
  rerank); `impact.js` multi-hop impact sets; post-edit `invalidation.js`
  dirty-set and `diagnostics.js` feeding packet `next_actions`;
  `TypeScriptSemanticProvider` (optional `typescript` import — no new deps,
  degrade-safe).
- CLI: `ukit code peek|search|context|impact` (`--depth`, `--diagnostics`),
  `ukit index status|doctor`, `ukit doctor --docs` (doc-contract checks).
- Docs governance: `docContracts.js` validator (links/stale-version/
  render-vars/commands/budgets/registry/templates/dead-docs/archive-suggestions),
  `context_layers` + `docs=` route segment, host capability matrix, BUG docs
  consolidated into `docs/BUG_INDEX.md`, PROMPT_CACHING canonical/vendor split,
  `templates/instructions/core.md` 210→157 lines.
- Benchmarks: `scripts/bench/runGold.mjs` scorecard + `--json` export.

## 2.6.7 - 2026-09-19

Canonical-instructions release — second roadmap slice (cycle C25,
DOC-101..107). Root instruction files are now generated from a single
canonical source; shipped contracts shrink ~25%; no runtime behavior
changes to install/update/uninstall flows.

- **DOC-102 — deterministic core/overlay renderer**: new
  `templates/instructions/` sources (`core.md` + host overlays +
  `layout.yaml`) rendered by `src/render/instructionRenderer.js` into
  `templates/CLAUDE.md`, `templates/AGENTS.md`, `templates/.omp/RULES.md`
  (plus repo roots). `yarn docs:render` regenerates; `yarn docs:render:check`
  fails CI on drift. Byte-stable, duplicate-heading and unreferenced-section
  errors enforced.
- **DOC-101 — rule IDs + markers**: `manifests/instructionRules.yaml`
  declares 48 rule IDs (kind/anchor/marker_in); `<!-- RULE: ID -->` markers
  embedded in the 4 marker-bearing artifacts; `instructionRules.test.js`
  validates schema, marker coverage, and anchor presence.
- **DOC-103 — parity → semantic tests**: `contextDocsParity.test.js`
  rewritten to generated-artifact checks (drift, rule coverage, overlay
  heading allowlists, Release Policy boundary) + mutation tests that fail
  on dropped/duplicate critical rules; shared helpers in
  `tests/consistency/helpers/semanticParity.js`.
- **DOC-104 — root contract shrink ≥25%**: `templates/CLAUDE.md` 288→214
  lines, `templates/AGENTS.md` 305→229 (all critical rule markers + anchors
  preserved). Internal-orchestration detail moved to new shipped doc
  `templates/docs/UKIT_INTERNALS.md` (manifest item `docs-ukit-internals`);
  baselines recorded in `docs/_baseline/root-instruction-lines.txt`.
- **DOC-105 — WORKLOG rotation + MEMORY cleanup**: live worklog ≤500 lines,
  rotated entries preserved in `docs/WORKLOG_ARCHIVE.md` (regression-tested);
  MEMORY.md trimmed to durable protocol/decisions/constraints (≤200).
- **DOC-106 — PROJECT_IMPORTANT_SPEC archived**: shrunk to a decision
  record; full body at `docs/archive/specs/PROJECT_IMPORTANT_SPEC.md`;
  `docArchiveLinks.test.js` guards link integrity.
- **DOC-107 — user-first README**: rewritten around `ukit install` +
  natural-language flow (115 lines); maintainer detail moved to linked docs.

## 2.6.6 - 2026-09-19

Documentation-hardening release — first slice of the
DOCUMENTATION_IMPROVEMENT_ROADMAP (cycle C24, DOC-001..006). No runtime
behavior changes: new manifest, new test lanes, doc cleanup, and a shipped
registry the remaining roadmap items build on.

- **DOC-001 — documentation ownership/source registry**: new
  `manifests/documentation.yaml` classifies every active/template/adapter
  documentation surface (owner, source_of_truth, merge_strategy, budget);
  `tests/consistency/docRegistry.test.js` enforces schema, coverage,
  manifest-skip consistency, and `error`-level budgets.
- **DOC-002 — cross-agent benchmark corpus**: spec + fixtures at
  `tests/fixtures/doc-benchmark/` (corpus index, 4 host files, 9+ task files);
  `tests/benchmarks/docBenchmarkCorpus.test.js` validates structure and
  registry cross-references. Host execution deferred — every host recorded
  `untested` (roadmap-permitted).
- **DOC-003 — artifact reference-integrity checks**:
  `tests/integration/artifactReferenceIntegrity.test.js` fails when a shipped
  instruction/skill doc references an internal command/file that does not
  resolve into the `npm pack` artifact (or the declared runtime-generated
  allowlist); wired into `yarn test:artifact`.
- **DOC-004 — owner-file preservation lifecycle tests**:
  `tests/integration/ownerPreservation.test.js` proves install/update/uninstall
  preserve exact bytes and symlink posture of every registry
  `merge_strategy: skip` file, including BOM/CRLF and absent-seed cases.
- **DOC-005 — STATUS.md live snapshot**: `docs/STATUS.md` shrunk to a ≤150-line
  live snapshot; historical body preserved verbatim at
  `docs/archive/status/STATUS-2026-09-19.md` with two-way links; registry
  budget for STATUS.md flipped to `error`.
- **DOC-006 — adapter stale-version cleanup**: zero stale `vX.Y.Z` literals on
  adapter doc surfaces (`templates/.codex/README.md`, `.codex/README.md`,
  `templates/ukit/README.md`, `.ukit/README.md`); Codex-specific mechanics
  retained; `tests/consistency/staleVersionProse.test.js` enforces.

## 2.6.5 - 2026-09-19

Stability release — third full audit pass on the 2.6.4 base (cycle C23). 15
confirmed hang / freeze / silent-idle / silent-hook defects fixed with root
causes (full register: `docs/AI_HANDOFF/BUGS-2.6.5.md`). Headline: the
cycle-lockout mechanism observed live — stall-breaker streak erased on every
Stop (BUG-C23-08) — is fixed, plus every blocking/degrading hook exit now
announces on stdout per the §8 contract.

- **Handoff stall-breaker streak erased every Stop (BUG-C23-08)**: the
  stop-coordinator dedupe write dropped the `handoff` streak slot, so a wedged
  RUN.md blocked forever; the merge now preserves the slot.
- **Silent non-zero hook failures (BUG-C23-01, -03, -07)**: stderr-only crash
  reasons in `output-compression`/`reinject-context`/`post-edit-verify`/
  `stale-spec-check` + safe-patch exit-2 blocks + skill-router/vision-router/
  task-watchdog crash paths now emit a stdout `systemMessage` before exit —
  stderr reaches the model, not reliably the user.
- **Lost/silent deadline emissions (BUG-C23-02, -04)**: compact-threshold's
  same-tick `stdout.write` + `process.exit(0)` discarded the announce on pipes
  (now `writeSync(1)`); deadline-expiry `exit 0` in four called `.mjs` modules
  and `handoff-resume.sh` now announces the abandoned work.
- **Fail-open/crash-posture defects (BUG-C23-05, -06)**: context-hardcap-gate's
  internal-error catch now announces its fail-open degrade on stdout;
  completion-gate's stop-coordinator spawn is deadline-bounded with forced
  kill routed to the crash-streak path.
- **Silent data loss + hot-path waste (BUG-C23-09, -10, -13, -15)**:
  compact-threshold double capacity read collapsed to one; sweep failures
  announce (bounded) instead of `.catch(() => {})` swallow; unguarded `main()`
  no longer runs on `import()`; route-audit merges stage to an append-only
  sidecar with a locked + exit fold instead of silently dropping entries.
- **Unbounded growth + unbounded stalls (BUG-C23-11, -12, -14)**: memory
  project archives capped; `permission-audit.log` rotates inside the prune
  pass; `bin/ukit` runCli got an overall deadline watchdog.

Regression gate: 138 files / 2360 tests green, liveness 120/120, §8 sweep
clean, template↔installed parity byte-identical, async-caller census clean,
all 25 C22 verdicts re-confirmed.

## 2.6.4 - 2026-09-19

Stability release — second full audit pass on the 2.6.3 base (cycle C22). 25
confirmed hang / freeze / silent-idle / silent-hook defects fixed with root causes
(full register: `docs/AI_HANDOFF/BUGS-2.6.4.md`), including the two carried C21
residual lineages: **R1** (sync fs inside the hardcap-gate deadline → BUG-C22-01)
and **R2** (sync fs inside handoff-resume deadline → BUG-C22-02).

- **Stalled-mount freeze in the compact/hardcap chain (R1, BUG-C22-01)**: the entire
  compact-threshold fs path (`readNegotiatedCapacity`, `buildCompactThresholds`,
  `resolveCompactPhase`, `buildCompactPressureState`, pressure registration, compact
  plan) converted to async `fsp`; every caller in hooks, `src/core/compact`, and
  `src/core/status.js` now awaits; `isDirectRun` in `execution-ledger.mjs` /
  `stop-coordinator.mjs` guards `realpathSync` behind a basename check so module
  import no longer does sync fs on the deadline path.
- **handoff-resume sync fs inside its deadline (R2, BUG-C22-02)** plus the same
  sync-fs-under-deadline class in `reset-compact-pressure` (BUG-C22-03),
  `auto-prune-bash` (BUG-C22-04) and `auto-allow-bash` (BUG-C22-06) — sync calls
  inside armed unref'd hook deadlines parked the event loop so the deadline itself
  could never fire.
- **Stop-gate crash → block-forever (BUG-C22-05)**: a `completion-gate` coordinator
  crash used to produce an unconditional `decision:block` on every subsequent stop.
  New crash-streak breaker (`.ukit/storage/cache/completion-gate-crash.streak`,
  byte-append counter, cap `handoff.fullstack.stopGateMaxCrashStreaks` default 3)
  fails closed up to the cap then releases *loud*; omp bridge got the identical
  try/catch + streak parity.
- **Silent `exit 0` / `exit(0)` clusters now announce (§8 contract)**: missing-script
  silent exits in 4 hooks (BUG-C22-07), deadline-expiry silent exits on 3 gated
  hooks plus the hardcap-gate sites (BUG-C22-08), and `verification-guard`
  stderr-only catch-all (BUG-C22-09) all emit the fail-open §8 JSON + stderr
  announcement instead of going quiet.
- **Unbounded spawned children get self-deadlines**: `compact-threshold.mjs`
  `runCli` (BUG-C22-15, `UKIT_COMPACT_CLI_DEADLINE_MS` default 4s — bounds the
  skill-router spawn too), `verify-release.mjs` spawn watchdog + tree-kill
  (BUG-C22-20), `parallel-agents.mjs` per-level `UKIT_BENCH_LEVEL_TIMEOUT_MS`
  30 min deadline with detached process-group SIGKILL (BUG-C22-21).
- **`withFileLock` busy-spin on persistent stat errors (BUG-C22-16 runtime twin /
  BUG-C22-17 core twin)**: a stat error inside the retry loop skipped both the
  `maxWaitMs` check and the backoff sleep → tight spin for the process lifetime.
  The budget check now lives inside the catch path in both copies.
- **Sweep caps that could never fire (BUG-C22-10/11/12/13)**: tee sweep,
  hook-telemetry sweep, exec-ledger sweep and omp hook-errors sweep computed the
  overflow from the scanned *sample* instead of the eligible count, so configured
  max-file caps (e.g. `TEE_MAX_FILES=500`) were unreachable.
- **Vision receipts eaten / orphaned (BUG-C22-14/18)**: the vision marker-dir sweep
  deleted `analyzed-*` receipts early → vision gate re-fired on every image; legacy
  top-level `vision/analyzed-*.json` orphans had no pruner at all. Both prunes are
  now TTL-coordinated with `isAlreadyAnalyzed`.
- **Unbounded `.bak` backup writer (BUG-C22-19)**: `.claude/ukit/.ukit/backups/`
  had no pruner; `pruneOldBackups` is now bounded.
- **Registered timeout < internal worst case (BUG-C22-22/23/24/25)**:
  `auto-allow-bash` 12→15s (internal worst 13s), `skill-router` 8→20s (worst
  ~18s), `stale-spec-guard` 8→11s, and omp chain child budget 4000→12000ms with
  ceiling 16000→52000ms — a hook can no longer be killed mid-work by a budget
  smaller than its own declared worst case.

Full fixed-bug enumeration (register `docs/AI_HANDOFF/BUGS-2.6.4.md`, all rows
`verified`):

- BUG-C22-01 (R1) — sync fs inside hardcap-gate deadline (compact-threshold + execution-ledger)
- BUG-C22-02 (R2) — sync fs inside handoff-resume deadline
- BUG-C22-03 — reset-compact-pressure: swallow-all + sync fs inside deadline
- BUG-C22-04 — auto-prune-bash: invisible prune failure + sync fs inside deadline
- BUG-C22-05 — completion-gate: persistent coordinator crash → block-forever (crash-streak breaker)
- BUG-C22-06 — auto-allow-bash: sync fs inside deadline
- BUG-C22-07 — missing-script silent `exit 0` cluster (4 hooks)
- BUG-C22-08 — deadline-expiry silent `exit(0)` on gated hooks (+ hardcap sites)
- BUG-C22-09 — verification-guard catch-all degrade on stderr only
- BUG-C22-10 — tee sweep count cap unreachable (`TEE_MAX_FILES=500` never enforced)
- BUG-C22-11 — hook-telemetry sweep count cap unreachable
- BUG-C22-12 — exec-ledger sweep count cap unreachable
- BUG-C22-13 — omp hook-errors sweep count cap unreachable
- BUG-C22-14 — vision marker-dir sweep deletes `analyzed-*` receipts → vision gate re-fires
- BUG-C22-15 — skill-router spawns `node compact-threshold.mjs prompt` unbounded (CLI self-deadline)
- BUG-C22-16 — `withFileLock` busy-spin, runtime twin (token-utils.mjs)
- BUG-C22-17 — `withFileLock` busy-spin, core twin (fileOps.js)
- BUG-C22-18 — legacy top-level `vision/analyzed-*.json` orphans never pruned
- BUG-C22-19 — `.claude/ukit/.ukit/backups/` `.bak` writer had no pruner
- BUG-C22-20 — `verify-release.mjs` spawns with no timeout (watchdog + tree-kill)
- BUG-C22-21 — `parallel-agents.mjs` N children, no timeout, partial-settle hang
- BUG-C22-22 — auto-allow-bash registered timeout < internal worst case (12→15s)
- BUG-C22-23 — skill-router registered timeout < internal worst case (8→20s)
- BUG-C22-24 — stale-spec-guard registered timeout zero margin (8→11s)
- BUG-C22-25 — omp chain child budget < every staged hook's worst case (4000→12000ms, ceiling 16000→52000ms)

## 2.6.3 - 2026-09-18

- **Informational side-questions no longer self-block at the Stop gate.** A no-route
  question ("còn task nào dang dở không", "is anything left?") carries the previous
  prompt's `routeSummary` + completion contract forward by design — but the prompt
  re-key also empties the effective ledger, so the gate unconditionally demanded
  write+verification evidence that a text answer can never produce. `evaluateCompletion`
  now releases silently when the turn is informational (routed `executionMode` or the
  no-route branch's `routingContext.executionMode` marker). The carried contract stays
  on disk, so real work after the question is still gated. One fix covers Claude Code
  and omp (shared `execution-ledger.mjs`). 3 regression tests.

## 2.6.2 - 2026-09-18

Stability release — 17 confirmed hang / silent-idle / silent-hook defects fixed with
root causes (full register: `docs/AI_HANDOFF/BUGS-2.6.2.md`), focused on the "system
goes quiet and does nothing" failure class.

- **No more silent degraded input (§8 contract, BUG-C21-01/02/03)**: every hook that
  stages stdin now *announces* when staging fails, stalls, or refuses — fail-closed
  hooks (`block-dangerous`, `protect-files`, `context-hardcap-gate`,
  `sensitive-data-guard`) emit an `ask`/`systemMessage` JSON + stderr `BLOCKED` +
  `exit 2`; advisory hooks emit a `systemMessage` + `exit 0`. The old bounded-cut
  silently truncated and proceeded. `sensitive-data-guard` now also fails closed
  (exit 2) on any non-refusal staging failure and mirrors its deadline block to
  stderr so the reason survives `process.exit` truncation.
- **Sync-fs defeats inside self-deadlines removed (BUG-C21-04)**: the
  deadline-guarded node blocks in `context-window-guard.sh` and
  `context-hardcap-gate.sh` no longer call synchronous `fs.*Sync` inside the kill
  window — a stalled `.ukit` mount can no longer freeze the gate so the unref'd
  deadline can never fire. (Residual call-frame past the grant boundary recorded
  as BUG-C21-R1/R2 for the next cycle.)
- **Host timeouts now cover internal budgets (BUG-C21-05)**: every hook registered
  in `settings.json` gets `timeout ≥ stage bound + node deadline + margin`; the
  regression test iterates *all* registered hooks instead of a hand-picked list,
  and four under-budgeted hooks (`auto-allow-bash`, `vision-router`,
  `auto-prune-bash`, `reset-compact-pressure`) were raised to 12s.
- **Missing `await` in skill-router (review major)**: an un-awaited async context
  snapshot could leave the router writing a stale/partial decision silently.
- **CLI hangs eliminated (BUG-C21-12/13)**: `ukit update`/`install` `spawnSync`
  calls now carry timeouts with `killSignal: 'SIGKILL'` (SIGTERM alone keeps
  waiting on signal-resistant children); a wedged `npm root -g` now reports
  `global-root-query-timeout` instead of hanging forever. `promptYesNo` resolves
  on stdin EOF / `ERR_USE_AFTER_CLOSE` instead of hanging or crashing.
- **Unbounded growth bounded (BUG-C21-07/09/10/11)**: `tee/` cache, hook-errors
  jsonl, hook-latency and exec-ledger session files now have count caps; the
  ledger protects receipt files (`.journal`, `.quarantine`, gate crash counter)
  from count-cap eviction, and the overflow basis uses `entries.length`
  (post-filter) everywhere.
- **Handoff machinery (BUG-C21-15)**: all four `RUN.md` `Phase:` consumers treat
  `done`/`blocked` as terminal — dead runs no longer nag forever.
- **Wiring/parity (BUG-C21-06/08/14/16/17)**: stale-spec-guard deadline exits
  distinguish "stall" from "match"; `provision-worktree` spawnSync calls carry
  timeouts; `task-budget-validator.mjs` is manifest-covered so the documented
  command works on fresh installs; `verification-guard.sh` is actually registered
  on PreToolUse Bash; shipped `config.json` regained `codex-context-budget` and a
  parity test now guards every array field under `subagents`.


## 2.6.0 - 2026-09-18

handoff-fullstack v2 — autonomous create→implement→review loop that runs to 100%
completion of all unfinished work, with a mandatory detailed SPEC gate.

- **Never-stall Stop gate**: `stop-coordinator.mjs` gained a `handoff-cursor` lane that
  reads `docs/AI_HANDOFF/RUN.md` and blocks stop while `Phase:` is not `done`/`blocked`,
  carrying the cursor's `Next:` step. Liveness breaker releases after
  `handoff.fullstack.stopGateMaxStalledBlocks` (default 12) un-advancing blocks; the lane
  is advisory-on-failure and `stopGateEnabled` disables it. This fixes the observed
  stall where runs went idle after a recap.
- **Mandatory SPEC.md**: `handoff-create` now writes `docs/AI_HANDOFF/SPEC.md` — a
  15-section template (FRs with Given/When/Then, fullstack scope, data model, API
  contract, test matrix, acceptance criteria, migration, chosen defaults) — before task
  files. Tasks carry `Spec references`; `handoff-model-guard.sh` hard-blocks fresh task
  creation without a filled SPEC (`handoff.fullstack.specRequired=false` bypasses).
- **Autonomous loop contract**: only `HANDOFF FULLSTACK COMPLETE` / `HANDOFF FULLSTACK
  BLOCKED` may end a run; `CHECKPOINT — WORK CONTINUING` replaces bare recaps. Phase 0
  sweeps INDEX, task files, HISTORY/archive, `docs/TASKS.md` Ready-for-AI, and
  uncommitted WIP. Stuck tasks recover via `cancelled_superseded` + `TASK-xxx-R<n>`
  replacement tasks. `idleWatchdogMin` (default 5) scheduled wakeups keep the loop
  alive off-Claude-Code; `quietScansRequired` (default 2) guards completion; Phase F
  runs docs sync → `archive/cycle-NN/` → `Phase: done` → marker report.
- **Agent + command wiring**: `handoff-planner` gained legacy-sweep and SPEC-authoring
  phases; `code-reviewer` reviews SPEC+PLAN against a 7-point spec quality gate;
  `feature-implementer` treats `Spec references` as outranking task-file wording;
  `handoff-implement`/`handoff-review` codify spec-is-the-contract and `-R<n>`
  recovery. `handoff-clear` archives SPEC and must close RUN.md; `handoff-status`
  reports run phase + spec presence.
- **Config**: `handoff.fullstack.*` keys (`stopGateEnabled`, `stopGateMaxStalledBlocks`,
  `quietScansRequired`, `idleWatchdogMin`, `autoArchive`, `specRequired`) with `_help`
  notes, in both config trees.

## 2.5.1 - 2026-09-18

Post-release fixes from C20 reviewer advisories.

- **`projectImportant` symlink fallback**: the odd-open-error fallback imported
  `stat` as `lstat`, which follows symlinks — a broken symlink degraded to `missing`
  and a symlink-to-file to `unreadable` instead of the correct `unsafe-type`
  (spec §6.1). Now uses real `lstat`; fixed in `src/core/projectImportant.js` and both
  installed-runtime mirrors (parity-locked).
- **`inspectProjectImportant` guard**: a non-string `projectRoot` threw `TypeError`
  before the try block instead of degrading to `unreadable`, violating the
  "no documented entry point throws" contract. Guard added (src + mirrors).
- **Uninstall backup exhaustion surfaced**: when all 101 backup-name candidates are
  occupied, `PROJECT_IMPORTANT.md` was silently preserved without a backup. Now emits
  a `backupWarnings` line telling the user to free a slot and rerun.
- **Test tightening**: the packed-install smoke now asserts `project-important.sh`
  occupies SessionStart index 0 (spec: must run first); corrected a stale "~5%
  headroom" comment on the unpacked-size ceiling.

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
