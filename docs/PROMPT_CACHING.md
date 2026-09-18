# UKit Prompt Caching — canonical ruleset and vendor evidence

**Provenance:** distilled from `docs/archive/roadmaps/UNIC-CACHING-ROADMAP.md` (user proposal v1.0, 2026-09-13),
filtered through the orchestrator's adopt/adapt/reject/defer decisions (C16 plan §2). This file is
the UKit-canonical rules doc; the SHIPPED distillation for installed projects is a separate
artifact.

**Framework (binding):** UKit sessions call the **UNIC AI Provider exclusively** — gateway
`unicjsc.com`, model aliases `unic-lite` / `unic-code` / `unic-smart`. There is **no vendor
whitelist**, **no direct-vendor adapter**, and **no new router**. The per-vendor sections below
are hypothesis/reference sources only: they describe how each upstream vendor documents its own
caching, and are **never** statements of what UNIC guarantees. No UNIC cache contract, usage
schema, pricing pass-through, or route-affinity document exists; every statement about UNIC
behavior in this file is labeled `unknown` or `inferred`.

**Retrieved: 2026-09-13.** Every spec claim below was re-fetched from the vendor's official docs
on that date and carries its source URL plus this date.

## Overview

Caching is a **prefix match**: a provider reuses the computation of an input prefix when a later
request reproduces that prefix byte-for-byte. Consequences that shape this whole ruleset:

- Cache reuse is a *reported* signal, not a controllable one from UKit's side. UKit owns
  instruction rendering, skill/tool/keyword assembly, and hook-injected blocks — it does **not**
  own the transport to UNIC or the provider cache engine.
- `cache_read_input_tokens` (or the vendor equivalent) proves the provider *reported* a reuse; it
  never proves which layer (UNIC, gateway, or upstream backend) served it. Treat all caching
  benefit as **reported**, cause `unknown`.
- Three distinct mechanisms must never be conflated (roadmap §1.2): **provider prompt cache**
  (reuses input computation), **local tool-result cache** (host reuses a still-valid tool result),
  and **response cache** (application replays a stored answer — explicitly out of scope, roadmap
  §1.2/§2).
- Four distinct counts must never be conflated: **logical model turn**, **client HTTP attempt**,
  **tool execution**, **internal UNIC attempt** (the last is `unknown` from outside).

Because UNIC is the sole transport and its contract is `unknown`, the ruleset below is written so
that UKit improves determinism and prefix stability **within the content UKit controls**, without
depending on any caching behavior UNIC may or may not expose.

## Evidence labels

Every claim in this file carries one label from roadmap §2.6, plus the `checked` date
`2026-09-13`:

| Label | Meaning | How it is used here |
|---|---|---|
| `documented` | The vendor's official docs state it for a specific scope | Sufficient for a research note; **not** sufficient to claim the UNIC endpoint behaves this way |
| `measured` | A probe/benchmark plus raw usage verified it | Requires environment, time, and run count be recorded |
| `inferred` | A design conclusion drawn from available data | State the hypothesis and a falsifiable experiment |
| `unknown` | No evidence is clear enough | Kept `unknown`; **never** filled with a guessed number |
| `conflicting` | Sources or observations disagree | Both sides recorded plus a resolution step |

**`documented ≠ integration_verified`** (roadmap §2.6): a capability can be `documented = true`
for a vendor yet `integration_verified = false` for the UNIC route. The two states are never
merged. Any claim that a specific UNIC alias/protocol supports or passes through a cache option is
`unknown` until a UNIC-side probe or a UNIC contract states otherwise.

## Anthropic

*Label basis: official Anthropic docs, checked 2026-09-13. These are Anthropic API facts — what a
UNIC route backed by Anthropic would do is `unknown`.*

- **Mechanism:** explicit breakpoints — `cache_control: {"type": "ephemeral"}` on individual
  cacheable content blocks. A single top-level `cache_control` enables *automatic* caching (the API
  applies it to the **last eligible cacheable block** and advances it as the conversation grows).
  The only cache type is `ephemeral`. `documented`.
- **Breakpoint limit:** max **4** cache breakpoints per request; automatic caching consumes one of
  the four. `documented`.
- **Prefix order:** cached prefixes render `tools → system → messages`, and the cache includes the
  entire prefix up to and including the selected breakpoint. Place the breakpoint on the last block
  whose prefix stays identical across requests. `documented`.
