# UNIC Decision Guide — how to discover, bind, and call `unic-decision`

> Audience: any AI session or maintainer that needs a bounded typed decision
> (classify / select / rank / score) without reading implementation history.
> Normative contract: [docs/pstack/UNIC_DECISION_SPEC.md](UNIC_DECISION_SPEC.md).
> Implementation: [src/decision/client.js](../../src/decision/client.js) +
> `src/decision/protocol.js` + `src/decision/preflight.js`; installed-side
> adapter `.claude/ukit/index/unic-decision.mjs`.

## 1. What the model is — and is not

`unic-decision` is an **LLM-based typed-decision service** — owner direction
(2026-12-05): Luna through the UNIC gateway. A gateway probe on 2026-12-05 showed
the alias answering with model `gpt-6-luna` (~1.3 s round trip). Re-verify the
alias and observed model before claiming which model ran; record UNKNOWN when the
response does not expose it. Latency and token cost are real LLM costs, so call it
only for bounded semantic uncertainty, never for deterministic checks.

Historical: earlier docs described a local Lava/JEV model that was not an LLM.
That description is kept only as history — it is not the current service or a
migration target. `laya` inside checkpoint IDs is an API model identifier.

The split the whole decision plane is built on:

```text
generative model = understand, propose, implement, explain
typed decision model = select/rank/score bounded policy outcomes
deterministic code = validate, authorize, enforce invariants, complete
```

Use `unic-decision` for **bounded semantic decisions after deterministic
candidate derivation** — the model picks among candidates code already proved
eligible; it cannot invent a route, capability, permission, or completion
state. Do **not** send it generative work, and never let an answer override
hard safety, permission, verification, or completion rules — those stay
deterministic code.

Whether a call actually runs depends on the configured `decisionPlane.stage`
(`off | shadow | canary | default`), which ships as `default`
(`src/core/runtimeConfig.js`: `enabled: true, stage: 'default'`).
`enabled: false` is the global emergency disable, and an absent or malformed
stage resolves to `off` (the resolver fallback and kill switch). Families
inherit the global stage unless `decisionPlane.families.<f>.stage` is set.
`sidecar-decision` is always deterministic (no model call). An available model
is not evidence a given family is active; check the effective stage.

## 2. Checkpoints and language routing

| Checkpoint | Role | When it is used |
|---|---|---|
| `unic-decision` | sole checkpoint (all classes) | the only model — locked 2026-09-26: the provider swaps the backend (currently Luna) behind this single name, so UKit never routes per-language; Vietnamese, English, mixed, or unknown input all land here |

Legacy variant names (`unic-decision/laya`,
`unic-decision/auto`, `unic-decision/laya-multilingual`) appear in
`/v1/models` but are NOT the shipped route — `decisionPlane.checkpoints`
maps every class to `unic-decision`. A `model_not_found` response still
retries once on this same alias.

Routing is still classified deterministically for metadata (statePacket
`languageClass`): `classifyLanguage` scans the serialized state packet plus
question text — non-ASCII/non-letter → `'multilingual'`, no letters →
`'unknown'`, proven all-English → `'english'` — but `resolveCheckpoint` maps
every class to the single `unic-decision` model (locked decision; the
provider owns backend choice behind that name). A `model_not_found`
response retries once on the same alias — never a hard failure.

### Endpoint resolution (decision lane)

The decision plane resolves its own endpoint, independent of the engine's LLM
endpoint — a project pointing Claude/Codex/omp elsewhere still reaches UNIC:

1. Env: `UKIT_DECISION_BASE_URL` / `UKIT_DECISION_API_KEY`
   (`UKIT_DECISION_SCHEME` = `auth-token` Bearer or `api-key` x-api-key).
2. `~/.ukit/storage/gatewayDecision.json` → same env-style field names —
   user-level lane file (pattern `gateway<Lane>.json` for future lanes);
   seeded by `ukit install` with the full key set, edited via `ukit
   decision`; `ukit update` never overwrites user values.
3. `~/.ukit/storage/config.json` → `{"decisionGateway": {...}}` — second
   source for the same fields (the lane file wins field-by-field).
4. Default: `https://openai.unicjsc.com`; credential falls back to the shared
   UNIC token (`ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` chain) so an install
   already on UNIC needs zero extra config.

Live quirk handled: the endpoint appends an SSE `data: [DONE]` trailer to the
JSON body (sometimes glued with no newline); the client extracts the balanced
JSON object. Model answers use native arg names (`choice`/`noul`/`score`) —
the parser accepts those plus the schema's `value`.

## 3. API surface (real signatures)

Package side (`src/decision/`):

```js
export function createDecisionClient({
  config,
  transport = globalThis.fetch?.bind(globalThis),
  now = () => Date.now(),
  projectRoot,
  homeDir,
  env = process.env,
} = {})
```

