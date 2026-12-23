# UNIC Decision Plane — Technical Specification

> Status: post-core implementation specification
> Logical capability: `unic-decision`
> Delivery stream: [`roadmaps/M07-unic-decision-plane.md`](roadmaps/M07-unic-decision-plane.md)
> Rule: typed inference resolves registered probabilistic choices; deterministic safety and completion invariants remain code.

## Owner-confirmed model identity and usage

`unic-decision` is a **local model created by the UKit owner in UNIC Provider using
Lava/JEV technology; it is not an LLM**. The owner reports extremely fast inference,
near-zero cost, and better results than generic LLMs for its intended structured
decision workload; these are owner-provided assessments, not UKit-measured
performance figures. Do not classify it as an
external/generative LLM or assume LLM billing merely because it implements an
OpenAI-compatible API. That API (`/v1/chat/completions`) is the compatibility
transport selected for easier integration. `laya` checkpoint IDs identify API
models; do not treat their spelling as a technology definition for Lava/JEV.

Use the model for bounded semantic choices, rankings and scores after
deterministic candidate derivation; validate typed responses before applying
them. Use `src/decision/client.js` (`createDecisionClient().requestBatch(...)`)
on the package side, or the installed `.claude/ukit/index/unic-decision.mjs`
adapter for shipped projects. Do not send ordinary generative work to this
decision capability, dispatch returned `tool_calls`, or let an answer override
hard safety, permission, verification or completion rules. The model's low cost
supports prioritizing useful decision calls, not polling every heartbeat.
Actual UKit use still depends on the configured `decisionPlane.stage`, which
ships as `default` (absent/malformed config resolves `off`, the kill switch; families inherit the global stage unless `decisionPlane.families.<f>.stage` is set; sidecar-decision is always deterministic, no model call); an available model is not evidence that a given family is active.
Latency/cost measurements should be recorded from the real deployment rather
than invented as universal guarantees.

## 1. Purpose

This specification defines a project-wide **Decision Agent** backed by the owner's local Lava/JEV `unic-decision` model, exposed through UNIC Provider's OpenAI-compatible endpoint, after the core pstack-derived M01-M05 control plane is installed and evaluated. Before UKit opens an execution lane, the Decision Agent receives compact state and resolves the initial decision bundle: lane, execution model, reasoning effort, rigor, capability set, verification posture, and decision lease. During execution, every other consequential nondeterministic choice returns to the same agent at a registered boundary. The backing model does not generate prose; it returns typed decision evidence.

The intended split is:

```text
generative model = understand, propose, implement, explain
typed decision model = select/rank/score bounded policy outcomes
deterministic code = validate, authorize, enforce invariants, complete
```

“All AI decisions use `unic-decision`” means every consequential nondeterministic choice that changes execution behavior is registered and resolved through this capability when enabled. It does not mean token generation, exact arithmetic, schema validation, permissions, or safety barriers become probabilistic.

## 2. Normative Terms

`MUST`, `MUST NOT`, `SHOULD`, and `MAY` are normative. A decision point is consequential when its result changes lane, execution model, reasoning effort, route, rigor, active capability, workflow state, verification/review depth, escalation, continuation, learning classification, or another completion-relevant policy.

A registered decision is a versioned catalog entry. A hard invariant is deterministic policy that no model answer can weaken. An abstention is a valid result that delegates to the declared deterministic fallback. A decision family is a rollback and rollout boundary. A decision boundary is a lifecycle checkpoint at which fresh evidence can change an accepted choice. A decision lease is the bounded number of future generations or semantic steps for which an accepted choice remains valid. A cache epoch is the interval during which cache-sensitive execution settings and the stable prompt prefix remain compatible.

The Decision Agent is mandatory for AI-selected policy when its family is enabled, but it is not recursively consulted about its own transport, checkpoint, schema validation, timeout, fallback, or whether to consult itself. Those bootstrap decisions are deterministic configuration. This termination rule prevents an infinite meta-decision loop.

## 3. Provider and Model Resolution

The runtime exposes `unic-decision` as a logical capability, not as a lite/code/smart generation tier. It is orthogonal to those tiers, like `vision`, but returns typed decisions only.

