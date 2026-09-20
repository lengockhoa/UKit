# UKit Prompt Caching — canonical ruleset and vendor evidence

**Provenance:** distilled from `docs/archive/roadmaps/UNIC-CACHING-ROADMAP.md` (user proposal v1.0, 2026-09-13),
filtered through the orchestrator's adopt/adapt/reject/defer decisions (C16 plan §2). This file is
the UKit-canonical rules doc; the SHIPPED distillation for installed projects is a separate
artifact.

**Framework (binding):** UKit sessions call the **UNIC AI Provider exclusively** — gateway
`unicjsc.com`, model aliases `unic-lite` / `unic-code` / `unic-smart`. There is **no vendor
whitelist**, **no direct-vendor adapter**, and **no new router**. The per-vendor sections below
are hypothesis/reference sources only: they describe how each upstream vendor documents its own
caching, and are **never** statements of what UNIC guarantees. No UNIC cache contract, usage
schema, pricing pass-through, or route-affinity document exists; every statement about UNIC
behavior in this file is labeled `unknown` or `inferred`.

**Retrieved: 2026-09-13.** Every spec claim below was re-fetched from the vendor's official docs
on that date and carries its source URL plus this date.

## Overview

Caching is a **prefix match**: a provider reuses the computation of an input prefix when a later
request reproduces that prefix byte-for-byte. Consequences that shape this whole ruleset:

- Cache reuse is a *reported* signal, not a controllable one from UKit's side. UKit owns
  instruction rendering, skill/tool/keyword assembly, and hook-injected blocks — it does **not**
  own the transport to UNIC or the provider cache engine.
- `cache_read_input_tokens` (or the vendor equivalent) proves the provider *reported* a reuse; it
  never proves which layer (UNIC, gateway, or upstream backend) served it. Treat all caching
  benefit as **reported**, cause `unknown`.
- Three distinct mechanisms must never be conflated (roadmap §1.2): **provider prompt cache**
  (reuses input computation), **local tool-result cache** (host reuses a still-valid tool result),
  and **response cache** (application replays a stored answer — explicitly out of scope, roadmap
  §1.2/§2).
- Four distinct counts must never be conflated: **logical model turn**, **client HTTP attempt**,
  **tool execution**, **internal UNIC attempt** (the last is `unknown` from outside).

Because UNIC is the sole transport and its contract is `unknown`, the ruleset below is written so
that UKit improves determinism and prefix stability **within the content UKit controls**, without
depending on any caching behavior UNIC may or may not expose.

## Evidence labels

Every claim in this file carries one label from roadmap §2.6, plus the `checked` date
`2026-09-13`:

| Label | Meaning | How it is used here |
|---|---|---|
| `documented` | The vendor's official docs state it for a specific scope | Sufficient for a research note; **not** sufficient to claim the UNIC endpoint behaves this way |
| `measured` | A probe/benchmark plus raw usage verified it | Requires environment, time, and run count be recorded |
| `inferred` | A design conclusion drawn from available data | State the hypothesis and a falsifiable experiment |
| `unknown` | No evidence is clear enough | Kept `unknown`; **never** filled with a guessed number |
| `conflicting` | Sources or observations disagree | Both sides recorded plus a resolution step |

**`documented ≠ integration_verified`** (roadmap §2.6): a capability can be `documented = true`
for a vendor yet `integration_verified = false` for the UNIC route. The two states are never
merged. Any claim that a specific UNIC alias/protocol supports or passes through a cache option is
`unknown` until a UNIC-side probe or a UNIC contract states otherwise.


## Vendor evidence

Per-vendor cache evidence (five upstream vendors — mechanism, minimums, TTL,
pricing, usage fields, UNIC implications, source URLs) was extracted verbatim to `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`
(DOC-206, 2026-09-19). Those sections remain hypothesis/reference sources only;
nothing in them is a UNIC guarantee. The ruleset below is vendor-independent.

## Unified ruleset

The ruleset core is the roadmap §6 rules, adopted with their canonical IDs **verbatim**. It is
vendored-independent: it holds whether or not UNIC exposes any cache capability, because it
governs content UKit itself renders.

### MUST — CTX-01 … CTX-10