Returns `{ requestBatch, healthProbe, circuitState }`. `transport` is a
fetch-compatible `async (url, init) => response` — inject a fake for offline
tests; the client performs no I/O beyond it. `requestBatch(batch)` takes
`{batchId?, boundary?, statePacket, questions, deadlineMs?}` and returns a
typed `DecisionBatchResult`; it never throws for transport-level failures.

```js
export function resolveCheckpoint(languageClass, config)
```

`languageClass` is `'english' | 'multilingual' | 'unknown'`; `config` is the
runtime config or the `decisionPlane` block itself. Returns the checkpoint
model id.

```js
export function encodeBatch({ model, statePacket, questions })
```

Builds the `/v1/chat/completions` request body `{model, messages, tools}`.
`temperature`, `stream`, and `tool_choice` are intentionally omitted — the
endpoint ignores them.

```js
export function parseBatchResponse(response, questions)
```

Parses `choices[0].message.tool_calls` into a normalized `DecisionBatchResult`.
Batch status: `'accepted'` (all valid) | `'partial'` (mixed) | `'abstained'`
(no tool calls) | `'invalid'` (malformed envelope or every answer invalid).

```js
export function classifyLanguage(text)
```

Returns `'english' | 'multilingual' | 'unknown'` — see §2.

```js
export function buildPreflightBatch({
  route = {},
  hostCapabilities = {},
  config = {},
  languageClass = 'unknown',
  taskBoundary = 'task',
} = {})
```

Builds the atomic preflight batch (lane, model role, reasoning effort, rigor,
capabilities, verification depth, lease) with candidates derived
deterministically from host capabilities, the route, and config. Returns
`{batch, candidateMap}`.

## 4. The typed `tool_calls` contract — data only

Each question is encoded as one OpenAI `tools[]` item — a function **schema**,
never a callable:

- `choice` → a `value` string property with `enum` over the candidate labels
- `noul` → a `value` boolean property, interpreted as `P(true)`
- `score` → a `value` integer property; the description defines the ordered
  legend

Exactly one decision-bearing property per question. Batch **all** independent
questions into one request; dependent questions wait for the next boundary.

In the response, `choices[0].message.tool_calls` is the answer collection and
`finish_reason: "tool_calls"` indicates completion. **Every returned call is
data only**: `parseBatchResponse` parses `function.arguments` exactly once as
JSON. The adapter MUST NOT invoke any named function, append a tool result, or
continue an agent tool loop. A request with no tools belongs only to an
explicit health probe; its plain `message.content` is never a policy decision.

Typed outcomes from `requestBatch`: `accepted | abstained | invalid |
unavailable | timeout | blocked-sensitive | unsupported`. A circuit breaker
(default: 3 consecutive failures, 30 s cooldown) short-circuits to
`unavailable`/`circuit-open`; fallback is the deterministic pre-decision-plane
policy, never an unregistered generative judge.

## 5. Configuration

```js
{
  decisionPlane: {
    enabled: true,
    stage: 'default',                // off | shadow | canary | default
    logicalModel: 'unic-decision',
    checkpoints: {
      default: 'unic-decision',
      english: 'unic-decision',
      unknownLanguage: 'unic-decision',
    },
    timeoutMs: 5000,
    maxStateTokens: { multilingual: 1024, english: 512 },
    maxEnumLabels: 11,
    maxBatchQuestions: 8,           // oversize batch -> `unsupported` -> deterministic fallback
    preflightRequired: true,
    portableReasoningEfforts: ['low', 'medium', 'high', 'max'],
    leaseChoices: [1, 2, 5, 10],
    circuitBreaker: { failureThreshold: 3, cooldownMs: 30000 },
    accept: { enabled: true, confidenceThreshold: 0.8, equivalenceMargin: 0.05, inline: true, hookInline: false },
    families: {},
  }
}
```

Auto Decision (V5-03/14) config toggles, default on for the safe set:

