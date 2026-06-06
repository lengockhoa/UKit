# /ukit:create-handoff — Phase 1 + 2: Plan

**Role: PLANNER**
**Tool: any** (Claude Code / Codex / Antigravity / Kilo / OpenCode — your choice)
**Model split:**
- Read/understand → lite model (haiku · unic-lite · cheapest available)
- Write plan + tasks → strong model (Opus · unic-smart · strongest available)

## Problem / feature
$ARGUMENTS

> **Can be run multiple times.** If the plan or tasks aren't satisfactory after the first run, re-run `/ukit:create-handoff` to refine until the plan is good — as long as no task has been implemented yet.
> **NO git commit. NO git push.** This phase only writes docs files. No code changes.

---

## Step 1 — Read context (lite model)

Use the lightest model available. Read and summarize:

1. `docs/AI_HANDOFF/INDEX.md` → current tasks + statuses (or "empty")
2. `docs/AI_HANDOFF/ACTIVE.md` → active cycle info (or "no active cycle")
3. `docs/AI_HANDOFF/RULES.md` → PLAN.md 6-section format + Task Gate required fields
4. `docs/AI_HANDOFF/tasks/_TEMPLATE.md` → task file structure

Return compact summary. Do NOT write anything yet.

> Claude Code: spawn `ukit-small-task-maintainer` (haiku).
> Other tools: switch to lite model, run above, keep summary in context.

---

## Step 2 — Write plan + tasks (strong model)

Switch to strongest model. Use Step 1 summary — do NOT re-read files.

1. Check INDEX.md task statuses:
   - All tasks are `ready` (planning only) → **re-run allowed**: overwrite PLAN.md and TASK-xxx.md freely — this is iterative refinement.
   - Any task is `pending_review`, `changes_requested`, `merge_conflict`, or `blocked` → **STOP**: warn human — tasks are already in implement/review phase, cannot overwrite safely.
   - No tasks → fresh cycle, proceed normally.

2. Resolve base branch:
   ```bash
   BASE=$(git symbolic-ref --short HEAD)
   ```

3. Write `docs/AI_HANDOFF/PLAN.md` — all 6 sections mandatory:
   - §1 Intent — problem + success definition
   - §2 Scope — in / out of scope. **Add a constraint**: same-wave tasks must not modify the same file (prevents merge conflicts). If two tasks need the same file, make one depend on the other.
   - §3 Approach — solution, trade-offs, alternatives rejected
   - §4 Test Plan — happy path + ≥1 edge case + regression if bugfix (non-negotiable)
   - §5 Verification — exact shell commands executor will run
   - §6 Acceptance — done checklist (prefer verifiable criteria with commands)

4. Create `docs/AI_HANDOFF/tasks/TASK-001.md`, `TASK-002.md`... from `_TEMPLATE.md`
   Every task MUST have:
   - Target Files (exact paths — no two tasks in same wave share a file)
   - Dependencies (`TASK-xxx` or `none` — wave structure inferred from this, not stored separately)
   - Test Cases (Type | Name | Expected — ≥1 happy + ≥1 edge case)
   - Test Files (exact paths)
   - Verification Commands (runnable shell commands)
   - Acceptance Criteria (verifiable checklist)
   Missing any field → status: `needs_breakdown`, never `ready`

5. Update `INDEX.md` — one row per task, `status=ready`

6. Update `ACTIVE.md`:
   ```
   Cycle: <ID>   Date: <YYYY-MM-DD>   Base: <BASE>
   Goal: <1 sentence>
   Tasks: <N> total
   Status: planning_done — ready for executor
   ```
   Note: wave structure is inferred from task Dependencies fields — not stored here.

7. Report: task IDs, dependency graph, any `needs_breakdown` + reason

> Claude Code: spawn `handoff-planner` (opus) with Step 1 summary + problem.
> Other tools: switch to strong model, execute steps 1–7 above.

---

**Next:** switch to code model → `/ukit:implement-handoff`
