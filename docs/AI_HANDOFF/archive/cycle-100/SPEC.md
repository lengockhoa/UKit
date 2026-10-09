# C100 SPEC — Sub-agent cost validation (analysis only)

## 1. Problem and context
C99 reported sub-agent 67.9% of uncached input, DeepSeek V4.1 Flash 3,592 calls with cache-read=0, a 127-agent/1,132-call turn, feature-implementer 72.7% uncached. Unverified: whether cache-read=0 is real, whether fan-out is waste, how cost splits productive/avoidable, whether long-lived agents have a marginal-cost knee. Corpus: `~/.claude/projects/-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit` (Claude Code only).

## 2. Goals
Validate/correct C99 findings with evidence labels; rank R1–R8; specify ≤3 experiments; add Agent Lifetime Economics; give go/no-go. KPI framing: Uncached Tokens per Accepted Task + review pass/regression/rework rates (illustrative numbers only).

Task legend: A = DeepSeek/model cache-accounting validation; B = orchestration fan-out (Top-20 trees, 127-agent case); C = feature-implementer cost attribution; D = telemetry foundation linkage + minimal instrumentation proposal; E = rank C99 R1–R8; F = at most 3 controlled experiments. Addendum = Agent Lifetime Economics. Fragment mapping: A+D -> TASK-C100-004 (with 001, 010/011 for attribution), B+C -> 005, E+F -> 007, addendum -> 006.

## 3. Non-goals
No optimisation, no routing/model change, no mass LLM calls, routing/orchestration change, schema change, telemetry implementation, LLM calls, price conversion, changes under src/, template_project/, .claude/. Do not touch feature-implementer; no wholesale sub-agent reduction.

## 4. User journeys
Maintainer reads the C100 report and decides which (if any) small A/B to approve.

## 5. Functional requirements
- FR-001: usage provenance extractor `node scripts/audit/c100/usage-provenance.mjs --root <dir> --out docs/analysis/c100/usage-provenance.json`.
  - Given: transcript corpus. When: run. Then: JSON `{schema:"c100-usage-provenance/v1", byModel:{<model>:{calls, usageAbsent, cacheReadKeyAbsent, cacheReadZero, cacheReadPositive, cacheWriteKeyAbsent, keySignatures:{<sorted-keys-joined>:count}, streamingChunkDisagreement}}, byAgentType, notes}`.
  - Error cases: missing root → exit 1 with `root not found`; malformed lines counted in `stats.malformed`, exit 0. Absent never merged into zero.
