# Subagent Orchestrator Baseline — cycle C89 freeze (TASK-C89-001)

> 2026-09-28 · baseline_sha `d86c0be7` (full `d86c0be7e9974415c28a212a48ac4247c26d1a0c`,
> package 3.3.3, Node v22.22.1) · corpus revision `so-corpus-r1` · rubric `so-rubric-v1`.
> Evidence-only freeze: every datum below is labeled **measured** (observed on this
> host/repo at the freeze SHA), **estimated** (derived from a known heuristic), or
> **unknown** (no observation exists — never 0, never a fabricated value). This task
> changes no runtime behavior and creates no new router, store, or capability matrix.

## 1. Frozen coordinates (measured)

| Coordinate | Value | Provenance |
|---|---|---|
| Git HEAD at freeze | `d86c0be7` (`handoff: plan — C89 subagent-orchestrator blueprint activation`) | `git rev-parse HEAD` |
| Active RUN | `docs/AI_HANDOFF/RUN.md` — `Phase: plan-done`, wave w0 = TASK-C89-001 | read |
| Host platform | darwin arm64, Node v22.22.1 | `node -v`, `process.platform` |
| Corpus module | `scripts/bench/subagent-orchestrator-corpus.mjs` (`loadSubagentCorpus`) | this task |
| Corpus test | `tests/bench/subagentOrchestratorCorpus.test.js` (9 tests) | this task |

## 2. Runtime stages (measured — `template_project/ukit/storage/config.json`)

Stage grammar: `off → shadow → canary → default`; absent key resolves `off`
(`resolveConfigStage`/`resolveDecisionRuntimeStage`, `src/core/runtimeConfig.js`).

| Family | Stage at freeze |
|---|---|
| `routing.{routeSchema,rigor,fastPath,escalation}` | default |
| `decisionPlane` | default |
| `memoryV2.{eligibility,writer,index,decision}` | default |
| `learning.{candidates,overlays}` | default |
| `continuity.resumableRun` | default |
| `observability` | default |
| `decisionRuntime.{contract,supervisor,scheduler,vm,adapters,context,completion,quality,promotion,resourcePolicy}` | shadow |
| `decisionRuntime.diagnostics` | default |
| `subagentOrchestrator.*` | **does not exist** — proposed keys only (SPEC §11); default `off` |

Measured on this host: `resolveTelemetry` returns `null` without a recorder —
telemetry ctx is opt-in, not ambient.

## 3. Host control surfaces (measured)

`probeHostAdapter` / `listHostAdapters` run on this host at freeze SHA
(`src/core/agentRuntime/adapters.js`):

| Lane | supported | reason | completionApi | spawn | group-kill | liveness |
|---|---|---|---|---|---|---|
| omp | `unsupported-probe` | `live_host_e2e_unproven` | `eventStore-journal` | ✓ | ✓ | ✓ |
| claude-code | `unsupported-probe` | `live_host_e2e_unproven` | `eventStore-journal` | ✓ | ✓ | ✓ |
| codex | `unsupported-probe` | `live_host_e2e_unproven` | `eventStore-journal` | ✓ | ✓ | ✓ |

All primitives present on darwin; **no lane claims `supported`** — the
`liveHostE2E` bar is preserved, per SPEC §8. `OWNED_COMPLETION_API =
'eventStore-journal'` on every lane: no engine exposes a host-owned durable
completion API.

Ambient `detectHost()` on this executor environment → **null** (ambiguous):
`ORCA_OMP_SOURCE_AGENT_DIR`, `CLAUDECODE`, and `ORCA_CODEX_HOME` are all set —
one hit per marker set resolves `null`, never a guessed lane. Recorded as
measured fact; it does not imply the runtime is host-blind.

Capability-cell states are the existing `manifests/hostCapabilities.yaml` +
`docs/HOST_CAPABILITY_MATRIX.md` pair (consistency-tested) — summarized, not
duplicated: claude-code 9×tested; codex 2×tested / 4×observed / 5×unknown under
the C84 advisory ceiling; omp 4×tested / 4×observed / 1×unknown. TASK-C89-004
extends that matrix; this baseline freezes its current state as input.

