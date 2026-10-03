# Trigger accuracy — advisor-plan (recorded 2026-10-04)

Method: a fresh general-purpose agent judged the skill's frontmatter description against 13 prompts. This simulates routing from the description; it is NOT the live UKit skill-router.sh run (see LIMITATIONS.md item 2). The live router classifier is covered by tests/index/advisorIntentRouting.test.js.

Should trigger: 6/6 (P2, P4, P6, P8, P10, P12)
Should not trigger: 7/7 (P1, P3, P5, P7, P9, P11, P13)
False positives: none
False negatives: none

The prompt texts were not preserved in the scratch output; each line below is the agent's verdict line copied verbatim, which names the prompt's content. The [should-trigger]/[near-miss] tags are the expected labels.

## Fixture and outcomes

- P1 [near-miss] NO - concrete bug fix; "advisory lock" is not an advisor.
- P2 [should-trigger] TRIGGER - advisor roadmap to turn into a plan and tasks for handoff-create.
- P3 [near-miss] NO - label rename; "Legal advisor" is only UI text.
- P4 [should-trigger] TRIGGER - advisor opinion and reference material to plan from.
- P5 [near-miss] NO - simple script edit; "advisory" is unrelated.
- P6 [should-trigger] TRIGGER - replan from advisor (cố vấn) feedback.
- P7 [near-miss] NO - code review, explicitly excluded.
- P8 [should-trigger] TRIGGER - replan a roadmap from a reference spec document.
- P9 [near-miss] NO - "replan" here means optimizing a SQL index, not replanning a plan document.
- P10 [should-trigger] TRIGGER - asks to plan any task (lập kế hoạch cho task này), written without diacritics.
- P11 [near-miss] NO - release and publish task, not planning.
- P12 [should-trigger] TRIGGER - /ukit:handoff-create with an advisor recommendation document.
- P13 [near-miss] NO - debugging a crash.

## Agent output (verbatim)

```
advisor-plan trigger verdicts (13 prompts):
P1: NO - concrete bug fix; "advisory lock" is not an advisor.
P2: TRIGGER - advisor roadmap to turn into a plan and tasks for handoff-create.
P3: NO - label rename; "Legal advisor" is only UI text.
P4: TRIGGER - advisor opinion and reference material to plan from.
P5: NO - simple script edit; "advisory" is unrelated.
P6: TRIGGER - replan from advisor (cố vấn) feedback.
P7: NO - code review, explicitly excluded.
P8: TRIGGER - replan a roadmap from a reference spec document.
P9: NO - "replan" here means optimizing a SQL index, not replanning a plan document.
P10: TRIGGER - asks to plan any task (lập kế hoạch cho task này), written without diacritics.
P11: NO - release and publish task, not planning.
P12: TRIGGER - /ukit:handoff-create with an advisor recommendation document.
P13: NO - debugging a crash.
UNSURE: P9 (the word "replan" with no plan document), P10 (no diacritics, though the intent matches "plan any task")
```
