# C99 — Evidence-based sub-agent token/cost audit (measurement only)

## §1 Intent
The user suspects sub-agents burn disproportionate tokens (advisor hypothesis: ~300-323k-input calls with tiny output inside one parent task = context replay across many sub-agents). No number exists today; UKit's own observability store has no producer for token categories (C98 report says `no_data`). The only real telemetry is Claude Code transcripts under `~/.claude/projects/-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit/` (main `*.jsonl`, plus `<session>/subagents/agent-<id>.jsonl` + `.meta.json`).

Success: (a) a re-runnable read-only analyzer `scripts/audit/subagent-cost/`, unit-tested on synthetic fixtures; (b) `docs/analysis/SUBAGENT-COST-AUDIT.md` (17 sections) authored from the analyzer's real output, answering the 16 questions, reporting 5 headline numbers (sub-agent share, uncached sub-agent share, context amplification, duplicate-context ratio, avg LLM calls per user task), stating which hypotheses telemetry could NOT confirm; (c) a doc/number consistency checker. NO change to orchestration, agents, hooks or runtime behavior.

## §2 Scope
In: analyzer modules (reader, metrics, duplicates/amplification, render+CLI), doc-number checker, the audit doc, tests/fixtures.
Out (this cycle): any optimization, agent/model re-routing, hook changes, producer wiring for observability, Codex/omp transcript adapters (recorded as telemetry gap in doc §17), queued backlog Q-C98-1..4 (left untouched).
Phase 0 sweep: INDEX has only done C97/C98 rows + queued Q-C98-1..4 (backlog, out of scope); no stale tasks; `git status` shows only RUN.md (orchestrator-owned). Nothing folded in.
Same-wave file ownership: each task owns distinct files (see task Target Files); metrics/duplicates tasks test via in-memory records, only the reader touches files.

## §3 Approach
- Location/convention: `scripts/audit/subagent-cost/*.mjs` (beside `scripts/audit/decision-coverage.mjs`), standalone Node ESM, no deps. Tests in vitest (`tests/scripts/subagentCost/*.test.js`, repo runner: `yarn vitest run <file>`), fixtures `tests/fixtures/subagent-cost/`. Package.json has no lint/typecheck script (stated; none to run).
- Streaming via `readline` over `fs.createReadStream`; never load a whole file. Dedupe assistant records by `message.id` (fallback `requestId`, fallback `uuid`), keeping the LAST record per id (streaming chunks carry growing usage); zero-usage records counted and excluded from call counts but reported.
- Task unit (decision): **one user task = one main-session prompt turn** (a non-sidechain `user` record whose content is text, not only `tool_result`). Rationale: sessions last days/hundreds of turns, so session-level averages hide fan-out; turn is the finest unit that still owns sub-agents. Sub-agents attach via `meta.toolUseId` -> parent Agent `tool_use.id` -> the turn containing it; fallback by timestamp within the session; else `<session>#unattributed` (counted, reported).
- Token definitions: input-side = input_tokens + cache_read + cache_creation; uncached = input_tokens + cache_creation (cache writes are billed above reads and are not hits); cache hit rate = cache_read / input-side. Estimates (chars/4) are always labelled `est`.
- Privacy: prompt text is hashed (sha1, 12 hex) and sized, never emitted. Segment hashes = paragraphs (split on blank line, >=200 chars) for duplicate-context analysis.
- Value proxies only (labelled proxy): final-message tokens est, output/input ratio, `finalRefRatio` (share of the sub-agent final message's word-5-gram hashes found in the parent's next assistant text; null if none). No claim of true "utilization".
- Latency: assistant timestamp minus preceding record timestamp in the same file; approximate, labelled.
- Missing fields never assumed; `report.missing[]` lists them (provider, native latency, retries, per-request id for the main thread, Codex/omp transcripts, observability categories, effort/cost price table...).
- Alternatives rejected: reading `.ukit/storage/observability` as primary (no token categories); a SQLite load (heavy dep); whole-file JSON parse (1.3GB).
- Wave plan: wave 1 = reader, metrics, duplicates, doc-checker (all `none`; shared contract is the normalized-record schema fixed in SPEC §7, so no inter-dependency); wave 2 = renderer+CLI; wave 3 = the audit doc from real output.