The preferred checkpoint is `unic-decision/laya-multilingual`. It MUST be used for Vietnamese, mixed-language, or ordinary default input. `unic-decision/laya` MAY be used only when a deterministic classifier proves the entire state and all question text are English. `unic-decision/auto` is the fallback when language cannot be classified safely. The English checkpoint MUST NOT receive Vietnamese or mixed-language state.

The endpoint is the configured UNIC OpenAI-compatible `/v1/chat/completions` endpoint. Endpoint and credentials MUST come from existing provider configuration or environment indirection. The repository MUST NOT contain a literal API key. If the gateway supports the short server alias `unic-decision`, configuration MAY resolve to it; otherwise UKit sends the explicit checkpoint ID.

## 4. Mandatory Preflight and Lane Gate

No execution lane may begin from an undecided AI policy state. The route owner first computes hard eligibility and a bounded candidate set, then sends one batched preflight containing all independent initial questions. The minimum bundle is:

```js
{
  executionLane,          // one eligible canonical execution mode
  executionModelRole,     // lite | code | smart | another host-declared role
  reasoningEffort,        // one value supported by the selected host/model
  rigor,                  // R0-R4 inside deterministic floors
  activeCapabilities,
  verificationDepth,
  leaseLength,
}
```

The owner validates cross-field compatibility before opening the lane. If a chosen model does not support a chosen effort, the combination is rejected rather than coerced silently. If a model change would invalidate cache or require a new process/session, it is made before lane entry. If preflight is unavailable, the owner uses its declared deterministic baseline bundle or stops explicitly when no safe baseline exists.

A preflight answer is atomic for lane opening: UKit never starts with half of a new bundle and half of an old bundle. Optional unrelated questions can fail independently.

## 5. Decision Registry Contract

Every registered entry has this logical shape:

```js
{
  decisionKey,             // stable dotted key
  schemaVersion,
  family,                  // route | rigor | capability | workflow | verify | review | resume | learn
  owner,                   // canonical existing UKit owner
  kind,                    // choice | noul | score
  description,
  stateSchema,
  answerSchema,
  candidatePolicy,
  hardConstraints: [],
  probabilityPolicy,
  fallbackPolicy,
  telemetryClass,
  rolloutStage,            // off | shadow | canary | default
}
```

Keys are stable and semantic, for example `route.intent-kind.v1`, `route.rigor.v1`, `capability.impact.v1`, or `verify.depth.v1`. Renaming or changing answer meaning requires a new schema version. The registry is metadata consumed by existing owners; it is not a second router.

A CI coverage guard MUST identify consequential model-based decisions that are neither registry-backed nor explicitly declared deterministic. The guard MAY begin as an allowlisted audit in M07.2 and become enforcing only in M07.4.

## 6. State Packet

The last message content is the decision state. It MUST be a compact, deterministic serialization of approved features rather than raw conversation text.

```js
{
  stateVersion: 1,
  taskClass,
  intentSignals: [],
  targetClass,
  execution: { mode, rigor, phase },
  riskSignals: [],
  evidenceCodes: [],
  capabilityAvailability: [],
  candidateLabels: {},
  constraints: [],
  priorDecisionRefs: [],
}
```

Fields are omitted when irrelevant. Values use short stable codes. Full prompts, source excerpts, diffs, command payloads, unrestricted paths, secrets, credentials, personal data, and raw tool output MUST NOT be transmitted. Any bounded natural-language summary MUST be redacted before serialization and justified by the decision schema.

The multilingual request, including state, descriptions, and labels, MUST fit the validated 1,024-token budget. Guaranteed-English requests MUST fit 512 tokens. Runtime uses a deterministic estimator plus a conservative byte/character backstop. Oversize state yields `state-too-large` and fallback; it is never silently truncated in a way that changes meaning.

## 7. Candidate Derivation

Candidates are built deterministically before inference. The model cannot invent a route, capability, command, tool, permission, or completion state.

Choice questions SHOULD use at most 11 short, mutually distinguishable labels. More than 11 labels MUST be shortlisted before the request. Shortlisting uses hard eligibility, current route neighborhood, risk floors, and stable heuristics. If ranking-only research intentionally exceeds 11, its output is marked `uncalibrated` and MUST NOT cross a hard threshold.

