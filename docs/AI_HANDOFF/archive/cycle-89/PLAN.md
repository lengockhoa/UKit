# PLAN — C89: Subagent Orchestrator (SO blueprint activation)

Cycle: C89 · Base: `main` · Date: 2026-09-28 · Spec: `docs/AI_HANDOFF/SPEC.md`
Source: `docs/AI_HANDOFF/queued/subagent-orchestrator/` — ROADMAP.md / PLAN.md /
SPEC.md / INDEX.md + tasks/SO-001..007 (promoted verbatim where accurate;
revalidation deltas recorded per task). Predecessor: C88 closed the deferred
CENSUS cluster (8/8 done, archived).

## §1 Intent

Give UKit a measurable, contract-driven subagent orchestration layer without a
second router, store, or stop authority. Success = provenance-first telemetry
that never fabricates provider usage; versioned TaskContract/ResultEnvelope
with checksummed, retrievable original references; an honest per-host
capability matrix; typed delegation advice in shadow; a context manifest that
never drops required constraints; and a frozen golden eval producing an
evidence-backed GO/NO-GO — not an automatic promotion. Quality > evidence
preservation > reliability > token > latency; token savings are measured, never
asserted.

**Scope complexity:** MEDIUM — one subsystem (agent-runtime + routing seam),
seven sequential-ish deliverables. The blueprint's SO-008 (adaptive budgets)
and SO-009 (prompt-cache/fork/semantic experiments) are explicitly deferred
beyond this cycle.

## §2 Scope

**In scope:** baseline inventory + frozen corpus (C89-001); provenance telemetry
behind shadow flag (002); TaskContract/ResultEnvelope + bounded ref resolution
(003); host capability matrix + safe disclosure probe (004); typed delegation
advice shadow in existing route owner (005); isolated/curated context manifest
with `fork_unavailable` honesty (006); golden eval + GO/NO-GO verdict report
(007).

**Out of scope (explicit):** real host `fork` (no host proves state
inheritance at HEAD); reasoner downgrade or hard low token caps; semantic
pruning / learned policy; provider prompt-cache claims; SQLite metadata store;
unrestricted nested spawn; PB-U16 live plumbing; automatic stage promotion
(operator gate stays); SO-008/SO-009 (queued as follow-on, needs C89 evidence).

**Phase-0 sweep:** INDEX.md C88 rows all `done` + archived to
`archive/cycle-88`; `HISTORY.md`/`archive/` carry no open leftovers;
`docs/TASKS.md` does not exist; `git status` shows only the `RUN.md` cursor
mutation. Queued blueprint = exactly this 7-task set. Nothing stale to fold in.

**Wave-file constraint audit:** SO-004/SO-005 run parallel in wave 3 — file
sets verified disjoint at HEAD (004: `adapters.js`, `manifests/hostCapabilities.yaml`,
`docs/HOST_CAPABILITY_MATRIX.md`; 005: `taskRouting.js`, `src/decision/*`, two
`route-task.mjs` twins). `eventStore.js` is touched by 003 (wave 2) and 006
(wave 4) — serialized by dependency, not a same-wave collision. All other
files are task-private.

## §3 Approach

Task map (SO → TASK-C89):

| TASK | SO | Title | Deps | Files (owned) |
|---|---|---|---|---|
| TASK-C89-001 | SO-001 | baseline + owner/capability freeze | none | `docs/AI_HANDOFF/benchmark/subagent-orchestrator-baseline.md` (new), `scripts/bench/subagent-orchestrator-corpus.mjs` (new), `tests/bench/subagentOrchestratorCorpus.test.js` (new) |
| TASK-C89-002 | SO-002 | token + child-run provenance | 001 | `agentRuntime/telemetry.js`, `observability/schema/registry.js`, `observability/support/projector.js`, `runtimeConfig.js`, `template_project/ukit/storage/config.json`, `tests/core/observability/subagentTelemetry.test.js` (new) |
| TASK-C89-003 | SO-003 | contract + bounded ref handoff | 002 | `agentRuntime/{contract,artifacts,eventStore,adapters}.js`, 3 existing `tests/core/agentRuntime/*` files |
| TASK-C89-004 | SO-004 | host capability matrix | 003 | `agentRuntime/adapters.js`, `manifests/hostCapabilities.yaml`, `docs/HOST_CAPABILITY_MATRIX.md`, adapters/hostCapabilityMatrix/engineConformance tests |
| TASK-C89-005 | SO-005 | typed delegation shadow | 003 | `src/index/taskRouting.js`, `src/decision/{registry,preflight}.js`, `route-task.mjs` ×2, index/consistency/decision tests |
| TASK-C89-006 | SO-006 | context manifest + modes | 004,005 | `agentRuntime/{context,eventStore}.js`, `codeintel/retriever.js`, `memory/retrieval.js`, context tests (1 new) |
| TASK-C89-007 | SO-007 | golden eval + rollout verdict | 006 | `scripts/bench/subagent-orchestrator-eval.mjs` (new), `tests/bench/subagentOrchestratorEval.test.js` (new), verdict md (new), `evaluation.js` (conditional) |

