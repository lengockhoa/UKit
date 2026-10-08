# SPEC — C99: evidence-based sub-agent token/cost audit (measurement only)

## 1. Problem and context
Sub-agent token/cost has never been measured from real telemetry. UKit's observability store has no token-category producer (C98 `ukit telemetry usage` = `no_data`). Real data: Claude Code transcripts in `~/.claude/projects/-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit/` (`<session>.jsonl` main; `<session>/subagents/agent-<id>.jsonl` + `agent-<id>.meta.json`). Line types: user|assistant|attachment|system. Assistant: `message.id`, `message.model`, `message.usage{input_tokens,output_tokens,cache_creation_input_tokens,cache_read_input_tokens,...}`, `timestamp`, `uuid`, `parentUuid`, `requestId?`. Sub-agent lines: `isSidechain:true`, `agentId`, `sessionId`. meta.json: `agentType,description,toolUseId,spawnDepth,model?,parentAgentId?,...`. Parent Agent `tool_use` input: `{description,prompt,subagent_type}`. Preliminary totals (unverified, executor must re-measure): main ~23k calls, sub ~38k calls, ~1172 sub-agent transcripts.

## 2. Goals
G1 re-runnable read-only analyzer; G2 audit doc with real numbers; G3 explicit answers to 16 questions + 5 headline numbers; G4 honest missing-telemetry list. Priorities: quality > fewer LLM calls > fewer uncached tokens > cache use > less duplicate context > fan-out > latency > output.

## 3. Non-goals
Any optimization, routing/agent/hook/runtime change; Codex/omp transcript support (gap, doc §17); writing to transcripts; emitting prompt text; cost in currency (no price table in telemetry -> listed missing).

## 4. User journeys
J1 maintainer runs `node scripts/audit/subagent-cost/analyze.mjs --root <dir> --json r.json --md r.md` periodically and diffs. J2 reader opens `docs/analysis/SUBAGENT-COST-AUDIT.md`. J3 `check-doc.mjs` confirms doc headline matches a fresh run.

## 5. Functional requirements
- FR-001 Reader (`reader.mjs`): `export async function loadCorpus(root, {since=null, until=null}={}) -> Corpus`. Streams every `*.jsonl` (main at root level; sub-agents under `<session>/subagents/`) line by line via readline; never whole-file read.
  - Dedupe: assistant records keyed `message.id` -> else `requestId` -> else `uuid`; last record per key wins within a file+key; duplicates counted `stats.dupIds`.
  - Zero usage (all four token fields 0/absent): call kept with `zero:true`, counted `stats.zeroUsage`, excluded from call counts by metrics.
  - Malformed JSON line: skipped, `stats.malformed++`. Missing meta.json: agent kept, `hasMeta:false`, agentType from `attributionAgent` if present else `'unknown'`, `stats.missingMeta++`. Parent link missing (no matching `tool_use.id`): turn by timestamp within session else `turnId = '<sessionId>#unattributed'`, `stats.noParent++`/`stats.unattributed++`.
  - `since/until` (ISO) filter by call timestamp.
  - Error cases: root missing -> throws `Error('root not found: <path>')`.
- FR-002 Corpus shape (the contract all modules use; all fields always present, unknown = `null`):
  - `calls[]`: `{id, sessionId, turnId, agentId|null, agentType|null, depth(0 main), model|null, ts(ms), latencyMs|null, input, cacheRead, cacheWrite, output, zero}`
  - `turns[]`: `{turnId, sessionId, ts, promptHash, promptTokensEst}` (`turnId = '<sessionId>#<n>'`)
  - `agents[]`: `{agentId, sessionId, turnId, agentType, descriptionHash, toolUseId|null, depth, parentAgentId|null, metaModel|null, hasMeta, promptHash|null, promptTokensEst|null, segments:[{h,t}], finalTokensEst|null, finalRefRatio|null, firstTs, lastTs}`
  - `stats`: `{files, lines, malformed, zeroUsage, dupIds, missingMeta, noParent, unattributed}`
  - Hashes sha1 first 12 hex; `*Est` = ceil(chars/4) (estimate). `segments` = paragraphs >=200 chars of the delegated prompt. `finalRefRatio` = fraction of the sub-agent final assistant text's word-5-gram hashes present in the parent's next assistant text (proxy; null when either missing).