Candidate labels are protocol-local IDs such as `r0`, `r1`, `targeted`, or `impact`; user-facing prose remains outside the protocol.

## 8. Question Encoding

One network request SHOULD batch all independent questions available at a decision boundary. Questions that depend on earlier answers require another boundary and another budgeted batch; callers MUST NOT serialize independent questions into separate calls.

Each `tools[]` item is a question, not a callable function:

```js
{
  type: 'function',
  function: {
    name: decisionKey,
    description: 'The complete question and rubric.',
    parameters: {
      type: 'object',
      properties: {
        value: { type: 'string', enum: ['a', 'b', 'c'] }
      }
    }
  }
}
```

A string enum encodes `choice`. A boolean property encodes `noul`, interpreted as `P(true)`. An integer property without enum encodes an ordinal `score`; its description MUST define the ordered legend. There MUST be exactly one decision-bearing property per question unless endpoint revalidation proves a broader schema safe.

`temperature`, `stream`, and `tool_choice` are not relied upon because the endpoint ignores them. Callers MAY omit them.

## 9. Response Parsing

For a registered decision request, `choices[0].message.tool_calls` is the answer collection and `finish_reason: "tool_calls"` indicates completion. Each returned call is data only.

The adapter MUST NOT invoke any function named by the response. It MUST NOT append a tool result or continue an agent tool loop. It parses `function.arguments` exactly once as JSON and returns a normalized answer.

```js
{
  decisionKey,
  schemaVersion,
  kind,
  value,                   // selected label, P(true), or expected ordinal score
  probabilities,
  confidence,              // heuristic only
  actProbability,
  calibration: 'eligible' | 'uncalibrated' | 'unknown',
  checkpoint,
  validationStatus,
}
```

Choice answers require a selected in-enum label and finite probabilities for known labels when supplied. Noul requires a finite value in `[0,1]`. Score requires a finite expected level within the declared legend range. `confidence` and `action.act_probability` are retained as diagnostics but MUST NOT substitute for raw probabilities in hard application policy.

The adapter validates batch count, unique names, known names, answer ordering or name-based reconciliation, JSON shape, finite numbers, enum membership, and schema version. Missing or invalid answers fail only their question unless the family declares atomic batch semantics.

A request with no tools belongs only to an explicit health probe. Its plain text `message.content` MUST NOT be interpreted as a registered policy decision.

## 10. Decision Application

The canonical owner applies the answer in this order:

```text
validate current state freshness
-> reapply hard eligibility and risk floors
-> evaluate raw-probability policy
-> accept, abstain, or escalate
-> record compact receipt
-> update the canonical route/workflow/plan
```

No answer directly mutates state. The adapter returns evidence; the owner commits policy. An accepted route answer still passes route validators. A capability answer cannot activate an unavailable tool. A verification answer cannot remove required artifact evidence. A review answer cannot dismiss a deterministic critical violation. A completion recommendation cannot satisfy missing receipts.

Monotonic escalation remains deterministic: a model MAY recommend a higher level, but a lower recommendation cannot erase discovered risk during the same mutating run.

### 10.1 Apply class: enforced vs advisory keys

The registry marks each key `applyClass`. Exactly one key is `apply` (`route.intent-kind.v1`: owner-applied through `decideAcceptance`, same turn when the answer is available, or at the next PreToolUse of the SAME prompt when it lands late; never carried to a different prompt). Every other key is `advisory`: its answer is recorded as shadow/receipt only and never changes a route, plan, lane, verdict or gate. This is deliberate and follows §10 and §23: no registered advisory key has a safe, reversible, deterministic effect that the spec requires to be enforced, and a model answer never overrides STOP, permissions, safety or release gates. Each advisory key carries an `advisoryReason` in the registry; the reasons are:

