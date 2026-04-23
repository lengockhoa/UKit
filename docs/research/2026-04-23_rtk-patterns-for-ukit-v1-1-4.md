# RTK patterns worth adapting for UKit v1.1.4

Date: 2026-04-23
Author: Codex research pass
Scope: Evaluate what UKit can learn from RTK without violating UKit's product constitution.

## Research question

Can UKit v1.1.4 borrow ideas from RTK in a way that still preserves UKit's non-negotiables?

UKit non-negotiables used for this review:
- output quality > speed > token savings
- end users should still only need `ukit install`
- multi-agent support must stay coherent across Claude Code, Codex, Antigravity, and OpenCode
- local runtime can be gitignored but must remain readable by agents
- docs and memory must stay operational, not decorative
- skills / routing / subagents must remain automatic and hidden from end users

## Bottom line

Yes — but UKit should copy **RTK's product patterns**, not RTK's exact product shape.

RTK is strongest at **command-output interception, compression, tee recovery, and analytics**.
UKit is strongest at **repo-local AI orchestration**: install, routing, context retrieval, skill activation, verification guidance, and shared runtime continuity.

So the best move for UKit v1.1.4 is **not** “become RTK”.
It is:

1. keep UKit as the orchestration layer
2. strengthen UKit's command-output lane using RTK-style ideas
3. do it invisibly behind `ukit install`
4. keep recovery paths so compression never damages answer quality

## What RTK clearly does well

### 1) Transparent command rewrite behind install-time setup

RTK's main product trick is simple:
- install once with `rtk init`
- hooks/plugins intercept shell commands
- commands are rewritten to `rtk ...`
- the LLM sees filtered output instead of raw noisy output

Why this matters for UKit:
- it matches the same “hide complexity from the user” instinct
- it makes token savings automatic instead of relying on the model to remember helper commands

### 2) Single source of truth for rewrite/filter behavior

RTK keeps agent-specific hook artifacts thin and pushes the actual rewrite decision into one central registry.
That is a strong architecture decision because support for many agents does not automatically create many behavior forks.

Why this matters for UKit:
- UKit already supports four agents, so shared behavior matters more than agent-specific cleverness
- anything quality-critical should avoid per-agent drift

### 3) Tee recovery: compression without irreversible information loss

RTK saves the full raw output on failure (and can also support truncation recovery), then shows the LLM a short pointer to the full log.
This is the most important RTK pattern for UKit because it directly protects:
- output quality
- debug fidelity
- token discipline

This is better than naive summarization because the system can stay compact by default while preserving a precise escape hatch.

### 4) Maintainer analytics tied to real command usage

RTK tracks token savings, command categories, weak filters, passthroughs, and missed opportunities.
That is useful because optimization work can then follow observed waste instead of intuition.

Why this matters for UKit:
- UKit already cares about speed and token waste
- a hidden maintainer-only observability lane can help tune output compression and routing quality without teaching extra commands to normal users

### 5) Filter customization with layered config / project override

RTK supports global config, project-local filters, exclusions, and tee policy.
The pattern is useful even if UKit should expose it only to maintainers.

Why this matters for UKit:
- different repos have different noise profiles
- one team's CI/test/linter output may need custom compaction rules

### 6) A cautionary lesson: docs drift shows up quickly in fast-moving tooling

During this research pass, RTK's official surfaces were not perfectly aligned: the README/repo snippets, docs website snippets, and releases page did not all advertise the same latest version or feature surface.

That does **not** weaken RTK's core ideas, but it is a useful warning for UKit:
- if runtime behavior evolves quickly, docs can drift quickly too
- operational docs must be treated like product infrastructure, not marketing garnish

For UKit, that reinforces the existing rule that root `docs/` must stay actionable and aligned with source truth.

## What UKit already has today (important overlap)

UKit is **not starting from zero** here.

From the current local repo state:
- UKit is on `@ukit/cli 1.1.3`
- `docs/RELEASE_1_1_2_SIGNOFF.md` says live compact/compress runtime, pressure-aware recall, and live output compression + reuse are already shipped
- `templates/.claude/hooks/compress-output.sh` and `templates/.claude/ukit/runtime/output-compression.mjs` already implement command-profile output compression for Claude hook flows
- `templates/.codex/settings.json` already has strong route/context/verification orchestration for Codex
- `templates/adapter-presets/opencode/opencode.template.json` already carries hidden UKit route/context/verify commands for OpenCode

So the real gap is **not** “UKit needs output intelligence”.
The gap is closer to:

