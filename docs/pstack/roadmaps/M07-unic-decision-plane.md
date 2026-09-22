# M07 — UNIC Decision Plane

## Objective and User Value

After the core pstack-derived control plane is installed and evaluated, route every registered probabilistic AI decision through one low-latency typed-decision capability named `unic-decision`. Generative models continue to understand, write, and explain; `unic-decision` selects bounded policy outcomes from compact state so routing becomes faster, more consistent, auditable, and multilingual.

“Every AI decision” has an operational definition: every consequential nondeterministic choice that affects route, rigor, capability activation, workflow transition, verification depth, review disposition, escalation, or completion recommendation must be registered in the decision catalog and resolved by `unic-decision` when the decision plane is enabled. Token-level generation choices and deterministic code checks are not decision points.

## Existing Owner and Baseline

M01-M05 establish the canonical route, Ceremony Budget, capability policy, workflows, verification/completion contracts, compact state, and evaluation gates. UKit already has UNIC gateway detection, provider configuration, model tiers, and cross-engine adapters. M07 extends those owners after the core pstack roadmap is usable; it does not introduce a second router, policy table, verifier, completion gate, model-tier ladder, or state database.

The endpoint is OpenAI-compatible, but the model is not a chat/text model and its `tool_calls` are not executable tools. A thin typed-decision adapter translates existing owner questions to the protocol and returns normalized evidence to those owners.

## Scope and Non-Goals

M07 adds a logical model role named `unic-decision`, typed question/answer contracts, a bounded batched client, a decision registry, shadow comparison, confidence/probability policy, deterministic fallback, observability, and progressive enforcement across registered decision points.

M07 does not send unrestricted prompts, execute returned tool calls, feed decision answers back as tool results, replace hard safety policy, delegate code generation to Laya, or let a probabilistic answer authorize destructive/security-sensitive behavior. It does not call the English checkpoint for Vietnamese or mixed-language state.

## Entry Gate — After Core pstack Installation

M07 starts only after M01-M05 are implemented and the affected behavior has passed source/mirror parity, shadow/canary evaluation, rollback, and cross-engine conformance. M06 remains optional and does not block M07; any later M06 experiment must register its consequential choices with M07 before promotion.

Before implementation, revalidate the deployed UNIC endpoint and current Laya protocol against a non-production probe. Record supported model IDs, authentication mechanism, payload limits, response shape, timeout behavior, and whether the short alias `unic-decision` is accepted server-side. Never commit credentials or copy provider secrets into documentation, fixtures, telemetry, or generated templates.

## Architectural Boundary

The control flow is:

```text
existing owner builds bounded state + typed questions
  -> deterministic safety floors and candidate shortlist
  -> decision adapter batches eligible questions
  -> UNIC OpenAI-compatible /v1/chat/completions
  -> parse tool_calls arguments as final typed answers
  -> validate question/answer identity and schema
  -> apply probability policy and hard constraints
  -> existing owner commits the decision and receipt
```

The adapter advises or resolves only within choices the existing owner declares safe. Hard invariants remain deterministic code: permissions, sensitive-data gates, destructive-action barriers, schema validation, finite retry limits, monotonic escalation, write ownership, required completion evidence, and release policy. A model answer can raise caution or select among allowed options; it cannot waive a floor or invent an option.

## Logical Model and Checkpoint Resolution

UKit exposes one provider-neutral capability ID: `unic-decision`. Under the UNIC provider it resolves by configuration as follows:

| Input language state | Default checkpoint | Rule |
|---|---|---|
| Vietnamese or mixed/unknown | `unic-decision/laya-multilingual` | Default; bounded state up to the validated multilingual budget |
| Guaranteed English | `unic-decision/laya` | Optional optimization only when language detection is deterministic |
| Language cannot be classified safely | `unic-decision/auto` | Safe routing fallback |

The public logical name is stable even if checkpoints change. If the gateway accepts `model: "unic-decision"`, that alias may be configured as the resolved model; otherwise the adapter sends the explicit checkpoint ID. Provider identity must not leak into route semantics. Claude, Codex, and OMP consume the same normalized decision record.

## Typed Request Contract

`messages[-1].content` contains the compact decision state, not a conversational prompt. Multiple questions are batched in one request. Each `tools[]` entry is a question schema:

```js
{
  model: resolvedCheckpoint,
  messages: [{ role: 'user', content: boundedState }],
  tools: [
    {
      type: 'function',
      function: {
        name: questionKey,
        description: questionInstruction,
        parameters: {
          type: 'object',
          properties: {
            answer: { type: 'string', enum: ['short', 'distinct', 'labels'] }
          }
        }
      }
    }
  ]
}
```

The canonical question kinds are:

| Kind | Property schema | Normalized value |
|---|---|---|
| `choice` | string with enum | selected label plus per-label probabilities |
| `noul` | boolean | `P(true)` plus confidence |
| `score` | integer without enum | expected ordinal score, legend, and probabilities |

