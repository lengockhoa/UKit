# /ukit:create-handoff — Phase 1 + 2: Plan

**Role: PLANNER**
**Tool: any** (Claude Code / Codex / Antigravity / Kilo / OpenCode — your choice)
**Model split:**
- Read/understand → lite model (haiku · unic-lite · cheapest available)
- Write plan + tasks → strong model (Opus · unic-smart · strongest available)

## Problem / feature
$ARGUMENTS

---

## Step 1 — Read context (lite model)

Use the lightest/cheapest model available. Read and summarize:

1. `docs/AI_HANDOFF/INDEX.md` → current tasks + statuses (or "empty")
2. `docs/AI_HANDOFF/ACTIVE.md` → active cycle info (or "no active cycle")
3. `docs/AI_HANDOFF/RULES.md` → PLAN.md 6-section format + Task Gate required fields
4. `docs/AI_HANDOFF/tasks/_TEMPLATE.md` → task file structure

Return a compact summary. Do NOT write anything yet.

> Claude Code: spawn `ukit-small-task-maintainer` (haiku) with the above prompt.
> Other tools: switch to your lite model, run the above steps, keep the summary in context.

---

## Step 2 — Write plan + tasks (strong model)

Switch to strongest model. Using the summary from Step 1 (do NOT re-read files):

1. If INDEX.md has undone tasks → warn human: continue old cycle or start fresh?

2. Write `docs/AI_HANDOFF/PLAN.md` — all 6 sections mandatory:
   - §1 Intent — problem + success definition
   - §2 Scope — in / out of scope
   - §3 Approach — solution, trade-offs, alternatives rejected
   - §4 Test Plan — happy path + ≥1 edge case + regression if bugfix (non-negotiable)
   - §5 Verification — exact shell commands executor will run
   - §6 Acceptance — done checklist

3. Create `docs/AI_HANDOFF/tasks/TASK-001.md`, `TASK-002.md`... from `_TEMPLATE.md`
   Every task MUST have:
   - Target Files (exact paths)
   - Dependencies (`TASK-xxx` or `none`)
   - Test Cases (Type | Name | Expected — ≥1 happy + ≥1 edge case)
   - Test Files (exact paths)
   - Verification Commands (runnable shell commands)
   - Acceptance Criteria (checklist)
   Missing any field → status: `needs_breakdown`, never `ready`

4. Update `INDEX.md` — one row per task, `status=ready`
5. Update `ACTIVE.md` — cycle snapshot + wave structure (Wave 1 = no deps, Wave 2 = depends on Wave 1...)

6. Report: task IDs, wave map, any `needs_breakdown` + reason

> Claude Code: spawn `handoff-planner` (opus) with Step 1 summary + problem injected.
> Other tools: switch to strong model, execute steps 1–6 above.

---

**Next:** switch to code model → `/ukit:implement-handoff`
