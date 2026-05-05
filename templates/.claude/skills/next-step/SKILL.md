---
name: next-step
description: Use when the user asks what to do next, asks for project status, says continue/làm tiếp without a concrete target, or needs a lightweight session-start orientation from docs/STATUS.md. Do not use as the primary skill for concrete debug, implementation, review, or docs tasks.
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
- Concrete task beats open-ended wording. Example: "I'm fixing login bug but unsure next step" is a debug approach question, not a global roadmap request.
- Do not scan the whole repo unless `docs/STATUS.md` is missing/stale and the user still wants project-level direction.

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
1. `docs/STATUS.md` (or existing root `STATUS.md` fallback)
2. `docs/CODE_MAP.md` only when navigation is needed
3. `docs/MEMORY.md` only when constraints/decisions affect the suggestion
4. routed index/tree summary only if status is stale, missing, or contradicted

## Output Shape

Keep output compact:

```md
STATUS freshness: 🟡 possibly stale
- last modified: YYYY-MM-DD HH:mm
- confidence: medium-low

Suggested next steps:
1. Candidate — why now — likely files — verification — risk
2. Candidate — why now — likely files — verification — risk

Recommended: ...
Why: ...
First check: ...
```

## Intent Handling

- `open-ended-status`: read status and suggest 1-3 candidates.
- `continue-existing-work`: prefer Active Work / Current Debug Threads, then Next Candidates.
- `scoped-advice`: do not produce a global roadmap; hand off to the concrete skill and suggest the immediate approach only.
- `debug-specific`, `implement-specific`, `review-specific`: do not use this skill as primary.

## Missing or Stale Status

If missing, suggest creating/updating `docs/STATUS.md` after the current task, but do not block the user.
If stale, say so visibly and treat old Next Candidates as hypotheses, not fact.
