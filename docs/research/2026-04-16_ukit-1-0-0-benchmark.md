# UKit 1.0.0 Benchmark Research — 2026-04-16

## Question

Before locking the first production release, what should UKit borrow from the current skill / agent / kit ecosystem **without** breaking the product rule that teammates only remember `ukit install`?

## Sources checked

### Official / primary

- Anthropic skills repo  
  https://github.com/anthropics/skills
- OpenAI skills repo  
  https://github.com/openai/skills
- Agent Skills open standard  
  https://agentskills.io/

### Curated discovery

- Awesome Claude Code  
  https://github.com/hesreallyhim/awesome-claude-code
- Awesome Agent Skills  
  https://github.com/VoltAgent/awesome-agent-skills

### Kit-style reference

- Antigravity Kit repo  
  https://github.com/duongductrong/antigravity-kit

## Core findings

### 1) Official skill ecosystems are real now, but they still assume maintainers curate

The official Anthropic and OpenAI skill catalogs confirm that skills are now a first-class abstraction across major coding-agent ecosystems.

**What UKit should adopt**
- keep a canonical local skill tree
- normalize skill structure once
- ship the value through `ukit install`

**What UKit should avoid**
- pushing marketplace / repo-install commands onto normal contributors

### 2) Discovery sources are useful for breadth, not for direct default adoption

The awesome-list ecosystem is strong for:
- spotting new workflows
- discovering specialist skills
- watching naming/packaging patterns

But it is still too noisy to drive defaults directly.

**UKit stance**
- use curated lists for discovery
- validate against official/current product needs
- then ship only the curated result through the one-command install flow

### 3) Portable skill structure matters more than tool-specific branding

The broader ecosystem reinforces a simple pattern:
- one canonical authored source
- thin adapter layers
- consistent skill packaging

That matches UKit’s best path:
- author canonically under `.claude/skills/`
- mirror/adapt into Codex / Antigravity behavior
- keep hidden specialist lanes loadable without teaching users the names

### 4) Good kits separate maintainer sophistication from team UX

The best inspiration from modern kit repos is not “more commands”; it is:
- better release hygiene
- better adapter packaging
- clearer install surfaces
- cleaner public metadata

That influenced the UKit 1.0.0 release pass:
- add release metadata
- add license + changelog
- harden publish artifact checks
- keep the human workflow unchanged

## Recommended UKit 1.0.0 stance

1. **One remembered command**: `ukit install`
2. **Index-first for code tasks**
3. **Hidden skill activation from prompt + tool/file evidence**
4. **Selective delegation only when it reduces waste**
5. **Official-first skill sourcing; curated lists for discovery only**
6. **Public release hygiene matters**: metadata, license, changelog, artifact smoke

## What this changed in practice

For the 1.0.0 release surface, the highest-value borrowings were:
- strong skill ecosystem alignment
- stronger public release metadata
- clearer docs positioning
- no new commands for end users

## Conclusion

The “best UKit as of 2026-04-16” is **not** the one with the most commands or the most visible automation.  
It is the one that absorbs the most intelligence behind:

> `ukit install` + natural-language work