1. output compression parity across all four supported agents
2. raw-output recovery when compaction hides too much
3. maintainers seeing where compression is helping vs hurting
4. custom noise handling without widening end-user workflow

## Best RTK ideas to adopt in UKit v1.1.4

## Priority 1 — Add tee-style raw output recovery to UKit

### Recommendation

Add an RTK-style raw-output preservation layer to UKit's output compression runtime.

Suggested behavior:
- whenever UKit compresses a noisy Bash/tool output, optionally save the raw stdout/stderr locally
- on failure, or on aggressive truncation, append one compact recovery hint:
  - `full-output: ukit/storage/cache/tee/<timestamp>_<slug>.log`
- let routing / follow-up context resolution prefer that saved file instead of re-running the command

### Why this is the highest-value adoption

This directly reinforces UKit's constitution:
- **quality first**: no irreversible loss of debugging detail
- **speed**: no need to rerun a huge failed command just to inspect full logs
- **token savings**: the model only opens full output when needed
- **one command UX**: still invisible behind `ukit install`

### Why it fits the current codebase well

UKit already has:
- output compression runtime
- output history cache
- compact pressure state
- route-state reuse

So tee recovery is an additive hardening step, not a product rewrite.

### Likely local integration points

- `src/core/output/index.js`
- `templates/.claude/ukit/runtime/output-compression.mjs`
- `src/core/runtimePaths.js`
- `templates/.claude/ukit/runtime/token-utils.mjs`
- status / doctor surfaces for visibility

## Priority 2 — Create a shared command-compaction registry, not just Claude-specific heuristics

### Recommendation

Promote UKit's output compression rules into a clearer shared registry that all supported adapters can consume, even if the interception mechanism differs by agent.

### Why

Today, UKit's strongest output-compaction lane appears Claude-centric.
That creates a parity risk:
- Claude gets smart output compression
- Codex/OpenCode/Antigravity may only get routing/context/verification intelligence

For UKit, that is not ideal because the product promise is cross-agent coherence after `ukit install`.

### What to copy from RTK

Copy the **single source of truth** idea, not necessarily the Rust binary:
- one registry of command categories / matching patterns / compression profiles / recovery policy
- thin adapter-specific wrappers on top

Example categories worth standardizing first:
- git status / diff / log
- test runners
- lint/typecheck
- package installs
- docker logs / container lists
- directory/search commands (`ls`, `find`, `rg`, `grep`, `cat`, `head`, `tail`)

### UKit-specific caution

Do **not** force literal command rewriting if the target agent cannot support it safely.
For Codex in particular, RTK itself documents that its Codex integration is prompt/instruction based rather than true command mutation.
UKit should keep quality-critical behavior grounded in what each agent can actually guarantee.

## Priority 3 — Add a “never compact / bypass compact” policy lane

### Recommendation

Adopt RTK's spirit of `exclude_commands`, but align it to UKit language:
- maintain a hidden allow/bypass policy inside `ukit/storage/config.json`
- permit adapter-specific defaults plus project-level maintainer overrides
- skip compression for commands where structure matters more than savings

### High-risk candidates for bypass

- migrations / schema diffs
- security-sensitive commands
- generated patch output
- binary / encoded output
- highly structured JSON needed verbatim
- commands whose output becomes input to another shell step

### Why it matters

This is a quality guardrail.
A system that compresses everything is eventually wrong on something important.

## Priority 4 — Add maintainer-only observability for “missed savings” and “bad savings”

### Recommendation

Extend UKit's existing runtime visibility (`status`, caches, output-history) with two maintainer questions:

1. Where are we still wasting tokens?
2. Where did compression save tokens but risk hiding useful detail?

### Suggested metrics

- top noisy commands by estimated raw tokens
- top saved-token commands
- commands frequently re-opened in full after compaction
- commands with repeated compact summaries followed by reruns
- commands with low savings but high hook/runtime overhead
- agent split: Claude vs Codex vs OpenCode vs Antigravity usage patterns

### Why this matters

This would let UKit prioritize real waste without making end users learn diagnostics.

## Priority 5 — Add maintainer-only project-local compaction rules

### Recommendation

Borrow RTK's layered configuration idea, but keep it strictly maintainer-facing.

Possible UKit shape:
- shipped defaults in source/templates
- local runtime overrides in `ukit/storage/config.json`
- optional project-maintainer override file, e.g. `.claude/ukit/output-rules.json`

### Good use cases

- a repo with a very noisy in-house test runner
- a monorepo with custom build output
- a backend stack where structured logs need different summarization

### Constraint

This must remain invisible to normal users.
It is a maintainer tuning lane, not a new user workflow.