- **Minimum cacheable length (per model):** 512 tokens (Fable 5.1, Mythos 5.1, Opus 5, Fable 5,
  Mythos 5); 1,024 tokens (Opus 4.8, Sonnet 5, Sonnet 4.6, Sonnet 4.5, Opus 4.1, Opus 4, Sonnet 4);
  2,048 tokens (Mythos Preview, Opus 4.7, Haiku 3.5); 4,096 tokens (Opus 4.6, Opus 4.5, Haiku 4.5).
  Shorter prompts are silently not cached — no error. `documented`.
- **TTL:** default **5 minutes**; an optional `ttl: "1h"` (1 hour) is available at extra cost. TTL
  is measured from the start of the reading/writing request; response-generation time counts
  against it; a cache read refreshes the lifetime at no extra refresh charge. `documented`.
- **Price multipliers (relative to base input):** 5-minute write **1.25×**; 1-hour write **2×**;
  read/refresh **0.1×**. Exception: Fable 5.1 and Mythos 5.1 cache reads are **0.025×**.
  `documented`.
- **Usage fields:** `usage.input_tokens` (uncached, after the last breakpoint),
  `usage.cache_read_input_tokens`, `usage.cache_creation_input_tokens`, and the nested
  `usage.cache_creation.ephemeral_5m_input_tokens` / `.ephemeral_1h_input_tokens`. Total input =
  `cache_read + cache_creation + input_tokens`. `documented`.
- **Practical check:** Anthropic exposes a Token Counting endpoint to measure an input before
  sending, useful for deciding whether an owned prefix even reaches a model's minimum cacheable
  length. `documented`.
- **UNIC implication:** whether the UNIC route accepts, forwards, or ignores `cache_control`, and
  whether it exposes these usage fields, is `unknown`.

Sources:
- https://docs.anthropic.com/en/docs/build-with-claude/prompt-caching
- https://docs.anthropic.com/en/api/messages
- https://docs.anthropic.com/en/docs/build-with-claude/token-counting
- https://docs.anthropic.com/en/docs/about-claude/pricing
- https://docs.anthropic.com/en/docs/about-claude/models/overview

## OpenAI

*Label basis: official OpenAI docs, checked 2026-09-13. Vendor-API facts; UNIC behavior `unknown`.*

- **Mechanism (generation-dependent):** for **GPT-5.6 and later**, implicit caching is automatic
  (OpenAI selects eligible boundaries — generally the latest eligible user/tool/initial
  developer-message boundary) **and** explicit caching is available via
  `prompt_cache_options: {"mode": "explicit"}` plus a `prompt_cache_breakpoint: {"mode":
  "explicit"}` content marker. Explicit-only mode supports up to **4** cache writes per request.
  Earlier models support only implicit caching. `documented`.
- **Minimum cacheable length:** **1,024** visible input tokens for GPT-5.6+ (hidden system content
  does not count). Earlier models have a threshold that varies with request settings (tools,
  images, schemas, reasoning effort, verbosity) — exact numbers `unknown`.
- **TTL / retention:** GPT-5.6+ uses `prompt_cache_options.ttl` with supported value and default
  **`"30m"`** (a reused entry stays eligible at least 30 minutes after its latest write or reuse,
  possibly longer). Earlier models use `prompt_cache_retention`: `in_memory` is typically active
  **5–10 minutes of inactivity** (up to ~1 hour); `24h` is usually around **30 minutes** (up to
  24 hours). Without Zero Data Retention the default is generally `24h`; with ZDR it is generally
  `in_memory`. `documented`.
- **`prompt_cache_key` semantics differ by generation:** on models before GPT-5.6 it is a stable
  key that helps route requests sharing a reusable prefix to the same cache (it influences routing
  but does not guarantee a hit). On GPT-5.6+ it is optional for routing and can instead separate
  cache accounting between users/customers/workspaces/sessions. Keys do not cross organizations or
  regional-processing boundaries. `documented`.
- **Pricing:** for GPT-5.6+, cached-input reads cost **0.1×** the normal input rate (a 90%
  discount) and cache **writes cost 1.25×** — the write cost is not an extra fee, those tokens
  simply use the cache-write rate instead of the ordinary input rate. Earlier models have
  model-dependent cached-input pricing and **no additional cache-write charge**. `documented`.
