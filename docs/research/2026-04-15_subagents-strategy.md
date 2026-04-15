# Research: Selective Subagent Strategy for UKit

- Date: 2026-04-15
- Question: Should UKit auto-use subagents, and does that actually save time/tokens while preserving the one-command `ukit install` workflow?

## Core finding

Subagents are **worth it selectively**, not by default.

They help when work is:
- separable
- noisy
- backgroundable
- parallelizable
- or clearly bounded enough to hand off cleanly

They hurt when work is:
- trivial/simple
- tightly coupled
- already localized by the source-code index
- or highly interactive with rapid back-and-forth

## Official evidence

### Anthropic — Claude Code subagents
Source: https://docs.anthropic.com/en/docs/claude-code/sub-agents

Relevant takeaways:
- Anthropic positions subagents as specialized assistants with separate context windows, which helps keep the main thread from being flooded by side-task details.
- The docs explicitly call out use cases like parallel research, code review, debugging, and specialized domains.
- Anthropic also documents a practical auto-delegation hint: include language like “use proactively” in the subagent description when you want Claude to pick that subagent on its own.

### OpenAI — Codex overview
Source: https://platform.openai.com/docs/codex/overview

Relevant takeaways:
- OpenAI positions Codex as able to work in parallel on many tasks and to run background work while developers stay in flow.
- This supports using subagents/background agents for larger or slower lanes, especially when the main thread can keep moving.

### OpenAI — Introducing Codex
Source: https://openai.com/index/introducing-codex/

Relevant takeaways:
- OpenAI’s examples emphasize offloading well-scoped tasks that may take minutes or longer.
- That implies a real delegation overhead: interactive/localized edits should usually stay in the main thread, while bigger bounded tasks benefit more from offloading.

## UKit-specific interpretation

This section is an inference from the official sources plus UKit’s architecture.

### Likely wins
- Lower **main-thread token waste** when noisy search/log/test/research output is isolated
- Better **wall-clock speed** when independent lanes can run in parallel or in the background
- Cleaner **focus** when implementation/debug lanes can return a concise summary instead of dumping all intermediate details into the main context

### Likely losses
- Higher latency for trivial/localized tasks because delegation itself costs time
- Possible extra total token usage if too many subagents are created for work that could have been done directly
- Worse outcomes if delegation happens before UKit’s source-code index localizes the real target files

## Recommendation for UKit

1. Keep the user workflow unchanged:
   - run `ukit install`
   - open Claude/Codex
   - ask naturally
2. Keep **index-first** routing for real code tasks.
3. Auto-use subagents only under narrow heuristics:
   - 3+ independent failures/files/lanes
   - noisy side lane that would pollute the main context
   - explicit plan/batch execution with separable steps
   - clear, self-contained implementation/debug loop that can return a concise summary
4. Stay direct for trivial/simple/tightly coupled work.
5. Prefer a minimal specialist set so the team never has to learn agent names.

## Applied in this batch

- Strengthened proactive descriptions for:
  - `feature-implementer`
  - `bug-debugger`
- Added selective-subagent heuristics to:
  - `templates/AGENTS.md`
  - `templates/CLAUDE.md`
  - `templates/.codex/README.md`
- Reinforced one-command team guidance in:
  - `README.md`
  - `docs/INSTALL.md`
  - `docs/UKIT_USAGE_GUIDE.md`
  - `templates/docs/UKIT_USAGE_GUIDE.md`

## Bottom line

**Yes, subagents can make UKit faster and more efficient — but only when UKit uses them selectively.**

The right production stance is:
- **index first**
- **direct by default**
- **subagents only when the handoff clearly pays for itself**
- **end users still only remember `ukit install`**
