# UKit Skill Ecosystem Research — 2026-04-15

## Goal

Keep UKit current with the strongest **skill / agent / workflow** ecosystem available on **2026-04-15**, while preserving the highest-priority user experience:

> **Normal contributors should remember only `ukit install`.**

That means upstream marketplaces and skill catalogs are a **maintainer input**, not a new burden for the whole team.

---

## Primary Upstream Sources

### 1) Anthropic official skills
- Repo: [anthropics/skills](https://github.com/anthropics/skills)
- Why it matters:
  - official Anthropic skill catalog
  - installable through Claude plugin marketplace
  - strong source for Claude-native patterns, hooks, agents, and workflows

### 2) Anthropic support docs for custom skills
- Docs: [Using skills in Claude](https://support.claude.com/en/articles/12304248-using-skills-in-claude)
- Docs: [How to create custom skills](https://support.claude.com/en/articles/12304250-how-to-create-custom-skills)
- Why it matters:
  - current end-user semantics for skill invocation
  - current recommended structure for custom skills

### 3) OpenAI official skills catalog
- Repo: [openai/skills](https://github.com/openai/skills)
- Why it matters:
  - official Codex-facing skill catalog
  - useful reference for Codex-compatible task packaging
  - confirms that a skill ecosystem is now first-class for Codex too

### 4) Agent Skills open standard
- Site: [agentskills.io](https://agentskills.io/)
- Why it matters:
  - cross-tool skill standard
  - useful north star for UKit portability across Claude / Codex / other agent runtimes

---

## Curated Discovery Sources

These are useful for **discovery**, but should not outrank official sources when UKit chooses defaults.

### Claude-focused curation
- [hesreallyhim/awesome-claude-code](https://github.com/hesreallyhim/awesome-claude-code)

### Cross-agent skill curation
- [VoltAgent/awesome-agent-skills](https://github.com/VoltAgent/awesome-agent-skills)

Use these to find:
- emerging workflows
- high-signal repos
- tool-specific conventions

But validate important ideas back against official docs/repos before promoting them into UKit defaults.

---

## UKit Adoption Policy

### A. Canonical packaging
UKit should keep **`.claude/skills/` as the canonical authored source**, then adapt/symlink into tool-specific locations as needed.

Reason:
- one authored skill base
- easier review and versioning
- easier multi-tool support

### B. Official-first sourcing
When adding or upgrading skills, use this priority:

1. **Official Anthropic sources**
2. **Official OpenAI sources**
3. **Agent Skills open standard**
4. **Curated awesome lists / community repos**

### C. Discovery vs default
- **Official repos/docs** can shape UKit defaults.
- **Awesome/community lists** should be treated as discovery inputs, not auto-defaults.

### D. Human workflow protection
If maintainers adopt a skill from upstream:
- normalize it into UKit’s local structure
- ship it through UKit
- tell teammates to rerun **`ukit install`**

Do **not** turn normal team workflow into:
- plugin marketplace setup
- manual GitHub cloning
- remembering multiple skill-install commands

---

## Concrete Recommendations for UKit

### Keep
- one-command onboarding: `ukit install`
- local canonical skill tree
- index-first code navigation
- tool adapters layered on top of the same canonical workspace

### Strengthen
- maintainer docs for upstream skill sourcing
- explicit “official-first” policy in workspace instructions
- compatibility wording around Agent Skills standard
- periodic review of official Anthropic/OpenAI skill catalogs

### Avoid
- teaching end users plugin marketplace commands
- making team members remember multiple UKit subcommands
- importing community skills wholesale without normalization/review

---

## Resulting UKit Positioning

The best UKit on **2026-04-15** is:
- **simple for the team**
- **index-first for code navigation**
- **canonical-skill based**
- **official-source aligned**
- **portable across Claude / Codex / adapters**

In short:

> **UKit should absorb the best of the modern skill ecosystem, so the team still only needs to remember `ukit install`.**