- **Usage fields — `conflicting`:** the prompt-caching guide names the cached-token usage under
  `input_tokens_details`, while the Chat Completions API reference names
  `usage.prompt_tokens_details.cached_tokens` and `usage.prompt_tokens_details.cache_write_tokens`.
  Both were fetched 2026-09-13; treat the exact field path as `conflicting` and resolve it against
  the raw response of the exact endpoint actually called (never assume).
- **UNIC implication:** whether UNIC forwards `prompt_cache_options`/`prompt_cache_breakpoint`/
  `prompt_cache_key`, and which usage schema it returns, is `unknown`.

Sources:
- https://developers.openai.com/api/docs/guides/prompt-caching
- https://developers.openai.com/api/docs/api-reference/chat/

## DeepSeek

*Label basis: official DeepSeek docs, checked 2026-09-13. Vendor-API facts; UNIC behavior `unknown`.*

- **Mechanism:** automatic and **best-effort** — "enabled by default for all users", no code
  change. Only input prefixes are cached, and a cached prefix is an **indivisible complete unit**: a
  request hits only when it fully reproduces a unit, so partial overlap does not count.
  `documented`.
- **Persistence:** units may be stored after input/output exchanges, when shared beginnings are
  detected across requests, and at fixed intervals for long inputs/outputs. Storage is temporary.
  A repeated common prefix is recognized and persisted **only after repeated requests** — the
  second request is not guaranteed a hit. `documented`.
- **Minimum cacheable size / granularity:** no numeric minimum token size is stated; the unit
  granularity is also unspecified. `unknown`.
- **TTL / eviction:** no numeric TTL or eviction SLA is stated. `unknown`.
- **Usage fields:** `prompt_cache_hit_tokens` and `prompt_cache_miss_tokens`. `documented`.
- **Pricing (per 1M tokens, USD):** `deepseek-flash` cache-hit **$0.003 off-peak / $0.006 peak**,
  cache-miss **$0.15 off-peak / $0.30 peak**, output **$0.60 / $1.20**; `deepseek-v4-pro`
  cache-hit **$0.022 / $0.044**, cache-miss **$0.66 / $1.32**, output **$1.98 / $3.96**. Peak is
  01:00–04:00 and 06:00–10:00 UTC, Monday–Friday. `documented` (rate card checked 2026-09-13).
- **Thinking mode + tools:** with `tools` present, `reasoning_content` **must be fully passed back
  to the API on every subsequent request, even turns with no tool call**; omitting it returns a 400
  error. Without tools, previous reasoning need not be resent (it is ignored). `documented`.
- **UNIC implication:** whether UNIC preserves `reasoning_content` across tool turns, and whether
  it returns `prompt_cache_hit_tokens`/`prompt_cache_miss_tokens`, is `unknown` — a host that drops
  those fields would break the round-trip even though DeepSeek documents them.

Sources:
- https://api-docs.deepseek.com/guides/kv_cache
- https://api-docs.deepseek.com/quick_start/pricing
- https://api-docs.deepseek.com/guides/thinking_mode

## GLM

*Label basis: official Z.ai/GLM docs, checked 2026-09-13. Vendor-API facts; UNIC behavior `unknown`.*

- **Mechanism:** **implicit** caching, "automatically triggered based on content similarity, no
  manual configuration required". No explicit cache create/manage/invalidate API is documented.
  `documented`.
- **Minimum cacheable size:** not specified. `unknown`.
- **TTL:** no numeric duration — the docs only say the cache "has reasonable time limits, will
  recalculate after expiration". `unknown`.
- **Usage field:** `usage.prompt_tokens_details.cached_tokens`. `documented`.
- **Pricing (per 1M tokens, USD):** cached input is a **separate per-model rate**, not a universal
  ratio — e.g. GLM-5.3 cached **$0.26** vs input **$1.4**; GLM-5 cached **$0.20** vs input **$1**;
  GLM-4.6/4.5 cached **$0.11** vs input **$0.6**; GLM-4.7-FlashX cached **$0.01** vs input
  **$0.07**. Storage is listed as "limited-time free" on the rate card checked 2026-09-13.
  `documented`.
- **Discount ratio — `conflicting`:** the caching guide's worked example states cached input is
  "generally charged at 50% of the standard input-token price" (0.01 → 0.005 per 1k), but the live
  pricing rate card shows GLM-5.3 at ~18.6% and GLM-5 at 20% of input. Do **not** treat "usually
  50%" as a vendor constant; the per-model rate card wins. `conflicting`.
