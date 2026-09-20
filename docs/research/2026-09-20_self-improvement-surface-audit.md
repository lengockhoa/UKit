# Self-Improvement Surface Audit — 2026-09-20

Inventory of everything in UKit related to "project learning / self-improvement": what signals exist, where they are written, who reads them, and what is missing for a closed self-improvement loop.

## 1. Routing helpers — telemetry & learning signals

### `.claude/ukit/index/route-task.mjs` (4182 lines — the core router)
- Emits **route-audit rows** to `.ukit/storage/cache/route-audit.json` (`entries[]`): `{ts, source, requestKey, adapter, promptFingerprint, targetFile, taskType, executionMode, competingMode, competingScoreGap, candidateModes[], nextActionType, nextMilestone, repeatCount, rescueMode, wideningBlocked}`. This is a decision log, not an outcome log — it records *what was decided*, never *whether it was right*.
- Writes **`.claude/ukit/skill-router-state.json`**: full routed state including `routingContext`, `routeSummary` (executionScores across 12 signals), `approachSelector` (candidateModes, competingScoreGap), `executionContract`, `completionState` (missingEvidence), `continuationState` (repeatCount, stuckRisk, rescueMode, wideningBlocked). Rich per-turn state; consumed by reinject-context and stop gates.
- Has a **memory snapshot lane** (`listMemoryItems`, `buildPreviousContextSnippet`, ~line 3963): compacts `.ukit/storage/memory/{user.json,projects/*,sessions/*}` into one-line `previous-context` snippets. v1 format only — it reads `projects/`/`sessions/` dirs which are **currently empty**; v2 `records.json` is not read here.
- `route-cache.json`, `resolve-context-cache.json`, `verify-context-cache.json`, `triage-cache.json`, `query-index-cache.json` in `.claude/ukit/` — request-keyed memoization only; no hit-rate or accuracy stats kept.

### Other index helpers
- `resolve-context.mjs` (314): bundles context; degrades with `omitted` reasons — those reasons are logged in output but not aggregated anywhere.
- `verify-context.mjs` (697): picks related tests; no record of whether the chosen tests actually caught regressions.
- `triage.mjs` (133): maps error signatures to suspect files; triage-cache exists; no feedback on whether the top suspect was the real fix location.
- `route-catalog.mjs` (280), `impact-context.mjs`, `post-edit-verify.mjs`, `safe-patch.mjs`, `stale-spec-check.mjs`, `task-budget-validator.mjs` — all emit verdicts/warnings; none persist outcomes.

## 2. Runtime state under `.ukit/storage/`

- `memory/` — `user.json` (preferences/rules), `projects/` (**empty**), `sessions/` (**empty**), `v2/records.json` (**empty: `{schemaVersion:2, records:[]}`**), `v1-backup-*`. The v2 store exists and is fully wired but holds zero records in this repo.
- `cache/output-history.json` — `entries[]` of `{timestamp, command, profile, summary}` — compressed tool-output history; recall substrate, not learning.
- `cache/route-audit.json` — router decision log (above).
- `cache/exec-ledger/*.json` (39 files) — per-request execution ledgers: `{requestKey, promptKey, routeFingerprint, sourceFiles[], writeAttempted/Succeeded, verificationAttempted/Succeeded/Failed, receipts[] {ts,kind,success,toolName,file|command}}`. **This is the richest behavioral dataset** — per-tool receipts keyed to route decisions.
- `cache/hook-latency/*.jsonl` — per-hook timing rows `{hookEvent, hook, elapsedMs, outcome, failureKind, budgetMs}` via `hook-telemetry.mjs` (versioned, redacted, metadata-only).
- `cache/stop-coordinator/`, `task-watchdog/`, `compact-history.json`, `compact-pressure.json`, `context-capacity.json`, `context-guard-state.json`, `prompt-cache.json`, `tee/`, `vision/` — operational state; stop/task-watchdog state tracks continuation counts and stalls.
- `config.json` — toggles: `autonomy.level`, `tokenPipeline.*`, `router.{advisorEnabled,maxAdvisorCalls}`, `orchestration.contracts` (per-mode read/verify/delegation policy + `modelTiers` + escalation), `compact.*`, `safePatch.*`, `handoff.*`, `security.sensitiveDataGate`, plus a large embedded `descriptions` map. No learning/feedback toggles exist.

## 3. `.claude/skills/project-learning/` (SKILL.md, 33 lines)

- Single skill, agent-judgment driven: after non-trivial work, if a pattern repeats 2+ times or the human corrected output, propose via `ukit memory propose "<text>"`.
- Human approval loop only: `ukit memory list --pending` → `approve|reject`. Pending candidates have zero effect until approved; project-local scope only (user scope deferred).
- Nothing auto-detects patterns; the skill depends on the model remembering to invoke it. No trigger-rate or acceptance-rate metrics.

## 4. Execution ledger, stop coordinator, hooks — behavioral data

- `runtime/execution-ledger.mjs` (1747): one ledger per requestKey. Tracks source reads, write attempts, verification attempts/failures, receipts (bounded: 24 receipts, 16 source files, 6 continuations), verification-loop streaks (VERIFICATION_LOOP_STREAK=2, VIBECODE limits), gate crashes, resume intents (30-min TTL). Written via fail-closed async lock + journal. Consumed by `--evaluate-stop` (the completion gate) — i.e. learning signals exist to *enforce* behavior, not to *improve* it.
- `runtime/stop-coordinator.mjs` (706): single Stop decision owner; arbitrates completion-gate vs handoff-cursor vs watchdog blocks; `stopGateMaxStalledBlocks` liveness escape. Decisions produce state, not aggregated stats.
- `runtime/task-watchdog.mjs`, `hook-telemetry.mjs`, `hook-payload-store.mjs`, `output-compression.mjs`, `compact-threshold.mjs`, `reinject-context.mjs` — all collect operational rows; only `src/diagnostics/classifyHang.js` consumes hook-latency rows (evidence-only hang classifier).
- Hooks (`.claude/hooks/`): record-execution.sh → ledger; completion-gate/task-watchdog → stop decisions; skill-router.sh → route-task; compress-output.sh → output-history; context-window-guard, sensitive-data-guard, etc.

