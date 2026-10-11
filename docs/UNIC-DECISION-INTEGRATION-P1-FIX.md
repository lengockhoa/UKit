# UNIC-Decision integration P1 fix

Scope: canonical UKit checkout only. No push, publish, install, production call or inference. Source audit: `LAYA_DECISION/docs/UNIC-DECISION-UKIT-INTEGRATION-AUDIT.md`.

## Root causes and fixes

| Defect | Root cause | Fix (files) |
|---|---|---|
| Sidecar model overrode hard rules | canary/default accepted any in-enum model answer | `sidecar-decision.mjs` `runDecision`: all six decisions return the deterministic answer in every stage; no adapter call, so no inference |
| Escalation lowered lane/depth | model lane only compared to current lane; model depth only compared to `none` | `fix-loop-escalation.mjs`: lane is always `deterministicLane` (no lane ordering is defined by policy); depth = max(deterministic floor, model depth) via the existing order `none<runnable<review-round<escalate`; plane stage `shadow` never applies model output |
| Review approved over critical | verdict floor applied only when findings were truncated | `review-verdict.mjs` `foldBatchResult`: floor always applied (`clamp:safety-floor`); `Act on` buckets cannot be downgraded; shadow returns deterministic result only |
| Score 1..N mis-read by Laya as 0..2 | integer schema, legend only in property description | `protocol.js` + `unic-decision.mjs` `encodeQuestion`/`validateValue`: score is a string enum of the ordered labels, rubric in function description, decode by `indexOf+1`; duplicate/empty labels throw; numeric score answers are rejected |
| maxBatchQuestions / maxEnumLabels ignored | no preflight | `client.js` and `unic-decision.mjs` `requestBatch`: defaults 8 / 11; violation returns `unsupported` (`max-batch-questions`, `max-enum-labels`) before any transport call; duplicate question keys return `invalid` |

The four `template_project/.claude/ukit/index` modules were synced byte-for-byte to the dev `.claude/ukit/index` mirror.

## Behavior changes

- Sidecar `modelAnswer`/`agreement` fields are no longer produced; model advisory for sidecar is removed, not shadowed.
- `route.rigor.v1` / `preflight.rigor.v1` answers are now labels (`r0`..`r4`) on the wire; parsed value is still integer 1..N. Existing fixtures updated.
- Oversize requests now fall back to deterministic decisions instead of being sent. Callers that exceed the caps today (route 10 questions, playbook 16 choices, review up to 25 questions) will therefore fall back until they are split or caps are raised in config. **Not batched/split in this change.**

## Follow-up pass (after 9971eac0)

- **Escalation twin fixed.** `src/index/fixLoopEscalation.js` (the live `taskRouting.js` import) still had the lane/depth downgrade; 9971eac0 only fixed the template twin. Same fix ported: lane = deterministic lane, depth = max(floor, model) and never from `shadow`. The old test "model laneDeepening wins" encoded the bug and was changed to the desired behavior.
- **Route shadow batch honours the caps.** `runRouteDecisionShadow` (route-task.mjs) drops questions whose enum exceeds `maxEnumLabels` (only `playbook.select.v1`, 16 labels), keeps table order up to `maxBatchQuestions`, still sends ONE batch, and lists `skippedDecisionKeys` on the receipt. Before: the 10-question batch would be `unsupported` as a whole. Now 8 of 10 route questions are still observed; `playbook.select.v1` and `tier.selection.v1`/`verification.depth.v1` (table tail) are not observed unless the caps are raised in config. Shadow is observation-only, so no routing behavior is lost.
- **Review batch**: up to 25 questions still returns `unsupported` over the cap and the deterministic verdict is used (verdict floor is deterministic anyway). Model bucket judgment for findings beyond the cap is lost until the caps are raised or review is split. Not changed.
- **Cap origin**: 11 labels comes from `docs/pstack/UNIC_DECISION_SPEC.md` ("SHOULD use at most 11 ... MUST be shortlisted"); 8 has no documented rationale (spec leaves `maxBatchQuestions` unset). Not raised.
- **Sidecar** is deterministic-only: result schema keys are unchanged except `modelAnswer`/`agreement`/`fallbackCode` are no longer emitted; the six answers equal the deterministic oracle.
- New tests (`tests/decision/integrationP1.test.js`, 31 passing): escalation off/shadow/canary/default for both twins (no lower depth, no lane swap, call count), review critical/important/minor + shadow, shadow cap trimming with a single spawn, unsupported fallback, and an offline round trip through the Laya server translator (`laya-mlx/tests/ukit_server_contract_offline.py`, read-only, skipped if absent) for 3 and 5 levels plus choice/noul.