The real question belongs in `function.description`. Enum labels are short, distinct, and normally limited to 11 or fewer. Larger candidate sets are shortlisted deterministically before the request. The bounded multilingual state target is at most 1,024 tokens; the English-only target is at most 512 tokens, including question instructions and labels. Exact byte/token enforcement belongs to runtime config and tests, not prose estimates alone.

## Typed Response Contract

A successful response uses `choices[0].message.tool_calls[]`, one answer per question in request order. `function.name` must match the question key. `function.arguments` is parsed exactly once as a JSON string containing the final answer. It is never dispatched as a function and never returned to the endpoint as a tool result.

Normalized answers preserve the selected value, raw `probabilities` or `noul`, heuristic `confidence`, `action.act_probability`, resolved checkpoint, latency class, and validation status. Unknown fields are ignored only when additive and safe. Missing, duplicate, reordered, malformed, out-of-enum, non-finite, or schema-incompatible answers invalidate the affected question and invoke its declared fallback.

`finish_reason: "tool_calls"` means the decision batch is complete. A no-tools response is not used for registered decisions; plain `message.content` from the default noul path is accepted only by an explicit health probe.

## Decision Catalog

Every question has a stable key, owner, versioned schema, candidate derivation, hard floors, application policy, fallback, and telemetry class. Initial families are:

| Family | Example typed questions | Existing owner |
|---|---|---|
| Intent and lane | intent kind, execution mode among shortlisted lanes | task router/execution contracts |
| Rigor and risk | R0-R4 score, risk propositions, escalation recommendation | route policy |
| Capability policy | activate/suppress impact, design, TDD, review, subagent, smart tier | task router/route catalog |
| Workflow | next valid bug/issue block, hypothesis ranking | workflow policy/bug triage |
| Verification | depth among allowed levels, fallback-needed proposition | verification planner |
| Design/review | precedent strength, novelty score, finding applicability | context/impact/review policy |
| Continuation | same-task proposition, next valid resumable action | continuation/ledger |
| Learning | candidate classification and conflict likelihood | existing learning candidate flow |

Completion itself remains enforced by deterministic predicates. `unic-decision` may classify evidence relevance or recommend status, but cannot mark a mutation complete when required fresh receipts are absent.

## Probability and Confidence Policy

`confidence` is diagnostic only and must not be treated as calibrated accuracy. Hard application thresholds use raw label probabilities or `noul`. Choice margins may be used only after M07 evaluation demonstrates calibration for that question family. More than 11 enum labels is forbidden for threshold-based confidence; ranking-only experiments must be explicitly marked uncalibrated.

Each family defines `accept`, `abstain`, and `escalate` bands in runtime config after baseline measurement. Low probability, close alternatives, malformed output, or model unavailability produces abstention, not guessed certainty. Safety-sensitive ambiguity chooses the deterministic conservative floor or a genuine blocker according to the existing owner.

## Failure and Fallback Semantics

Timeout, network/API failure, unsupported model, authentication failure, invalid JSON, schema mismatch, missing answers, and out-of-budget state are explicit typed outcomes. They never become silent success.

Fallback order is owner-specific but never invokes another hidden AI judge:

```text
valid unic-decision answer
  -> deterministic existing policy/floor when unavailable or abstained
  -> explicit unsupported/blocker when no safe deterministic fallback exists
```

The fallback preserves current UKit behavior during rollout. It cannot lower a hard risk floor. Circuit breaking prevents repeated endpoint calls during an outage. R0/R1 Fast Path uses at most one batched decision request for its registered choices; failures must not create retry ceremony.

## Security and Privacy

The decision state is a purpose-built compact feature packet, not raw conversation or source. It contains bounded enums, booleans, scores, reason codes, file/symbol classes, and redacted summaries only when essential. Full prompts, source excerpts, command payloads, credentials, secret-like values, personal data, and unrestricted paths are forbidden. Existing sensitive-data scanning runs before transmission and fails closed.

Authentication is resolved from the established UNIC provider secret mechanism. Documentation and fixtures use placeholders. Telemetry records question keys, schema versions, outcome class, probability bands, model/checkpoint ID, latency class, fallback reason, and conformance result; it does not store state content or secret headers.

## Milestone M07.1 — Protocol Adapter and Contracts

Define decision batch/question/answer/receipt contracts, logical model resolution, bounded state encoding, schema validation, non-executable `tool_calls` parsing, timeout/circuit-breaker behavior, redaction, and deterministic mock fixtures. Add the adapter behind `off` with no route behavior change.

**Usable improvement:** UKit has one safe, testable interface to the typed-decision endpoint rather than ad hoc calls.

**Exit gate:** multilingual/English/auto resolution, batched questions, all response variants, malformed payloads, no-tools health probe, secret scanning, and deterministic fallback pass without executing a returned tool call.

## Milestone M07.2 — Decision Registry and Shadow Mode

