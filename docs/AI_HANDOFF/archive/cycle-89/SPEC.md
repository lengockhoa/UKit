# SPEC — Subagent Orchestrator v1 (cycle C89 implementation contract)

## 1. Status and authority

ACTIVE as cycle C89 (activated 2026-09-28 at HEAD `64a16913`; blueprint: `docs/AI_HANDOFF/queued/subagent-orchestrator/`). ROADMAP.md describes intent; this SPEC defines behavior; each TASK-C89-xxx defines the exact slice. Source at activation time overrides stale path/line observations, but does not authorize executor to invent architecture: discrepancy is logged in task Discussion and resolved by planner through a bounded SPEC/task amendment before edits. Never override existing hard guards, permission decisions, existing STOP authority, or P6 promotion gate. No new always-on user-facing commands.

## 2. Existing owners (locked)

Route = `src/index/taskRouting.js` + installed `.claude/ukit/index/route-task.mjs`; tier = `src/core/executionContracts.js`, `src/core/runtimeConfig.js`, agent frontmatter. Advisory model = `src/decision/*`; runner/journal/artifacts/completion = `src/core/agentRuntime/*`; trace/privacy/support = `src/core/observability/*`; memory/index = `src/core/memory/*`, `src/core/codeintel/*`; completion = current handoff ledger/Stop gate. The VM has a **partially live** surface since C87: `ukit vm run` launches RUN-node specs through the real VmEngine+supervisor under `decisionRuntime.vm` canary/default, with per-run evidence records (`src/cli/commands/vm.js`, `src/core/agentRuntime/shadowRun.js`); `ukit vm evidence <key>` prints the `promote()` verdict. It remains gated — never silently switch from host-native to VM, and never treat VM liveness as license to promote `subagentOrchestrator.*` stages. Host-native child spawn and schemas cannot be instrumented as if owned VM events. Codex enforcement differs from CC/omp (BL-008 advisory convention).

## 3. FR-01 — Provenance-first measurement

Every captured datum is `{value,source}` where source is provider-measured, host-measured, estimated, or unknown according to existing observability registry. Reuse trace/span/execution IDs; parent linkage only if observed, else unknown. Track component sizes with deterministic estimator, explicit file/tool-repeat fingerprints, child output bytes, exposure if knowable. Do not emit secret-containing raw prompt to telemetry. Never infer provider cache hits or cost from local prompt-cache. Export through existing `ukit telemetry export-run`/support projector; debug absent fields explicitly. Existing schema compatibility tests must pass before emit format changes. `AgentRun` is a projection, not independent DB.

## 4. FR-02 — TaskContract v1 (proposed)

Additive schema under `agentRuntime/contract` or its existing validated owner: `{version:1,id,objective,scope:{include,exclude},constraints,knownFacts,expectedOutput,evidenceRequirement,role,contextMode,capabilities,writeScope,budgetClass,stopConditions}`. Required fields are id/objective/scope/constraints/expectedOutput/role; unknown fields reject at boundary only if legacy compatibility preserved; no child spawn if invalid new contract. `knownFacts` provenance required for externally supplied evidence. Write scope cannot exceed caller permissions; host without enforceable scope marks advisory and does not report enforced. Legacy runner untouched when feature flag off. `CONTRACT_VERSION`/`IR_VERSIONS` already key the operation-state contract — the envelope schema uses its own `version:1` field, additive only.

## 5. FR-03 — ResultEnvelope v1 and references (proposed)

`{version:1,status,summary,claims:[{statement,evidenceRefs,confidence?}],evidenceRefs,artifactRefs,unresolved,provenance}`; status `complete|partial|blocked|needs_context|needs_capability|needs_delegation|needs_review|failed`. Summaries compact by default without hard token limit. Reuse existing bounded stdout/stderr artifact writer and event journal; introduce a resolver/index *within agentRuntime owner* only when required for structured refs. Refs are scoped to run, path canonicalized, checksum verified, version/freshness/sensitivity annotated, originals retrievable by authorized caller. Atomic metadata commit; missing/truncated ref yields typed partial/fallback, never falsely complete. No general SQLite or separate evidence database.

## 6. FR-04 — Delegation and roles

Existing `deriveDelegationRecommendation` remains single route owner (module-private in `taskRouting.js`, mirrored in both `route-task.mjs` twins). Shadow advice fields: `{delegate,role,contextMode,confidence,reasonCodes,policyVersion,enforcement}`. Allowed roles initial `retriever|reasoner|reviewer`; map to existing frontmatter agents, no new agent file until behavior requires one. Trivial work local by deterministic fast path. `unic-decision` gets bounded, redacted, enum-only questions; auth rejection/timeout/invalid → deterministic route, never silent. Model does not invoke tools or spawn agents. Main agent may override advisory answer with recorded reason; hard risk floor wins. Reviewer default isolated, receive task requirements/diff/tests/evidence, not implementer narrative. Enforce no nested spawn only in VM-owned runner; host-native without a deny surface records advisory.

## 7. FR-05 — Context selection