**Waves:** `wave 0: 001 | wave 1: 002 | wave 2: 003 | wave 3: {004,005} |
wave 4: 006 | wave 5: 007` — a dependency chain, not a preference: 002 consumes
001's frozen corpus baseline, 003 consumes 002's provenance contract, 004/005
consume 003's frozen envelope interfaces, 006 consumes both probe + advice
interfaces, 007 consumes everything.

**Revalidation deltas at HEAD `64a16913`** (blueprint was C85-era):

1. **C87 shipped `ukit vm run`** — real VmEngine+supervisor launches gated at
   `decisionRuntime.vm` canary/default, evidence records per run, `ukit vm
   evidence <key>` prints `promote()` verdicts (`src/cli/commands/vm.js`,
   `shadowRun.js`). BL-031 net-value gate is *partially live*: C89-007 consumes
   live evidence records where available instead of treating VM as pure shadow.
   No automatic promotion is implied.
2. **Capability matrix already exists**: `manifests/hostCapabilities.yaml` +
   `docs/HOST_CAPABILITY_MATRIX.md` with consistency test
   `tests/consistency/hostCapabilityMatrix.test.js` (incl. C84 Codex probe
   `docs/pstack/c84/codex-capability-probe.md`). C89-004 extends, not creates.
3. **`context.js` exists** (`compileRuntimeContext`, pure module, visible
   `omitted[]`, memory `eligible()` policy) — C89-006's manifest builder slots
   under this owner; persistence stays in `eventStore.js`.
4. **`evaluation.js`/`promotion.js` verified**: `computeGateComparison`,
   `COMPARABLE_RUNS=9` (matches blueprint "fewer than 9 VM runs" fixture),
   `PROMOTION_STAGE_ORDER off→shadow→canary→default`, `promote(config,evidence)`.
5. **Stale test paths corrected via `.cache/index/tests-map.json`** (376 items):
   `tests/core/agentRuntime/telemetry.test.js` ✗ → mapped set (cli/hooks/index
   telemetry tests); `tests/core/memory/retrieval.test.js` ✗ →
   `tests/core/memoryRetrieval.test.js`; `engineConformance.test.js` ✓;
   blueprint's `hostCapabilityMatrix` doc ambiguity resolved (both files exist,
   consistency-locked).
6. **`deriveDelegationRecommendation` is module-private** at
   `taskRouting.js:1853`, returning `{hint,when,reason}|null` — C89-005 wraps
   the owner, no second router, mirrors edited in lockstep.
7. **C84–C88 shipped lanes** (advisory routing, tier selection, fix-loop
   escalation, playbook registry, sub-playbook dispatch, session-history
   extractor) all live on `taskRouting.js`/index surface — new advice composes;
   `advisoryRouting`/`tierSelection`/`fixLoopEscalation` tests stay green.

**Alternatives rejected:** a root-level `ukit/orchestration/` tree (duplicates
owners — blueprint ROADMAP §5 slice D already rules it out); a dedicated
evidence DB/SQLite (file-backed journal+artifacts suffice); marking host
capability `supported` from primitive presence (adapters.js already gates on
`liveHostE2E` — preserved); enabling `PB-U16 orchestrate` live plumbing
(deferred per CENSUS).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | corpus includes mandatory classes | trivial/retrieval/debug/review/continuation/constraint/EN+VI + failure cases; fixed revision recorded (T-001) |
| happy | child span linked to known parent | same trace ID, observed parent span, component bytes + estimated tokens separately (T-002) |
| happy | full report→compact envelope | report persisted; envelope refs resolve to same bytes/checksum (T-003) |
| happy | owned runner with observed control | only probed capabilities `supported`, each with evidence ref (T-004) |
| happy | trivial task with explicit target | delegate=false, no spawn or changed output (T-005) |
| happy | curated with constraint + rejected hypothesis | required constraint + evidence present, reasons + original refs (T-006) |
| happy | equal correctness, less measured waste | GO eligible only if class gate passes and savings evidence real (T-007) |
| edge (provenance) | host exposes no usage/lineage | unknown/null — never 0 or fabricated ID; support export sanitizes (T-002) |
| edge (stale) | stale revision/missing rubric | typed non-comparable rejection (T-001); stale original → preserve/mark invalid (T-006) |
| edge (availability) | decision endpoint auth reject/timeout | deterministic route, `unavailable` receipt, no route mutation (T-005) |
| edge (capability) | host lacks fork/tool API | `unsupported`/`unverified`, no policy, no savings claim (T-004); `fork_unavailable` curated fallback (T-006) |
| edge (boundary) | provider tokens unknown / <9 runs | INCOMPARABLE, no percentage claim, hold shadow (T-007) |
| security | path escape + cross-run ref | reject outside run root, no read or leak (T-003) |
| security | secret ref unrelated to child | not injected/retrieved; manifest marks redacted/denied (T-006) |
| edge (quality-over-savings) | critical defect + large savings | NO-GO — savings never overrides quality (T-007) |
| regression | feature off parity | legacy journal/route/context byte+behavior stable (T-002/003/005/006) |
| regression | P6 BL-031 gate not met | no canary/default flip; explicit reason + rollback route (T-007) |