## Ideas UKit should **not** copy directly

### 1) Do not let UKit become “a proxy product first”

RTK is fundamentally a CLI proxy/filtering product.
UKit is fundamentally a repo-installed orchestration layer for coding agents.

If UKit chases RTK too literally, it risks weakening the parts that actually differentiate it:
- context routing
- skill activation
- verification orchestration
- docs/memory continuity
- repo-local install experience

### 2) Do not add new end-user commands just to expose internals

RTK exposes many user-facing commands (`gain`, `discover`, `proxy`, etc.).
Useful for RTK, but dangerous for UKit's product identity.

For UKit, these should stay either:
- internal runtime behavior
- or maintainer/debug surfaces

The teammate story should still be:
- run `ukit install`
- then prompt naturally inside the coding agent

### 3) Do not overfit to one agent's hook API

RTK can accept uneven integration tiers because its core value is command filtering.
UKit cannot afford large behavior splits across the four supported agents.

So if a feature cannot be carried with acceptable parity, it should either:
- degrade gracefully
- stay hidden behind adapter-specific fallback
- or be delayed until the parity story is good enough

### 4) Do not ship telemetry that weakens trust

RTK has an explicit telemetry story and says it is opt-in.
For UKit, telemetry should be treated with extra caution because UKit's value proposition is local trust and quiet assistance.

Recommendation:
- keep optimization metrics local-first
- prefer local status/reporting over cloud collection
- only consider external telemetry if the privacy/trust story is extremely strong and clearly optional

## Concrete v1.1.4 recommendation

If v1.1.4 wants one clear theme inspired by RTK, the best headline is:

> **UKit 1.1.4 = recovery-safe command compaction across supported agents**

### Suggested scope

#### Ship now
- tee-style raw output recovery
- shared compaction registry abstraction
- compact bypass policy for dangerous/structured commands
- better maintainer visibility into output-compression effectiveness

#### Maybe ship if low risk
- adapter parity improvements for OpenCode / Antigravity / Codex where feasible
- maintainer-only project-local output rules

#### Explicitly defer
- broad user-facing analytics surface
- cloud telemetry / SaaS-style tracking
- full standalone proxy identity
- any UX that teaches users extra UKit commands to get value

## Proposed implementation posture

### Phase A — Hardening
- add tee storage + retention policy
- wire compact summaries to point at raw output on failure/truncation
- ensure route/context helpers can reuse tee files before rerunning commands

### Phase B — Unification
- lift command-compaction profiles into one shared registry
- keep adapter wrappers thin
- document parity and graceful degradation per supported agent

### Phase C — Observability
- extend `ukit status` / maintainer visibility with output-compression effectiveness summaries
- identify top missed-savings commands before adding more compression logic

## Final recommendation

RTK is worth studying because it proves three things clearly:
- automatic shell-output optimization can be product-defining
- token savings are strongest when they are transparent
- compression only feels safe when recovery is built in

For UKit, the most valuable adaptation is:

**add RTK-style recovery-safe command compaction under the existing UKit orchestration model**.

That keeps UKit faithful to its constitution:
- still one remembered command: `ukit install`
- still multi-agent
- still quality-first
- still docs/memory/skills-aware
- but with a stronger shell-output lane that wastes fewer tokens without hiding critical evidence

## Sources

### RTK official sources
- https://github.com/rtk-ai/rtk
- https://github.com/rtk-ai/rtk/blob/master/README.md
- https://github.com/rtk-ai/rtk/blob/master/ARCHITECTURE.md
- https://raw.githubusercontent.com/rtk-ai/rtk/master/docs/contributing/TECHNICAL.md
- https://raw.githubusercontent.com/rtk-ai/rtk/master/src/core/README.md
- https://raw.githubusercontent.com/rtk-ai/rtk/master/hooks/README.md
- https://github.com/rtk-ai/rtk/releases

### UKit local sources consulted
- `package.json`
- `docs/UKIT_CODEV_PRINCIPLES.md`
- `docs/MEMORY.md`
- `docs/PROJECT.md`
- `docs/CODE_MAP.md`
- `docs/RELEASE_1_1_2_SIGNOFF.md`
- `docs/RELEASE_1_1_3.md`
- `templates/ukit/README.md`
- `templates/.claude/hooks/compress-output.sh`
- `templates/.claude/ukit/runtime/output-compression.mjs`
- `templates/.claude/ukit/runtime/token-utils.mjs`
- `templates/.codex/settings.json`
- `templates/adapter-presets/opencode/opencode.template.json`