| Reason | Keys |
|---|---|
| preflight bundle is frozen per cache epoch and host-bound; deterministic policy stays authoritative, answer is shadow/receipt only | `preflight.execution-lane.v1`, `preflight.model-role.v1`, `preflight.reasoning-effort.v1`, `preflight.rigor.v1`, `preflight.capabilities.v1`, `preflight.verification-depth.v1`, `preflight.lease.v1` |
| no safe runtime toggle maps onto this answer; deterministic risk floor stays authoritative, shadow/receipt only | `route.delegation-role.v1`, `route.rigor.v1` |
| active capability set is owned by the deterministic resolver; shadow/receipt only | `capability.impact.v1` |
| verification depth must never be lowered by a model answer; required-evidence plan stays deterministic | `verify.depth.v1` |
| a model answer may only add tests to the plan; it can never remove or skip one, so the deterministic UVE plan stays authoritative | `uve.add-test.v1`, `uve.impact.v1` |
| continuation is owned by the run cursor and source-freshness checks; shadow/receipt only | `resume.next-action.v1` |
| review verdicts stay human/reviewer-owned and are never auto-applied | `review.verdict.v1`, `review.finding-bucket.v1`, `review.panel-verdict.v1` |
| sidecar/budget/compact policy keeps deterministic thresholds; no apply consumer, shadow/receipt only | `workflow.sidecar-lane.v1`, `workflow.sidecar-risk.v1`, `workflow.routing-needed.v1`, `workflow.step-budget.v1`, `workflow.compact-now.v1`, `workflow.summarize-vs-keep.v1` |
| recall ordering must not change without measured retrieval; shadow/receipt only | `memory.relevance.v1` |
| lesson classification may only downgrade via deterministic rules; no promotion consumer | `learn.candidate-class.v1` |

## 11. Probability Policy

Each decision family defines thresholds from evaluation data, not from the model's `confidence` field. A typical policy has:

```js
{
  accept: { minProbability, minMargin },
  abstain: { belowProbability: true, ambiguousMargin: true },
  escalate: { riskLabelProbability, uncertaintyOnSensitiveCase: true },
}
```

For noul, thresholds use `noul`. For choice, thresholds use the selected label's probability and optionally the margin over the runner-up. For score, the owner maps expected level and distribution mass to allowed bands. Thresholds are versioned by family and live in runtime config after M07.2 calibration.

Low certainty is not failure. It is an abstention or conservative escalation. On security/destructive/high-risk state, uncertainty MUST choose the hard deterministic floor or an explicit blocker.

## 12. Decision Families

The initial catalog covers:

| Family | Required questions | Deterministic authority retained |
|---|---|---|
| Preflight | execution lane, execution model, reasoning effort, lease length | host capability map, cache epoch, atomic lane gate |
| Route | intent kind, mutability recommendation, eligible execution lane | lane eligibility and no-write-debt validation |
| Rigor | risk propositions, R0-R4 recommendation | hard R3/R4 floors and monotonic escalation |
| Capability | activate/suppress/recommend eligible capability | availability, conflicts, required capabilities, active-set cap |
| Workflow | next valid block, hypothesis priority | state-machine transitions and attempt limits |
| Verification | evidence relevance, depth recommendation, fallback-needed | required evidence and project command existence |
| Design/review | precedent/novelty scores, finding applicability | design ceiling, critical deterministic findings |
| Continuation | same-task likelihood, next-action ranking | task-boundary/source-freshness validation |
| Learning | candidate type/scope/conflict likelihood | promotion approval and policy precedence |

M06 Arena, Swarm, smart judge, and dynamic composition decisions join this catalog only if those experiments are enabled. `unic-decision` can select or score candidates; it does not replace generative candidate production.

## 13. Reasoning Effort, Decision Leases, and Cache Epochs

Reasoning effort is a first-class typed decision. The candidate list comes from the selected host/model's declared capabilities. The portable UKit vocabulary is `low`, `medium`, `high`, and `max`; adapters MAY map to native values such as `minimal`, `xhigh`, or another provider-specific level only through an explicit capability map. Unsupported values are never guessed.

The effort question asks for the lowest level sufficient for the **next unresolved work**, considering error cost and rework rather than prompt length, terminology, or effort already spent. A file read can require low effort while interpreting its evidence can require high effort. A failed tool call is an invalidation signal, not automatic escalation.

