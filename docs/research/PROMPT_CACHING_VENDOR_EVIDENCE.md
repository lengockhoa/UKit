# UKit Prompt Caching — vendor evidence (research extract)

**Provenance:** extracted verbatim from `docs/PROMPT_CACHING.md` (DOC-206, 2026-09-19).
The canonical ruleset lives in `docs/PROMPT_CACHING.md`; this file holds the
per-vendor reference evidence only. Every claim carries a `checked 2026-09-13`
label from the original retrieval pass. Vendor facts are **never** statements of
what UNIC guarantees.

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
