---
description: "UKit Orchestrator — routes your request to the right workflow automatically"
---

Read `docs/MEMORY.md` and `docs/PROJECT.md` first.

**Smart Routing**
- **Fast Path (Low Risk/Impact):** Execute directly.
- **Standard Path:** Implement -> Review.
- **Complex Path:** Plan -> Implement -> Verify.

Route to the appropriate agent:
- Bug or failure → `.claude/agents/bug-debugger.md`
- Feature or implementation → `.claude/agents/feature-implementer.md`
- Code review → `.claude/agents/quality-reviewer.md`
- SQL/database → `.claude/agents/postgres-specialist.md`
- Documentation → `.claude/agents/documenter.md`
- Unknown library/API → `.claude/agents/library-researcher.md` first, then implementer

For standard/complex tasks, always finish with quality-reviewer.

User request: $ARGUMENTS
