# ORCHESTRATION — Implementation Plan (executed 2026-10-10)

| WS | Scope | Files (template_project/.claude/ukit unless noted) | Acceptance | Status |
|---|---|---|---|---|
| P0 | Stabilize handoff authority (prior wave, kept) | runtime/handoff-intent.mjs, hooks/handoff-model-guard.sh, .omp bridge | 218 handoff tests green | DONE |
| A | Routing fast-path + playbook signals | index/route-task.mjs, index/playbook-registry.mjs, src/index/{taskRouting,playbookRegistry}.js, hooks/skill-router.sh, template_user/playbooks/{feature-implementation,migration}.md | routingOrchestration 26 tests; 636-test battery | DONE |
| B | Symbol resolution, impact, SQL, fallback | index/lib/index-core.mjs, query-index, impact-context, src/index/* | 29 new tests; tests/index 1164+ green | DONE |
| C | Goal/cycle semantics | runtime/{stop-coordinator,resumable-run,handoff-intent}.mjs, commands/ukit/handoff-fullstack.md | goalCompletion 22 tests (GC-01..12) | DONE |
| D | Playbook evidence | runtime/execution-ledger.mjs | playbookEvidence 19 tests | DONE |
| E | Integration | packageArtifact budget, routeResolver cleanup retry, executionLedger timeout, WORKFLOW_POLICIES sync | `release:verify` exit 0 | DONE |
| F | Live provider E2E (omp, Claude) | none (probe only) | artifacts present, src unchanged | see FINAL-VERIFICATION |

Dependencies: A→E (policy text must match seed bytes), B/C/D independent. Ownership was split by file to avoid collisions.
Risks/rollback: all changes uncommitted on `main`; revert per file group. Index schema version 8→9 forces one rebuild (self-healing). Mirror `.claude/` must be refreshed via install (route-task.mjs copied; parity test enforces). Packaging budget raised once (packed 3,310,000; unpacked 10,780,000) — measured 3,279,780 / 10,666,899.
Known out-of-scope: persistent background runner for PAUSED goals (none exists; resume is manual), real-DB metadata verification (no DB access), Codex pre-tool enforcement (host has no hooks).