- FR-002: trees extractor `trees-lifetimes.mjs --root --out-dir docs/analysis/c100` writes `trees.json` (top 20 turns by agents: agents, calls, maxDepth, sequentialVsParallel via agent time-overlap, repeated promptHash/agentType counts, retry-loop heuristic, outcome signal else UNKNOWN; plus `case127` entry for the 127-agent turn: if no turn has exactly 127 agents, case127 holds the max-agents turn plus `matched:false`) and `lifetimes.json` (top 20 agents by uncached: per-call arrays inputSide/fresh/cacheRead/cacheWrite/output, cumulative uncached by call index, growth rate, marginal-cost knee candidates, compaction count or `unknown`, repeated tool-result reads by path hash if verifiable else `unknown`, model, cacheMetaConfidence).
- FR-003: `implementer-attribution.mjs --root --out docs/analysis/c100/implementer.json`: for agentType feature-implementer: per invocation calls, uncached, context-growth, bucketed by prompt-size complexity tier, files-changed/tests-run counts from tool_use (Edit/Write/Bash with test commands) when present else `unknown`, outcome/review-finding/rework signals else `unknown`, productive-vs-overhead split rules stated in JSON `method`.
- FR-004: fragment A+D (report §3 Unknowns, §4 Telemetry gaps, §12 Model/Provider Cache-Accounting Confidence Matrix, DeepSeek provenance trace + telemetry linkage proposal) in `docs/analysis/c100/frag-A-D.md`.
- FR-005: fragment B+C in `frag-B-C.md` (§1 Findings confirmed, §2 corrected, §5 root cause, §6 productive vs avoidable).
- FR-006: fragment `frag-lifetime.md` ("Agent Lifetime Economics").
- FR-007: fragment `frag-E-F.md` (§7 ranking, §8 ≤3 experiments, §9 quality protection, §10 go/no-go, KPI framing).
- FR-008: assembled `docs/analysis/SUBAGENT-COST-C100-VALIDATION.md` with headings `## 1.`…`## 10.` then `## 11. Agent Lifetime Economics`, `## 12. Model/Provider Cache-Accounting Confidence Matrix`, `## 13. Attribution Gap Analysis`. Section 7 states per R1–R8 whether it rests on an unverified cache assumption; section 10 gives GO/NO-GO/GO-AFTER-TELEMETRY per optimization.
- FR-010: `attribution-gap.mjs --root --out docs/analysis/c100/attribution-gap.json`: resolves the `#unattributed` agents (snapshot stats.unattributed was 117 when observed at planning; the script must report the actual count it finds and the snapshot count, not assume 117) by tracing meta.toolUseId / parentAgentId / session / timestamps; unresolved stay `unresolved` (never guessed to a task); reports derivability of invocation fields call_id, agent_id, parent_agent_id, task_id, model_id, provider_id, gateway_id, cache_metadata_status, input/cache_read/cache_write/output, request_ts.
- FR-011: fragment `frag-attribution.md` (report §13 Attribution Gap Analysis incl. `### #unattributed`, minimal additive invocation-record proposal, no schema change).
- FR-012: raw-snapshot rule: FR-001/002/003/010 MUST read `docs/analysis/subagent-cost-report.json` (byModel, cache, topAgents, topTurns, stats) and cross-check it against raw transcripts, reporting mismatches; per-agent/per-model lifetime data comes from raw transcripts because the snapshot tokenFlow has no agentId/modelId per record.
- FR-013: FR-001 extends to the whole SWE-2 family (swe-2-medium/high/max) and both DeepSeek aliases: absent/zero/positive per cache field, providerSignals (model name is NOT proof of provider; provider/gateway is "unknown" whenever the only available signal is the model name string), alias key-signature comparison, and real-cost-vs-recording-difference verdict (default verdict UNKNOWN unless provenance evidence in usage-provenance.json supports real-cost or recording-difference) for the two largest groups (swe-2-medium 42.4% + deepseek/deepseek-v4.1-flash 37.2% of uncached = 79.6%, from snapshot). Cache-read ratio is never treated as quota-savings ratio.
- FR-009: `check-report.mjs <report.md>`: exits 1 listing violations for missing sections (1–13), matrix rows per model, `#unattributed` subsection, go/no-go row per R1–R8, claim lines without a label, `%` savings without `calc:`/`HYPOTHESIS`, numbers not matching JSON.
  - Claim line (deterministic): any markdown bullet (`- `/`* `) or table body row, outside fenced code and headings, containing a digit or one of the words saves/reduces/causes/waste/confirmed/corrected. It must contain a bracketed label token `[OBSERVED]`, `[ESTIMATED]`, `[UNKNOWN]` or `[HYPOTHESIS]` (table: in any cell). Lines inside a block opened by `ILLUSTRATIVE` are exempt only if the block heading says ILLUSTRATIVE.
  - `%` savings: a claim line matching /(sav|reduc|cut)\w*[^.]{0,40}\d+(\.\d+)?\s*%/i needs `[HYPOTHESIS]` or a following line within 3 lines starting `calc:`.
  - Number-to-JSON citation: a number to be verified is written `<value> (json:<file>#<dotted.path>)`, e.g. `3592 (json:subagent-cost-report.json#metrics.byModel.deepseek/deepseek-v4.1-flash.calls)`; the checker resolves the path under docs/analysis/ (or docs/analysis/c100/) and requires equality. Uncited numbers are not number-checked; unresolvable path = violation.

## 6. Fullstack scope
Scripts `scripts/audit/c100/*.mjs`; data `docs/analysis/c100/*.json`; fragments `docs/analysis/c100/frag-*.md`; tests `tests/scripts/c100/*.test.js`; deliverable under `docs/analysis/`. No UI/API.

## 7. Data model
Output JSON schemas as in FR-001..003; ids sha1-12 or session/agent ids only.

## 8. API contract
CLI flags `--root` (default C99 corpus path), `--out`/`--out-dir`. Exit 0 ok, 1 usage/root error.

Experiment required fields (report §8, per experiment, all mandatory): Hypothesis, Baseline, Control, Treatment, Sample selection, Quality acceptance criteria, Token/call/latency metrics, Statistical limitations, Abort conditions, Rollback, Pass/fail rule.

## 9. UI behavior
N/A — no UI.

## 10. Edge cases
Missing usage keys; streaming chunks of same message.id with differing usage (last wins, disagreement counted); agent with 1 call; <20 trees; missing meta.json; unattributed agents (117); no compaction marker (unknown); empty root.

## 11. Test matrix
See PLAN §4; fixtures built with `tests/fixtures/subagent-cost/buildTree.js` plus inline raw JSONL for usage-shape cases.

## 12. Acceptance criteria
PLAN §6.

## 13. Migration / upgrade steps
N/A — no runtime change.

## 14. Open questions and chosen defaults
- Compaction detection: raw records with `isCompactSummary`/`type:"summary"`/`subtype:"compact_boundary"`; none found → `unknown` (default).
- "Accepted task" outcome: derived only from explicit signals in transcripts (reviewer verdict text hashes unavailable) → mostly UNKNOWN; report it, do not guess.
- Do not derive a lifetime/tenure threshold without outcome evidence; large call counts alone never imply inefficiency.
- Sequential vs parallel: two agents overlap if [firstTs,lastTs] intersect.
- Knee: call index where per-call uncached exceeds 2× the median of the prior 10 calls, labelled ESTIMATED. The knee is a DESCRIPTIVE statistic only; it is never a tenure, reset or policy threshold (no lifetime threshold without outcome evidence).

## 15. Review checklist
Labels everywhere; missing≠0; no src/template/.claude diff; checker passes; experiments ≤3 with abort + rollback.
