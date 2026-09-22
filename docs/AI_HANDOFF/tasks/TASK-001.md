# TASK-001 — Output-compression budget + skip-small fast path

- Status: `ready`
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
