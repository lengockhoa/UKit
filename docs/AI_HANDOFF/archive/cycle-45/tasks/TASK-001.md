# TASK-001 — Output-compression budget + skip-small fast path

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 T1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002, FR-003; §8 error handling; §9 performance
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Make the PostToolUse output budget configurable (`tokenPipeline.outputMaxTokens`
default 600, `outputMaxLines` default 40) and skip compression entirely when the
raw output already fits — today every Bash output >180 tokens is tee'd to a file
and shown truncated, forcing a re-read that costs more than it saves.

## Target Files

- `src/core/runtimeConfig.js` + `templates/ukit/storage/config.json` + `.ukit/storage/config.json`
  — add `tokenPipeline.outputMaxTokens: 600` + `outputMaxLines: 40` to code
  defaults (:129-133), `pushPositiveNumberError` validation (:373-379), the
  shipped template (:75) + `_help.tokenPipeline` entries, and the live dogfood
  config (same keys + `_help`).
- `templates/.claude/ukit/runtime/output-compression.mjs` + `.claude/ukit/runtime/output-compression.mjs` (byte-identical mirror)
  — (a) `loadRuntimeConfig` merge default (:1314-1322) gains both keys;
  (b) `main()` early-exits 0 when `estimateTokenCount(rawText) <= outputMaxTokens`
  BEFORE the prompt-cache lookup and any tee/history write (FR-003);
  (c) `compressToolOutput` (:1086) gains `maxLines` (default 40); `main()`
  passes both configured values; `buildCompactedSummaryLines` default
  `maxLines` 10 → 40.
- `src/core/output/index.js` — same options: `compressToolOutput` (:1005)
  `maxTokens` default 180 → 600 + new `maxLines = 40` replacing the three
  hardcoded `maxLines: 10` (:1027/:1040/:1055); `captureCompressedToolOutput`
  (:1231) `maxTokens` 180 → 600 + `maxLines = 40`;
  `buildCompactedSummaryLines` default (:503) 180/10 → 600/40.
## Progress

- 2026-09-22 executor: RED captured (7 failures incl. case-1 pass-through
  assertion on old 180-token default); implemented config keys + budgets in
  both impls; GREEN 80/80 on the task's verification command set.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `compress-output.sh` passes through a ~400-token Bash output uncompressed | stdout is the raw output (or empty), no `tee/` file created, no `output-history.json` entry | tmpDir config with defaults; payload stdout ~400 tokens |
| 2 | edge (boundary) | output exactly at `outputMaxTokens` boundary | `tokensBefore == 600` → pass-through; `601` → compressed + tee written | two payloads sized to straddle the boundary |
| 3 | edge (invalid input) | config sets `outputMaxTokens: "abc"` / `-5` | hook exits 0, falls back to 600, never throws | malformed config.json value |
| 4 | edge (config honored) | config sets `outputMaxTokens: 50` | a ~100-token output IS compressed (custom budget respected) | tmpDir config override |
| 5 | regression | default budget is 600/40, not 180/10 | `buildDefaultRuntimeConfig().tokenPipeline.outputMaxTokens === 600`; a 300-token output passes through where it was truncated before | default config |

## Test Files

- `tests/hooks/outputCompressionHook.test.js` — cases 1, 2, 3, 4 (end-to-end via `runHook`).
- `tests/core/outputCompression.test.js` — case 5 + `compressToolOutput` `maxLines` option coverage.
- `tests/core/runtimeConfig.test.js` — defaults + validation errors for the two new keys.

## Verification Commands

