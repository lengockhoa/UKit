# /ukit:create-handoff

Two-step: **lite model reads context** → **Opus writes plan**.

## Problem / feature
$ARGUMENTS

---

## Step 1 — Pre-read (Haiku / unic-lite, fast)

Spawn Agent:
- `subagent_type: ukit-small-task-maintainer`
- `model: haiku`
- `prompt`:

```
Read and summarize the current handoff state for the planner. Be compact.

1. Read docs/AI_HANDOFF/INDEX.md → list all tasks + statuses (or "empty" if none)
2. Read docs/AI_HANDOFF/ACTIVE.md → current cycle ID + goal (or "no active cycle")
3. Read docs/AI_HANDOFF/RULES.md → extract: PLAN.md 6 sections, Task Gate fields, wave grouping rule
4. Read docs/AI_HANDOFF/tasks/_TEMPLATE.md → paste the template structure

Return a compact summary block the planner can read directly without opening files.
```

---

## Step 2 — Plan (Opus / unic-smart, strong)

Take the summary from Step 1. Spawn Agent:
- `subagent_type: handoff-planner`
- `model: opus`
- `prompt`:

```
Problem to plan: $ARGUMENTS

Pre-read context (from lite agent):
<insert Step 1 output here>

Using the context above (do NOT re-read the same files):

1. If INDEX.md shows undone tasks → warn human: continue old cycle or start fresh?

2. Write docs/AI_HANDOFF/PLAN.md — all 6 sections (from RULES.md format in context):
   §1 Intent | §2 Scope | §3 Approach | §4 Test Plan | §5 Verification | §6 Acceptance
   §4 Test Plan: happy path + ≥1 edge case + regression if bugfix — non-negotiable

3. Create docs/AI_HANDOFF/tasks/TASK-001.md ... using _TEMPLATE.md structure (from context)
   Each task MUST have all Task Gate fields. Missing any → needs_breakdown, never ready.

4. Update INDEX.md — add rows, status=ready
5. Update ACTIVE.md — cycle snapshot + wave structure

6. Report: task list + IDs, wave map, any needs_breakdown, next step for human
```

After both agents complete:
> Switch to **Sonnet / unic-code** → run `/ukit:implement-handoff`