## 5. CI-3xx lanes (all `done` per INDEX.md, src/core/codeintel/)

- `vectorProvider.js` — dep-free FNV-1a feature-hashing embeddings + cosine rank; injectable loader seam for real embeddings.
- `retriever.js` — hybrid RRF fusion over lanes `{exact, symbol, bm25, vector, semantic}` with per-lane weights in `codeIntel.retriever.weights`.
- `analogy.js` — ranks memory `procedure` records + file/symbol fingerprints by Jaccard; the **only consumer of memory records inside codeintel**.
- `cochange.js` — mines `git log --name-only` into `.cache/index/cochange.json`; feeds `impactSet` edges (kind:cochange).
- `summaries.js` — deterministic extractive L3 summaries (docblock first-sentence + decl regexes).
- `graph.js` — `.cache/index/codegraph.json` from imports/calls/cochange; GraphProvider seam for SCIP/PDG/LSP.
- `semanticProvider.js` — TS language-service provider with injectable loader, degrades silently.
- `providers.js`, `compiler.js`, `freshness.js`, `invalidation.js`, `manifest.js`, `packet.js`, `diagnostics.js`, `router.js`, `impact.js` — supporting infra.

These give retrieval *inputs* (analogy over procedures, cochange edges, vector rank). They do not record whether a lane's suggestion was used or correct.

## 6. docs/MEMORY.md — how decisions are recorded today

- Entirely manual + agent-authored: dated `Decision:` entries with Reason + "Do NOT change" list; `Active Constraints`, `Known Bugs & Root Causes`, `Open Risks` sections.
- Protocol states "source wins, update this file" — a human/agent discipline, not a mechanism. Nothing auto-appends.
- `ukit memory` CLI (src/cli/commands/memory.js): `list|search|recall|forget|export|propose|approve|reject|hygiene`, plus `v2 show`. `src/core/memory/`: `records.js` (types `project_rule|derived_fact|episode|procedure`; scopes `repo|branch|task|session|user`; statuses `active|stale|contradicted|archived`; confidence 0..1; provenance; valid_until), `storeV2.js` (atomic JSON, lazy v1→v2 migrate), `retrieval.js` (626 — scoring/recall), `hygiene.js` (176 — conflict/session logic), `migrate.js`.
- `src/skill/auditSkill.js` — `yarn skill:audit init|record|status`: copies pressure/rationalization/trigger-accuracy templates into `docs/skill-audits/<skill>/`, appends `{date, phase, complianceRate, rationalizationsFound}` to `history.json`, reports latest + open rationalizations. **Manual, per-skill, maintainer-run** — the only existing "skill effectiveness" artifact.
- `src/diagnostics/classifyHang.js` — evidence-only classifier over hook-latency rows (lock-outcome, kill outcomes); diagnostic, not learning.

## 7. Gaps for a self-improvement loop

| Gap | Evidence |
|---|---|
| No outcome join | route-audit rows and exec-ledger receipts share `requestKey`/`routeFingerprint` but **no code joins them** — router accuracy (did chosen mode succeed?) is computable yet never computed. |
| No feedback capture | nothing records "the route/mode/skill chosen was wrong" (user correction, re-route, rescue trigger) as a labeled event; `rescueMode`/`repeatCount` exist per-state but are never aggregated. |
| No skill effectiveness metrics | `activeSkills[]` logged in router state; no trigger-accuracy, no per-skill success correlation; skill:audit is manual templates. |
| No memory promotion path | v2 records store is empty in-repo; `episode`/`procedure` types exist but nothing auto-writes episodes at session end; `pending` candidates require human approval with no auto-proposal beyond the opt-in skill. |
| No failure-pattern mining | exec-ledger verificationFailed + verification-loop streaks are enforcement signals; nothing mines recurring failure signatures across ledgers into MEMORY.md/records. |
| No aggregate metrics layer | hook-latency jsonl, route-audit, exec-ledger, output-history are append-only per-session artifacts; only classifyHang reads any of them. No `ukit metrics` roll-up. |
| No weight/tier tuning loop | retriever weights, contract policies, escalation thresholds are static config; no measurement of lane contribution to successful retrievals. |
| Route/memory lane is v1-only | route-task reads legacy `projects/`/`sessions/` dirs (empty); v2 `records.json` unused by the router — approved conventions can't influence routing. |
| docs/MEMORY.md is prose | durable knowledge lives in markdown; a promotion lane (repeated corrections → candidate record → MEMORY.md entry) doesn't exist. |

## 8. Assets a roadmap can build on

- Labeled decision+outcome join keys already exist: `requestKey`, `routeFingerprint`, `promptKey`, `promptFingerprint`.
- Empty-but-complete memory v2 schema with approval statuses, confidence, valid_until, scopes — ready for promotion semantics.
- analogy.js already ranks `procedure` records — a natural consumer for learned procedures.
- codeIntel config namespace (`codeIntel.*`) + `descriptions` map pattern — the established way to add learning toggles.
- skill:audit history.json — precedent for a per-skill metrics file under `docs/skill-audits/`.
- classifyHang.js — precedent for evidence-only, never-throws analysis over telemetry artifacts.
