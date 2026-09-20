# TASK-221 — Deterministic file/symbol summaries (L3 detail) (CI-304)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §7, §8, §15
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship deterministic extractive summaries (`summaries.js`) and an L3 evidence
tier: `deep_flow` and `analogy` packets attach `summary` fields to top evidence
items; `packetToText` renders them. No model calls, no deps.

## Target Files

- `src/core/codeintel/summaries.js` — NEW: `summarizeFile`, `summarizeSymbol`
- `src/core/codeintel/compiler.js` — remove `'deep_flow'` from `UNAVAILABLE_LANES`; `DEPTH_LEVEL` `deep_flow:'L3'`, `analogy:'L3'`; L3 summary attach block (top `summaries.maxItems ?? 5` evidence items with a path)
- `src/core/codeintel/packet.js` — `packetToText` renders `e.summary` line under evidence items
- `tests/core/summaries.test.js` — NEW
- `tests/core/codeintel.test.js` — extend: L3 packet assertions (different wave than TASK-219 — file already updated by then)
- `tests/core/contextPacket.test.js` — extend: summary render

## Progress

<!-- append per RULES.md milestone format; start empty -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `summarizeFile` extractive | summary contains leading docblock first sentence + top symbol names; `symbolCount`/`bytes` populated; deterministic across two calls | tmp file with docblock + exports |
| 2 | unit | `summarizeSymbol` | docblock-above-decl + signature line ≤ maxChars | function with JSDoc |
| 3 | edge (empty) | file with no docblock/symbols | still returns bounded summary (path/dirname fallback) or `null` per contract — assert chosen behavior | minified one-liner file |
| 4 | edge (boundary) | `maxChars` truncation | summary length ≤ maxChars, cut on word boundary, no mid-word break | 300-char docblock, maxChars 80 |
| 5 | edge (missing) | unreadable/nonexistent file | `summarizeFile → null`, never throws | missing path |
| 6 | integration | `compileContext` `deep_flow` | evidence items carry `summary` on top-N paths; no `provider unavailable` omitted for deep_flow; `validatePacket` clean | tmp index fixture |
| 7 | regression | `targeted`/`peek` packets unchanged | no `summary` field at L0/L1/L2 non-L3 modes; `packetToText` output for summary-less packets byte-identical | existing contextPacket/codeintel fixtures |

## Test Files

- `tests/core/summaries.test.js` — cases 1-5
- `tests/core/codeintel.test.js` — case 6
- `tests/core/contextPacket.test.js` — case 7

## Verification Commands

```bash
./node_modules/.bin/vitest run tests/core/summaries.test.js tests/core/codeintel.test.js tests/core/contextPacket.test.js
node bin/ukit code context "trace the install pipeline end-to-end" --mode deep_flow --json   # smoke: expect L3 summaries
yarn test   # wave-boundary regression net
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `deep_flow` no longer reports `graph evidence — provider unavailable`; L3 evidence carries `summary`.
- [ ] Summaries deterministic (no clock/random/model); file reads bounded (first 200 lines).
- [ ] `validateEvidenceItem` unchanged; `summary` optional everywhere.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-219 (`compiler.js` owner in wave 0 — this task edits the same file in wave 1; assume `UNAVAILABLE_LANES` contains only `'deep_flow'` after 219 lands; tolerate both shapes defensively).

## Interfaces

- Consumes: `IndexFileSyntaxProvider.symbols(filePath) → [{name,kind,line}]` (`providers.js`); evidence item shape `{level,source,why,path?,excerpt?}` (`packet.js`).
- Produces: `summarizeFile(rootDir, relPath, { maxSymbols?=8, maxChars?=240 }) → { path, summary, symbolCount, bytes } | null`; `summarizeSymbol(rootDir, relPath, symbolName, { maxChars?=160 }) → { path, symbol, summary } | null`. Evidence items may carry optional `summary: string`. Config keys (land in TASK-222): `codeIntel.summaries.enabled`, `codeIntel.summaries.maxItems` — read defensively.

---

## Discussion

(chưa có comment)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
-->