Modes: isolated, curated, fork_unavailable (until probe proves real fork) and later `fork`. Hard include applicable user constraints, safety/project rules, task acceptance, relevant evidence and boundaries. Curated includes relevant parent state/failed hypotheses with refs; unknown relevance preserves item/ref. Exact dedupe only first; semantic pruning deferred. ContextManifest: `{version:1,runId,mode,items:[{ref,included,reason,tokenEstimate,provenance}],policyVersion,excludedCandidates}` with source fingerprint. No source blob lost due to summarization. Host without prompt assembly control returns advisory manifest (do not claim selected prompt). Fork cannot be simulated by copying a short summary; unavailable → curated preserving full relevant originals. Manifest builder stays consistent with `context.js` purity (no I/O; persistence via eventStore).

## 8. FR-06 — Capability disclosure

Probe each host for ability to limit child tools/schemas, skill and agent catalogs, model at spawn, scope, state inheritance and provider usage. Only remove capability when host proves control (`probeHostAdapter` already requires `opts.liveHostE2E` for `supported` — preserve that bar); preserve child request-for-capability path with parent decision where supported. Existing skill router/catalog is first owner. If no API, publish unsupported/advisory matrix and leave behavior unchanged. Extend `manifests/hostCapabilities.yaml` + `docs/HOST_CAPABILITY_MATRIX.md` (existing, consistency-tested) — no second matrix. No custom tool registry unless an in-repo owner lacks needed metadata, proven by a test.

## 9. FR-07 — Quality gate / eval

Freeze historical tasks + gold fixtures with EN/VI cases and seeded review defect. Score correctness/evidence/completeness by class; maintain critical failure as independent blocker. Compare current handoff, single strong, candidate with no pruning, incremental optimization. Stage transitions use existing `promotion.js` (`PROMOTION_STAGE_ORDER off→shadow→canary→default`, `PROMOTION_CRITERIA`) plus P6 BL-031 (VM must show distinct net value); `COMPARABLE_RUNS=9` floor already encodes the minimum-runs edge. Never force `default` by this project alone. Tests: null/empty, corrupt reference, unrelated secret, host no-fork, endpoint unavailable, repeated reads, long productive continuation, rabbit hole. Escalate child `partial` to stronger main/context or reviewer; do not declare done without fresh verification.

## 10. FR-08 — Adaptive policies deferred

Budget checkpoints and small-model retrieval/extraction require TASK-C89-007 good evidence and a separate follow-on task set. The first release has no hard low caps, no reasoner downgrade, no learned or semantic pruning and no generalized worker stop loop. Avoid unverifiable quality claims.

## 11. Feature flags and compatibility

New keys are proposed (not current): `subagentOrchestrator.{telemetry,referenceHandoff,roleAdvice,contextSelection}.stage` values `off|shadow|canary|default`, default `off` for behavior changes; telemetry opt-in shadow may observe without behavior change. Add via `runtimeConfig` and installed template config (`template_project/ukit/storage/config.json`) only if source parity tests validate (`runtimeConfigParity`, `configDocsSync`, `settingsTimeoutBudget`). Existing pinned family `decisionRuntime.<key>.stage` resolves via `resolveDecisionRuntimeStage` — match that grammar or record a precise one-to-one mapping before TASK-C89-002 writes keys. Off must execute identical route/handoff/Stop behavior. Do not reuse `decisionRuntime.*` to imply a new feature is live. Any stage promotion requires operator approval through existing gate, not automatic model decision.

## 12. Cross-engine truth table to produce

For each CC, omp, Codex and owned VM: `{spawn,toolFiltering,skillCatalog,agentCatalog,writeScope,modelBind,fork,usageCache,completionSignal}` each `supported|advisory|unsupported|unverified` with probe evidence and source. Owned completion is via eventStore journal (`OWNED_COMPLETION_API='eventStore-journal'`); do not say host completion API exists. `ukit vm run` provides owned-VM live evidence where exercised; fixture-only results remain `unverified`. No result in tests is proof of live in-host E2E.

## 13. Test and mirror discipline

Use `.cache/index/tests-map.json` when selecting tests (`{sourceFile, tests[]}` items, 376 entries at activation; blueprint-stale paths corrected in task files). Template/runtime mirrors parity when relevant (`route-task.mjs` twins, `sync-installed-mirror.mjs --check`). `yarn test` wave boundary and `yarn test:handoff` separate (`yarn test` does not include `tests/handoff/**`). No lint/typecheck scripts in package — stated N/A. Preserve originals/rollback. Red→GREEN is mandatory for new behavior. Update WORKLOG/docs after meaningful changes. Run `git diff --check` and relevant manifest/config/consistency tests.

## 14. Dependency, concurrency and rollout

TASK-C89-001 → 002 → 003 → {004, 005} → 006 → 007. 004/005 parallel — file sets verified disjoint at activation (004: adapters/manifest/matrix doc; 005: taskRouting/decision/route mirrors). `eventStore.js` is shared between 003 and 006 — serialized by the wave dependency, no same-wave collision. TASK-C89-007 records GO/NO-GO, not automatically deploy. SO-008/009 from ROADMAP remain deferred. Main orchestrator always synthesizes final result and can record advisory override; hard gates retain existing owner.

## 15. Non-negotiable stop/replan conditions

If source path/API differs, tests-map empty, provider usage absent, host fork unsupported, or decision auth rejected: mark exactly what is unsupported; follow deterministic or legacy fallback; record discrepancy for planner. If implementation would require a second router/evidence store/handoff system, security visibility change, lowering reviewer/Stop gate, or bypassing BL-031 promotion, pause that slice and amend plan with an ADR; do not improvise. A blocked high-risk optimization is an acceptable NO-GO, not an incomplete claim of success.