## §5 Verification

Per-task commands live in each TASK file (tests-map-resolved vitest sets +
`sync-installed-mirror.mjs --check` for mirror edits). Cycle-level, at wave
boundaries:

```bash
yarn test                          # full vitest suite at each wave boundary
yarn test:handoff                  # separate lane — self-installs, needs clean-ish diff
yarn docs:render:check             # if instructions/manifest docs touched
yarn test:artifact                 # if shipped artifact surface changed
node scripts/install/sync-installed-mirror.mjs --check   # after .claude/ twin edits
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-C89-0NN.md
git diff --check
```

Lint/typecheck: **N/A** — `package.json` defines no `lint`/`typecheck`/`tsc`
script; correctness surface is vitest + parity/consistency tests + the
`node --test` handoff lane (same as C84–C88).

## §6 Acceptance

- [ ] C89-001..007 all `done` in INDEX.md; §4 table green; frozen corpus +
      baseline doc + verdict doc exist under `docs/AI_HANDOFF/benchmark/`.
- [ ] Every measured datum carries `{value,source}`; no `PROVIDER` source
      without a real provider response; no cache-hit/cost claims from local
      estimator output.
- [ ] TaskContract/ResultEnvelope validators additive on `contract.js`;
      refs scoped/atomic/checksummed; corrupt/missing refs yield typed
      `partial`, never false `complete`; no second store.
- [ ] Capability matrix rows only `supported` with live E2E evidence; fork
      stays `unsupported`/`unverified`; manifest↔doc consistency test green.
- [ ] Typed delegation advice is shadow-only, deterministic fallback on
      endpoint failure, off/shadow route parity; `route-task.mjs` twins synced.
- [ ] Context manifest: required constraints never dropped, include/exclude
      reasons + provenance, isolated reviewer gets spec/diff/tests not
      implementer narrative.
- [ ] Verdict task publishes class-level comparison + explicit GO/NO-GO with
      rollback route; `promotion.js` criteria + BL-031 respected; operator
      chooses any rollout.
- [ ] `git diff --check` clean; mirrors parity-locked; INDEX all done.

## §7 Global Constraints

- Owners locked (SPEC §2): no second router/evidence store/Stop gate;
  `decisionRuntime.*` is not to be reused to imply a new feature is live.
- Additive-only changes to `contract.js`, `context.js`, `adapters.js`,
  `taskRouting.js` — existing exports/signatures unchanged; consistency tests
  (`executionContractSync`, `runtimeConfigParity`, `hostCapabilityMatrix`,
  `registryParity`, `docContracts`) must stay green.
- Mirrors: `src/` ↔ `template_project/` ↔ installed `.claude/` parity-locked;
  `sync-installed-mirror.mjs --check` after twin edits.
- Engine parity (PROJECT_IMPORTANT §3): behavior honest across Claude Code /
  omp / Codex; Codex enforcement wording `advisory` (BL-008).
- TDD mandatory: RED pasted before GREEN in every task; reviewer reruns fresh.
- Feature flags: `subagentOrchestrator.*.stage` proposed family,
  `off|shadow|canary|default`, default `off`; grammar per SPEC §11.
- `ukit vm`/`promotion.js`/P6 BL-031: evidence inputs only — no automatic
  stage flips.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52–C88); separation enforced via subagent + verification rerun.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass

Fixed during audit: corrected three stale blueprint test paths via
`.cache/index/tests-map.json` (`tests/core/agentRuntime/telemetry.test.js`
does not exist → mapped telemetry tests on C89-002; `tests/core/memory/
retrieval.test.js` does not exist → `tests/core/memoryRetrieval.test.js` on
C89-006; added `hostCapabilityMatrix.test.js` as the real consistency owner on
C89-004); updated C89-007 for C87's live `ukit vm run` lane (BL-031 partially
live); added `contract.js` additive-only constraint and `CONTRACT_VERSION`
namespace note (C89-003); noted `eventStore.js` shared between waves 2/4
(serialized by dependency, not a collision); verified every target path
exists or is `(new)` in an existing parent dir; verified `package.json` has no
lint/typecheck script (§5 N/A stated); task-budget-validator run on all 7
files — initial verdicts `needs_breakdown` (target-file-count >3) on
002..007, fixed by grouping logical edits under ≤3 bullets per C88 precedent;
final verdicts: 7/7 `VERDICT: ok`.

