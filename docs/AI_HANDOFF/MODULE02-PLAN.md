# C97 module 2 — ownership and transcript integrity

## §1 Intent
Restore explicit implementation reacquisition, exact/latest structured command intent, conservative incomplete-tail handling and nonterminal planning cursor isolation. Candidate probes are not RED evidence. Never disable done predicates or unknown-transcript fail-closed behavior for real implementation runs.

## §2 Scope
TASK-C97-004 owns classifier twins and classifier/consumer integration tests. TASK-C97-005 sequentially owns the same twins for scan integrity, with separate tests. TASK-C97-006 owns Stop/resume twins and its own integration tests after 004. No same-wave file collision. Existing 001–003 reports, PLAN/SPEC, RUN predicate and shared ledger remain untouched. MODULE-C97-02 stays queued until independent review approves expansion. Scoped Skill naming excluded until native supported spelling is evidenced; numeric-option probes have no grounded production caller and are rejected as actionable defects; encoding-only corruption excluded unless wrong intent is reproducible. Module3 probe evidence retained for later, not included here.

## §3 Approach
Use existing intent values: handoff-implement maps to fullstack (implementation ownership), avoiding a new consumer enum. Exact command tokens in Claude tags and native first-line headings; latest qualifying block in an entry wins, unqualified/tool-result content never gains authority. Audit all consumers: Stop wrapper and boolean view, resume ownership and ordinary lane, create-scope guard and its prefilter. A create→implement transcript necessarily contains handoff-create so current guard prefilter reaches scanner; prove with real hook fixture, do not gratuitously modify guard or count prefilter as a separate bug. If a fixture proves additional consumer edits necessary, record drift and revise task before editing shared guard (module3 owns it).
Scanner returns unknown on incomplete newest evidence-bearing record instead of falling back to older contrary intent; valid final JSON without newline remains supported. Do not treat every malformed unrelated line as implementation intent. Keep bounded reads/deadline and whole-versus-tail known semantics. UTF-8 improvements only with wrong-behavior RED, not cosmetic encoding changes.
Cursor rule: only nonterminal RUN Command handoff-create is planning-only. Positive latest implementation intent reacquires ownership even for that cursor; create/null/unknown intent on a planning cursor does not demand fullstack. For actual handoff-fullstack/implement/review or missing/unknown Command retain existing ownership behavior, including unknown block/resume. Terminal done evaluation remains unchanged, with existing predicate tests mandatory. Resume startup/clear remains notice-only; compact/resume planning emits planning note without ownership banner; actual implement emits existing ownership banner.
Three tasks, two waves: 004 then 005+006. Max2 Sonnet executors; independent Opus plan/code review. Each root cause separately records RED/GREEN/reviewer rerun, not one test count per symptom. Five matched before/after samples per task: elapsed ms, stdout/stderr bytes, median/max, environment/base. No invented savings. Evidence files are task-owned; orchestrator merges only after landing. Safe complete base-relative landing, preserve exploration worktrees.

## §4 Test Plan
| Type | Test Name | Expected |
|---|---|---|
| happy | Existing fullstack/create | existing values unchanged |
| regression | Explicit implement after create | fullstack intent; Stop block, resume banner, guard source edit not create-scope blocked |
| ordering | Two qualifying Skill blocks | last qualifying block wins both directions; trailing unrelated block ignored |
| ordering | Multiple Claude user tags | newest exact qualifying tag wins both directions; trailing nonqualifying text/tag ignored |
| ordering | Native omp/Codex user blocks | newest qualifying first-line heading block wins both directions; trailing ordinary block ignored |
| boundary | Suffix command/create-custom | null, cannot spoof intent |
| security | Tool output/unknown Skill scope | no ownership invented |
| regression | Truncated newest opposite intent | intent null, known false; actual implementation cursor remains blocked |
| boundary | Valid final JSON without newline | newest intent known true |
| empty/error | Missing transcript / small no-intent file | missing known false; complete no-intent known true |
| regression | Nonterminal Command:create + unknown transcript | Stop none; compact planning note without resume banner |
| regression | Planning RUN latest create | Stop none; compact/resume planning note, no ownership banner or implementation imperative |
| empty edge | Planning RUN known-null | Stop none; compact/resume planning note, no ownership banner or implementation imperative |
| security | Explicit implementation or actual run unknown | block/resume retained |
| terminal | Phase done failed predicate | existing block retained, irrespective planning addendum |

