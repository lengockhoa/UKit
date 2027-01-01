# Sources behind delegation-routing (researched 2027-01)

Primary sources read; "unverified" = snippets/secondary only.

- **Anthropic — multi-agent research system** (https://www.anthropic.com/engineering/multi-agent-research-system): Opus lead plans, splits into non-overlapping areas, spawns Sonnet subagents with briefs (goal, deliverable, tools/sources, boundaries), reviews results and launches more for gaps. Effort scales: 1 agent for a lookup, 2-4 for comparisons, 10+ only for wide work; 3-5 in parallel cut research time up to 90%. Multi-agent ≈15x tokens vs chat; poor fit for tightly coupled work (many coding tasks).
- **Anthropic — Building effective agents** (https://www.anthropic.com/engineering/building-effective-agents): routing easy queries to smaller models and hard ones to capable models works when categories are distinct; orchestrator-workers for unpredictable multi-file changes; start simple, add autonomy only when it pays.
- **Claude Code subagents** (https://code.claude.com/docs/en/sub-agents): per-agent `model:` (haiku/sonnet/opus/inherit); built-ins inherit the parent model; delegate self-contained noisy work, keep inline quick targeted changes, back-and-forth and latency-sensitive work.
- **wshobson/agents** (https://github.com/wshobson/agents): ~200 agents with per-agent tiers — Haiku for well-specified repeatable work, Sonnet for judgment-bearing standard work, Opus for high-stakes architecture/security/review.
- **Aider architect/editor** (https://aider.chat/2024/09/26/architect.html): strong model plans, editor model applies edits; splitting plan from edit raised benchmark scores (also same-model pairs), cheap editors worked well.
- **Roo Code boomerang** (https://roocodeinc.github.io/Roo-Code/features/boomerang-tasks): orchestrator delegates scoped subtasks with full context in the brief and an explicit completion contract; only the summary returns. Per-mode models: unverified.
- **a community multi-model agent harness** (unverified): strongest model orchestrates; cheapest models for read-only explore/docs search; delegation by category mapped to a model; reviewers/advisors on top models.
- **OpenAI Agents SDK** (https://openai.github.io/openai-agents-python/multi_agent/): manager keeps control and combines results; code-led orchestration when cost/latency must be predictable.
- **CrewAI hierarchical** (https://docs.crewai.com/concepts/processes): manager LLM assigns by capability and validates outputs.
- **LangGraph supervisor** (https://github.com/langchain-ai/langgraph-supervisor-py): handoffs as tools; forward worker output verbatim to avoid paraphrase errors.
- **RouteLLM** (https://github.com/lm-sys/RouteLLM) / **FrugalGPT** (https://arxiv.org/abs/2305.05176): strong/weak routing and cascades save cost on benchmarks; threshold trades cost against quality; gate with objective verifiers (tests), not self-reported confidence; escalate on failure.

Synthesis adopted in SKILL.md: route down only clearly easy categories; default up when uncertain (asymmetric risk); parallelize independent breadth, keep coupled work together; complete briefs; the orchestrator verifies with objective evidence and escalates after repeated failure.