## 4. Usage / provenance inventory

| Datum | Class | Evidence |
|---|---|---|
| Provider token usage | **unknown** | no provider-facing usage surface in repo at freeze; `RESOURCE_SOURCES` `PROVIDER` never observed for subagent paths |
| Host-measured usage (omp hook telemetry) | **measured, partial** | hook telemetry usage objects exist on omp lane only (`w0-metric-definitions.md` §5); coverage partial |
| Local tokenizer counts | **estimated** source available | `LOCAL_TOKENIZER` exists as a labeled source, never mixed with `PROVIDER` |
| char/4 heuristics | **estimated** | `ESTIMATED` source, always labeled |
| Cost | **unknown** | no provider billing surface; cost = unknown, not 0 |
| Parent→child span linkage | **measured** | `makeSpanContext` carries `trace_id`/`parent_span_id` — linkage exists mechanically; parent *attribution* of child-agent work is not yet surfaced |
| Live `ukit vm run` evidence | **measured, gated** | C87 shipped real VmEngine launches at `decisionRuntime.vm` canary/default; per-run evidence records via `ukit vm evidence` — BL-031 gate partially live, no automatic promotion |

Savings rule frozen into the corpus module: `computeSavings` emits a
percentage **only** when both runs carry `usageSource: 'provider'`; `unknown`
/`estimated`/`host-measured` → `reportable: false, savingsPct: null`.

## 5. Owner matrix — existing (locked) vs proposed (SPEC §2, §4–§8)

| Surface | Existing owner (frozen) | C89 proposed consumer |
|---|---|---|
| Task route | `src/index/taskRouting.js` + `.claude/ukit/index/route-task.mjs` twins | shadow advice fields only (TASK-C89-005); single route owner preserved |
| Model tier | `src/core/executionContracts.js`, `runtimeConfig.js`, agent frontmatter | unchanged |
| Advisory decision | `src/decision/*` | bounded enum-only questions (005); auth reject → deterministic route |
| Runner / journal / artifacts | `src/core/agentRuntime/*` (`eventStore`, `supervisor`, `artifacts`) | contract + envelope land here (003) — no second store |
| Trace / privacy / support | `src/core/observability/*` | provenance fields (002) through existing export |
| Memory / index | `src/core/memory/*`, `src/core/codeintel/*` | context manifest reads (006) |
| Completion | handoff ledger / Stop gate | unchanged — owned `eventStore-journal` only |
| Capability disclosure | `manifests/hostCapabilities.yaml` + `docs/HOST_CAPABILITY_MATRIX.md` | extended by 004 — no second matrix |

## 6. Frozen golden corpus

`loadSubagentCorpus()` → `{revision, baselineSha, rubricVersion, arms,
fixtures, rubrics}` — deep-frozen, byte-deterministic (`--json` output
identical across invocations; asserted by test).

**Arms (SPEC §9):** `A-current-handoff`, `B-single-strong`, `C-no-pruning`.

**Fixtures (12):** classes trivial / retrieval / debug / review /
continuation / constraint (EN) + retrieval / debug / continuation (VI) +
failure (`auth_reject`, `stale_reference`, `host_fork_unsupported`).

**Rubric (per class):** dimensions `correctness | evidence | completeness`;
`criticalFailureBlocker: true` on every class — a critical defect is an
independent blocker and savings never overrides quality.

**Comparability gate:** a run must carry the exact `corpusRevision`,
`baselineSha` and `rubricVersion`; otherwise `checkComparability` returns a
typed non-comparable reason (`stale_corpus_revision` | `stale_baseline_sha` |
`missing_rubric_version`). TASK-C89-007 consumes fixture IDs under this gate.

## 7. What this baseline does NOT claim

- No host lane is `supported` — all three are `unsupported-probe`; live E2E
  evidence has not been declared on this host.
- No savings percentage, cost, or provider-usage number exists; all are
  `unknown`, explicitly.
- Fixture results are `unverified` for live in-host behavior (SPEC §12): the
  corpus pins *evaluation inputs*, not host truths.
- No new router, store, agent file, or capability matrix was created; every
  proposed surface maps onto an existing owner per §5.