```bash
yarn test tests/hooks/outputCompressionHook.test.js tests/core/outputCompression.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/templateParity.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED first: case 1 fails on the old 180-token default).
- [ ] `templates/.claude/ukit/runtime/output-compression.mjs` and `.claude/ukit/runtime/output-compression.mjs` byte-identical.
- [ ] `validateRuntimeConfig` rejects non-positive/non-number values for both keys; absent keys → defaults.
- [ ] Skip path performs no tee write, no history append, no prompt-cache read.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `loadRuntimeConfig(projectRoot)` shape `{ tokenPipeline: {...} }` (already read by the hook at :1294-1322); `estimateTokenCount` from `../../src/core/token/index.js` equivalent already imported in both files.
- Produces: `config.tokenPipeline.outputMaxTokens` (number, default 600), `config.tokenPipeline.outputMaxLines` (number, default 40); `compressToolOutput({ ..., maxTokens, maxLines })` and `captureCompressedToolOutput(projectRoot, { ..., maxTokens, maxLines })` signatures extended — TASK-004 relies on the same `runtimeConfig.js` file landing first.

---

## Discussion

### 2026-09-22 · planner · devin/swe-2
The hook's `loadRuntimeConfig` is a local merge (not `src/core/runtimeConfig.js`), so defaults must be added in BOTH places. The skip check must run before the prompt-cache read, not just before the tee write — a cached entry lookup on a pass-through output is wasted work and would still append a history row.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: C45T001
- RED_OUTPUT: `FAIL tests/hooks/outputCompressionHook.test.js > passes through a ~400-token Bash output uncompressed — AssertionError: expected '- Recent command: run-tests (exit 0)…' to be ''` (7 failed | 67 passed before implementation)
- Changes: `src/core/runtimeConfig.js` defaults `tokenPipeline.outputMaxTokens: 600` / `outputMaxLines: 40` + optional-present `pushPositiveNumberError` validation; `templates/ukit/storage/config.json` + `.ukit/storage/config.json` gained both keys and `_help` entries; `templates/.claude/ukit/runtime/output-compression.mjs` (mirrored byte-identical to `.claude/`) — `DEFAULT_MAX_OUTPUT_TOKENS 600`, `DEFAULT_MAX_OUTPUT_LINES 40`, `loadRuntimeConfig` merge defaults, `positiveNumberOrDefault` fallback for malformed values, FR-003 early `exit(0)` when `estimateTokenCount(rawText) <= outputMaxTokens` placed before prompt-cache/tee/history, `compressToolOutput`/`buildCompactedSummaryLines` accept `maxLines`; `src/core/output/index.js` — same defaults (600/40), `compressToolOutput` + `captureCompressedToolOutput` take `maxTokens`/`maxLines`, `maxLines` included in the prompt-cache request key.
- Tests: `tests/hooks/outputCompressionHook.test.js` +4 cases (pass-through, boundary 600/601, malformed config fallback, custom 50 budget); legacy hook tests pinned to `outputMaxTokens: 180`/`outputMaxLines: 10` + `OVER_BUDGET_PAD` filler to stay over the skip threshold; `tests/core/outputCompression.test.js` +3 cases (600/40 default keeps ~300-token output, `maxLines`/`maxTokens` honored); `tests/core/runtimeConfig.test.js` +3 cases (defaults, rejection of non-positive/non-number, custom budgets).
- Verification: `yarn test tests/hooks/outputCompressionHook.test.js tests/core/outputCompression.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/templateParity.test.js` → 80 passed (80), exit 0. `cmp` of the two runtime mirrors → IDENTICAL.

### Fix round 1 (2026-09-22)

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: C45Fix001
- RED_OUTPUT: reviewer findings only — no failing test; both were cache-key shape defects (stale `(exit N)` on hit; budget change serving stale summary).
- Changes: `src/core/output/index.js` requestKey regained `exitCode` alongside `maxTokens`/`maxLines`; `templates/.claude/ukit/runtime/output-compression.mjs` requestKey gained `maxTokens: outputMaxTokens` + `maxLines: outputMaxLines` alongside `exitCode`; `.claude/` mirror re-synced byte-identical (`cmp` IDENTICAL).
- Tests: `tests/core/outputCompression.test.js` +1 case — same payload with exitCode 1 then 0 must not hit prompt cache (`fromCache:false`, distinct requestKeys, summary shows `(exit 0)` not `(exit 1)`).
- Verification: `yarn test tests/hooks/outputCompressionHook.test.js tests/core/outputCompression.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/templateParity.test.js` → 83 passed (83), exit 0.

## Reviewer Verdict

VERDICT: CHANGES-REQUESTED
REVIEWER_MODEL: devin/swe-2 (same as executor — covered by PLAN.md §Model-Tier Guard Override; no alternate tier resolves on this provider)
EXECUTOR_MODEL: devin/swe-2
VERIFICATION_RERUN:
  command: yarn test tests/hooks/outputCompressionHook.test.js tests/core/outputCompression.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/templateParity.test.js
  result: 82 pass / 0 fail (5 files, exit 0)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 implemented; RED_OUTPUT is a real assertion failure; mirrors byte-identical (cmp verified); skip path precedes prompt-cache/tee/history; validation rejects malformed values.
FINDINGS:
  critical: (none)
  important:
    - file: src/core/output/index.js:1244-1249 — `captureCompressedToolOutput` requestKey dropped `exitCode` (the diff replaced the `exitCode` line with `maxLines` instead of adding it). Two runs with identical command/stdout/stderr but different exit codes now share one prompt-cache entry; the served summary header embeds the stale `(exit N)` while the history row records the current exitCode. Fix: keep `exitCode` in the key alongside `maxTokens`/`maxLines`.
    - file: templates/.claude/ukit/runtime/output-compression.mjs:1387-1393 — hook requestKey omits `outputMaxTokens`/`outputMaxLines`. The budget is now configurable: a summary cached under a 600 budget is served verbatim when the user lowers `outputMaxTokens` (e.g. to 50), silently defeating the configured budget. Fix: include both resolved values in the key (same shape as the library key, plus exitCode).
  minor: (none)
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Core feature (configurable budget + skip-small fast path) is correctly implemented and all acceptance criteria pass; the two findings are cache-key defects that must be fixed before merge — both are one-line key-shape changes.

## Reviewer Verdict (Round 2 — fix round 1)

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2 (same as executor — covered by PLAN.md §Model-Tier Guard Override; no alternate tier resolves on this provider)
EXECUTOR_MODEL: devin/swe-2 (fix subagent C45Fix001)
VERIFICATION_RERUN:
  command: yarn test tests/hooks/outputCompressionHook.test.js tests/core/outputCompression.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/templateParity.test.js
  result: 83 pass / 0 fail (5 files, exit 0)
TEST_PLAN_COVERAGE: all-followed — round-1 findings verified fixed in source: src/core/output/index.js:1244-1251 requestKey now carries exitCode + maxTokens + maxLines; output-compression.mjs:1387-1394 requestKey carries exitCode + maxTokens:outputMaxTokens + maxLines:outputMaxLines; mirrors byte-identical (cmp IDENTICAL); new stale-cache test (tests/core/outputCompression.test.js:299-308) asserts distinct requestKeys, fromCache:false on both calls, and `(exit 0)` not `(exit 1)` in the second summary.
FINDINGS:
  critical: (none)
  important: (none)
  minor: (none)
NEXT_STATUS_FOR_INDEX: approved
NOTES: Both round-1 cache-key defects confirmed fixed at source level and covered by a real regression test; verification re-run green.
