# V5-13 Lean Code audit

Scope: seven tests-only candidates from the V5 inventory. Method for each: `rg` over `src`, `bin`, `scripts`, `template_project`, `manifests/*.yaml`, `package.json`, CLI-documenting docs, and the module basename without extension; CLI command registry check (`src/cli`); `template_project` mirror check. No dynamic import or string path to any candidate exists outside `package.json` `files` negations and tests.

Tooling: knip is not configured (no `knip` in `package.json`, no knip config), so a local rg-style scan was used (every `src/**/*.js` basename searched in the rest of `src`, `bin`, `scripts`, `template_project`, `manifests`).

## Decisions

| Module | Lines | Production callers | Decision | Evidence |
|---|---:|---|---|---|
| `src/core/taskBudgetValidator.js` | 251 | none | DELETED | Shipped CLI `template_project/.claude/ukit/index/task-budget-validator.mjs` (manifest `ukit-index-task-budget-validator-script`) is a self-contained byte-duplicate (imports only node builtins); the `src/` copy was only a test twin. Tests re-pointed at the shipped `.mjs` (the live implementation); twin-parity assertions removed. |
| `src/core/handoffDocValidator.js` | 154 | none | DELETED | Same: live code is `handoff-doc-validator.mjs`. Header comment states it is duplicated "into the shipped CLI twin". Tests re-pointed at the `.mjs`. |
| `src/core/reviewPanelAggregate.js` | 209 | none | DELETED | Live code is `review-panel-aggregate.mjs` (used by `scripts/probe/codex-capability-probe.mjs`, handoff commands). Tests re-pointed at the `.mjs`; byte-parity test between `template_project` and `.claude` kept. |
| `src/core/agentRuntime/runtimeSupport.js` | 255 | none | DELETED | `buildRuntimeSupportRecords` only in its own test and a doc example; `buildHostCapabilityMap` was a one-line alias of `listHostAdapters` (kept covered in `hostAdapters.test.js` by calling `listHostAdapters` directly). `DEFAULT_CAPS` hit in `projector.js` is that file's own constant. Live support-bundle path is `diagnostics.js exportSupportBundle`. Docs `GATEWAY.md`, `decision-runtime-replay.md` updated. |
| `src/core/agentRuntime/qualityComparison.js` | 112 | none | DELETED | Only `qualityShadow.test.js` imported `runQualityShadow`; no src/script/template/manifest/CLI reference. |
| `src/core/observability/evaluation/experimentPlan.js` | 95 | none | DELETED | Only its own test and the `w6Evidence` consistency test (purity check and doc token). Those references and the archived w6 evidence doc section were updated. |
| `src/index/contextPack.js` | 285 | none | DELETED | `buildContextPack` only in its own test; `agentRuntime/context.js` mentions it only in comments (`contextPackToCandidates` maps plain data and does not import it). `sensitivePath.js` is still used by `context.js`; comments fixed. |

Total removed source: 1361 lines. `package.json` `files` negations and `APPROVED_PACK_EXCLUSIONS` entries for these seven were removed; `REPO_ONLY` list in `agentRuntimePackParity.test.js` updated.

## Tests

Deleted (tested only a deleted module): `tests/core/agentRuntime/runtimeSupport.test.js`, `tests/core/agentRuntime/qualityShadow.test.js`, `tests/core/observability/experimentPlan.test.js`, `tests/index/contextPack.test.js`.

Kept and re-pointed to the live `.mjs` implementation (behaviour assertions kept, src/twin parity assertions and constant lock-ins removed): `tests/core/{taskBudgetValidator,handoffDocValidator,reviewPanelAggregate}.test.js`, `tests/audit/handoffContracts.test.js`, `tests/core/{installRound6Bugs,cliRound2Bugs}.test.js`, `tests/index/c91SpecGuards.test.js`, `tests/decision/round5Bugs.test.js`. Removed: parity-only cases (`case 4 — shipped twins`, `case 6 parity`), and `DEFAULT_CRITERIA`/`VERIFICATION_MINUTE_TABLE` lock-ins (those constants are not exported by the shipped `.mjs`).

## Further candidates (not deleted, not verified to deletion standard)

- `src/core/agentRuntime/completionGate.js` (181 lines): after this change it has no src/bin/script/template/manifest reference (its only importer was `qualityComparison.js`); tests `completionGate.test.js` and `observabilityRound4Bugs.test.js` use it. Mentioned in `docs/plans/UNIC_DECISION_MIGRATION.md` -> needs owner confirmation of intent before deletion.
- `src/core/memory/recordIndex.js`: owned by another agent, skipped.
- Other tests-only modules per `package.json` negations (`taskProgressGuard`, `reviewPolicy`, `impactContext`, `reviewVerdict`, `scorecard`, `replay`, `sessionBoot`, `compatibility`, `renderer`, `codeintel/manifest`, `perturbation`, `classifyHang`): not audited in this pass; a few are referenced by repo-only scripts or shipped `.mjs` via templates and need the same proof first.