- FR-003 Metrics (`metrics.mjs`): `export function computeMetrics(corpus) -> Metrics`:
  - `totals.{main,sub}`: `{calls,input,cacheRead,cacheWrite,output,uncached(=input+cacheWrite),inputSide}` and `share.{subOfInputSide,subOfUncached,subOfOutput,subOfCalls}` (null when denominator 0).
  - `cache.{main,sub,byType}`: `hitRate = cacheRead/inputSide`.
  - `perTask`: `{tasks, avgSubAgents, avgCalls, p50/p90/p99 of calls and of tokens}`.
  - `byType[agentType]`: `{agents,calls,inputSide,uncached,output,avgCallsPerAgent,outputPerInput,avgFinalTokensEst,avgFinalRefRatio,latencyP50,latencyP90}` + `valueProxy` (labelled proxy).
  - `byDepth`, `byModel`, `fanout` (histogram agents per turn, max, p90), `heavyCalls` (inputSide>=250000 and output<=2000: count, share, by type, by session; hypothesis H1 replay).
  - Heuristics: `nPlusOne` = turns with >=3 sequential same-agentType agents (each starting after previous lastTs) with similar `descriptionHash`-independent small prompts; `retryLoops` = turns where same (agentType,promptHash) appears >=2 times; `loops` = same agentType repeated >=5 in a turn. Each returns turn ids (max 20) + counts.
  - `topAgents(20)`, `topTurns(20)` by uncached and by inputSide, and `tokenFlow` for 5 costliest turns (ordered calls: ts, agent type, depth, input/cacheRead/cacheWrite/output).
  - Percentile = nearest-rank on sorted ascending; empty -> null.
- FR-004 Duplicates (`duplicates.mjs`): `export function computeDuplicates(corpus) -> Dup`:
  - `amplification` = sum(sub-agent inputSide) / sum(sub-agent promptTokensEst) per agent type and overall (null if no prompts) — labelled estimate-based.
  - `duplicateRatio` = tokens (est) in segments whose hash appears in >=2 different agents, counting all occurrences beyond the first, / total segment tokens; also `crossTurn` vs `withinTurn` split; `topRepeatedSegments(20)` as `{h,t,count,agentTypes}` (hash only).
  - `replayHypothesis`: among `heavyCalls` turns, share where >=2 agents' prompts share a segment hash; verdict `supported|not_supported|inconclusive` (inconclusive if <10 heavy calls).
