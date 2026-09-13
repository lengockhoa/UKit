# ACTIVE

Cycle: C16   Date: 2026-09-13   Base: main
Goal: Adopt the user's UNIC-caching roadmap (PROPOSAL ONLY — orchestrator adopt/reject/defer) as UKit-canonical rules CTX-01..10, distill it into `docs/PROMPT_CACHING.md` with evidence-labeled specs for 5 reference vendors (Anthropic/OpenAI/DeepSeek/GLM/MiniMax — hypothesis sources only; UKit calls UNIC exclusively), apply the rules to UKit's own context-injecting surfaces (hooks, skill-router, templates), ship the distilled guidance, queue the deferred Track B/C runtime in PROPOSAL-C17, and cut release 2.3.21 (publish = orchestrator post-R5).
Tasks: 4 total
Status: planning_done — ready for executor

Origin: user request (translated from Vietnamese) — prompt structure/ordering determines
cache-hit quality; cache reads are much cheaper than uncached input, cached processing is
faster, and a well-structured prompt reduces tool-call count. User steering (verbatim): the
roadmap is PROPOSAL ONLY and may not fit UKit's current state — the orchestrator decides what
to adopt/reject/defer; UKit already has foundations (hooks, skill-router, compact plumbing,
templates pipeline, release flow), so be selective and push back where unfitting. Binding:
UKit calls UNIC exclusively (no vendor whitelist/adapters); upstream vendor docs are
hypothesis/reference only, claims evidence-labeled + dated (roadmap §2.6), never UNIC
guarantees; provider list per roadmap §2 (supersedes the earlier P0 big3+Gemini/Kimi list);
specs MUST come from fetched official docs or the roadmap, never memory. Release Policy: real
`npm publish` = orchestrator R5 only, never ask, same cycle; implementers run
`npm publish --dry-run` only.

Waves (inferred from Dependencies): 1 = TASK-026 (canonical doc, ruleset CTX-01..10) ·
2 = TASK-027 (hooks audit+fix, determinism tests) + TASK-028 (shipped guidance + manifest +
CLAUDE/AGENTS pointers) — parallel, file-disjoint · 3 = TASK-029 (release record 2.3.21).

C15 rotated at planning time: PLAN.md + TASK-022..025 → `archive/cycle-15/`, HISTORY.md row
added; C15 task files left untouched in `tasks/` (executor reports + verdicts intact).

<!-- Snapshot only. Rules in RULES.md. Tasks in tasks/. Plan in PLAN.md. Wave structure is inferred from each task's Dependencies field, not stored here. -->
