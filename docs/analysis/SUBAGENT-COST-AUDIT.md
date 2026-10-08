# Sub-agent cost audit — UKit (C99, measurement only)

- Snapshot analyzed: `docs/analysis/subagent-cost-report.json` (schema `subagent-cost/v1`, generated 2026-10-08T10:20:23.893Z)
- Corpus: `~/.claude/projects/-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit` — 1,244 transcript files (57 main-session transcripts at the root, the rest sub-agent transcripts under `<session>/subagents/`), 318,121 lines, ~1.3 GB
- Window: all time (no `--since`/`--until` filter)
- Scope: audit only. No optimization, routing, agent, hook or runtime change is implemented in this cycle (SPEC §3).
- Analyzer reads **Claude Code transcripts only**; Codex and omp sessions are not in this corpus (telemetry gap, §17).

<!-- HEADLINE {"subShare":0.5202927910897303,"subUncachedShare":0.6791000798558045,"contextAmplification":3702.1339039459453,"duplicateContextRatio":0.06285266507006883,"avgCallsPerTask":30.193910256410255} -->

## 1. Executive Summary

Sub-agents consume the majority of model traffic in this corpus: 24,780 of 37,682 LLM calls (65.8%), 52.0% of all input-side tokens, and — because sub-agent traffic caches worse than the main thread — **67.9% of all uncached (billable-fresh) tokens** while producing 71.8% of output. Context amplification is 3,702× on paper (estimate-based, §6) — but this is not a waste ratio: the denominator is only the Agent-tool prompt argument (excludes the system prompt, tool schemas and CLAUDE.md a sub-agent loads itself), the numerator sums every call of multi-call agents (avg ~53 calls) and includes cache-served reads, so it mainly reflects calls-per-agent × context size ÷ prompt size. Fan-out is highly skewed: 77.2% of task turns spawn zero sub-agents, while a p90 turn spawns 9 and the worst turn spawned 127 agents / 1,132 calls. Duplicate static context between sibling agents is measurable but small (6.29% est of delegated-prompt paragraph tokens); the dominant waste pattern is **cache-locality failure**, not literal prompt duplication: 37.2% of all uncached tokens sit on one model (`deepseek/deepseek-v4.1-flash`) that recorded zero cache reads.

Q1..Q16 (every number below is from the snapshot; `est` = chars/4 estimate; `proxy` = labelled value proxy, not a measure of true agent value):