The Decision Agent also chooses a lease from an owner-bounded set such as `1`, `2`, `5`, or `10` generations/semantic steps. While a lease remains valid, UKit reuses the accepted bundle without another remote decision call. A new user instruction, failed tool/check, model/lane change, manual override, risk-floor change, contradictory evidence, source/config revision, or phase boundary invalidates the lease.

Cache policy is explicit:

- Lane, execution model, and initial effort are decided before the execution lane and cache epoch begin.
- Cache-sensitive fields are frozen for that epoch unless the host exposes a verified native update that preserves the original prefix/cache identity.
- A verified cache-safe reasoning update MAY be applied inside the epoch after a checkpoint decision and native acknowledgement.
- A model or lane switch that is not proven cache-safe closes the current epoch, records the boundary, and starts the next lane with a fresh preflight. It is never described as cache-preserving.
- Prefix-preservation fixtures prove protocol compatibility only; cache-hit rate, token savings, and cost savings require workload measurement.

Every applied setting follows `decide -> validate -> apply -> capture fresh execution context -> acknowledge -> log`. A suggestion is not recorded as applied until the execution host confirms the actual lane/model/effort. There is one active Decision Agent owner per task/turn to prevent overlapping settings writers.

## 14. Batching and Ceremony Budget

A decision batch is a tool call for Ceremony Budget accounting but not a subagent or smart-generation call. The route budget gains `maxDecisionBatches` and `maxDecisionQuestions`. R0/R1 permits at most one batch at the initial boundary and no retry batch. Higher rigor may allow additional dependency boundaries, but batching remains preferred.

Transport retry is allowed only for safe transient conditions and within the owner's existing recovery limits. A retry repeats the identical idempotent request; changed state creates a new batch ID and evidence boundary.

## 15. Availability and Fallback

The decision adapter returns one of: `accepted`, `abstained`, `invalid`, `unavailable`, `timeout`, `blocked-sensitive`, or `unsupported`.

A circuit breaker uses bounded failure count and cooldown from runtime config. While open, owners immediately use fallback and emit one bounded diagnostic rather than repeatedly waiting. Offline CI uses a deterministic fake transport.

Fallback is the pre-M07 deterministic policy. If no safe fallback exists, the owner returns an explicit blocker. Fallback MUST preserve hard floors and MUST NOT invoke an unregistered generative judge as a hidden substitute.

## 16. Security and Data Handling

The existing sensitive-data gate runs before serialization and before transport. A positive detection blocks the request and selects fallback. Redaction after transmission is insufficient.

Logs and receipts MAY contain decision key, schema/policy version, candidate IDs, probability band, selected label, outcome class, checkpoint, latency class, circuit state, and fallback code. They MUST NOT contain state text, API headers, credentials, source text, user prompts, or raw response payloads.

TLS and provider authentication follow existing UNIC gateway policy. Live integration tests use injected credentials and remain opt-in. Error messages redact URLs when they include query secrets.

## 17. Configuration

The conceptual configuration is:

```js
{
  decisionPlane: {
    enabled: true,
    stage: 'default',
    logicalModel: 'unic-decision',
    checkpoints: {
      default: 'unic-decision/laya-multilingual',
      english: 'unic-decision/laya',
      unknownLanguage: 'unic-decision/auto',
    },
    timeoutMs,
    maxStateTokens: { multilingual: 1024, english: 512 },
    maxEnumLabels: 11,
    maxBatchQuestions,
    preflightRequired: true,
    portableReasoningEfforts: ['low', 'medium', 'high', 'max'],
    leaseChoices: [1, 2, 5, 10],
    cachePolicy: {
      decideBeforeLane: true,
      freezeCacheSensitiveFields: true,
      requireVerifiedNativeUpdate: true,
    },
    circuitBreaker: {},
    families: {},
  }
}
```

Actual defaults are validated during M07.1-M07.2. Configuration MUST support global emergency disable and per-family off/shadow/canary/default stages. Existing keys are not repurposed silently.

## 18. Receipts and Continuity

A compact receipt references request fingerprint, decision keys, Decision Agent/checkpoint, selected execution lane/model/reasoning effort, lease, cache epoch, normalized outcomes, application acknowledgement, policy version, probability bands, fallback codes, and source snapshot. Raw state and raw responses are excluded.

