---
description: "UKit Orchestrator — routes your request to the right workflow automatically"
---

## ⚡ SPEED RULE — Read This First

**Trivial tasks = ACT IMMEDIATELY.** Zero overhead.

Trivial means: change text/label/color, fix typo, rename variable, swap import, adjust spacing, toggle boolean, update a string value, simple refactor (rename/move), add console.log, comment/uncomment code.

**If trivial → do it RIGHT NOW.** No doc reads. No agents. No plans. No MCP. Just edit the file and report done. This should take < 30 seconds.

---

## Complexity Routing (only if NOT trivial)

| Complexity   | Signal                                 | Action                                                  |
| ------------ | -------------------------------------- | ------------------------------------------------------- |
| **Simple**   | 1 file, clear scope, < 30 lines change | Handle directly or 1 specialist                         |
| **Standard** | 2-3 files, clear approach              | Orchestrator → specialist(s) → reviewer                 |
| **Complex**  | Unknowns, 4+ files, cross-domain       | Orchestrator → research → plan → specialist(s) → review |

### Simple — Handle Directly

- Read the relevant file(s)
- Make the change
- Verify (run tests if coverage exists)
- Done. No orchestrator needed.

### Standard / Complex — Use Orchestrator

Route to `.claude/agents/orchestrator.md` which will:

1. **Gather context** from `docs/MEMORY.md` + `docs/PROJECT.md`
2. **Decompose** into sub-tasks with complete, self-contained briefs
3. **Route** each sub-task to the right specialist with full context
4. **Collect & verify** each specialist's output
5. **Report** structured summary

**Specialist routing:**

| Signal            | Specialist            | Shortcut command |
| ----------------- | --------------------- | ---------------- |
| Bug/error         | `bug-debugger`        | `/ukit fix`      |
| Feature/implement | `feature-implementer` | `/ukit build`    |
| Code review       | `quality-reviewer`    | `/ukit review`   |
| SQL/DB            | `postgres-specialist` | —                |
| Docs only         | `documenter`          | —                |
| Unknown library   | `library-researcher`  | —                |

---

## Multi-Domain Tasks (the "smart" part)

When a task crosses domains (e.g., "add user profile with database and frontend"):

1. Orchestrator decomposes by domain
2. Each specialist gets a **self-contained brief** with:
   - Exactly what to build
   - Which existing files to reference for patterns
   - Project constraints from MEMORY.md
   - Acceptance criteria
3. Specialists report back in standardized format
4. Orchestrator verifies all pieces integrate

This prevents the "each agent invents its own workflow" problem.

---

**IMPORTANT: Simple tasks = handle directly or 1 specialist. No planning, no review pass.**

User request: $ARGUMENTS
