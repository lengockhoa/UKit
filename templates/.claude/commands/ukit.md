---
description: "UKit Orchestrator — routes your request to the right workflow automatically"
---

**Complexity check:**
- **Trivial** (change color/label/text, fix typo, ≤5 lines, 1 file) → do it directly, no agents, no doc reads
- **Simple** (single file, clear scope) → handle directly or route to one specialist
- **Standard** (multi-step, 2-3 files) → route to specialist, finish with reviewer
- **Complex** (unknowns, multi-domain) → plan specialist sequence

**IMPORTANT: Trivial/simple tasks = act immediately. Do NOT read docs, spawn agents, or plan.**

Route (only for standard/complex):
- Bug → `.claude/agents/bug-debugger.md`
- Feature → `.claude/agents/feature-implementer.md`
- Review → `.claude/agents/quality-reviewer.md`
- SQL/DB → `.claude/agents/postgres-specialist.md`
- Docs → `.claude/agents/documenter.md`
- Unknown lib → `.claude/agents/library-researcher.md` first

User request: $ARGUMENTS
