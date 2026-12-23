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

## Further candidates (second pass, requirement 798)

Same method: `rg` over `src`, `bin`, `scripts`, `template_project`, `manifests/*.yaml`, `package.json`, `src/cli` (command registry), plus basename and quoted-path string search (the `scripts/dev/dead-code-check.mjs` resolver also follows dynamic imports and quoted relative paths); `yarn dead-code:strict` before: 15 test-only modules, after: 6. Where a test file also covered live modules, those cases were kept.

| Module | Lines | Callers found (non-test) | Verdict | Evidence |
|---|---:|---|---|---|
| `src/core/agentRuntime/completionGate.js` | 181 | none | DELETED (already gone in `8ed252ea`, the "remove test-only agentRuntime completionGate + qualityComparison" commit that is an ancestor of this branch) | File no longer exists; `completionGate.test.js` gone. `docs/plans/UNIC_DECISION_MIGRATION.md:65` mentions it only as a RESOLVED, document-only item (historical, a docs/plans mention is not a caller) -> the doc line is left as written because `docs/plans` is frozen by `tests/consistency/ompDocsSync.test.js` (historical records guard); this audit row is the record that the module was removed. Remaining `completionGate` hits are changelog/worklog/archive history; `tests/hooks/completionGateRequestScope.test.js` is an unrelated hook. |
| `src/core/taskProgressGuard.js` | 229 | none (only a doc comment in `template_project/docs/AI_HANDOFF/tasks/_TEMPLATE.md` and bench gold query JSON) | DELETED | No import/script/CLI/manifest caller. Tests: `taskProgressGuard.test.js` deleted; guard cases removed from `tests/audit/handoffContracts.test.js` and `tests/cli/round5Bugs.test.js` (other cases kept). Template comment reworded; bench gold query `pa11` re-pointed to another live path; `index-gold*.json` baselines are frozen history. |
| `src/index/reviewPolicy.js` | 4 | none (re-export shim of shipped `review-policy.mjs`) | DELETED | Pure `export *` of the shipped mirror. `reviewPolicy.test.js`, `crossCheckMatrix.test.js` re-pointed to `review-policy.mjs`; `reviewPolicyParity.test.js` kept as export-surface + self-containment check (src-parity cases removed). |
| `src/index/impactContext.js` | 360 | none | DELETED | Live implementation is `resolveImpactContext`/`formatImpactConfidenceSummary` in shipped `index-core.mjs`; src copy imported only by tests. 4 test files re-pointed to `index-core.mjs`, all behaviour assertions kept and passing. `docs/CODE_MAP.md` line removed. |
| `src/decision/reviewVerdict.js` | 380 | none (bench scripts use the shipped `review-verdict.mjs`) | DELETED | Live implementation `review-verdict.mjs`. Tests re-pointed; src-vs-mjs parity cases removed (`reviewVerdictCli`, `reviewVerdictReceipt`); `VERDICT_CANDIDATES`/`BUCKET_CANDIDATES` are not exported by the mjs so the one lock-in was inlined. Re-pointing exposed that the mjs lacked the src copy's surrogate-pair guard in `truncate` (`cliRound2Bugs` caught it); the guard was ported into the mjs. Allowlist owner paths and mjs header comment updated; bench eval corpus path list updated. |
| `src/core/observability/emit/sessionBoot.js` | 407 | none (`observability-emit.mjs` is the shipped implementation) | DELETED | Tests re-pointed to the mjs (`sessionBoot.test.js`, `outcomes.test.js`, `engineConformance.test.js`, `outcomeLinkage.test.js` mirror-only); `sessionBootEmitParity.test.js` deleted (src-vs-mjs parity; its dev-mirror byte parity is covered by `templateParity`). Comments in `lifecycle.js`, `config.js`, `recorder.js` fixed. |
| `src/core/observability/schema/compatibility.js` | 180 | none | DELETED | Only `compatibility.test.js` imported it. Cases that did not use it (payload extensions, v1.1 envelope fields, malformed stream records) kept as `schemaPayloadExtensions.test.js`; registry-lifecycle/version-gate cases removed with the module. |
| `src/core/observability/support/renderer.js` | 130 | none (`agentRuntime/diagnostics.js` has its own private `renderBundleSummary`) | DELETED | Only `import.test.js` used it. Fixture now writes a literal `AI_README.md`; renderer-only cases replaced by two import-side cases so the doc-cited `it(` count (34) stays true; `w4Support` file list updated. |
| `src/core/codeintel/manifest.js` | 181 | none (`scanManifest` unused; sibling `observability/support/manifest.js` is a different live module) | DELETED | `scanManifest` cases removed from `codeintel.test.js`, `techIntelCodeintelRound6Bugs.test.js`, `agentRuntimeTechIntelRound7Bugs.test.js`; other cases kept. |
| `src/diagnostics/classifyHang.js` | 246 | none | DELETED | Only liveness tests. `classifyHang.test.js` deleted; `hangScenarios.test.js` keeps every real-process scenario (reap, lock, index deadline, transcript, symlink) and drops only the classifier assertions and the C19 lane-map; `diagnosticsRender` orphan-export list and `CODE_MAP.md` updated; bench blind query `bv08` removed. |
| `src/core/observability/evaluation/scorecard.js` | 465 | `scripts/bench/data-foundation.mjs` (dynamic import) | KEPT | Repo script caller (`--evaluate`). |
| `src/core/observability/evaluation/replay.js` | 149 | `scripts/bench/data-foundation.mjs`, `scorecard.js` | KEPT | Repo script caller. |
| `src/core/observability/evaluation/perturbation.js` | 273 | `scripts/bench/data-foundation.mjs` (`--perturb`) | KEPT | Repo script caller. |

