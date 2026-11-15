# Topic: src/core/compact
<!-- ukit-topic dir=src/core/compact fingerprint=ed6e6e22f987144ec3dea19e7d3289af3b42ab76 files=3 -->

Generated skeleton for `src/core/compact` (3 files, built 2026-11-15). Facts below come from the index, the edit graph and cited notes; rebuild with `ukit memory topic build src/core/compact`. If the module changed since the build the page is stale: verify before relying on it.

## What it is for
- No header comments found in the key files.

## Key files
- `src/core/compact/threshold.js` exports buildCompactPressureState, buildCompactThresholds, buildThresholdCompactPlan, readCompactPressureState, registerOutputPressure, registerPromptPressure; imported by 5+ file(s)
- `src/core/compact/index.js` exports appendCompactHistory, compactContextBlock, readCompactHistory, recordCompaction; imported by 5+ file(s)
- `src/core/compact/contextBudget.js` exports deriveAutoCompactWindow, deriveCompactBudget, loadShippedCompactBudget; imported by 5+ file(s)

## Entry points (imported from outside the module)
- `src/core/compact/threshold.js` used by `src/core/memory/retrieval.js`, `src/core/status.js`, `tests/core/compactRuntimeParity.test.js` (+2)
- `src/core/compact/index.js` used by `src/core/memory/retrieval.js`, `src/core/output/index.js`, `tests/audit/handoffContracts.test.js` (+1)
- `src/core/compact/contextBudget.js` used by `src/core/runtimeConfig.js`, `src/render/buildVariables.js`, `tests/audit/handoffContracts.test.js` (+1)

## Mirrors and tests
- mirror: `src/core/compact/threshold.js` -> `template_project/.claude/ukit/runtime/compact-threshold.mjs`
- tests (11): `tests/audit/handoffContracts.test.js`, `tests/consistency/ompContextLayer.test.js`, `tests/core/autoCompactWindow.test.js`, `tests/core/compactRuntimeParity.test.js`, `tests/core/compactThreshold.test.js`, `tests/core/gatewayResilienceEnv.test.js`, `tests/core/stateFileLocks.test.js`, `tests/core/tokenPipeline.test.js`, ...

## Notes naming this module
- No memory note names a path in this module.

## Evidence
- built from: .cache/index/edit-graph.json, .cache/index/symbols.json, 3 file(s) under `src/core/compact`

## Agent notes (fill in; kept across rebuilds)
<!-- ukit-topic:agent-start -->
_Not filled in. The agent working in this module may replace this line with what it learned; keep it short and cite files._
<!-- ukit-topic:agent-end -->
