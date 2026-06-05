# /ukit:create-handoff

Spawn a **handoff-planner** agent (Opus / unic-smart) to run Phase 1 + Phase 2.

## Problem / feature
$ARGUMENTS

---

Spawn Agent:
- `subagent_type: handoff-planner`
- `model: opus`
- `prompt`:

```
Problem to plan: $ARGUMENTS

1. Read docs/AI_HANDOFF/INDEX.md + ACTIVE.md
   → If undone tasks exist, warn and ask human: continue old cycle or start fresh?

2. Read docs/AI_HANDOFF/RULES.md for PLAN.md format + Task Gate rules

3. Write docs/AI_HANDOFF/PLAN.md — all 6 sections mandatory:
   §1 Intent | §2 Scope | §3 Approach | §4 Test Plan | §5 Verification Commands | §6 Acceptance Criteria
   §4 Test Plan: happy path + ≥1 edge case + regression if bugfix

4. Create docs/AI_HANDOFF/tasks/TASK-001.md ... using _TEMPLATE.md
   Each task MUST have: Target Files, Dependencies, Test Cases, Test Files,
   Verification Commands, Acceptance Criteria
   Missing any field → status: needs_breakdown (never ready)

5. Update INDEX.md — add row per task, status=ready
6. Update ACTIVE.md — cycle snapshot + wave structure

7. Report: task list + statuses, wave map, next step for human
```

After agent completes, tell human:
> Switch to **Sonnet / unic-code** → run `/ukit:implement-handoff`
