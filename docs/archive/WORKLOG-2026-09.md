# Worklog archive (rotated from docs/WORKLOG.md)


## 2026-09-27 — C83 pstack→UKit playbook advisor study (docs-only)

- Cycle C83: 11 research/spec tasks, all approved (2 fix rounds). Deliverables in `docs/pstack/c82/`: GROUND_TRUTH_AUDIT, TELEMETRY_MEASUREMENT, GAP_ANALYSIS (13 mechanisms), PSTACK_PLAYBOOK_CENSUS (23 playbooks → 9 adopt/6 merge/8 defer), UKIT_PLAYBOOK_ARCHITECTURE_SPEC (15 work groups, contracts, review policy, cross-check matrix), UKIT_PLAYBOOK_TASKS (BL-001..033), UKIT_PLAYBOOK_DRAFTS, EVAL_MATRIX, INTEGRATION_MATRIX, UKIT_PLAYBOOK_ROADMAP (6 phases), ADVISOR_REPORT.
- Fresh measurements: telemetry 3,934 records; memory v2 57; route↔outcome join 25.7% (9/35); started→terminal 1.4%.
- Key correction: router DOES integrate playbook files via resolveWorkflowPolicy (route-task.mjs:5584) for 2 builtins — earlier "no router integration" claim fixed.
- Owner directives folded: default-on shipping, UKit-as-decider, speed+cost+quality, fix-loop→unic-decision escalation, session-history routing.
- No product code changed.

## 2026-09-27 — C84 playbook backlog P1+P2 implementation

- Cycle C84: 9 tasks (BL-001..012 mapped), all approved, 1 fix round. Real product code shipped:
  - Codex capability probes (scripts/probe/, hostCapabilities honest cells, review-lane ADVISORY-REACHABLE)
  - Route-audit schema fix (routeFingerprint/skillIds) + ring spill→segments (ledger parity)
  - Session-boot live emit (observability-emit hook, src+mirrors+omp bridge)
  - Shared route resolver (src/index/routeResolver.js + mirror) ending router split-brain; schema-off byte-identity
  - outcome.observed terminal emitters (receipts+stop-verdicts+resumable, codex enforcement=advisory)
  - Codex advisory-fallback contract (doctor codex-surface section, engineConformance pins)
  - Playbook registry (src/index/playbookRegistry.js + mirror) + playbookId route emission + investigation.md — fixture precision 13/13
  - small-feature.md fast path (path/fastPathKind emission, playbook-finding receipt kind)
  - bug-fix merge pass + completion predicate (repro-before/after + root cause required; unreproducible→INCONCLUSIVE)
- Pushed to main through 41d38392. Mirrors synced (267 targets clean).
