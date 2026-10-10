# ORCHESTRATION — Regression Test Inventory

All deterministic (vitest / node:test), outcome-based.

| Matrix IDs | File | Tests |
|---|---|---|
| HD-01..13 | tests/hooks/createDelegationGuard.test.js, handoffPhaseCompletion.test.js, tests/consistency/handoffIntentReviewNeutral.test.js, tests/hooks/ompHookBridge.test.js, blockBreaker.test.js | prior wave (218 across 6 files); HD-13 via block-breaker (3rd identical refusal → STOP) |
| RT-01..10 | tests/index/routingOrchestration.test.js, tests/hooks/readOnlyMisroute.test.js | 26 + 25 |
| SR-01..08 | tests/index/symbolResolution.test.js, impactCallers.test.js, fallbackSearch.test.js | 29 total with sqlSymbols |
| RF-/clone | tests/index/routingOrchestration.test.js (signals + playbook selection); playbook text pinned by tests/manifest/userManifest.test.js | selection only — behavioral parity of an actual generated clone is NOT covered by a deterministic test (needs a live agent run) |
| SQ-01..09 | tests/index/sqlSymbols.test.js, symbolResolution.test.js | misspelt, separators, alias, multi-schema, dependents, ambiguity not silently resolved |
| GC-01..12 | tests/handoff/goalCompletion.test.js | 22 |
| Playbook evidence | tests/hooks/playbookEvidence.test.js | 19 |

Gaps (honest): RF-01..03/05/07/08 and RT-02/RT-03 assert routing, signals and playbook content, not that a live model produced behavior-equivalent code. SQ-06 (stale SQL file vs authoritative metadata) is source-only — no DB access. Hook-level greeting has no dedicated e2e (covered through readOnlyMisroute + skillRouterHook corpus).

Flakiness handling: two load-sensitive tests fixed (see ROOT-CAUSE-AUDIT §3); full `test:release-core` and `release:verify` rerun after fixes.