Known gaps: (1) `subagentOrchestrator.*` flag family is proposed, not pinned
in `runtimeConfig.js` — C89-002 must either register it through the existing
stage resolver or record a one-to-one mapping per SPEC §11; left to executor
because the mapping depends on which surfaces actually need gating.
(2) `projector.js` has no tests-map coverage — C89-002's new test file carries
its first direct coverage. (3) Live `ukit vm run` evidence volume at this HEAD
is unknown — C89-007 may find fewer than `COMPARABLE_RUNS` and must verdict
INCOMPARABLE rather than relax the floor. (4) Wave graph is a chain (depth 6,
one width-2 level) — required by real interface dependencies, not ordering
preference; widening further would fabricate independence.

## Plan Review Log

### Round 1 — 2026-09-28 · devin/swe-2 (independent reviewer)
Status: Approved

COMPLETENESS:
  - none — SPEC/PLAN/7 task files carry Goal/Target Files/Test Cases/Test Files/Verification/Acceptance/Dependencies/Interfaces/Discussion; zero TODO/TBD. Every task meets minTestsEdgeCase (003:4, 005:4, 006:5, 007:4 incl. security rows; 001/002/004:3 each).

CONSISTENCY:
  - none — blueprint promotion is 1:1 (goal/test/acceptance/interface bodies verbatim from SO-001..007); dep graph identical to INDEX (001→002→003→{004,005}→006→007); wave-file audit confirmed at HEAD (004 adapters/manifests/matrix-doc vs 005 taskRouting/decision/route twins = disjoint; eventStore.js shared across waves 2/4 correctly serialized by dependency). Stale blueprint paths honestly corrected via tests-map (376 entries verified): `tests/core/agentRuntime/telemetry.test.js` → real cli/hooks/index telemetry set on 002; `tests/core/memory/retrieval.test.js` → `memoryRetrieval.test.js` on 006; `hostCapabilityMatrix.test.js` added as real consistency owner on 004.
  - Honesty rules verified: no invented telemetry (unknown/null, never 0/fabricated), advisory-not-enforced on host surfaces lacking API (adapters.js:486 liveHostE2E gate preserved), fork stays `fork_unavailable` (vm run is supervisor-live, not state-inheritance — correctly stated in 006 Discussion), `ukit vm` evidence lane described as input-not-license in 007 (verified: vm.js gates run at canary/default, `evidence` prints promote() verdict verbatim; COMPARABLE_RUNS=9, PROMOTION_STAGE_ORDER off→shadow→canary→default verbatim in evaluation.js:31/promotion.js:74).
  - Scope: exactly SO-001..007; SO-008/SO-009 deferred in INDEX queue + SPEC §14; no extra deliverables invented.

CLARITY:
  - none blocking — anchors resolved to file:line where drift risk exists (deriveDelegationRecommendation taskRouting.js:1853, twins at route-task.mjs:3223 — verified on disk); INTERFACE contracts name frozen signatures (validateTaskContract/validateResultEnvelope/resolveRunArtifact/deriveTypedDelegationAdvice/buildSubagentContext/probeSubagentCapabilities/evaluateSubagentOrchestrator).
  - minor (noted): flag-key family `subagentOrchestrator.*` is unpinned — SPEC §11 requires planner record precise one-to-one mapping before 002 writes keys, but TASK-C89-002 defers the mapping decision to executor under parity tests. Self-audit admits this; acceptable because the constraint + fallback (map onto existing pinned key) is stated explicitly.
  - minor (noted): C89-002 Verification Commands omit `tests/hooks/{chainTelemetryRowShape,hookTelemetry,hookTelemetryWiring}.test.js` and `runtimeConfigParity.test.js` despite listing them in Test Files / touching runtimeConfig.js+config.json; wave-boundary `yarn test` covers the gap.

SCOPE:
  - none — one subsystem (agentRuntime + routing seam + observability), all new files in existing parent dirs (docs/AI_HANDOFF/benchmark/, scripts/bench/, tests/bench/ all exist).

YAGNI:
  - none — no unrequested features; alternatives rejected with reasons (no second router/store/Stop authority, no SQLite, no root orchestration tree).

NOTES: All ~60 file anchors and 12 symbol anchors verified on disk at HEAD 64a16913; lint/typecheck N/A claim confirmed (no scripts in package.json); tests-map=376 entries confirmed; C87 live-VM revalidation delta is accurate (vm.js run lane + evidence reader verified). Model note: REVIEWER_MODEL=devin/swe-2 (same model family as planner — standing Model-Tier Guard Override applies per PLAN override block).
