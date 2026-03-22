# Worklog

Track session-level execution details.

For each significant action, append:
- Date/time
- Action taken
- Files changed
- Verification run
- Outcome

---

## 2026-03-22 — Docs-Centric Philosophy Upgrade

**Action**: Strengthened docs-as-center principle across all templates and tool adapters.

**Key changes**:
- `ALWAYS read docs first` — removed "non-trivial only" qualifier from CLAUDE.md, AGENTS.md
- `ALWAYS log work after` — mandatory for all tasks, not just significant ones
- Framing shift: "docs orient" → "docs ARE the center"
- "source is truth" rule made explicit and immediate: if source ≠ docs → update docs immediately
- Token cost explicitly acknowledged as acceptable tradeoff for accuracy

**Files changed**:
- `templates/CLAUDE.md` — Rules section rewritten
- `templates/AGENTS.md` — Header + operating rules strengthened
- `templates/.claude/skills/delivery/SKILL.md` — New Docs-Centric Principle section added
- `templates/.antigravity/rules/rules.md` — Reading strategy + docs discipline updated
- `templates/.codex/README.md` — Same updates as antigravity

**Verification**: Manual review of all 5 files. No tests required (template-only changes).

**Outcome**: All 3 tool adapters (Claude Code, Antigravity, Codex) now enforce docs-first reading and docs-last writing as hard rules.