Inventory every consequential AI/policy choice in M01-M05, assign stable question keys and owners, and register candidate derivation plus hard constraints. Run one batched shadow request at each eligible decision boundary while existing policy remains authoritative. Compare output, probability bands, latency, state size, and language behavior.

**Usable improvement:** maintainers can see exactly which decisions are covered and whether `unic-decision` improves consistency before enforcement.

**Exit gate:** the coverage audit has no unregistered consequential AI decision; shadow telemetry is redacted; Vietnamese and mixed-language fixtures use multilingual/auto; R0/R1 adds no more than one batch; endpoint failure leaves behavior unchanged.

## Milestone M07.3 — Bounded Decision Enforcement

Canary decision families in increasing risk order: intent/route suggestions, rigor/capability policy, workflow/verification, then design/review/continuation/learning classifications. Existing owners apply normalized answers only after deterministic candidate, probability, and invariant checks. Hard-risk floors and completion predicates remain authoritative.

**Usable improvement:** normal AI policy choices consistently use the fast typed model while generative models focus on implementation and explanation.

**Exit gate:** every canaried family beats or matches baseline quality within latency/cost gates; abstention/fallback is safe; hidden-risk fixtures escalate; no model answer bypasses permissions, security, evidence, or write ownership.

## Milestone M07.4 — Default Coverage and Cross-Engine Conformance

Promote `unic-decision` to the default decision capability for all registered AI decision points after M07.3 evidence. Enforce a development/CI guard that a new consequential AI decision must register a typed question or explicitly declare itself deterministic. Verify equivalent normalized outcomes and fallback semantics across Claude, Codex, and OMP installations.

**Usable improvement:** UKit gains one auditable decision plane without coupling execution to one generative model or duplicating control logic.

**Exit gate:** catalog coverage is complete; adapters agree; no legacy AI judge remains active outside the registry; outage rollback is proven; M06 experiments, when enabled later, consume the same decision plane.

## Source and Test Surfaces

Likely source owners are UNIC gateway/provider handling, `src/core/runtimeConfig.js`, `src/index/taskRouting.js`, execution contracts, route catalog, verification planning, continuation/ledger, diagnostics, and shipped adapter helpers. A cohesive `decisionClient`/`decisionProtocol` helper is permitted only as an I/O and normalization adapter consumed by those owners. It owns no route, safety, completion, or persistence policy.

Tests include protocol contract fixtures, mocked endpoint integration, language routing, batch ordering, probability policy, malformed/adversarial responses, timeout/circuit breaker, redaction, R0/R1 call count, owner-family behavioral fixtures, cross-engine temporary installs, and rollback. Live endpoint probes remain opt-in and must not be required for offline CI.

## Rollout and Rollback

Use `off -> shadow -> canary -> default` independently per decision family. Shadow is the first network-enabled stage. Canary selectors are family and task-class scoped. Rollback disables enforcement first, then calls if necessary; existing deterministic behavior remains usable without migrating state. Decision receipts are additive and ignorable by older readers.

A global emergency switch disables outbound decision calls. Family switches allow isolated rollback without disabling unrelated decisions. No release promotes default behavior without an outage simulation and proof that safety floors and completion remain correct.

## Trade-offs

A separate universal router would centralize calls but duplicate UKit owners and split authority, so it is rejected. Embedding endpoint calls directly in every owner would preserve ownership but duplicate protocol, redaction, and fallback logic, so a thin shared adapter plus owner-controlled questions is selected. Replacing deterministic policy with model output would maximize model coverage but weaken guarantees, so “all AI decisions” is implemented as complete registration of nondeterministic choices while deterministic invariants remain code.

## Risks and Mitigations

The first risk is treating typed `tool_calls` as executable calls; the adapter has no dispatch path and tests assert zero tool execution/feed-back. The second is model overreach into safety or completion; candidate sets and hard floors are enforced before and after inference. The third is availability coupling; shadow/canary rollout, one-batch Fast Path, circuit breaking, deterministic fallback, and offline tests preserve usable UKit behavior. Additional risks are multilingual misrouting, oversized state, uncalibrated confidence, and decision-catalog drift; mitigate with multilingual default, token/label validators, raw-probability gates, and CI coverage checks.

## Companion Implementation References

Update [`../CONTRACTS.md`](../CONTRACTS.md) with typed-decision contracts, [`../DEPENDENCY_GRAPH.md`](../DEPENDENCY_GRAPH.md) with the post-core M07 path, [`../IMPLEMENTATION_MAP.md`](../IMPLEMENTATION_MAP.md) with owner and test surfaces, [`../TEST_MATRIX.md`](../TEST_MATRIX.md) with protocol/coverage/outage cases, [`../MIGRATION_ROLLBACK.md`](../MIGRATION_ROLLBACK.md) with per-family stages, and [`../TASK_BREAKDOWN.md`](../TASK_BREAKDOWN.md) with M07.1-M07.4 tasks. [`../STATUS.md`](../STATUS.md) remains the compact execution board.
