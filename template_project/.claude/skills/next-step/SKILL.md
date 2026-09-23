---
name: next-step
description: Use when the user asks what to do next, asks for project status, says continue/làm tiếp without a concrete target, or needs a lightweight session-start orientation from docs/STATUS.md and optional docs/TASKS.md. Do not use as the primary skill for concrete debug, implementation, review, or docs tasks.
---

# Next Step

## Purpose

Suggest the next useful project action without scanning the whole repository.

This skill is for open-ended continuity prompts such as:
- "what next?", "project status?", "where are we?"
- "continue", "continue from last session"
- "làm gì tiếp?", "làm tiếp", "project đang ở đâu?"

It is **not** a replacement for concrete workflows. If the user names a bug, feature, file, test, PR, or review target, keep the concrete workflow primary and use this skill only as background if useful.

## Hard Guardrails

- End users should not need to know this skill name.
- Do not ask users to run a `next-step` command. The human workflow remains `ukit install` + natural language.
- `docs/STATUS.md` is orientation, not truth. Source code, tests, and the UKit index win.
- `docs/TASKS.md` is a local AI task queue, not a roadmap and not source truth.
- Concrete task beats open-ended wording. Example: "I'm fixing login bug but unsure next step" is a debug approach question, not a global roadmap request.
- Do not scan the whole repo unless `docs/STATUS.md` is missing/stale and the user still wants project-level direction.
- When reading `docs/TASKS.md`, perform only safe cleanup by default: remove exact duplicates, prune `Done Recently` to 10 lines, and move stale/vague items to `Deferred / Needs Human Review`; do not delete unfinished human-authored tasks unless explicitly asked and clearly obsolete/duplicated.

## Freshness Check

Before relying on status content, check both:
1. filesystem modified time for `docs/STATUS.md` (fallback: root `STATUS.md` if present)
2. the `Last meaningful update` field inside the file

Use this cue in your response:

- 🟢 fresh: modified within 24h
- 🟡 possibly stale: 24-72h old
- 🔴 stale: older than 72h
- ⚪ missing: no status file yet

If stale or missing, downgrade confidence and verify with the smallest current tree/index/context signal before recommending work.

## Input Order

Read only what is needed:
1. `docs/AI_HANDOFF/ACTIVE.md` first when the prompt explicitly names handoff / `ukit:handoff` / brainstorm-to-task flow
2. `docs/STATUS.md` (or existing root `STATUS.md` fallback) for normal status/continue prompts
3. `docs/TASKS.md` only for queued-task prompts, “continue” with no active status, or when status points at queued work
4. `docs/CODE_MAP.md` only when navigation is needed
5. `docs/MEMORY.md` only when constraints/decisions affect the suggestion
6. routed index/tree summary only if status/tasks are stale, missing, or contradicted

## Output Shape

Keep output compact:

```md
STATUS freshness: 🟡 possibly stale
- last modified: YYYY-MM-DD HH:mm
- confidence: medium-low

Suggested next steps:
1. Candidate — why now — likely files — verification — risk
2. Candidate — why now — likely files — verification — risk

Queued tasks (if `docs/TASKS.md` was used):
- Ready: task title — acceptance — verification
- Deferred/blocked: compact note only if relevant

Recommended: ...
Why: ...
First check: ...
```

## Intent Handling

- `open-ended-status`: read status and suggest 1-3 candidates.
- `queued-task-selection`: read `docs/TASKS.md`, prefer `Ready for AI`, and suggest the best next task with acceptance/verification.
- `continue-existing-work`: prefer Active Work / Current Debug Threads, then `Ready for AI`, then Next Candidates.
- `scoped-advice`: do not produce a global roadmap; hand off to the concrete skill and suggest the immediate approach only.
- `debug-specific`, `implement-specific`, `review-specific`: do not use this skill as primary.

## Missing or Stale Status

If missing, suggest creating/updating `docs/STATUS.md` after the current task, but do not block the user.
If stale, say so visibly and treat old Next Candidates as hypotheses, not fact.