## Finalization pass (batch handling, sidecar cleanup, package size)

- **Route shadow**: selection is semantic, not positional. Enums over `maxEnumLabels` are skipped (`enum-cap`, never truncated: `playbook.select.v1`), `verification.depth.v1` is skipped as `redundant` (asked authoritatively by the fix-loop escalation batch and has no route baseline), the rest is ranked baseline-comparable first and cut at `maxBatchQuestions` (`batch-cap`). One batch, no extra call. The receipt carries `skippedDecisions[{decisionKey, reason}]`, `coverage {asked,total,complete:false}` and `outcomeClass: 'partial'` (never `accepted`). Today: 8 of 10 asked, 2 skipped.
- **Review**: when verdict + one bucket question per finding exceeds the cap, ONE batch asks the verdict plus only findings whose bucket the model can change (non-`Act on` findings). `Act on` findings (critical/important/unknown) are a deterministic floor the model cannot lower, so they are not sent; their buckets read `deterministic:not-asked`. Output adds `coverage {asked,total,skippedFindingIds,reason:'batch-cap',complete:false}` and `outcomeClass: 'partial'`. The verdict floor still runs on ALL findings, including unsent ones. Within the cap nothing changes (no `coverage` key). Cap source: `decisionPlane.maxBatchQuestions` (default 8). Both `review-verdict.mjs` and `src/decision/reviewVerdict.js` builders accept `maxQuestions` (default unlimited, so existing callers are unchanged).
- **Sidecar**: unused adapter helpers (`runAdapterBatch`, `validModelAnswer`) removed after grepping for consumers (none). `--fixture` passthrough, `--list`, result schema keys unchanged.
- **Package size** (npm pack, measured from `git archive` trees, no checkout changes): pre-P1 `9971eac0~1` 3,298,683; `9971eac0` 3,299,194; `2b1d38f8` 3,307,895; HEAD + this pass's P1 files only 3,308,308 (under the 3,310,000 budget); working tree including uncommitted OMP files 3,314,199. The overage comes from the uncommitted OMP compaction work (`src/core/ompProjectConfig.js` and related) and was already accompanied by an uncommitted budget raise in `tests/integration/packageArtifact.test.js` by the OMP owner; that file and the OMP files are NOT part of these commits. No dead or duplicate files were found in the pack (largest groups: `template_project/.claude` 6.5 MB, `src/core` 1.8 MB, `src/index` 0.6 MB; bench/perf/audit scripts are pinned by existing tests). P1 alone stays within budget.

## Tests and evidence

- New: `tests/decision/integrationP1.test.js` (score 3/5 round trip, invalid/missing/duplicate, caps with throwing transport, critical review).
- Updated to desired behavior: `sidecarDecision`, `reviewVerdictCli`, `protocol`, plus rigor fixtures in `unicDecision`, `shadow`, `decisionPlane`, `taskRouting`.
- Targeted run after fix: 6 files / 111 tests, exit 0. Affected-suite run: exit 0 after fixture updates.
- Full `vitest run` (final): exit 1, 12 failures, all byte-parity/install-drift checks between live mirrors and templates for files this task did not touch (`record-execution.mjs`, `skill-router.sh`, `cron-operation-adapter.mjs`, `operation-evidence.mjs`, `route-resolver.mjs`, `route-task.mjs`, omp bridge, settings.json, rollout). They come from pre-existing uncommitted work in the checkout.
- **RED was not captured.** Fixes were applied before the new assertions were run, so there is no pre-fix FAIL log for the new tests. The only pre-fix evidence is the audit's reproductions.

## Limits / not done

- No request splitting: oversize non-review/non-shadow requests are `unsupported` and fall back deterministically.
- Escalation lane model answers are never applied (conservative).
- Several helper worktrees were accidentally created under `LAYA_DECISION/.claude/worktrees/` by mistaken tool calls; none edited anything. They are left in place for the owner to remove.

## UNIC-Decision server items (not changed)

- Server maps generic integers to 0..2 and ignores property descriptions; UKit now avoids this by using enums. Server-side `unic-decision` model alias remains unresolved.

## Owner approval before production

Cap defaults (8/11), the removal of sidecar model decisions, and the rigor wire-format change.
