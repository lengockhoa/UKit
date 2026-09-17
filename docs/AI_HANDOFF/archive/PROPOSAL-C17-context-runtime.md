# PROPOSAL-C17 — deferred/rejected context-runtime queue (from UNIC-CACHING-ROADMAP)

Status: QUEUE ONLY — deliberately NOT tasked in C16. Source: `docs/archive/roadmaps/UNIC-CACHING-ROADMAP.md`
(user proposal v1.0, 2026-09-13) filtered through the orchestrator's adopt/reject/defer decisions
(`docs/AI_HANDOFF/PLAN.md` §2). C16 adopts the roadmap's Track A/B surface only — canonical CTX
rules (TASK-026), stable-context fixes to UKit-owned hooks/templates (TASK-027), shipped guidance
(TASK-028) — and defers the entire Track B/C runtime layer because UKit does not own the
transport, usage stream, or billing surface: those belong to the HOST harness
(Claude Code / Codex / OpenCode / omp), and roadmap §14's own rule applies — "Track A → chuyển
ticket runtime không khả thi thành host integration requirements có owner, không tạo module giả"
(do not build fake modules for a repo that only needs its own instructions rendered correctly).

**Deferred (revisit when UNIC publishes a contract or the host exposes new extension points):**
usage normalizer / `UsageRecord` (roadmap §11.1), cost engine + rate-card handling (§11.3),
transport observer / boundary trace (§5.1, §8.3), open capability registry (§7, UKC-015),
UNIC adapter (§8), benchmark runner + microbench/task suites (§12), workload cache policies
(§9.1–9.3 — same measured-data gate as §9.4), rollout/fallback operations (§16 — rides the
deferred runtime layer), session/epoch runtime
(§9.4 compaction retuning — UKit already ships compact plumbing; the roadmap itself forbids
retuning thresholds without measured data). **Rejected outright:** the §17.1 new CLI commands
(`ukit context audit/lint/diff/explain`, `ukit benchmark ...`) — UKit policy is that end users
need only `ukit install` plus natural language; no new commands. H05 (task-scoped skill
loading) has no queue entry: UKit's skill-router already ships it — nothing to revisit.

**Revisit conditions:** (1) UNIC publishes a real contract/docs URL for cache params, usage
schema, or billing — then P3/UKC-015..018 become designable against evidence; (2) a host harness
adds an extension point that exposes request/response at the UNIC boundary — then the observer +
normalizer become host-integration requirements instead of fake modules; (3) measured evidence
of waste (duplicate reads, unstable prefixes) from real sessions — then P4 tool-workflow items
enter a cycle with a benchmark gate. Until then this file is the single queue entry point; do
not re-derive these decisions per cycle.