## §4 Test Plan
| Type | Test Name | Expected |
|------|-----------|----------|
| happy | reader attributes sub-agent calls to correct turn/agent type/depth on synthetic tree | exact counts and token sums per fixture |
| edge-dup | duplicate message ids | counted once, last usage wins |
| edge-zero | all-zero usage record | excluded from calls, `stats.zeroUsage` = N |
| edge-malformed | malformed JSON line / missing meta.json / missing parent link | skipped+counted / `hasMeta:false` / `unattributed` |
| edge-depth | nested spawnDepth 2 | `depth` 2 and parentAgentId preserved |
| happy | metrics shares/cache/percentiles on hand-computed records | exact values (e.g. sub share 60.0%) |
| edge | empty input; single-call task; N+1 sequential same-type agents; repeated promptHash | zero-safe nulls; N+1 flagged; loop flagged |
| happy | duplicates ratio & amplification on hashed segments | exact ratio |
| edge | no-prompt agent; 300k-input/tiny-output call | null ratio; replay flag set |
| happy | CLI end-to-end on tmp tree writes json+md, md contains no prompt text | files exist; canary string absent |
| edge | bad flags, empty root, --since filter | exit 2 / empty report / filtered |
| happy/edge | doc checker matches/mismatches headline | exit 0 / exit 1 listing key |

## §5 Verification
```
yarn vitest run tests/scripts/subagentCost
node scripts/audit/subagent-cost/analyze.mjs --root ~/.claude/projects/-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit --json /tmp/c99-report.json --md /tmp/c99-report.md
node scripts/audit/subagent-cost/check-doc.mjs --doc docs/analysis/SUBAGENT-COST-AUDIT.md --report /tmp/c99-report.json
```
No lint/typecheck script exists in package.json (explicitly none). Full-corpus run executes once.

## §6 Acceptance
- [ ] Analyzer streams the real 1.3GB corpus to completion and writes json+md (TASK-C99-001..004).
- [ ] Unit tests cover zero-usage, duplicate ids, missing meta, nested depth, malformed lines, missing parent link (001).
- [ ] Metrics: shares, cache, per-task, per-type, fan-out, N+1, retries, depth, value proxies (002); duplicate ratio + amplification (003).
- [ ] Report never contains prompt text (004).
- [ ] Doc has 17 sections, answers 16 questions, 5 headline numbers, A/B-format recommendations, missing-telemetry list, unconfirmed hypotheses (006).
- [ ] `check-doc.mjs` passes against a fresh analyzer run (005, 006).
- [ ] No file outside scripts/audit/subagent-cost, tests, docs/analysis, docs/AI_HANDOFF changed.

## Planner Report
PLANNER_MODEL: unic-opus
PLAN_REVIEW: Approved by unic-opus

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: nothing
Known gaps: Codex/omp transcripts and observability token categories deliberately out of scope (doc §17 gap); task-unit/threshold defaults (SPEC §14) are chosen, not validated; `~/.claude` corpus not read by planner (executor re-measures); TASK-C99-006 is size L (doc authoring) — validator ok.

## Plan Review Log

### Round 1 — 2026-10-08 · unic-opus
Status: Approved

COMPLETENESS:
  - none (17 sections, Q1..Q16, 5 headline numbers, missing[] list, unconfirmed-hypotheses list, no-optimization non-goal all traced to FR-001..007 and tasks 001-006)
CONSISTENCY:
  - none. Wave-1 tasks 001-004 own disjoint files; 005 (wave 2) and 006 (wave 3) depend on them. 006 adds docs/analysis/subagent-cost-report.json, within the PLAN §6 allowed paths.
CLARITY:
  - minor: SPEC FR-003 N+1 wording ("similar descriptionHash-independent small prompts") is vague; executor should define "small" in code and tests.
SCOPE:
  - none
YAGNI:
  - none
SPOT-CHECK: a real subagent meta.json has agentType, description, toolUseId (call_ prefix, not toolu_), spawnDepth, model; jsonl has isSidechain, agentId, sessionId, timestamp. Matches SPEC §1. No lint/typecheck script exists in package.json; vitest is available. Verification commands are runnable.

NOTES: Non-blocking: toolUseId format differs by provider, so match it as an opaque string, not by prefix.