- **Preserved thinking — `conflicting`:** roadmap §2.4 records a Preserved-Thinking difference
  between the Coding Plan and the standard API (`clear_thinking: false`, returning
  `reasoning_content` intact). The current Z.ai thinking page fetched 2026-09-13 documents
  `thinking.type` enabled/dynamic and `reasoning_content` in responses, and gives different
  `reasoning_effort` mappings for Coding Plan requests — but does **not** mention `clear_thinking`.
  Both sources recorded; resolve by testing the exact endpoint/plan in use.
- **UNIC implication:** whether UNIC returns `usage.prompt_tokens_details.cached_tokens`, and
  whether a Coding-Plan-vs-API thinking default applies behind an alias, is `unknown`.

Sources:
- https://docs.z.ai/guides/capabilities/cache
- https://docs.z.ai/api-reference/llm/chat-completion
- https://docs.z.ai/guides/overview/pricing
- https://docs.bigmodel.cn/cn/guide/develop/http/introduction
- https://docs.z.ai/guides/capabilities/thinking

## MiniMax

*Label basis: official MiniMax docs, checked 2026-09-13. Vendor-API facts; UNIC behavior `unknown`.*

- **Mechanism — two modes:**
  - **Passive caching:** automatic prefix caching, no cache-control parameter required. Supported
    on MiniMax-M3, MiniMax-M2.7 / M2.5 / M2.1 series. **Cache writes have no additional charge**;
    expiration is adjusted automatically with system load (no fixed TTL). `documented`.
  - **Explicit caching (Anthropic-compatible API):** `cache_control: {"type": "ephemeral"}` on
    cacheable blocks — tool definitions, system text, user/assistant text, tool-use blocks,
    tool-result blocks. Supported on MiniMax-M2.7 / M2.5 / M2.1 / M2 series. First-time writes
    incur charges. `documented`.
- **Prefix order:** `tools → system → messages`; static content before dynamic content. Up to **4**
  breakpoints are honored (only the latest 4 if more are supplied); the lookup examines up to
  **20** preceding blocks per breakpoint; one breakpoint triggers longest-prefix matching. Cache
  changes cascade (editing tools invalidates tools and later sections; editing system invalidates
  system and messages). `documented`.
- **Minimum cacheable size:** caching applies when input is **512 tokens or more**. For
  MiniMax-M3, inputs above **512k tokens** use long-context pricing, including cached tokens.
  `documented`.
- **TTL:** explicit caching entries last **5 minutes**; a successful cache hit refreshes that
  lifetime without an additional refresh charge. Passive caching has no fixed TTL (system-adjusted).
  `documented`.
- **Price multipliers (explicit):** cache write **1.25×** ordinary input; cache read **0.20×** for
  M2.7 variants and **0.10×** for the other listed models (e.g. M2.7: input $0.30, read $0.06,
  write $0.375 per 1M tokens). M3 example: input $0.60, cached input $0.12, output $2.40 per 1M.
  `documented`.
- **Usage fields:** Anthropic-compatible API returns `input_tokens`, `output_tokens`,
  `cache_creation_input_tokens`, `cache_read_input_tokens`; OpenAI-compatible API returns
  `prompt_tokens`, `completion_tokens`, `total_tokens`, `prompt_tokens_details.cached_tokens`.
  `documented`.
- **UNIC implication:** which MiniMax protocol (Anthropic-compatible vs OpenAI-compatible) a UNIC
  alias speaks, and whether passive or explicit caching is active, is `unknown`.

Sources:
- https://platform.minimax.io/docs/api-reference/text-prompt-caching.md
- https://platform.minimax.io/docs/api-reference/anthropic-api-compatible-cache.md
- https://platform.minimax.io/docs/api-reference/text-anthropic-api.md

## Non-items

Gemini is **intentionally not a separate research item** — roadmap §11 (intro) and PLAN §1
constraint 4 dropped it from the reference list, and Moonshot Kimi likewise leaves the list (the
earlier provider set is superseded). Neither is a UNIC guarantee or a whitelist entry; if a UNIC
alias is backed by either, it still flows through the generic UNIC contract and the same CTX
ruleset. No vendor-specific claims are recorded for them here.

## Unified ruleset

The ruleset core is the roadmap §6 rules, adopted with their canonical IDs **verbatim**. It is
vendored-independent: it holds whether or not UNIC exposes any cache capability, because it
governs content UKit itself renders.

### MUST — CTX-01 … CTX-10

