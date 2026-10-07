# SPEC — C97 module 2 ownership contract (additive)

## 1. Problem and context
Read-only candidate evidence: C97-module2-intent-probes.json, C97-module2-scan-probes.json, C97-module2-cursor-probes.json under docs/AI_HANDOFF/benchmark. Existing fullstack command explicitly says handoff-implement claims planning work; classifier recognises only create/fullstack and first blocks. Scanner skips malformed newest JSON and returns older intent; Stop ignores parsed Command. No candidate is counted until fresh RED/GREEN and independent review.
## 2. Goals
Consistent explicit implementation ownership across classifier/Stop/resume/create-scope guard; exact newest command evidence; incomplete newest intent conservative unknown; nonterminal planning cursors cannot force fullstack without positive current implementation evidence.
## 3. Non-goals
No done-predicate weakening, numeric scan option redesign, unproven Skill namespaces, encoding-only cleanup, module3 guard writer-pattern edits, shared ledger mutation, existing task report replacement, live RUN change.
## 4. User journeys
create→implement claims work; fullstack→create pauses execution; newest Skill wins. Host append leaves incomplete opposite intent → unknown → real implementation fails closed. Planning-only RUN after compact → planning note, not fullstack continuation. Explicit implementation overrides planning cursor.
## 5. Functional requirements
- FR-M2-001 (004): Given supported Claude/omp/Codex structured invocation, classify exact handoff-implement as existing 'fullstack' intent, exact create as 'create', exact fullstack as 'fullstack'. Latest qualifying block/tag within one entry wins; nonqualifying later blocks do not erase qualifying intent. Claude command-name requires exact closing token boundary; native first nonempty heading accepts end/whitespace delimiter, not '-custom' suffix. Preserve existing optional ukit prefix/slash. Unknown namespace remains null until proven supported. Tool-result/foreign injected content never becomes intent. transcript prefilter includes implement. Existing boolean view and Stop wrapper still treat fullstack as ownership. Integration tests run real Stop, resume and model guard to prove create→implement releases create-scope source restriction without releasing Stop completion. Guard no-create transcript prefilter remains valid: create-scope has nothing to block there; create→implement contains create marker. No additional guard change without proved RED and revised target ownership.
- FR-M2-002 (005): Given a complete older entry and incomplete newest evidence-bearing JSON record (handoff command or ownership banner), return `{intent:null,known:false}`, not older known intent. Complete final JSON without newline remains `{intent:<newest>,known:true}`. Missing/unreadable remains unknown; complete small transcript with no intent remains known true/null; truncated tail with no found intent remains unknown. Keep bounded scan/deadline and no raw-text classification. Encoding behavior changed only if wrong ownership RED; reject ungrounded numeric option issues. Probe dispositions must state those exclusions.
- FR-M2-003 (006): Given nonterminal exact RUN Command handoff-create, Stop and compact/resume do not demand fullstack when latest intent is create, known-null or unknown. Positive latest fullstack/implement structured intent overrides planning cursor and retains existing block/resume. Only this command exception; missing/unknown Command and actual handoff-fullstack/implement/review retain legacy unknown fail-closed. Terminal done branch/predicate behavior unchanged, including malformed/failed predicates and existing test expectations. Resume startup/clear remains notice-only; planning compact/resume emits planning note without HANDOFF RESUME ownership banner. Ordinary resume semantics remain unchanged for real implementation; planning note must not fabricate ownership.
## 6. Fullstack scope
Backend: template_project/.claude/ukit/runtime/handoff-intent.mjs + active twin (004→005); stop-coordinator.mjs twins and template_project/.claude/hooks/handoff-resume.sh + active twin (006). Database/UI/API services: N/A — hooks only. Integration: real subprocess hooks with supported three-host-shaped fixtures, never claimed native live runs. Security: preserve structured-only evidence, unknown real-run block/resume and done predicates. Performance: five identical baseline/fixed samples elapsed milliseconds and UTF-8 output byte counts; >10% and >20ms median growth needs reviewer explanation, never weaker safety. Observability: task-owned evidence JSON; no shared ledger race. Deployment: normal future UKit install/update; paired-file rollback only, no data migration.
## 7. Data model
No persisted runtime schema change. New per-task evidence `docs/AI_HANDOFF/benchmark/C97-004-evidence.json`, C97-005-evidence.json, C97-006-evidence.json. Fields match canonical SPEC §7: candidateId/disposition/rootCause/baseSha/fixture/expected/actual/red/green/review/measurements. Multiple 004 root causes separate entries with separate actual RED logs; duplicate symptoms one cause. Null until evidence exists. Task files/logs are task-owned; coordinator merges later.
## 8. API contract
Existing `classifyHandoffEntry(entry)`, `classifyHandoffLine(line)`, `transcriptHandoffIntent(transcriptPath,{budgetMs,maxBytes}={})`, boolean `transcriptShowsHandoffRun(transcriptPath,opts={})`; no new intent enum. `evaluateHandoffCursor({projectRoot,now=Date.now(),lockBudgetMs=LOCK_BUDGET_MS,transcriptPath=null}={})` output none/block/advisory unchanged. Resume shell CLI accepts existing SessionStart payload.
## 9. UI behavior
N/A — no UI. Planning note must not contain ownership banner or implementation imperative; actual implementation retains existing banner and Next continuation. Unknown actual run keeps conservative behavior.
## 10. Edge cases
Suffix spoof, mixed qualifying blocks, tool output, no-newline valid JSON, incomplete newest opposite intent, missing/unreadable paths, small no-intent transcript, planning unknown versus actual-run unknown, terminal failed predicate.
## 11. Test matrix
| Area | Cases | File |
|---|---|---|
| Classification | implement; ordering; suffix; tool-result; host shapes | tests/consistency/c97IntentClassification.test.js (new) |
| Consumers | create→implement Stop/resume/guard; unknown real run | tests/hooks/c97ImplementConsumers.test.js (new) |
| Scanner | incomplete opposite latest; valid no newline; absent path; bounded tail | tests/consistency/c97IntentScanIntegrity.test.js (new) |
| Cursor | planning unknown; positive implementation; real run unknown; done predicate; startup | tests/hooks/c97PlanningCursorOwnership.test.js (new) |
## 12. Acceptance criteria
FR-M2-001→004, FR-M2-002→005, FR-M2-003→006 with actual distinct RED/GREEN, independent targeted rerun, twin cmp and five matched samples. Existing done/unreadable tests unchanged. New authority requires independent plan approval; MODULE02 placeholder retained until then.
## 13. Migration / upgrade steps
N/A — no data migration or new flags. Future package distribution ships reviewed template twins; no planner publish or product edits.
## 14. Open questions and chosen defaults
| Question | Default | Reason |
|---|---|---|
| New implement enum? | map to fullstack | existing consumers already share implementation value |
| Skill scopes? | reject as actionable until native support proved | synthetic spelling not contract |
| Numeric opts? | reject current concern | only default production callers grounded |
| UTF8 corruption? | no change without wrong intent RED | encoding noise is not root-cause evidence |
| Planning cursor unknown? | exact nonterminal Command:create exempt; positive implementation overrides | contract-driven, not phase heuristic |
| Partial intent? | unknown, never older known intent | protects actual-run completion |
## 15. Review checklist
All FR map to tasks; concrete happy/different edges; source targets and new parents verified; sequential same-file ownership; consumers audited; existing sections/reports/predicate untouched; no fabricated quota or native evidence.