Also removed from `package.json` `files` and the `packageArtifact` approved-exclusion list: the negations of the nine deleted modules (completionGate was already gone). Still test-only but out of this pass's list: `agentRuntime/context.js`, `experiments/scorecard.js`, `crossCheckMatrix.js`, `importResolution.js`, `piStatusModel.js`, `sensitivePath.js`.

Not audited: `src/core/memory/recordIndex.js` (owned by another agent).

## Pass 3 (2026-12-09, 5.2.17): the remaining test-only modules

`yarn dead-code` at 5.2.17: orphans 0, test-only 6 (down from 14 in the V5 inventory; the other eight were deleted in
pass 2). `src/core/memory/recordIndex.js` no longer exists. Disposition of each remaining one:

| Module | Lines | Non-test reference | Decision | Reason |
|---|---:|---|---|---|
| `src/index/crossCheckMatrix.js` | 4 | parity tests only | KEPT | Re-export shim of the shipped `cross-check-matrix.mjs`; `tests/consistency/crossCheckParity.test.js` uses it to pin the src↔template surface. No logic, nothing to remove. |
| `src/index/piStatusModel.js` | 2 | `docs/design/pi-status-model.md` | KEPT | Same re-export shim pattern for `pi-status-model.mjs`. |
| `src/core/experiments/scorecard.js` | — | `scripts/audit/instruction-audit.mjs` (`scorecard` command, dynamic `import(path.join(...))`) | KEPT | Real repo-script caller; the dead-code resolver does not follow `path.join` dynamic imports, so it is a false "test-only". |
| `src/index/importResolution.js` | 482 | `scripts/bench/uve-shadow.mjs` mutation M4 | KEPT | Target of the UVE shadow mutation corpus; removing it would invalidate the recorded shadow evidence. Not shipped. |
| `src/index/sensitivePath.js` | 21 | `scripts/bench/indexBlind.json` bv13, `baselines/index-gold.json` | KEPT | Gold/blind index retrieval targets; excluded from the npm package (`!src/index/sensitivePath.js`). |
| `src/core/agentRuntime/context.js` | 571 | none | DELETED (pass 4) | No runtime caller. Deleted with its three dedicated test files (`context`, `contextManifest`, `contextPackCandidates`); the two round-bug files were split (their unrelated tests stay), and the package.json / packageArtifact exclusions were removed. |

Result: nothing shipped in the npm package is test-only. Pass 4 deleted `agentRuntime/context.js`; the five remaining test-only modules above are the full allow-list, enforced by `tests/audit/deadModulesRepoGuard.test.js` (import-graph walk from bin/scripts/template entries; fails on any new unreachable or unlisted test-only `src/` module).

## Pass 5 (2026-12-23): second copies inside the package

- `src/index/verificationMap.js` and `src/bug/triageBug.js` held their own copy of logic the package also ships for the agents. Both now pass on to the shipped module; the stricter lookups of the first moved there.
- Helpers that several scripts of `.claude/ukit/index` had each written for themselves are in `lib/kit.mjs`, `lib/batch-kit.mjs`, `lib/context-cli.mjs` and `lib/saved-text.mjs`. `tests/trace/b48/l2-one-copy.test.js` fails when a function body exists twice.
- What became of every verification file of 4.0.1, with the answers of the old and the new code to the same questions: `docs/release/evidence/v5-b48-l2-replaced.json`, checked by `tests/trace/b48/l2-replaced.test.js`.