- FR-005 Render + CLI (`render.mjs`, `analyze.mjs`): `analyze.mjs --root <dir> [--since ISO] [--until ISO] [--json <path>] [--md <path>]`; builds corpus -> metrics -> duplicates -> `report = {schema:'subagent-cost/v1', generatedAt, root(basename only), window, stats, headline, metrics, duplicates, missing}`. `headline = {subShare, subUncachedShare, contextAmplification, duplicateContextRatio, avgCallsPerTask}` (each number|null). `missing[]` always lists at least: provider/gateway id, native latency, retry counts, per-sub-agent request shape cost, price table, Codex/omp transcripts, observability token categories. Exit 0 ok; 2 on bad flags/missing root; report written even if empty. Report and markdown MUST NOT contain prompt text or descriptions (hash + est only); canary-tested. `renderMarkdown(report) -> string` has tables: totals, main-vs-sub, byType, fan-out, cache, top-20 agents/turns, token flow for 5 costliest turns, N+1/retry flags, heavy-call/replay.
- FR-006 Doc checker (`check-doc.mjs`): `--doc <md> --report <json>`; doc embeds `<!-- HEADLINE {"subShare":..,...} -->`; compares each of 5 keys with tolerance 0.001 relative/abs (null must equal null); exit 0 match, 1 mismatch listing keys, 2 missing file/marker. Also verifies the 17 required headings exist (`## 1.`..`## 17.`) and the 16 question markers `Q1`..`Q16`.
- FR-007 Audit doc `docs/analysis/SUBAGENT-COST-AUDIT.md` sections in order: 1 Executive Summary, 2 Architecture observed, 3 Telemetry methodology, 4 Main vs Sub-agent, 5 Fan-out, 6 Context amplification, 7 Duplicate context, 8 Cache effectiveness, 9 Retry/loop waste, 10 Agent value, 11 Top resource consumers (top-20 + token flow of 5), 12 Root causes, 13 Optimization opportunities, 14 Expected savings, 15 Quality risks, 16 Recommended next experiments, 17 Missing telemetry. The 16 questions answered as `Q1`..`Q16` lines in §1 (each with number or "NOT MEASURABLE: <why>"). Recommendations use Finding/Root cause/Current cost/Proposed change/Expected saving/Quality risk/Verification(A/B). Candidate categories: removable, convertible to unic-decision(local, bounded classify/select/rank/score only), script, grep, index, cache; smaller context; over-modelled. Savings are ranges derived from measured numbers with stated assumptions. A "Hypotheses not confirmable" list is mandatory.

## 6. Fullstack scope
Backend/CLI scripts only. UI N/A — no UI. DB N/A — no persistence beyond output files. Files: `scripts/audit/subagent-cost/{reader,metrics,duplicates,render,analyze,check-doc}.mjs`; tests `tests/scripts/subagentCost/*.test.js`; fixtures `tests/fixtures/subagent-cost/buildTree.js`; doc `docs/analysis/SUBAGENT-COST-AUDIT.md`.

## 7. Data model
Corpus shape in FR-002 is the cross-module contract; Report schema `subagent-cost/v1` in FR-005. Task unit: one user task = one main-session prompt turn (non-sidechain `user` record with text content, not solely tool_result); justified in PLAN §3.

## 8. API contract
Module exports as listed (loadCorpus, computeMetrics, computeDuplicates, renderMarkdown, buildReport in analyze.mjs `export async function buildReport(root, opts)`). CLI flags in FR-005/006.

## 9. UI behavior
N/A — CLI prints one summary line `subagent-cost: <calls> calls, <agents> agents, headline subShare=<x>` and written paths.

## 10. Edge cases
Zero-usage records; duplicate message ids (streaming); malformed lines; missing meta.json; missing parent link; spawnDepth 2 nesting; empty root; sessions with no sub-agents; division by zero -> null; huge files (stream); timestamps unordered (latency null if negative); `--since` excluding everything.

## 11. Test matrix
See PLAN §4 and per-task tables. Vitest: `yarn vitest run tests/scripts/subagentCost`.

## 12. Acceptance criteria
PLAN §6.

## 13. Migration / upgrade steps
N/A — new scripts, no installed runtime, manifest or template change (scripts/ not shipped in template_project). Executor must confirm `package.json` `files` is not changed and no manifest test regresses.

## 14. Open questions and chosen defaults
- Task unit: prompt turn (not session). - Dedupe: last record per id wins. - Uncached = input + cacheWrite. - Heavy call threshold: inputSide >= 250000 and output <= 2000. - N+1 threshold 3, retry 2, loop 5. - Codex/omp: out of scope, gap. - Observability store: executor checks `.ukit/storage/observability` and records result in doc §3/§17 (expected: no token categories). - Latency approximate from timestamp gaps.

## 15. Review checklist
Streaming (no readFileSync on transcripts); no prompt text in outputs; nulls not zeros for unknown; doc numbers equal a fresh run; no files outside scope changed; tests use synthetic fixtures only (no dependency on ~/.claude).