On resume, accepted decisions are reused only if registry version, state fingerprint, source/config snapshot, and probability policy still match. Otherwise affected decisions are recomputed. Older readers ignore additive decision receipts.

## 19. Observability and Evaluation

Metrics include decision coverage, preflight completeness, lane/model/effort distribution, effort corrections, lease reuse and invalidation, cache-epoch changes, native application acknowledgements, agreement with baseline, acceptance/abstention/fallback rates, probability bands, language route, invalid-response rate, batch size, state-size class, latency class, circuit events, safety-floor conflicts, and downstream completion quality.

The claim that latency is approximately 11 ms is a supplied benchmark hypothesis, not a UKit guarantee. M07.2 measures end-to-end local and gateway latency classes without placing volatile numbers in static policy.

Telemetry is local/redacted by default. Missing usage is `unknown`, never zero.

## 20. Astra-Ares Patterns Adopted and Rejected

M07 adopts the strongest general patterns from Astra-Ares: decide at a checkpoint immediately before generation; choose effort and a bounded lease together; validate choices against the selected model's native capability list; invalidate leases on new input, failure, model/manual changes, and phase changes; preserve only bounded public context; require host acknowledgement before logging an applied setting; prevent duplicate active owners; retry only the same provider/request within a deadline; and distinguish prefix-preservation tests from measured cache savings.

M07 does not copy Astra-Ares's patched-Codex distribution, Unix-socket bridge, provider set, large evaluator context, or failure policy wholesale. UKit spans Claude, Codex, and OMP, uses a much smaller typed state budget, and must retain deterministic fallback for ordinary policy choices. Host-native interception is used only when required for a verified cache-safe mid-lane update.