| ID | Rule (roadmap §6.1, verbatim meaning) | Check | UKit application |
|---|---|---|---|
| CTX-01 | Same logical input and config produce the same segment bytes | Determinism fixture | UKit renders each owned block deterministically; no ordering that varies run-to-run |
| CTX-02 | Preserve instruction/user/tool roles and conversation order | Role/chronology invariants | Never move a user ask into system or reorder history to lengthen a prefix |
| CTX-03 | Keep all tool IDs and required native continuation state intact | Round-trip protocol tests | Never strip tool-call IDs or native reasoning/continuation fields to shrink a request |
| CTX-04 | Do not inject clock/random IDs into static instructions | Static-segment linter | Hook-injected static blocks carry no `date`/UUID/counter; volatile values go to the tail or outside model-visible content |
| CTX-05 | Every summary/compaction creates a new context epoch | Session event | Compaction is a decision with a cost; when it happens it starts a new epoch (roadmap §9.4) |
| CTX-06 | Never change data or code to match the cache | Content integrity test | Cache optimization never edits content semantics — correctness over prefix |
| CTX-07 | Do not self-send a field the adapter has not confirmed as supported | Capability validation | Optional cache params only when capability is verified; HTTP 200 is not proof (accepted-but-ignored is possible) |
| CTX-08 | Tool-result cache reuse only when freshness/dependency is valid | Invalidation test | Local reuse requires a valid freshness predicate and dependency fingerprint, never just a matching query |
| CTX-09 | Never treat missing usage as zero | Nullable usage contract | Missing cache counters are `null` + lowered coverage, never a reported miss |
| CTX-10 | Never exceed existing instructions/permissions to cut calls | Policy regression fixture | Reducing tool calls never means skipping a required check or test |

### UKit application note — `PROJECT_IMPORTANT.md` once-per-epoch rule

The project-owner instruction file is injected **once per context epoch** — at
`SessionStart` and again only when a compaction starts a new epoch (CTX-05). It is
never re-injected per turn, never cached across source edits (the inspector re-reads
the file each epoch), and its envelope renders stable deterministic bytes intended to preserve cacheable prefixes: fixed header/marker/footer, no clock values, hashes,
or session IDs in model-visible content. Honest-claims boundary: deterministic bytes
are the claim — nothing here asserts a provider-side hit, an elevated instruction
role, or parity between hook-capable hosts and pointer-only hosts.

### SHOULD — roadmap §6.2

- Rules carry a version and are not paraphrased on every request. **UKit:** versioned rule blocks.
- Skills have a short manifest; full content loads per task and stays stable within a phase.
  **UKit:** the skill-router loads task-scoped, not the whole kit.
- Tool order is normalized when the registry is built and held for the session; public tool names
  are not renamed casually. **UKit:** stable tool ordering per phase.
- Project facts are snapshotted per version; fast-changing data arrives as an update in the new
  turn under the correct role. **UKit:** volatile project state never rewrites static instruction.
- Prompt examples serve hard/error-prone behavior; none are stuffed merely to reach a cache
  threshold. **UKit:** examples are added for quality, not padding.
- Tool output offers concise/detailed or range/filter modes without cutting information needed for
  verification. **UKit:** truncation is explicit and expandable.
- Each rule has one owner; duplicates are removed at the source, never by rewriting all history
  every turn. **UKit:** deduplicate in the template, not the transcript.

### Never-do — roadmap §6.3

- Never sort messages or reasoning blocks alphabetically.
- Never trim code literals, signed content, or data where whitespace is meaningful.
- Never rewrite native reasoning/signature/encrypted continuation fields.
- Never move a user request into system to lengthen the stable prefix.
- Never promote untrusted documents/tool output to the developer/system role.
- Never hash one text and assume every occurrence shares the provider cache.
- Never add a timestamp just for logging — keep log metadata outside model-visible content.

### History boundary — roadmap §6.4

A coding session lays out as: tool registry (phase-selected tools) → developer/system versioned
base rules → developer/system project conventions → history (user ask, native tool calls, tool
results with source/snapshot, patch calls, check results, new user ask). The context compiler
**must not reorder history** to hoist "static" segments to the front: stability is applied within
valid role and chronology limits only.

### Correctness over prefix — roadmap §6.5

When project information changes mid-session, do not keep asserting the old version as current —
send the new version plus relevant data in a new turn. If an update contradicts project
instructions, replace the authoritative part and **accept the resulting cache invalidation**.
Correctness is more important than preserving a prefix.