| ID | Rule (roadmap §6.1, verbatim meaning) | Check | UKit application |
|---|---|---|---|
| CTX-01 | Same logical input and config produce the same segment bytes | Determinism fixture | UKit renders each owned block deterministically; no ordering that varies run-to-run |
| CTX-02 | Preserve instruction/user/tool roles and conversation order | Role/chronology invariants | Never move a user ask into system or reorder history to lengthen a prefix |
| CTX-03 | Keep all tool IDs and required native continuation state intact | Round-trip protocol tests | Never strip tool-call IDs or native reasoning/continuation fields to shrink a request |
| CTX-04 | Do not inject clock/random IDs into static instructions | Static-segment linter | Hook-injected static blocks carry no `date`/UUID/counter; volatile values go to the tail or outside model-visible content |
| CTX-05 | Every summary/compaction creates a new context epoch | Session event | Compaction is a decision with a cost; when it happens it starts a new epoch (roadmap §9.4) |
| CTX-06 | Never change data or code to match the cache | Content integrity test | Cache optimization never edits content semantics — correctness over prefix |
| CTX-07 | Do not self-send a field the adapter has not confirmed as supported | Capability validation | Optional cache params only when capability is verified; HTTP 200 is not proof (accepted-but-ignored is possible) |
| CTX-08 | Tool-result cache reuse only when freshness/dependency is valid | Invalidation test | Local reuse requires a valid freshness predicate and dependency fingerprint, never just a matching query |
| CTX-09 | Never treat missing usage as zero | Nullable usage contract | Missing cache counters are `null` + lowered coverage, never a reported miss |
| CTX-10 | Never exceed existing instructions/permissions to cut calls | Policy regression fixture | Reducing tool calls never means skipping a required check or test |

### UKit application note — `PROJECT_IMPORTANT.md` once-per-epoch rule

The project-owner instruction file is injected **once per context epoch** — at
`SessionStart` and again only when a compaction starts a new epoch (CTX-05). It is
never re-injected per turn, never cached across source edits (the inspector re-reads
the file each epoch), and its envelope renders stable deterministic bytes intended to preserve cacheable prefixes: fixed header/marker/footer, no clock values, hashes,
or session IDs in model-visible content. Honest-claims boundary: deterministic bytes
are the claim — nothing here asserts a provider-side hit, an elevated instruction
role, or parity between hook-capable hosts and pointer-only hosts.

### SHOULD — roadmap §6.2

- Rules carry a version and are not paraphrased on every request. **UKit:** versioned rule blocks.
- Skills have a short manifest; full content loads per task and stays stable within a phase.
  **UKit:** the skill-router loads task-scoped, not the whole kit.
- Tool order is normalized when the registry is built and held for the session; public tool names
  are not renamed casually. **UKit:** stable tool ordering per phase.
- Project facts are snapshotted per version; fast-changing data arrives as an update in the new
  turn under the correct role. **UKit:** volatile project state never rewrites static instruction.
- Prompt examples serve hard/error-prone behavior; none are stuffed merely to reach a cache
  threshold. **UKit:** examples are added for quality, not padding.
- Tool output offers concise/detailed or range/filter modes without cutting information needed for
  verification. **UKit:** truncation is explicit and expandable.
- Each rule has one owner; duplicates are removed at the source, never by rewriting all history
  every turn. **UKit:** deduplicate in the template, not the transcript.

### Never-do — roadmap §6.3

- Never sort messages or reasoning blocks alphabetically.
- Never trim code literals, signed content, or data where whitespace is meaningful.
- Never rewrite native reasoning/signature/encrypted continuation fields.
- Never move a user request into system to lengthen the stable prefix.
- Never promote untrusted documents/tool output to the developer/system role.
- Never hash one text and assume every occurrence shares the provider cache.
- Never add a timestamp just for logging — keep log metadata outside model-visible content.

### History boundary — roadmap §6.4

A coding session lays out as: tool registry (phase-selected tools) → developer/system versioned
base rules → developer/system project conventions → history (user ask, native tool calls, tool
results with source/snapshot, patch calls, check results, new user ask). The context compiler
**must not reorder history** to hoist "static" segments to the front: stability is applied within
valid role and chronology limits only.

### Correctness over prefix — roadmap §6.5

When project information changes mid-session, do not keep asserting the old version as current —
send the new version plus relevant data in a new turn. If an update contradicts project
instructions, replace the authoritative part and **accept the resulting cache invalidation**.
Correctness is more important than preserving a prefix.

## Runtime tool-call policy

Condensed from roadmap §10.1 — guidance, not a rigid N-tool rule, and not a default behavior
change (roadmap §10.1 itself requires A/B before enabling defaults). No "always at least N tools"
or "max N tools for every task".