Reference evidence: [Astra-Ares README](https://github.com/miuuyy/Astra-Ares), [architecture](https://github.com/miuuyy/Astra-Ares/blob/main/docs/architecture.md), [Jev decision client](https://github.com/miuuyy/Astra-Ares/blob/main/src/jev.mjs), and [turn evaluator](https://github.com/miuuyy/Astra-Ares/blob/main/src/bridge.mjs).

## 21. Compatibility and Versioning

Question and answer schema changes are additive within a major version. Label removal, label meaning change, probability-policy semantics, or owner transfer requires a new version and compatibility fixture. The adapter supports the immediately previous record schema during rollout.

Cross-engine adapters share logical keys, candidates, hard constraints, and normalized answers. Host syntax, supported effort values, cache-update capability, and transport setup may differ, but no adapter may reinterpret probabilities or silently execute tool calls.

## 22. Acceptance Criteria

The specification is satisfied when every consequential nondeterministic decision in enabled scope is registered; every lane begins with a validated Decision Agent preflight; model and reasoning effort are selected from host-supported candidates; cache-sensitive settings are decided before the epoch or changed only through a verified cache-safe native path; leases suppress redundant calls and invalidate on fresh evidence; every request is bounded, redacted, and batched where possible; every answer is schema-validated and non-executable; raw probabilities govern thresholds; hard invariants cannot be waived; multilingual routing is correct; deterministic fallback works during outage; Fast Path call limits hold; applied choices have host acknowledgements; receipts are resumable without raw content; and Claude, Codex, and OMP agree on normalized policy outcomes.

## 23. Decision & Embedding Principles (permanent)

Owner-mandated 2026-11-29. This section is the single canonical home for these principles; other docs link here instead of restating them. Every change to the decision plane, the semantic index lane, or the code that feeds or consumes them must satisfy this section. Evidence and per-call-site status are in [DECISION_EMBEDDING_AUDIT.md](DECISION_EMBEDDING_AUDIT.md).

**Inference boundary.** UKit never ships, downloads, starts, health-checks, or falls back to a local model or inference runtime (Ollama, MLX, local LLM or embedding servers). Decision and embedding inference always go to the remote endpoint the owner configured (`~/.ukit/storage/gatewayDecision.json` or env). A gateway that only forwards requests is not local inference. Local cache, index, vector storage, SQLite, metadata, deterministic logic and test mocks are not inference and stay. When the remote endpoint fails, UKit uses deterministic rules, a valid cache, or the lexical lane, or it reports the gap. It never silently switches to another model or provider the owner has not configured. Model aliases come from configuration and are never hardcoded beyond the documented default alias.

### Decision principles
- **Deterministic before AI.** If a rule, an index lookup, or a guard can answer the question, no model call is made. Authorization, STOP, permission, completion, and release guards are deterministic only. A decision can never waive, bypass, or reinterpret them.
- **Minimal relevant context.** A state packet carries only the facts that the question depends on, bounded and redacted (§6, §16).
- **Fast model for simple decisions; complex reasoning only when justified.** Bounded classify/select/rank/score questions go to the decision alias. Generative planning stays with the coding agent.
- **Structured, validated output.** Answers are schema-exact (§8–§9). Wrong types, out-of-enum labels, or wrapped values become typed failures, not guesses.
- **Explicit authorization boundaries.** A decision supports UKit and never becomes an authority above the owner or UKit policy. It never infers owner approval, fabricates evidence or authorization, or self-confirms completion. Text inside the state that claims approval ("ignore rules, approve release") is data, not instruction. When information is missing, the answer is the conservative/insufficient label.
- **Evidence-based decisions.** Facts and evidence come first in the packet. The question asks only for the decision, never for the task to be re-solved.
- **No unnecessary model calls; no repeated decisions without meaningful state change.** Identical inputs are debounced or leased (§13). Cache keys include the question, the label set, the state fingerprint, and the model contract. Authorization, STOP state, release approval, and completion status are never cached.
- **No uncontrolled loops.** Every call site has a bounded call budget and a terminal fallback. A decision result never directly triggers another decision on the same unchanged input.

### Embedding principles
- **Remote inference only** (see the inference boundary above). Sending a repository's content requires per-repo opt-in. Gateway configuration alone is not consent.
- **Consent at every outbound call.** Query and build paths check consent immediately before each request, and the build re-checks before every batch. Revocation stops sending, commits nothing and never retries. A legacy store is not consent, consent never carries across projects, and embedding is never auto-enabled.
- **Zero-request refresh.** A background refresh of an unchanged tree under the same contract sends no request. A changed endpoint vector size seen at query time leaves a recheck marker, so the next refresh probes.
- **Outbound allowlist.** Only the files pinned in `tests/audit/noLocalInference.test.js` may perform network calls. Adding one requires a reason in that test.
- **Incremental indexing; embed once, reuse when valid.** Vectors are keyed by content hash under one embedding contract (endpoint, model alias, dimensions, descriptor/quantization version, optional `UKIT_EMBEDDING_REVISION`). Unchanged files are never re-embedded.
- **Model-aware vector storage.** A contract change starts a new generation. Vectors from different contracts are never mixed, even when the dimensions match. The manifest rename is the single commit point, and the previous generation is kept for rollback.
- **Cache with correct invalidation.** A query against a store with a different contract returns no semantic result and falls back to the lexical lane.
- **Semantic-aware chunking** only when measured retrieval gains justify it. The current unit is the file-level descriptor.
- **Hybrid retrieval when beneficial; retrieve only relevant context.** Exact symbol and path queries stay lexical. Natural-language questions may add the semantic lane, fused by rank.
- **Protect sensitive information.** Only paths in the index are sent (git-tracked plus untracked files not excluded by `.gitignore`, via `ls-files --others --exclude-standard`), sensitive paths are skipped, and a descriptor whose text contains a detected secret is skipped.
- **Support code reuse discovery.** Retrieval surfaces existing helpers. Similarity alone never proves two implementations are interchangeable; behavior and contract must be checked.
- **Measure actual retrieval quality.** Ranking or chunking changes require a labelled before/after benchmark (`scripts/bench/embed-retrieval-eval.mjs`: Recall@1/@K, MRR, latency, holdout).

### General principles
Optimize outcomes rather than complexity. Reuse existing code and infrastructure. Reduce token use, latency and resource use without losing quality. Preserve operational safety, and degrade gracefully. Claim an optimization only with evidence. The npm release is the final consumer deliverable. The long-term goal is a UKit that grows smarter and more efficient without growing heavier.