## Runtime tool-call policy

Condensed from roadmap §10.1 — guidance, not a rigid N-tool rule, and not a default behavior
change (roadmap §10.1 itself requires A/B before enabling defaults). No "always at least N tools"
or "max N tools for every task".

1. Before calling a tool, decide which data is still missing to finish the request.
2. Reuse evidence already held if still valid; check the version before reuse.
3. Batch independent reads when the interface supports it.
4. For dependent actions, wait for the needed result before deciding the next step.
5. Prefer scoped queries with enough output to verify.
6. If a result was truncated or insufficient, widen deliberately.
7. On tool error, distinguish parameter error, transient error, and unknown state.
8. After a change, run the check appropriate to the risk and repo requirements.
9. When the completion condition is met, return the result — check further only for remaining
   specific risk.

The full §10 research matrix (tool interface, batching/parallelism, local tool-result cache,
programmatic orchestration, stopping/retry) is **not** a runtime prompt; it stays in the roadmap
for later cycles. Any local tool-result cache must satisfy CTX-08.

## Adoption matrix

Roadmap block → UKit decision, with a one-line reason. ADOPT/ADAPT rows ship; REJECT/DEFER rows
do not ship this cycle.

| Roadmap block | Decision | Reason |
|---|---|---|
| §6 CTX-01..10 MUST (+ §6.2 SHOULD, §6.3 never-do) | **ADOPT** | Vendor-independent ruleset core; canonical IDs kept verbatim for TASK-027/028 |
| §6.4 role/chronology boundary, §6.5 correctness > prefix | **ADOPT** | Audit constraints for UKit-owned surfaces; never reorder history or edit content |
| §2 vendor evidence + §2.6 evidence labels | **ADAPT** | Distilled + web-verified for 5 vendors; every claim labeled and dated; upstream ≠ UNIC guarantee |
| §3 Track A/B/C | **ADOPT** | UKit owns skill/markdown/hooks/templates — not the transport/runtime; no new runtime modules |
| §4.1 P2 / H01 stable-context (deterministic render, no clock/random IDs, stable ordering) | **ADOPT** | High-controllability, valuable even with zero UNIC telemetry |
| §10.1 short tool-call policy | **ADOPT** | Shipped as condensed guidance only; A/B required before any default change |
| §20 DoD (research part) | **ADAPT** | Folded into this doc's acceptance, not a standalone runtime gate |
| §5 architecture, §7 contract/config, §8 UNIC adapter | **DEFER** | Track B/C runtime the HOST harness owns; queued in `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` |
| §11 usage accounting (UsageRecord, cost engine, cache-hit rate) | **DEFER** | Needs a UNIC usage contract/rate card that does not exist; queued in `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` |
| §9.4 compaction threshold retuning | **DEFER** | UKit already ships compact plumbing; roadmap itself forbids retuning without measured data; queued in `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` |
| §12 benchmark runner + microbench/task suites | **DEFER** | Comparative benchmark runtime; queued in `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` |
| §17.1 new CLI commands (`ukit context audit/lint/diff/explain`, `ukit benchmark …`) | **REJECT** | UKit policy: no new commands — `ukit install` plus natural language is the whole surface |
| §1.2 response cache | **REJECT** | Distinct freshness/correctness problem; roadmap excludes it from MVP |
| §8.5 / ADR-10 model routing | **REJECT** | UNIC owns routing; UKit must not compete with or pin it |
| §4.1 H05 (full-skill loading noise) | **NO-OP (already built)** | skill-router already loads task-scoped skills only — loading every skill is not a UKit behavior to fix |
| §9.1–9.3 workload-specific cache policies | **DEFER** | needs measured usage/billing data — same evidence gate as §9.4; queued in `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` |
| §16 rollout, fallback, operations | **DEFER** | runtime rollout surface rides the deferred Track B/C layer; queued in `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` |

Deferred rows are collected in `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` so the next cycle
can pick them up without re-litigating; they are queued, not silently dropped. Meta roadmap
sections are process material, not deliverables: §13 (delivery phasing — superseded by this
cycle's PLAN/waves), §21–§23 (master/phase prompts and the day-1 schedule — consumed at planning),
§24 (open questions — answered where vendor-verifiable, UNIC-side stays labeled `unknown`),
§25 (sources — folded into the vendor sections above with links and checked dates).
