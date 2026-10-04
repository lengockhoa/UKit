## Executor Report

STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5-5
EXECUTOR_SUBAGENT: -
SUMMARY: Fixed the five FIX-B router defects (force-include of advisor-plan, planning-only catalog signals, "có vấn đề" false positive, implementation-order gate, double classify in skill-router.sh) across all three classifier copies and both catalog copies.

FILES_CHANGED:
  - src/index/taskRouting.js: classifier (plan-this-task kept ungated; gate document kinds on hasMutationOrder after stripping plan-making verbs and handoff-create; `van(?!\s+de)`; VN `lap ke hoach cho task|tinh nang|yeu cau`); selectActiveSkills force-includes advisor-plan in slot one.
  - template_project/.claude/ukit/index/route-task.mjs: same classifier + selectActiveSkills change.
  - template_project/.claude/hooks/skill-router.sh: same classifier; advisorIntent computed once; advisor-plan force-included before the no-route check and kept first after the score sort.
  - src/index/routeCatalog.js + template_project/.claude/ukit/index/route-catalog.mjs (byte-identical): two advisor-plan signals ("plan this/these/the following task|work|request|feature", VN "lập kế hoạch cho task|tính năng|yêu cầu").
  - tests/index/advisorIntentRouting.test.js: 4 probe prompts + near-misses in CASES; new "advisor-plan force-include" describe (src deriveTaskRoute, mjs routeTask, real skill-router.sh hook, near-miss negatives).
  - tests/index/routeCatalog.test.js: 3 shouldRoute + 4 shouldNotRoute prompts.

TESTS_ADDED: see files above (classifier CASES rows, force-include describe, catalog route/no-route rows).

RED (before the fix, verbatim excerpt):
```
   × advisor-plan route entry (TASK-C94-005) > routes en: plan this task with a colon order to advisor-plan first 5ms
     → expected 'delivery' to be 'advisor-plan' // Object.is equality
   × advisor-plan route entry (TASK-C94-005) > routes vi: plan a named task to advisor-plan first 4ms
     → expected 'delivery' to be 'advisor-plan' // Object.is equality
   × advisor-plan route entry (TASK-C94-005) > routes vi: no diacritics plan a named task to advisor-plan first 0ms
     → expected 'delivery' to be 'advisor-plan' // Object.is equality
   × classifyAdvisorRequest > classifies "lập kế hoạch cho task thêm dark mode" -> advisor 3ms
     → expected null to be 'advisor' // Object.is equality
   × classifyAdvisorRequest > classifies "Kế hoạch này có vấn đề gì không?" -> null 0ms
     → expected 'advisor' to be null // Object.is equality
   × classifyAdvisorRequest > classifies "Test trong spec có vấn đề, sửa giúp tôi" -> null 0ms
     → expected 'advisor' to be null // Object.is equality
   × classifyAdvisorRequest > classifies "tài liệu README có vấn đề về format, chỉnh lại" -> null 0ms
     → expected 'advisor' to be null // Object.is equality
   × classifyAdvisorRequest > classifies "tai lieu README co van de ve format, chinh lai" -> null 0ms
     → expected 'advisor' to be null // Object.is equality
   × classifyAdvisorRequest > classifies "implement the plan from the spec in docs/SPEC.md" -> null 0ms
     → expected 'reference' to be null // Object.is equality
   × classifyAdvisorRequest > classifies "Implement the login page using the design doc as reference" -> null 0ms
     → expected 'reference' to be null // Object.is equality
   × classifyAdvisorRequest > classifies "Update the reference docs for the REST API" -> null 0ms
     → expected 'reference' to be null // Object.is equality
   × classifyAdvisorRequest > classifies "add retry to the advisor service and update docs" -> null 0ms
     → expected 'advisor' to be null // Object.is equality
   × classifyAdvisorRequest copy parity > route-task.mjs matches the src classifier on every fixture 1ms
     → lập kế hoạch cho task thêm dark mode: expected null to be 'advisor' // Object.is equality
   × advisor-plan force-include > src deriveTaskRoute activates advisor-plan first for "/ukit:handoff-fullstack đây là spec tôi đã thống nhất với advisor" 19ms
     → expected 'testing-quality' to be 'advisor-plan' // Object.is equality
   × advisor-plan force-include > route-task.mjs routeTask activates advisor-plan first for "/ukit:handoff-fullstack đây là spec tôi đã thống nhất với advisor" 54ms
     → expected 'testing-quality' to be 'advisor-plan' // Object.is equality
   × advisor-plan force-include > skill-router.sh persists advisor-plan as an active skill for realistic hand-offs 647ms
     → /ukit:handoff-fullstack đây là spec tôi đã thống nhất với advisor: expected 'update-status' to be 'advisor-plan' // Object.is equality
⎯⎯⎯⎯⎯⎯ Failed Tests 16 ⎯⎯⎯⎯⎯⎯⎯
      Tests  16 failed | 75 passed (91)
```

GREEN:
```
$ yarn vitest run tests/index/advisorIntentRouting.test.js tests/index/routeCatalog.test.js
 Test Files  2 passed (2)
      Tests  91 passed (91)
$ yarn vitest run tests/index/skillRouterLiveness.test.js tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/audit/payloadDocs.test.js
1 failed | 172 passed -- only "keeps the live and template skill-router hooks byte-identical" (ENOENT .claude/hooks/skill-router.sh: live mirror untracked/absent in the worktree)
```
Broader run (tests/index tests/hooks tests/audit/{payloadDocs,indexRouting,mirrorPayload} tests/consistency/routeResolverParity tests/manifest/advisorPlanSkill): 24 failures, all missing-live-mirror / installed-settings / sandbox rm-rf environment failures, plus one timing-sensitive test (skillRouterLiveness "does not wait for a cache adapter write", 299ms) that passes in isolation.

ISSUES:
  - Residual catalog false positive (not in scope): the catalog regex `advisor ... {0,3 words} ... docs` still scores advisor-plan for "add retry to the advisor service and update docs" in auto-routing (the classifier now returns null, so it is not force-included, but the catalog signal itself can still select it). Tighten that signal if it matters.
  - Defects 1 evidence: in a fixture carrying the full shipped skill list only "/ukit:handoff-fullstack đây là spec ..." lost advisor-plan to a competing skill; the other three probes already won on catalog score there. All four now pass through src, route-task.mjs and the real hook.
  - Design note: "plan this task ..." / "lập kế hoạch cho task ..." orders are deliberately not gated by hasMutationOrder (the order is itself "plan"); document kinds are gated after stripping plan-making verbs (create/build/make/write/tạo/viết ... plan|spec|roadmap) and `handoff-create`, because "build a plan from this advisor document" and "/ukit:handoff-create ..." contain mutation vocabulary but are plan requests.

route.intent-kind.v1 (defect 6, no change made): it is registered in src/decision/registry.js:177 as an owner-shortlist `choice` whose enum lives only in the description string (informational | mutation | investigation | review | delivery); nothing in src/ or tests/ consumes it yet and rolloutStage is `off`. Carrying an `advisor` value would take: adding it to the owner shortlist in taskRouting, updating the description/registry tests, and retraining/re-evaluating the decision model so it can actually emit the label; without a retrained model the enum change would be unfalsifiable, so it was left alone.

HANDOFF_TO_REVIEWER: yes
NEXT: ready for review