- Q1 Sub-agent share of total tokens: **52.03% of all input-side tokens** (1,324,849,341 / 2,546,353,445); **67.91% of uncached tokens** (560,762,379 / 825,743,356); additionally 71.79% of output tokens and 65.76% of calls.
- Q2 Average sub-agents per task (task = one main-session prompt turn, 1,248 turns): **0.95** mean across all turns including zero-agent turns; median **0** (77.2% of turns spawn none); among spawning turns p90 fan-out is 9, max 127.
- Q3 Average LLM calls per task: **30.19** (mean across all 1,248 turns incl. zero-call turns); median **2**; p90 = 67; p99 = 512 calls per turn.
- Q4 Context amplification: **3,702.1×** overall (sum of sub-agent input-side tokens ÷ sum of sub-agent delegated-prompt `est` tokens; estimate-based, §6; not a waste ratio — dominated by per-call context re-reads, about half of the numerator is cache-served; see §6 caveat); by type ranges from 911× (claude-code-guide) to 17,655× (fork).
- Q5 Duplicate tokens: **6.29%** (est) of measured delegated-prompt paragraph tokens are duplicates across agents (19,972 of 317,759 est tokens; within-turn 4.38%, cross-turn 1.91%). This covers only ≥200-char paragraphs of initial delegated prompts — a small slice of total context, not 6.29% of all 560.8M sub uncached tokens.
- Q6 Cache hit rate (hit = cacheRead ÷ inputSide): main **78.31%**, sub **57.67%**, corpus-wide **67.57%**. Worst sub type: ukit-vision-analyst 1.6%; best: claude-code-guide 85.1%.
- Q7 Costliest agent type: **feature-implementer** — 847.1M input-side tokens (63.9% of sub input-side), 408.0M uncached (72.7% of sub uncached), 14,026 calls across 274 agents.
- Q8 Worst cost/value (proxy: lowest outputPerInput with meaningful volume): **fork** — output/input-side 0.0047 (0.47%), amplification 17,655×, 4 agents averaging 103 calls each; close second **ukit-vision-analyst** — 0.0053 output/input with 98.4% of its input-side uncached (1.6% cache hit). Lowest parent-reuse proxy: handoff-planner finalRefRatio 0.0011. All three are proxies, not measured value.
- Q9 N+1 pattern (≥3 sequential same-type small-prompt agents in one turn): **22 turns flagged** (ids capped at 20 in the snapshot); concentrated in sessions `2106a6b7…` (6 turns), `37b1b3b1…` (3), `e55678e3…` (3), `b62552dc…` (4).
- Q10 Retry/orchestration loops: **4 retry turns** (same agentType + promptHash spawned ≥2× — all in session `b62552dc…` turns #34–37, immediately after the costliest turn #33) and **32 turns with ≥5 agents of the same type** (ids capped at 20). Retry inference is heuristic; server-side retries are invisible (§17).
- Q11 Removable / convertible: measured candidates — (a) 3,592 calls on non-caching `deepseek-v4.1-flash` carrying 306.8M uncached input tokens (37.2% of all uncached) → reroute to a caching model or enable provider caching; (b) 22 N+1 turns + 32 repeated-type loop turns → batch into one agent or replace with scripts where deterministic; (c) 394 handoff-planner agents averaging 6.4 calls each with finalRefRatio 0.0011 → consolidate into fewer planning calls; (d) ukit-small-task-maintainer chores (475 calls, 3.6M uncached) → shell scripts where deterministic; (e) bounded classify/select/rank/score decisions → `unic-decision` (local) only under the limits in §13; nothing observed qualifies for wholesale removal.
- Q12 Needs smaller context: **feature-implementer** dominates (63.9% of sub input-side; sub calls average 53.5k input-side tokens vs 94.7k main, but feature-implementer turns show single agents accumulating 100–800 calls of growing context, e.g. top agent 266 calls / 26.4M uncached). Also fork (60.7% hit rate, 17.7k× amplification) and code-reviewer (55.7% hit rate).
- Q13 Over-modelled (proxy evidence): **ukit-vision-analyst** was routed to a text-only non-caching model for 6 of its 7 heavy calls (§9) — a capability/cost mismatch; **claude-code-guide** (2 agents, 16 calls), **Plan** (5 agents) and **fork** (4 agents) are niche lanes whose per-type volume cannot justify generic optimization (but also cost little).
- Q14 Achievable call reduction with quality kept: **est 15–35%** (assumptions §14: N+1 batching, retry de-dup, planner consolidation, scriptable chores; zero quality loss assumed where a human reviews outputs — unproven).
- Q15 Achievable raw input-side token reduction: **est 10–25%** (assumptions §14: fewer redundant calls, smaller implementer contexts, unchanged per-call prompt sizes otherwise).
- Q16 Achievable uncached-token reduction: **est 30–50%** (dominated by converting deepseek-v4.1-flash traffic and feature-implementer cache locality to cache reads; latency NOT MEASURABLE end-to-end — only per-call timestamp-gap proxy; quota reduction is unmeasurable — no price table, express via uncached-token proxy).

Headline numbers (exact, embedded above in the `<!-- HEADLINE -->` marker): subShare 0.5203 · subUncachedShare 0.6791 · contextAmplification 3702.13 · duplicateContextRatio 0.0629 · avgCallsPerTask 30.19.

## 2. Architecture observed

- **Two-tier runtime.** 57 main-session transcripts carry the orchestrator (depth 0). Sub-agents run as separate transcripts (`<session>/subagents/agent-<id>.jsonl`) attributed to a parent turn through the Agent `tool_use` id; 1,188 sub-agent transcripts were linked (117 records — 0.37% of calls — had no parent link and fall back to `<session>#unattributed`).
- **Nesting exists.** byDepth: depth 0 = 12,902 calls / 1,221.5M input-side; depth 1 = 22,672 / 1,150.0M; depth 2 (sub-agent spawning sub-agents) = 2,108 calls / 174.9M input-side with a 70.8% cache hit rate. No depth > 2 observed.
- **Eleven agent types** carry traffic (by input-side, sub-agents only): feature-implementer 847.1M, handoff-planner 136.2M, code-reviewer 119.1M, general-purpose 77.1M, fork 47.1M, bug-debugger 37.7M, Explore 37.2M, ukit-small-task-maintainer 11.4M, Plan 6.2M, ukit-vision-analyst 5.2M, claude-code-guide 0.65M.
- **Many models behind one runtime.** 22 distinct `message.model` values appear, including `swe-2-medium` (11,679 calls), `glm-5.3-flash` (4,913), `deepseek/deepseek-v4.1-flash` (3,592), `gpt-6.1-sol` (2,195), `claude-sonnet-5-5` (2,000), `deepseek-flash` (1,650), `glm-5.3` (1,317), `swe-2-high` (3,071), `swe-2-max` (1,330). The agent *type* recorded in meta.json and the *model* that actually served a call are independent — e.g. all 7 heavy sub-agent calls were typed ukit-vision-analyst/fork but served by `deepseek-v4.1-flash` or `claude-sonnet-5-5` (§9). Provider/gateway id is not recorded (§17).
- **Orchestration patterns visible in the data:** long-lived single agents accumulating hundreds of calls (top agent: 266 calls, 26.4M uncached — the agent's context grows every call); herd fan-out (127 agents in one turn); sequential small-agent chains (N+1, 22 turns); repeated identical re-spawns (4 retry turns); and a niche-lane tail (Plan/claude-code-guide/fork with ≤5 agents each).

## 3. Telemetry methodology

- **Source and reading.** `reader.mjs` streams every `*.jsonl` (main at corpus root; sub-agents under `<session>/subagents/`) line-by-line via readline; files are never loaded whole. Assistant records dedupe by `message.id` → `requestId` → `uuid`, last record wins (streaming chunks carry growing usage): 40,317 duplicate ids were collapsed. 149 zero-usage records are kept with `zero:true` but excluded from call counts. 0 malformed lines; 0 missing meta.json.
- **Task unit (chosen default, SPEC §14):** one user task = one main-session prompt turn (non-sidechain `user` record with text content). 1,248 turns total. Session-level averages would hide fan-out; the turn is the finest unit that still owns sub-agents.
- **Definitions used everywhere in this doc:**
  - `input-side` = `input_tokens + cache_read_input_tokens + cache_creation_input_tokens` (everything the model read).
  - `uncached` = `input_tokens + cache_creation_input_tokens` (fresh, billable-above-read input).
  - **Cache hit rate = cacheRead ÷ inputSide** (share of read tokens served from provider cache).
  - **`avgCallsPerTask`** = total valid LLM calls ÷ total task turns (1,248), i.e. the mean across **all** turns including zero-call turns; the median (p50, nearest-rank) is reported alongside (2 calls).
  - **`contextAmplification`** = Σ(sub-agent call input-side tokens) ÷ Σ(sub-agent delegated-prompt `promptTokensEst`), where `promptTokensEst = ceil(chars ÷ 4)` of the parent's Agent-tool `prompt` argument. It is **estimate-based** (chars/4, not tokenizer counts) and measures cumulative context volume relative to the one-time delegation size; a large value means the agent re-read far more context than it was handed.
  - **`duplicateContextRatio`** = est tokens in ≥200-char delegated-prompt paragraphs whose sha1 hash appears in ≥2 different agents, counting all occurrences beyond each agent's first, ÷ total est tokens of all such paragraphs. Within-turn and cross-turn splits reported separately.
  - `finalTokensEst` / `finalRefRatio` are **proxies** for agent value: final assistant message size (est), and the fraction of its word-5-gram hashes reappearing in the parent's next assistant text. The analyzer itself labels these `proxy; not a measure of true agent value`.
  - Latency is the assistant-timestamp gap to the preceding record (approximate; no native latency telemetry — e.g. Plan's p50 of 16 ms shows measurement noise, not real latency).
- **Percentiles** are nearest-rank on ascending sort; empty sets → `null` (unknown is never reported as 0).
- **Privacy.** Prompt text and agent descriptions never leave the corpus: only sha1-12 hashes + chars/4 sizes are emitted. Verified for this snapshot: no report key named prompt/description; grepping 5 sampled meta.json description strings against the JSON snapshot and the rendered markdown returns 0 hits.
- **UKit observability adds no signal (expected, now confirmed).** `.ukit/storage/observability/` contains only ingest cursors, a projection pointer and hook-latency segments (writer `ingest-hook-latency`, `semantic_name: "tool.completed"`, payload: operation/name/tool_name/outcome/duration_ms — no token fields). `node bin/ukit telemetry usage` reports `Readiness: no_data (no_usage_records)` after scanning 13,568 records, with every token category (fresh/cache_read/cache_write, model vs subagent) at 0 records. **Conclusion: UKit's own telemetry cannot measure token cost today; Claude Code transcripts are the only token source** — and they cover Claude Code sessions only. Codex/omp transcripts are not read by this analyzer (gap, §17).

## 4. Main vs Sub-agent

| Group | Calls | Input | Cache read | Cache write | Output | Uncached | Input-side |
| --- | --- | --- | --- | --- | --- | --- | --- |
| main (depth 0) | 12,902 | 254,447,488 | 956,523,127 | 10,533,489 | 6,663,681 | 264,980,977 | 1,221,504,104 |
| sub (depth ≥1) | 24,780 | 556,283,153 | 764,086,962 | 4,479,226 | 16,962,061 | 560,762,379 | 1,324,849,341 |
| all | 37,682 | 810,730,641 | 1,720,610,089 | 15,012,715 | 23,625,742 | 825,743,356 | 2,546,353,445 |

| Share | Value |
| --- | --- |
| sub of input-side | 52.03% |
| sub of uncached | 67.91% |
| sub of output | 71.79% |
| sub of calls | 65.76% |

Reading: sub-agents are not a side channel — they are the majority of traffic and an even larger majority of *fresh* tokens, because their cache hit rate (57.67%) trails the main thread's (78.31%). Per call, sub-agents read less (53.5k input-side vs 94.7k main) but a bigger fraction of it is fresh (22.6k uncached vs 20.5k main per call).

## 5. Fan-out

- 284 of 1,248 turns (22.8%) spawn ≥1 sub-agent; 964 turns (77.2%) spawn none. Mean sub-agents per task (incl. zero) 0.95; median 0.
- Histogram (agents per turn → turns): 1→141, 2→83, 3→14, 4→6, 5→2, 6→2, 7→1, 8→5, 9→3, 10→2, 11→5, 12→2, 13→3, 14→2, 15→2, 16→2, 17→1, 25→2, 27→1, 41→1, 57→1, 59→1, 112→1, 127→1. p90 = 9; max = 127.
- The tail dominates: the top-3 turns by uncached tokens account for 20.4% of *all* uncached tokens in the corpus; the top-10 turns account for 38.9%. Optimizing the tail, not the median turn (p50 = 2 calls), is where the tokens are.
- Extreme single turns double as orchestration smells: 112- and 127-agent turns are herds, not pipelines (§9, §12).

## 6. Context amplification

- **Overall: 3,702.1×** (estimate-based). Sub-agents were delegated ≈357.9k est prompt tokens in total, then read 1,324.8M input-side tokens while executing — a 3,702× ratio of cumulative context volume to delegation size.
- How computed: Σ(sub input-side) ÷ Σ(sub `promptTokensEst`), with `promptTokensEst = ceil(chars/4)` of the Agent-tool prompt. Both per-call context (system + tools + transcript growth) and multi-call execution inflate the numerator; the denominator is one-time. Treat the absolute value as an order-of-magnitude indicator, not an exact multiplier.
- By type (input-side ÷ prompt est; estimate-based):

| Type | Amplification |
| --- | --- |
| fork | 17,654.9× |
| feature-implementer | 7,012.5× |
| Explore | 6,278.1× |
| bug-debugger | 3,777.2× |
| ukit-vision-analyst | 3,351.0× |
| general-purpose | 2,485.7× |
| Plan | 1,740.7× |
| handoff-planner | 1,573.5× |
| code-reviewer | 1,425.4× |
| ukit-small-task-maintainer | 984.2× |
| claude-code-guide | 911.0× |

- Interpretation: amplification is dominated by *transcript growth inside long-lived agents* (fork: 4 agents × 103 calls each) rather than by large delegations. feature-implementer combines many agents with long lives (avg 51.2 calls/agent).

## 7. Duplicate context

- Duplicate-context ratio: **6.29%** (est) — 19,972 est duplicate tokens out of 317,759 est measured segment tokens. Within-turn duplicates 4.38% (13,916 est); cross-turn 1.91% (6,056 est).
- **Measurement limit (important):** this covers only ≥200-char paragraphs of the *initial delegated prompt*. It does not observe tool outputs, attachments, or per-call system scaffolds, so it is a lower bound on real duplication and must not be read as "6.29% of all sub tokens are duplicates".
- Top repeated segments (hash only — no text is stored; `t` = est tokens of one occurrence):

| Segment hash | est tokens | Distinct agents | Agent types |
| --- | --- | --- | --- |
| 7460c3558c75 | 86 | 25 | handoff-planner |
| ae0cab4142e8 | 89 | 13 | code-reviewer |
| 53ec7fb0565d | 74 | 14 | feature-implementer |
| d02ad883e710 | 111 | 7 | handoff-planner |
| 1c229423456b | 103 | 7 | handoff-planner |

- Reading: the repeated blocks are small (74–111 est tokens) but recur across up to 25 sibling agents — shared boilerplate in delegation templates. Because sibling agents of one turn run in separate contexts, each re-pays these tokens fresh unless the provider caches them; the bigger lever is §8 (cache locality), not literal deduplication.

## 8. Cache effectiveness

- Definition: hit rate = cacheRead ÷ inputSide.
- Main **78.31%** (956.5M / 1,221.5M) · sub **57.67%** (764.1M / 1,324.8M) · overall **67.57%**.

| Type | Hit rate | Cache read | Input-side |
| --- | --- | --- | --- |
| claude-code-guide | 85.1% | 555,392 | 652,296 |
| bug-debugger | 84.9% | 31,972,051 | 37,658,921 |
| Plan | 84.5% | 5,231,055 | 6,188,365 |
| Explore | 78.9% | 29,385,313 | 37,222,689 |
| general-purpose | 72.8% | 56,148,020 | 77,092,280 |
| handoff-planner | 72.5% | 98,777,428 | 136,198,162 |
| ukit-small-task-maintainer | 68.6% | 7,820,684 | 11,399,428 |
| fork | 60.7% | 28,590,076 | 47,085,652 |
| code-reviewer | 55.7% | 66,337,687 | 119,054,561 |
| feature-implementer | 51.8% | 439,187,311 | 847,139,779 |
| ukit-vision-analyst | 1.6% | 81,945 | 5,157,208 |

- **The dominant finding:** by model, `deepseek/deepseek-v4.1-flash` recorded **zero** cache reads across 3,592 calls and 306,773,521 fresh input tokens — **37.2% of all uncached tokens in the corpus** (12.0% of input-side) — while comparable-volume models using the same transcripts cache well (`glm-5.3-flash`: 94.9% hit on 371.0M input-side). Models reporting zero cache reads in total carry 37.3% of all uncached tokens.
- `swe-2-medium` (11,679 calls, 628.9M input-side) caches at only 44.3% — the largest single cache-upside pool after deepseek. depth-2 (nested) traffic caches at 70.8%, better than depth-1 sub-agents overall (57.67%).
- If sub traffic hit the main thread's 78.31%, sub uncached would drop from 560.8M to ≈287.5M — a corpus-wide uncached reduction of ≈33% with zero behavioral change (estimate; assumes provider cache behaves identically across the fleet, unverified — provider ids are not recorded).

## 9. Retry/loop waste

All three flags are heuristics over the initial delegated prompt; a flag means "pattern present", not proven waste (§17):

- **N+1** (≥3 sequential same-type agents with small prompts, each starting after the previous ends): **22 turns** (list capped at 20). Example clusters: `2106a6b7…` turns #4/#7/#9/#13/#17/#19; `b62552dc…` #24/#34/#35/#36; `e55678e3…` #4/#7/#14.
- **Retry loops** (same agentType + identical prompt hash spawned ≥2× in a turn): **4 turns** — all `b62552dc…` #34–#37, i.e. the same session as the corpus-costliest turn (#33, 82.0M uncached). The costliest task in the corpus is followed by repeated re-spawns of the identical delegation.
- **Repeated-type loops** (≥5 agents of one type in a turn): **32 turns** (list capped at 20).
- **Heavy calls** (input-side ≥250k, output ≤2,000 — sub-agents only): 7 calls, 0.028% of sub calls — 6 typed ukit-vision-analyst (session `e1fee6fe…`), 1 typed fork (session `b8ab9148…`). A one-off, non-reproducible executor raw scan (not in the committed snapshot or analyzer) across all transcripts (main + sub) found 12 calls ≥250k input-side total, 8 sidechain + 4 main-thread; the largest single call read 902,433 fresh input tokens and emitted 1,384 output tokens. All 7 heavy sub-agent calls were served by non-caching or cold-cache models (`deepseek-v4.1-flash`, or `claude-sonnet-5-5` writing 277,486 cache tokens with 4 fresh input — a cold-start write).
- Cost quantification for retry turns is possible but bounded: the 4 retry turns and 22 N+1 turns are individually visible in `topTurns` (e.g. `2106a6b7…#4`, `37b1b3b1…#4` rank in the corpus top-10). The per-turn waste share (how much of a flagged turn's tokens a batched or deduped run would avoid) is **not measurable** from transcripts alone — it needs a controlled re-run (§16).

## 10. Agent value

Value is proxied only — `valueProxy` fields are labelled by the analyzer as "proxy; not a measure of true agent value":

| Type | Calls/agent | Output ÷ input-side | Final msg est tokens | finalRefRatio |
| --- | --- | --- | --- | --- |
| feature-implementer | 51.2 | 0.0125 | 211 | 0.0259 |
| handoff-planner | 6.4 | 0.0135 | 149 | 0.0011 |
| code-reviewer | 15.1 | 0.0200 | 184 | 0.0080 |
| general-purpose | 28.3 | 0.0112 | 334 | 0.0031 |
| fork | 103.0 | 0.0047 | 355 | 0.0408 |
| bug-debugger | 29.4 | 0.0114 | 1,168 | 0.0003 |
| Explore | 26.2 | 0.0093 | 1,977 | 0.0000 |
| ukit-small-task-maintainer | 7.1 | 0.0106 | 499 | 0.0000 |
| Plan | 21.6 | 0.0161 | 1,511 | 0.0000 |
| ukit-vision-analyst | 5.3 | 0.0053 | 645 | 0.0023 |
| claude-code-guide | 8.0 | 0.0192 | 1,337 | 0.0000 |

- Output per input-side token is 0.5–2% everywhere: these are reasoning workloads, not generation workloads; input-side volume is the cost driver.
- `finalRefRatio` (share of the agent's final-message 5-grams reappearing in the parent's next message) is near zero for planner-type agents (handoff-planner 0.0011, bug-debugger 0.0003, and 0.0000 for Explore/small-task/Plan/guide). **Proxy caveat:** a planner's value is downstream plan execution, not verbatim text reuse — a low ratio here is weak evidence of low value, and must not drive removal decisions alone.
- On output-per-input, fork (0.0047) and ukit-vision-analyst (0.0053) are the weakest; both are also the most amplified (17.7k× / 3.4k×) — the two lanes where cost/value scrutiny is most justified.

## 11. Top resource consumers

### Top-20 agents by uncached tokens (agent id, type, parent turn, calls, uncached, input-side, output)

| Agent | Type | Turn | Calls | Uncached | Input-side | Output |
| --- | --- | --- | --- | --- | --- | --- |
| a6271d66b5b8c1420 | feature-implementer | b62552dc…#33 | 266 | 26,374,517 | 26,374,517 | 394,905 |
| ae3cdaeb1866ba810 | feature-implementer | b62552dc…#33 | 211 | 19,230,208 | 19,230,208 | 274,090 |
| a128a804017c21a3c | feature-implementer | 25932424…#6 | 140 | 18,301,232 | 18,301,232 | 503,801 |
| a00fb64d4bc0c4bf9 | feature-implementer | b62552dc…#33 | 183 | 18,271,530 | 18,271,530 | 151,236 |
| a9689828f86a8f020 | fork | 9b1a72f3…#70 | 340 | 17,689,659 | 38,881,339 | 190,767 |
| a62fcdc12e4a8c681 | feature-implementer | 9b1a72f3…#70 | 242 | 14,908,466 | 24,771,634 | 278,322 |
| adcf853e713c1d624 | feature-implementer | 25932424…#1 | 145 | 14,127,779 | 14,127,779 | 310,349 |
| aa9a02de89857903b | feature-implementer | b8ab9148…#13 | 110 | 12,193,070 | 12,193,070 | 133,981 |
| ac8b58dcdb0421a25 | feature-implementer | b62552dc…#33 | 120 | 11,530,646 | 11,530,646 | 162,786 |
| a64d18ef1a54fc486 | feature-implementer | b8ab9148…#22 | 117 | 10,670,308 | 10,670,308 | 181,271 |
| a9f17fb6ff880a8fc | feature-implementer | 9b1a72f3…#70 | 129 | 10,257,485 | 10,735,181 | 203,735 |
| aab9e4bbcbfc7db5f | feature-implementer | 25932424…#1 | 100 | 8,227,395 | 8,227,395 | 219,122 |
| ad1877dfd9bfdbbee | feature-implementer | 25932424…#3 | 101 | 7,475,610 | 7,475,610 | 103,891 |
| ac36527e70fa7fcfa | feature-implementer | b62552dc…#34 | 93 | 6,629,807 | 6,629,807 | 82,628 |
| a40ffca55b816c7e6 | feature-implementer | 37b1b3b1…#4 | 111 | 6,561,449 | 8,135,849 | 55,792 |
| ac7a7c764f0479bcb | feature-implementer | 37b1b3b1…#4 | 117 | 6,324,761 | 7,981,081 | 41,739 |
| a346f4df47dcfd580 | feature-implementer | b62552dc…#31 | 85 | 6,270,254 | 6,270,254 | 208,939 |
| a949bb67e9832a1fb | feature-implementer | 25932424…#5 | 93 | 6,134,423 | 6,134,423 | 101,759 |
| a78be6460c0938cac | feature-implementer | 25932424…#5 | 92 | 5,531,451 | 5,531,451 | 107,091 |
| a4ab79bf91dc8e1e3 | feature-implementer | 76312c20…#22 | 94 | 5,483,357 | 8,242,525 | 23,714 |

18 of the top 20 are feature-implementer agents; 14 of the 20 took ≥100 calls each. Zero cache reads on the top feature-implementer entries (uncached = input-side) — those agents ran entirely on non-caching models.

### Top-20 turns by uncached tokens (turn, calls, uncached, input-side, output)

| Turn | Calls | Uncached | Input-side | Output |
| --- | --- | --- | --- | --- |
| b62552dc…#33 | 1,132 | 81,950,352 | 106,400,749 | 1,118,685 |
| 9b1a72f3…#unattributed | 2,030 | 49,192,075 | 172,325,707 | 2,303,767 |
| e55678e3…#14 | 911 | 36,937,678 | 45,978,706 | 436,150 |
| 37b1b3b1…#4 | 724 | 31,825,224 | 39,252,808 | 300,259 |
| 25932424…#1 | 294 | 26,059,596 | 26,059,596 | 612,423 |
| 25932424…#6 | 226 | 25,165,938 | 25,165,938 | 674,488 |
| 9b1a72f3…#70 | 346 | 18,576,231 | 39,767,911 | 197,348 |
| 1854bba3…#16 | 559 | 17,683,134 | 27,708,606 | 258,620 |
| 37b1b3b1…#5 | 307 | 17,415,134 | 21,439,966 | 165,607 |
| 73a92994…#4 | 520 | 16,195,317 | 25,899,765 | 206,570 |
| 52b5908b…#7 | 192 | 14,256,691 | 21,413,713 | 58,490 |
| 37b1b3b1…#17 | 353 | 14,213,790 | 16,000,158 | 136,307 |
| 37b1b3b1…#19 | 279 | 14,139,269 | 16,042,373 | 114,873 |
| e55678e3…#7 | 237 | 13,003,685 | 16,869,898 | 102,261 |
| b8ab9148…#13 | 190 | 12,728,102 | 22,415,074 | 152,440 |
| e55678e3…#4 | 438 | 12,468,606 | 14,715,774 | 158,333 |
| 25932424…#5 | 190 | 12,312,870 | 12,312,870 | 211,194 |
| 61e6be65…#4 | 512 | 12,113,686 | 19,641,110 | 224,844 |
| bb29682f…#14 | 456 | 10,997,375 | 14,088,708 | 161,186 |
| b8ab9148…#22 | 124 | 10,689,897 | 11,151,977 | 182,720 |

### Token flow — 5 costliest turns

Full per-call ordered flows are in the JSON snapshot (`metrics.tokenFlow`, timestamp-ordered). Aggregated view (phase = agentType/depth, in time order of first appearance; `in`/`cached`/`cw`/`out` = tokens):

**1. `b62552dc…#33` — 1,132 calls, input-side 106.4M, uncached 82.0M, out 1.1M**

```
main/d0            172 calls | in      0.7M | cached  20.4M | cw 0.12M | out  0.04M
feature-impl/d1    843 calls | in     80.3M | cached   0    | cw 0     | out  1.04M   <-- zero cache
code-reviewer/d1    98 calls | in     0.6M | cached   4.0M | cw 0     | out  0.03M
small-task/d1       19 calls | in     0.1M | cached   0.13M | cw 0     | out  0.002M
```

**2. `9b1a72f3…#unattributed` — 2,030 calls, input-side 172.3M, uncached 49.2M, out 2.3M** (depth-2 herd; unattributed = parent link missing)

```
code-reviewer/d2   441 calls | in     6.3M | cached  11.4M | out 0.56M
feature-impl/d2  1,579 calls | in    42.8M | cached 111.4M | out 1.74M
small-task/d2       10 calls | in     0.1M | cached   0.3M | out 0.01M
```

**3. `e55678e3…#14` — 911 calls, input-side 46.0M, uncached 36.9M, out 0.44M** (main thread re-paying 16.0M fresh input across 159 calls — main-thread replay pattern)

```
main/d0            159 calls | in    15.9M | cached   1.2M | out 0.04M
feature-impl/d1    581 calls | in    15.3M | cached   5.8M | out 0.27M
handoff-planner/d1  99 calls | in     3.7M | cached   1.4M | out 0.09M
code-reviewer/d1    72 calls | in     2.0M | cached   0.5M | out 0.04M
```

**4. `37b1b3b1…#4` — 724 calls, input-side 39.3M, uncached 31.8M, out 0.30M** (N+1-flagged turn in the top-5)

```
main/d0             74 calls | in     5.5M | cached   1.2M | out 0.02M
small-task/d1        8 calls | in     0.1M | cached   0    | out 0.001M
handoff-planner/d1  88 calls | in     2.7M | cached   0.5M | out 0.06M
code-reviewer/d1    13 calls | in     0.2M | cached   0    | out 0.01M
feature-impl/d1    541 calls | in    23.3M | cached   5.8M | out 0.21M
```

**5. `25932424…#1` — 294 calls, input-side 26.1M, uncached 26.1M, out 0.61M** (zero cache on every call — main and sub alike)

```
main/d0             49 calls | in     3.7M | cached 0 | out 0.08M
feature-impl/d1    245 calls | in    22.4M | cached 0 | out 0.53M   <-- zero cache, entire turn
```

Flow reading: the costliest turns pair (a) a main thread that keeps re-reading growing context and (b) a feature-implementer herd whose context is fresh on most calls. Turns 1 and 5 show the zero-cache pathology; turn 2 shows that depth-2 herds *can* cache well (111.4M cached) when the model supports it.

## 12. Root causes

- **RC1 — Zero-cache-read model routing.** 3,592 calls / 306.8M fresh tokens on `deepseek-v4.1-flash` reporting zero cache reads (either the model does not cache or the gateway does not report cache fields — unverified) (37.2% of all uncached). The router treats models as interchangeable without accounting for cache behavior. Evidence: byModel table, §8.
- **RC2 — Cache-hostile implementer sessions.** feature-implementer runs 51.8% hit rate vs 78.3% main. Long-lived agents (100–800 calls) whose transcripts grow every call lose provider-cache prefix matches on every edit/tool result, and sibling herds share no cache.
- **RC3 — Unbounded agent tenure.** Single agents accumulate context for hundreds of calls (top: 266 calls / 26.4M uncached; fork: 340 calls). Nothing caps per-agent context tenure or forces periodic re-scope.
- **RC4 — N+1 sequential spawning.** 22 turns spawn ≥3 same-type small-prompt agents back-to-back; each pays full system/tool scaffold fresh, and each context switch forfeits the parent's cache position.
- **RC5 — Re-spawn retries without memoization.** 4 turns re-spawn byte-identical (type, promptHash) delegations — the runtime has no record that the identical delegation already ran, and no reuse of its result.
- **RC6 — Herd fan-out without budget.** Up to 127 agents in one turn; the top-3 turns carry 20.4% of corpus uncached tokens. No token budget gates fan-out size.
- **RC7 — Capability/model mismatch in niche lanes.** ukit-vision-analyst calls were served by a model that reported zero cache reads (6 of 7 heavy calls, 1.6% hit rate, 98.4% of its input-side uncached) — likely a wrong lane for a vision workload (the model's vision capability is unverified from telemetry) and expensive per token.
- **RC8 — Planner over-spawning.** 394 handoff-planner agents (most agents of any type) averaging 6.4 calls each, with finalRefRatio 0.0011 (proxy): planning is fragmented into many tiny delegations whose outputs the parent barely reuses verbatim.

## 13. Optimization opportunities

Audit only — none of these is implemented in C99. Categories used: removable / convertible to `unic-decision` (local; **bounded classify/select/rank/score decisions only — never real reasoning, coding, or review**) / script / grep / index / cache / smaller context / over-modelled.

**R1 — Stop routing cacheable volume to non-caching models**
- Finding: 37.2% of all uncached tokens (306.8M) sit on `deepseek-v4.1-flash` with zero cache reads (§8).
- Root cause: RC1 — model selection ignores cache behavior.
- Current cost: 306,773,521 uncached input tokens (est proxy for cost; no price table).
- Proposed change: routing policy prefers prompt-caching-capable models for context-heavy lanes; measure hit rate per model in telemetry.
- Expected saving: est 25–30% of all uncached tokens (deepseek volume × main-thread-class hit rate of ~78%, minus residual), labelled estimate.
- Quality risk: the non-caching model may have been chosen for capability/price reasons invisible to transcripts; blind re-routing can regress task success.
- Verification (A/B): alternate weeks / matched task pairs routing to caching vs non-caching model; compare uncached tokens, cache hit, task completion rate, reviewer verdicts.

**R2 — Raise feature-implementer cache locality**
- Finding: 51.8% hit rate on 847.1M input-side (§8); top agents show uncached = input-side.
- Root cause: RC2 + RC3 — growing transcripts and herd parallelism defeat prefix caching.
- Current cost: ≈408.0M uncached on the type (72.7% of sub uncached).
- Proposed change: stabilize the per-call prompt prefix (stable system/tool block, append-only transcript), serialize siblings that share a prefix, cap agent tenure with periodic re-scope summaries.
- Expected saving: raising sub hit rate from 57.67% to main-level 78.31% converts ≈273M fresh tokens to cache reads corpus-wide (est ≈33% of all uncached); implementer-only capture est 15–25%.
- Quality risk: serialization lowers wall-clock parallelism; re-scope summaries can drop context the agent needed.
- Verification (A/B): run matched tasks with stable-prefix + tenure cap; compare hit rate, uncached, reviewer verdict, and rework commits.

**R3 — Batch N+1 chains; memoize identical re-spawns**
- Finding: 22 N+1 turns; 4 identical re-spawn turns directly after the costliest turn (§9).
- Root cause: RC4 + RC5 — orchestration spawns per-item agents without a batching path, and has no memory of identical delegations.
- Current cost: not separately priced from transcripts (est); flagged turns include top-10 costliest turns (e.g. `37b1b3b1…#4` at 31.8M uncached, `2106a6b7…#4` in top-10).
- Proposed change: one batched agent per same-type chain (or a deterministic script when the per-item step is mechanical); cache `(agentType, promptHash) → result` for re-spawns and short-circuit.
- Expected saving: est 5–15% of sub calls and est 3–10% of sub uncached (assumes flagged-turn share; unproven per-turn waste — see §16 experiment).
- Quality risk: batching reduces per-item isolation (one agent's failure spills into siblings); memoization returns stale results if context changed between retries.
- Verification (A/B): replay flagged turns with batching + memoization enabled; diff outputs and reviewer verdicts against the recorded originals.

**R4 — Consolidate planner delegations**
- Finding: 394 handoff-planner agents, 6.4 calls each, finalRefRatio 0.0011 (proxy) (§10, §12 RC8).
- Root cause: planning is fragmented across many small delegations.
- Current cost: 136.2M input-side / 37.4M uncached on the type.
- Proposed change: one planner per plan phase with a structured output contract; convert fixed-shape plan-formatting steps to templates (script).
- Expected saving: est 30–50% of planner calls (est 1–3% of sub uncached).
- Quality risk: planner quality gates the whole handoff pipeline; consolidating can reduce exploration breadth.
- Verification (A/B): paired planning tasks, consolidated vs fragmented; compare plan acceptance on first review and downstream rework.

**R5 — Move deterministic small-agent chores to scripts**
- Finding: ukit-small-task-maintainer: 475 calls / 11.4M input-side for chores; many loop-flagged turns are same-type repetitions (§9).
- Root cause: chores that are deterministic still run as LLM calls.
- Current cost: 11.4M input-side / 3.6M uncached (small, but 475 calls of latency and quota).
- Proposed change: script/grep/index-first policies for mechanical steps (file moves, format checks, index queries); LLM only for judgment calls.
- Expected saving: est 10–20% of small-task calls; negligible tokens corpus-wide (est <0.5% uncached).
- Quality risk: scripts miss judgment-dependent edge cases; keep a human-reviewed escape hatch.
- Verification (A/B): convert one chore category; compare defect rate over two cycles.

**R6 — Bound `unic-decision` (local) to score/classify-shaped decisions**
- Finding: a large share of calls are tiny, bounded decisions inside bigger agent turns (perTask p50 = 2 calls/turn; N+1 chains are per-item mini-decisions).
- Root cause (hypothesis, not measured — perTask p50 of 2 calls/turn does not by itself show this): some agent contexts may be spent on decisions shaped as classify / select / rank / score over a bounded candidate set; the shadow-run must establish the share.
- Current cost: not separable per-call from transcripts (no decision taxonomy in telemetry — §17).
- Proposed change: route only decisions matching the bounded shape (classify/select/rank/score with an enumerated candidate list and fixed rubric) to `unic-decision` local; explicitly exclude reasoning, coding, and review decisions.
- Expected saving: est 5–15% of calls after instrumentation confirms the eligible share (estimate; current split unmeasured).
- Quality risk: local models are weaker; misclassifying a "bounded" decision that actually needed reasoning degrades outcomes silently — the rubric must be auditable and the lane strictly excluded from real reasoning/coding/review.
- Verification (A/B): shadow-run `unic-decision` beside the agent on logged decisions; measure agreement on a labeled sample before enabling.

**R7 — Gate vision workloads to the vision lane**
- Finding: ukit-vision-analyst served by a text-only non-caching model; 1.6% hit rate; heavy-call concentration (§9, RC7).
- Root cause: no capability check between lane and model.
- Current cost: 5.2M input-side, 98.4% uncached, plus unmeasurable quality damage on image tasks.
- Proposed change: hard capability assertion (vision lane ⇢ vision-capable, caching-capable model); fail fast otherwise.
- Expected saving: est 5.1M uncached tokens if image payloads stop re-sending fresh (est; small absolute, high correctness value).
- Quality risk: LOW — capability of the alternative model for the lane is unverified; confirm with an A/B before switching.
- Verification (A/B): replay the `e1fee6fe…` session tasks with the corrected lane; compare output validity and tokens.

**R8 — Fan-out budget**
- Finding: up to 127 agents/turn; top-3 turns = 20.4% of corpus uncached (§5, RC6).
- Root cause: no budget mechanism ties fan-out width to expected value.
- Current cost: tail concentration (§11 top-turn table).
- Proposed change: per-turn token budget with planner confirmation above a threshold; prefer fewer, longer-lived agents with cache-stable prefixes (smaller context per call).
- Expected saving: est 10–20% of sub uncached if the top-10 turns shrink by a quarter (estimate from their 38.9% corpus share).
- Quality risk: starving wide fan-out can stall tasks that genuinely need breadth (e.g. repo-wide review).
- Verification (A/B): apply budget to the five costliest turn shapes; compare uncached, wall-time proxy, and reviewer verdicts.

## 14. Expected savings

All figures are **estimates** derived from measured bases with the stated assumptions; none is measured from an intervention (none was run).

| Metric | Measured base | Expected range (est) | Assumptions |
| --- | --- | --- | --- |
| LLM calls per corpus | 37,682 | −15% to −35% (≈5,700–13,200 calls) | R3 batching + memoization, R4 planner consolidation, R5 script chores, R6 bounded local decisions all ship; no induced new calls |
| Raw input-side tokens | 2,546,353,445 | −10% to −25% | fewer redundant calls (R3/R4/R5), smaller implementer contexts (R2 tenure caps, R8 budgets); per-call prompt sizes otherwise unchanged |
| Uncached tokens | 825,743,356 | −30% to −50% | R1 converts most deepseek volume to ~78% hits (≈−240M), R2 lifts sub hit rate toward main level (≈−100–200M further, overlapping R1), R3/R4 remove flagged-turn volume; assumes provider cache behaves uniformly (unverified) |
| Latency | NOT MEASURABLE end-to-end (timestamp-gap proxy only; Plan p50 16 ms shows noise) | n/a | no native latency telemetry; wall-clock effect assumed proportional to call-count reduction |
| Quota / cost in currency | NOT MEASURABLE (no price table; provider ids absent) | express via uncached-token proxy above | currency conversion impossible from transcripts (§17) |

Sensitivity: the single decisive assumption is R1 — if the deepseek volume cannot be moved (model required for capability/price), the uncached range falls to ≈15–35%.

## 15. Quality risks

- **Local-model decisions (R6):** `unic-decision` must stay bounded to classify/select/rank/score over enumerated candidates with fixed rubrics. Silent quality loss is the failure mode; require shadow-mode agreement measurement before enabling, and keep reasoning/coding/review permanently out of the lane.
- **Batching/memoization (R3):** per-item isolation is a real safeguard (one failing item doesn't poison siblings); batching trades isolation for tokens. Memoized re-spawns can mask the fact that the world changed between attempts — invalidate on parent-context hash change.
- **Cache-aware routing (R1/R2):** optimizing for hit rate can push work toward models that are cheaper-per-token but worse at the task; pin capability requirements first, cache preference second.
- **Tenure caps / re-scope (R2/R8):** summarizing an agent's context can drop load-bearing details (the exact regression the C98 fix-round tasks guarded against); cap must come with an explicit carry-over contract and reviewer spot-checks.
- **Script conversion (R5):** deterministic scripts fail differently than agents (loudly, but on the wrong axis); keep agent fallback for script-exit-nonzero paths.
- **Proxy-driven cuts:** every value number in this audit is a proxy. Removing agents because finalRefRatio is low would be a category error (planners never verbatim-reuse). Removal cases must pair proxy evidence with task-outcome evidence.

## 16. Recommended next experiments

1. **Instrument first (prerequisite).** Add token categories (fresh/cache_read/cache_write, model vs subagent, provider id) to `.ukit/storage/observability` so `ukit telemetry usage` stops returning `no_data`; log per-call model + hit rate in routing decisions. Without this, A/B on R1/R2 cannot attribute effects.
2. **R1 A/B — cache-aware routing.** Two-week alternating window: identical task queue routed cache-aware vs as-today. Metrics: uncached tokens, hit rate, reviewer verdict, rework rate. Decisive for ≈half the projected uncached saving.
3. **R2 A/B — stable-prefix + tenure cap on feature-implementer.** Apply to a matched pair of implementer-heavy tasks; compare hit rate, uncached, and outcome quality.
4. **R3 replay — N+1 batching on flagged turns.** Deterministically re-run the 22 N+1 turns (from the snapshot's turn ids) with batching + `(type,promptHash)` memoization; diff outputs and token totals against the recorded originals. Also settles the per-turn waste share this audit could not measure.
5. **R6 shadow — bounded decision lane.** Log 200 bounded-shaped decisions; run `unic-decision` in shadow; measure agreement; only then consider enablement, restricted to classify/select/rank/score.
6. **Hypothesis retest with instrumentation.** Re-run the heavy-call/replay analysis once request-shape (prompt-prefix hash per call) is logged — this converts the §17 unconfirmables into measurable checks.

## 17. Missing telemetry

From the analyzer's `missing[]` (verbatim):

- Provider/gateway id is not recorded in transcript usage.
- Native request latency is unavailable; timestamp gaps are only approximate.
- Retry counts are not recorded as a distinct telemetry field.
- Per-sub-agent request-shape cost is unavailable.
- Price table is absent; currency cost cannot be calculated.
- Codex and omp transcripts are not included by this Claude Code reader.
- Observability token categories are unavailable.

Executor-confirmed in this cycle: `.ukit/storage/observability` holds only hook-latency/tool-lifecycle events (no token fields) and `ukit telemetry usage` returns `no_data (no_usage_records)` after scanning 13,568 records — UKit's own store adds no signal today. The analyzer reads **Claude Code transcripts only**; Codex/omp sessions are a telemetry gap, so cross-tool shares are unknown.

**Hypotheses not confirmable (with current telemetry):**

1. **Advisor hypothesis — "300–323k input with tiny output = context replay": verdict `inconclusive`.** The analyzer's replay check is inconclusive by construction (7 heavy sub-agent calls < the 10-call minimum; 0 of 2 heavy turns share a duplicated prompt segment). Executor's one-off corpus scan (not reproducible from the snapshot): **zero calls anywhere have fresh input in the 300–323k band**; the actual heavy shapes are 346.9k–902.4k fresh input with 115–1,646 output tokens (10 of 12 calls ≥250k input-side have ≤2,000 output — the *shape* is consistent with replay, the numbers are not), plus one 277,486 cache-write cold-start. Whether the huge inputs were *re-sends of the same context* vs first-time large contexts (e.g. big file reads, image payloads) cannot be distinguished — per-request prompt-prefix identity is not in transcripts.
2. **Per-provider cache savings** — provider/gateway ids are absent, so "routing to a caching model" cannot be priced or attributed per provider.
3. **True agent value** — finalTokensEst/finalRefRatio/outputPerInput are proxies; no task-outcome linkage (reviewer verdicts, test results) exists in transcripts.
4. **End-to-end latency and user-perceived wait** — only timestamp-gap proxies; no native latency field.
5. **Server-side/blocked retries** — the retry heuristic sees identical re-spawns only; provider-level retries are invisible.
6. **Duplicate context beyond delegated prompts** — tool outputs, attachments and per-call scaffolds are not hashed; the 6.29% ratio is a lower bound.
7. **Intent of N+1 chains** — a flagged chain may be a legitimate pipeline (per-file review); transcripts do not record orchestration intent, so "waste share" per flagged turn is unmeasured.
8. **Codex/omp share of total AI cost** — those transcripts are not read; all shares in this doc are Claude-Code-only.
9. **Depth >2 nesting and full parent chains** — none observed, and depth-2 attribution depends on meta.json completeness (0 missing here, but the field is unvalidated upstream).
10. **Currency cost / quota** — no price table; all "cost" statements in this doc are token proxies.

---

*Audit-only deliverable of C99 (SPEC §5 FR-007). Generated from `docs/analysis/subagent-cost-report.json`; regenerate with `node scripts/audit/subagent-cost/analyze.mjs --root ~/.claude/projects/-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit --json <out.json> --md <out.md>` and verify with `node scripts/audit/subagent-cost/check-doc.mjs`.*