1. Before calling a tool, decide which data is still missing to finish the request.
2. Reuse evidence already held if still valid; check the version before reuse.
3. Batch independent reads when the interface supports it.
4. For dependent actions, wait for the needed result before deciding the next step.
5. Prefer scoped queries with enough output to verify.
6. If a result was truncated or insufficient, widen deliberately.
7. On tool error, distinguish parameter error, transient error, and unknown state.
8. After a change, run the check appropriate to the risk and repo requirements.
9. When the completion condition is met, return the result — check further only for remaining
   specific risk.

The full §10 research matrix (tool interface, batching/parallelism, local tool-result cache,
programmatic orchestration, stopping/retry) is **not** a runtime prompt; it stays in the roadmap
for later cycles. Any local tool-result cache must satisfy CTX-08.

## Adoption matrix

Roadmap block → UKit decision, with a one-line reason. ADOPT/ADAPT rows ship; REJECT/DEFER rows
do not ship this cycle.

| Roadmap block | Decision | Reason |
|---|---|---|
| §6 CTX-01..10 MUST (+ §6.2 SHOULD, §6.3 never-do) | **ADOPT** | Vendor-independent ruleset core; canonical IDs kept verbatim for TASK-027/028 |
| §6.4 role/chronology boundary, §6.5 correctness > prefix | **ADOPT** | Audit constraints for UKit-owned surfaces; never reorder history or edit content |
| §2 vendor evidence + §2.6 evidence labels | **ADAPT** | Distilled + web-verified for 5 vendors; every claim labeled and dated; upstream ≠ UNIC guarantee |
| §3 Track A/B/C | **ADOPT** | UKit owns skill/markdown/hooks/templates — not the transport/runtime; no new runtime modules |
| §4.1 P2 / H01 stable-context (deterministic render, no clock/random IDs, stable ordering) | **ADOPT** | High-controllability, valuable even with zero UNIC telemetry |
| §10.1 short tool-call policy | **ADOPT** | Shipped as condensed guidance only; A/B required before any default change |
| §20 DoD (research part) | **ADAPT** | Folded into this doc's acceptance, not a standalone runtime gate |
| §5 architecture, §7 contract/config, §8 UNIC adapter | **DEFER** | Track B/C runtime the HOST harness owns; queued in `docs/AI_HANDOFF/archive/PROPOSAL-C17-context-runtime.md` |
| §11 usage accounting (UsageRecord, cost engine, cache-hit rate) | **DEFER** | Needs a UNIC usage contract/rate card that does not exist; queued in `docs/AI_HANDOFF/archive/PROPOSAL-C17-context-runtime.md` |
| §9.4 compaction threshold retuning | **DEFER** | UKit already ships compact plumbing; roadmap itself forbids retuning without measured data; queued in `docs/AI_HANDOFF/archive/PROPOSAL-C17-context-runtime.md` |
| §12 benchmark runner + microbench/task suites | **DEFER** | Comparative benchmark runtime; queued in `docs/AI_HANDOFF/archive/PROPOSAL-C17-context-runtime.md` |
| §17.1 new CLI commands (`ukit context audit/lint/diff/explain`, `ukit benchmark …`) | **REJECT** | UKit policy: no new commands — `ukit install` plus natural language is the whole surface |
| §1.2 response cache | **REJECT** | Distinct freshness/correctness problem; roadmap excludes it from MVP |
| §8.5 / ADR-10 model routing | **REJECT** | UNIC owns routing; UKit must not compete with or pin it |
| §4.1 H05 (full-skill loading noise) | **NO-OP (already built)** | skill-router already loads task-scoped skills only — loading every skill is not a UKit behavior to fix |
| §9.1–9.3 workload-specific cache policies | **DEFER** | needs measured usage/billing data — same evidence gate as §9.4; queued in `docs/AI_HANDOFF/archive/PROPOSAL-C17-context-runtime.md` |
| §16 rollout, fallback, operations | **DEFER** | runtime rollout surface rides the deferred Track B/C layer; queued in `docs/AI_HANDOFF/archive/PROPOSAL-C17-context-runtime.md` |

Deferred rows are collected in `docs/AI_HANDOFF/archive/PROPOSAL-C17-context-runtime.md` so the next cycle
can pick them up without re-litigating; they are queued, not silently dropped. Meta roadmap
sections are process material, not deliverables: §13 (delivery phasing — superseded by this
cycle's PLAN/waves), §21–§23 (master/phase prompts and the day-1 schedule — consumed at planning),
§24 (open questions — answered where vendor-verifiable, UNIC-side stays labeled `unknown`),
§25 (sources — folded into the vendor sections above with links and checked dates).