| Key | Default | Meaning |
|-----|---------|---------|
| `decisionPlane.accept.enabled` | `true` | Apply eligible recommendations (registry `applyClass: 'apply'`; today `route.intent-kind.v1`). `false` = shadow/receipts only. |
| `decisionPlane.accept.confidenceThreshold` | `0.8` | Minimum probability of the chosen label to apply. The accept question asks the model for an optional per-label distribution (`<key>#probabilities` in the combined `decide` tool, validated fail-closed, marked `uncalibrated`). Spec §7/§11: an `uncalibrated` answer is refused as `uncalibrated` (stated probability kept on the receipt as shadow evidence, no near-tie choice list); an answer with no probability is refused as `no-confidence`. Only `eligible` (calibrated) probabilities can apply. |
| `decisionPlane.accept.equivalenceMargin` | `0.05` | Owner-preference keys whose top two scores are within this margin are offered as a simple choice list (Recommended first) instead of auto-applied. |
| `decisionPlane.accept.inline` | `true` | On a cache miss the route helper (`route-task.mjs`) asks the gateway inline so the decision applies the same turn. `false` = cache-only everywhere. |
| `decisionPlane.accept.hookInline` | `false` | Opt-in: the hook (`skill-router.sh`) also asks inline, bounded by its remaining deadline and `hookInlineMs`. Off by default since 5.2.22 (V5-03 #460 A/B, `docs/release/evidence/v5-03-accept-ab-2026-12-09.json`): the gateway (1.7-3 s) rarely fits the 3 s hook deadline, so the inline ask delivered 0/4 same-turn while adding ~1.8 s to each prompt; cache-only (detached pass fills the cache, the next identical prompt applies it) delivered sooner. |
| `decisionPlane.accept.hookInlineMs` | `1500` | Upper bound (ms) for the hook's inline gateway ask (only with `hookInline: true`); the remaining hook deadline minus a publish reserve also caps it. |
| `decisionPlane.accept.preferences` | `{}` | Established defaults: decision key → saved value. Settles only a genuine tie (top two within `equivalenceMargin`) and only when the saved value is one of the tied options; the high-risk guard still applies. Applied with receipt reason `saved-preference`; otherwise the simple choice list is shown. |

Applied decisions and offered choice lists each append one reason row to `decisions.tsv`.
Keys touching publish, auth, data loss or destructive operations stay `applyClass: 'advisory'`
(registry validation rejects `apply` with such a constraint).

`stage` supports a global emergency disable plus per-family stages under
`families`. State packets are compact, redacted, deterministic serializations —
never raw prompts, diffs, secrets, or tool output — and oversize state fails
`state-too-large` instead of being silently truncated.

Registered family keys. Families inherit the global stage (shipped `default`)
unless `decisionPlane.families.<f>.stage` is set; the registry `rolloutStage`
field is registry metadata, not the effective stage. Deterministic policy stays
authoritative for safety, and every unavailable/timeout/invalid outcome falls
back deterministically:

- `decisionPlane.families.review.stage` — `review.verdict.v1`,
  `review.finding-bucket.v1`, `review.panel-verdict.v1`; producer
  `.claude/ukit/index/review-verdict.mjs` (findings in → verdict/buckets out).
- `decisionPlane.families.workflow.stage` — `workflow.sidecar-lane.v1`,
  `workflow.sidecar-risk.v1`, `workflow.routing-needed.v1`,
  `workflow.step-budget.v1`, `workflow.compact-now.v1`,
  `workflow.summarize-vs-keep.v1`; producer
  `.claude/ukit/index/sidecar-decision.mjs` (`.codex/settings.json`
  `smallTaskModel.decisionPolicy` sidecar decisions; always returns the
  deterministic answer at every stage, no transport).
- `decisionRuntime.vm.stage` — `runtime.node_route.v1`,
  `runtime.node_classify.v1` (VM decision nodes; omp-scoped, gated by the
  `decisionRuntime.*` flag family rather than `decisionPlane.families`;
  ships `shadow` = observed, deterministic stays authoritative. Stage `off`
  keeps classifyFn unset → zero calls, byte-identical deterministic
  escalation; the shipped `default` decisionPlane stage does call it
  where enabled). Producer `createVmClassifyFn` in
  `src/decision/runtimeDecide.js` (bounded route/classify question per
  unclassifiable event; answers are data only — `tool_calls` are never
  dispatched — and every failure mode escalates with a `fallbackCode`,
  never a hard failure). Node plans may declare a `question` block
  (`{decisionKey?, instruction?, candidates?}`; validated by
  `validateNodeQuestion` / carried through `planCompiler`).

## 6. Endpoint and auth — env indirection only

The endpoint and the credential are two separate chains (`resolveDecisionBaseUrl`
/ `resolveDecisionApiKey` in `src/core/gatewayProbe.js`, mirrored by the installed
adapter). The request goes to `<base URL>/v1/chat/completions`; `ANTHROPIC_BASE_URL`
is never read.

- URL: env `UKIT_DECISION_BASE_URL` → `~/.ukit/storage/gatewayDecision.json` →
  `decisionGateway` in `~/.ukit/storage/config.json` → default
  `https://openai.unicjsc.com`.
- Key: env `UKIT_DECISION_API_KEY` (+ `UKIT_DECISION_SCHEME`) → the same two
  files. There is **no further fallback**: Claude/engine credentials
  (`ANTHROPIC_AUTH_TOKEN` / `ANTHROPIC_API_KEY`, Claude `settings.json` env) are
  never read or forwarded (3.5.40 security fix). No dedicated key → the lane
  returns `unavailable` (`decision-key-unconfigured`) without sending any request.

| Scheme (`UKIT_DECISION_SCHEME`) | Header sent |
|---|---|
| `auth-token` (default) | `Authorization: Bearer <key>` |
| `api-key` | `x-api-key: <key>` |

**No literal API key ever appears in the repository** — env indirection only.
The sensitive-value gate also scans the serialized state packet before
transport and returns `blocked-sensitive` on a positive detection.

## 7. Usage examples

### curl (raw protocol)

```bash
# Prefer the installed adapter below: it applies the full resolver chain, so a
# shared token is never sent to an endpoint the client would not use.
: "${UKIT_DECISION_API_KEY:?set UKIT_DECISION_API_KEY or use the adapter}"
curl -sS "${UKIT_DECISION_BASE_URL:-https://openai.unicjsc.com}/v1/chat/completions" \
  -H "content-type: application/json" \
  -H "Authorization: Bearer $UKIT_DECISION_API_KEY" \
  -d '{
    "model": "unic-decision",
    "messages": [{"role": "user", "content": "{\"stateVersion\":1,\"taskClass\":\"bugfix\"}"}],
    "tools": [{
      "type": "function",
      "function": {
        "name": "route.rigor.v1",
        "description": "Pick the rigor level for the next work. Legend: r0 trivial, r1 simple, r2 standard, r3 risky, r4 critical.",
        "parameters": {
          "type": "object",
          "properties": {"value": {"type": "string", "enum": ["r0", "r1", "r2", "r3", "r4"]}}
        }
      }
    }]
  }'
```

Read `choices[0].message.tool_calls` as data — parse `function.arguments` once,
never dispatch it.

### Node (package side)

```js
import { createDecisionClient } from './src/decision/client.js';
import { buildPreflightBatch } from './src/decision/preflight.js';

const client = createDecisionClient({ config });
const { batch } = buildPreflightBatch({ route, hostCapabilities, config });
const result = await client.requestBatch(batch);
// result.status: 'accepted' | 'partial' | 'abstained' | 'invalid' |
//                'unavailable' | 'timeout' | 'blocked-sensitive' | 'unsupported'
// result.answers: normalized typed answers — evidence for the owner to apply
```

### Installed adapter (any engine, no src/ dependency)

```bash
node .claude/ukit/index/unic-decision.mjs --health-probe   # no-tools probe (only allowed no-tools request)
node .claude/ukit/index/unic-decision.mjs --fixture f.json # offline replay, zero transport
echo '{"statePacket":{...},"questions":[...]}' \
  | node .claude/ukit/index/unic-decision.mjs --root .     # live batch on stdin
```

```bash
# review family: findings JSON → verdict + per-finding buckets
cat findings.json | node .claude/ukit/index/review-verdict.mjs [--panel]
# workflow family: one bounded sidecar decision
node .claude/ukit/index/sidecar-decision.mjs --list
echo '{"context":{"targetPath":"src/x.js"}}' \
  | node .claude/ukit/index/sidecar-decision.mjs --decision safe-vs-risky-lane
```

Exit code is `0` for every typed outcome — the JSON `status` field carries the
truth; `1` only for usage errors or malformed input.

## 8. Cross-engine binding notes

`unic-decision` is a **logical capability**, orthogonal to the generation tiers
— like `vision`, it is not a lite/code/smart lane and returns typed decisions
only.

- **omp**: `.omp/config.yml` `modelRoles` binds generation tiers
  (`smol/default/slow`, plus `vision`). Do NOT put `unic-decision` into a
  generation role — it cannot produce prose. omp-side calls go through the
  installed adapter `.claude/ukit/index/unic-decision.mjs` (CLI above) or a
  task-agent that invokes it.
- **Claude Code**: programmatic via `createDecisionClient` in
  `src/decision/client.js` (package side) or the same installed adapter via
  Bash/CLI. Endpoint and auth resolve through the URL and key chains in section 6
  (not the session's `ANTHROPIC_BASE_URL`).
- **Codex**: same installed adapter — the protocol mirror is parity-locked to
  `src/decision/protocol.js` by `tests/index/unicDecision.test.js`, so all
  three engines share logical keys, candidates, and normalized answers.

No adapter may reinterpret probabilities or silently execute `tool_calls`.
Host syntax, supported effort values, and transport setup may differ; the
decision semantics do not.

## 9. See also

- [UNIC_DECISION_SPEC.md](UNIC_DECISION_SPEC.md) — normative contract (families,
  state packet, probability policy, leases, fallback)
- [src/decision/client.js](../../src/decision/client.js) — transport, circuit
  breaker, checkpoint resolution
- `src/decision/protocol.js` — offline-testable encoders/decoders
- `src/decision/preflight.js` — atomic preflight bundle + deterministic fallback
- [../GATEWAY.md](../GATEWAY.md) — gateway contract the endpoint rides on
