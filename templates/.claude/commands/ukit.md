---
description: "UKit Orchestrator — routes your request to the right workflow automatically"
---

## ⚡ SPEED RULE — Read This First

**Trivial tasks = ACT IMMEDIATELY.** Zero overhead.

Trivial means: change text/label/color, fix typo, rename variable, swap import, adjust spacing, toggle boolean, update a string value, simple refactor (rename/move), add console.log, comment/uncomment code.

**If trivial → do it RIGHT NOW.** No doc reads. No agents. No plans. No MCP. Just edit the file and report done. This should take < 30 seconds.

---

## Complexity Routing (only if NOT trivial)

| Complexity   | Signal                                 | Action                          |
| ------------ | -------------------------------------- | ------------------------------- |
| **Simple**   | 1 file, clear scope, < 30 lines change | Handle directly or 1 specialist |
| **Standard** | 2-3 files, clear approach              | Specialist → reviewer           |
| **Complex**  | Unknowns, 4+ files, cross-domain       | Plan → execute → review         |

**Route (Standard/Complex only):**

- Bug/error → `.claude/agents/bug-debugger.md`
- Feature/implement → `.claude/agents/feature-implementer.md`
- Code review → `.claude/agents/quality-reviewer.md`
- SQL/DB → `.claude/agents/postgres-specialist.md`
- Docs only → `.claude/agents/documenter.md`
- Unknown lib → `.claude/agents/library-researcher.md` first

**IMPORTANT: Simple tasks = handle directly or 1 specialist. No planning, no review pass.**

User request: $ARGUMENTS