## §5 Verification
No lint/typecheck scripts in package.json. Runtime/hooks convention and existing neighbouring tests used; every task has nonempty targeted selection. Commands from repository root:
```bash
yarn test tests/consistency/c97IntentClassification.test.js tests/hooks/c97ImplementConsumers.test.js tests/consistency/handoffIntentSeparation.test.js tests/hooks/createScopeGuard.test.js tests/hooks/handoffResumeIntent.test.js
yarn test tests/consistency/c97IntentScanIntegrity.test.js tests/consistency/handoffIntentSeparation.test.js tests/hooks/stopCoordinator.test.js
yarn test tests/hooks/c97PlanningCursorOwnership.test.js tests/hooks/stopCoordinator.test.js tests/hooks/handoffResumeIntent.test.js tests/hooks/handoffResumeHook.test.js
cmp template_project/.claude/ukit/runtime/handoff-intent.mjs .claude/ukit/runtime/handoff-intent.mjs
cmp template_project/.claude/ukit/runtime/stop-coordinator.mjs .claude/ukit/runtime/stop-coordinator.mjs
cmp template_project/.claude/hooks/handoff-resume.sh .claude/hooks/handoff-resume.sh
```
Coordinator full yarn test once per wave after prior broad run completes; no broad per executor. New parents verified; exact task validator commands run before ready. No product implementation by planner.

## §6 Acceptance
- [ ] FR-M2-001→004: implement reacquisition, newest blocks and exact boundaries separately reproduced and reviewed; consumer integration proved.
- [ ] FR-M2-002→005: truncated newest intent yields unknown, final complete/no-newline and unreadable semantics preserved.
- [ ] FR-M2-003→006: nonterminal planning cursor isolated; positive actual implementation enforced; terminal done predicates unchanged.
- [ ] All: five-sample actual evidence, twins parity, different-model reviewer reruns, duplicate/rejected candidates excluded.
- [ ] Coordinator: preserve existing states, safe landing, max2, independent approval before replacing MODULE02 placeholder, no user questions.

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: guard prefilter claim not presumed a separate defect; existing create marker makes transition reach scanner; numeric-only and encoding-only concerns excluded; same-file scanner changes sequenced; terminal done predicate explicitly unchanged.
Known gaps: actual RED/native-host evidence pending; scoped Skill support unproven; no guaranteed quota; if integration exposes additional guard edits revise before execution.

## Module 2 Plan Review Log
### Round 1 — 2026-10-07 · independent reviewer unic-opus · Issues Found
1. TASK004 matrix lacked newest Claude user tags and native user blocks despite FR-M2-001. Added both-direction tag and omp/Codex block fixtures, with trailing nonqualifying content explicitly ignored.
2. TASK006 matrix lacked planning latest-create and known-null branches despite FR-M2-003. Added Stop plus compact/resume cases requiring release/planning note without ownership banner or implementation imperative.
Revision evidence: edits confined to additive MODULE02-PLAN and TASK004/006; original SPEC already mandates these branches and remains unchanged. Budget validators rerun; only existing target-count dismissals apply. No product/shared state edits. Ready for single Round2 independent review.

### Round 2 — 2026-10-07 · independent unic-opus · Approved
Both round1 coverage findings resolved: assistant/Claude-tag/native-user ordering tested both directions with trailing nonqualifying content; planning cursor latest-create and known-null Stop/compact/resume tested without ownership banners. No blocking planning findings. Approval covers planning only, not implementation evidence.

## Planner Report
PLANNER_MODEL: unic-opus
