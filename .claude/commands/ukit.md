---
description: "UKit Orchestrator — routes your request to the right workflow automatically"
---

Read `docs/MEMORY.md` and `docs/PROJECT.md` first.

Classify this request by complexity:
- **Simple** (single file, small change) → handle directly
- **Standard** (multi-step, clear scope) → route to the right specialist agent
- **Complex** (unknowns, multi-domain) → plan a specialist sequence

Route to the appropriate agent:
- Bug or failure → `.claude/agents/bug-debugger.md`
- Feature or implementation → `.claude/agents/feature-implementer.md`
- Code review → `.claude/agents/quality-reviewer.md`
- SQL/database → `.claude/agents/postgres-specialist.md`
- Documentation → `.claude/agents/documenter.md`
- Unknown library/API → `.claude/agents/library-researcher.md` first, then implementer

For standard/complex tasks, always finish with quality-reviewer.

User request: $ARGUMENTS
