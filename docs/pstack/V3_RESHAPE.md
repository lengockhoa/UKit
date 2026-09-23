# UKit v3 Reshape — pstack Integration, Simplified

> Status: approved — v3 core shipped (C46–C49). Supersedes ROADMAP.md, TASK_BREAKDOWN.md, IMPLEMENTATION_MAP.md, DEPENDENCY_GRAPH.md (2026-09-23); milestone status in §4 below and in STATUS.md.
> Basis: upstream revalidation (pstack 0.15.3, commit 70b2dc8), adversarial architecture critique, and a mechanics-level study of pstack internals (2026-09-23).
> Rule carried over unchanged: merge into existing owners; no second router, verifier, evidence store, model-tier table, or handoff system.

## 1. Verdict on the Current Plan

The docs/pstack suite is implementable and unusually disciplined about ownership, but it over-specifies runtime machinery for a product whose only hard power is **hook deny + the fail-closed Stop gate**. Everything else a route emits is advisory text the model is asked to respect. The reshape keeps the parts that survive that reality and cuts the parts that manage capabilities the hosts do not expose.

### Enforcement reality (the missing column)

| Class | What it is | Examples today |
|---|---|---|
| Host-enforced | A hook can hard-block | PreToolUse deny (block-dangerous, protect-files), Stop completion gate (stop-coordinator), hook deadlines |
| State-checked | Persisted state a gate reads | completionEvidence at Stop, execution ledger counters, debugLoopThreshold |
| Advisory | stdout/prompt text the model should follow | routes, skill activation, budgets, rigor, capability policy, any Decision Agent answer |

Every v3 mechanism below is tagged with its class. A mechanism that is only advisory must be cheap — text, not a state machine.

## 2. What Changed Upstream (0.15.2 → 0.15.3)

One commit (#414): default model panel → Opus 5.5 / Grok 4.7 (review panel 4→3), autopilot-full per-round swarm verdicts + patch-id re-verification, setup-pstack rerun preserves custom role lines. Inventory unchanged: 24 skills, 23 principles, 23 playbooks, 2 subagents — the 202-item TRACEABILITY stands; no disposition invalidated. Descriptive staleness only on F077, F074, PB-U15..18, SK-U12.

## 3. The Core Insight From pstack Internals

pstack has **no routing algorithm**. poteto-mode's playbook table is conditioned natural-language descriptions that pre-answer the confusions (babysit-vs-builtin, autonomous-vs-orchestrate, investigation-vs-bugfix). Triggers fire on the agent's *next intended action*, not on fuzzy task classification. The playbook then becomes the execution contract verbatim: copied into the todo list, skipped steps stay visible with `skip: <reason>`.

UKit's plan inverted this: it built classification machinery (R0–R4, ceremony budgets, decision leases) for a problem pstack solves with well-written conditioned text plus a few hard gates. The reshape ports pstack's *text-contract* mechanics and keeps UKit's *real* gates.

## 4. v3 Scope — Six-Milestone Core

```text
M01.2'  riskFloor + reason codes            (advisory, cheap)            — shipped C47; limits= route-text fragment C49
M01.3'  Fast Path enforcement               (advisory + state-checked)   — shipped C47; stage rolled to shadow C48
M01.4'  Monotonic escalation lite           (state-checked)              — shipped C47; stage rolled to shadow C48
M02'    Bug-fix + issue playbook policies   (advisory, verbatim-todo contract) — shipped C46
M03.1'  Typed verdicts + patch-id currency  (state-checked, rides the Stop gate) — shipped C46
M05.1'  Fixture corpus EN+VI, ceremony delta (measurement)               — shipped C47; delta measured + verdict recorded C49
```

Plus three cross-cutting mechanics ported directly from pstack (§6). Everything else from the 20-milestone program is gated on evidence the core changed something (§8).

### M01.2' — riskFloor, not R0–R4

- Keep the 7-lane mode ladder. Add one field `riskFloor: none | high-risk` driven by the hard signals already specified (security/secrets, destructive migration, data-loss, public contract, shared source/template/mirror, cross-engine runtime).
- Reason codes emitted on the route line: `security-sensitive`, `shared-impact`, `public-contract`, `schema-change`, `destructive-action`, `cross-engine`, `established-precedent`, `explicit-local-target`.
- Delete: the 5×10 ceremony table, C02 `consumed` counters (unenforceable — hooks cannot count model context pulls/smart calls), `maxDecisionBatches`/`maxDecisionQuestions` (M07 cut).
- Keep limits as config compiled into route text (advisory). Completion evidence at Stop remains the only enforced budget.

### M01.3' — Fast Path (unchanged from spec)

Eligibility: explicit/high-confidence target, small reversible diff, local scope, no risk-floor signal, bounded verification option. Executes `locate → edit → targeted verify → completion receipt`. Suppression is emitted as route-line text: `suppress: design,smart,subagents,broad-verify (established-precedent)`.

### M01.4' — Monotonic escalation lite

- Keep: monotonic raise within a mutating run, idempotent events, merging the debug-loop counter with tier escalation (M01.4-T7 as specced), per-source flags.
- Cut: dependency-aware plan invalidation (plans are advisory text — nothing to invalidate), budget-recompile semantics, persisted escalation history.
- Real behavior: on new risk evidence → append stronger instruction, raise cap, re-check at Stop.

### M02' — Two playbook policies, pstack-style

Not a playbook engine. Two workflow texts composed over existing lanes, adopting the pstack skeleton:

1. **Ownership line** ("You own this task. Reproduce, fix, verify on the same surface.")
2. **Numbered steps** copied verbatim into the todo list; skipped steps keep `skip: <reason>`; non-applicable keep `n/a: <reason>`.
3. **Inline abort/escalation conditions** (narrow the ask-human surface to irreversible writes, genuine preference calls, real dead ends).
4. **Reply contract** naming exactly what the final message contains (bug-fix: "what was broken, root cause, fix, how verified — paste failing-then-passing repro verbatim").

- `bug-fix` policy over `find-cause`: reproduce on matching surface → binary-search hypotheses (rejected hypotheses stored compactly) → minimal fix → verify same surface → failing-repro-first commits.
- `issue-implementation` over `local-build`/`shared-edit`/`map-impact`: goal/done-condition normalization → analog lookup → conditional design → implement → targeted verify → impact widening.

### M03.1' — Typed verdicts + verdict currency

- Verification results become typed: `live-verified | test-verified | check-only | blocked | failed` + evidence pointer (SHA, file:line, artifact path — never prose). Stored in the execution ledger.
- **Verifier ≠ author** where a subagent verified: verdict records who produced it.
- **Patch-id currency**: record `(headSHA, baseSHA, git patch-id)` at verification; before land/done, recompute — mismatch invalidates the verdict except diffs limited to tests/docs/lint config, which get one rebuild at current head.
- Completion predicates (C06) ride the existing fail-closed Stop gate — the one place enforcement is literal.

### M05.1' — Fixture corpus

Representative tasks per lane + risk-floor cases + hidden-impact escalation + EN/VI prompt variants. Measure ceremony (context pulls, tool calls, subagent spawns, elapsed) before/after Fast Path. This is the evidence gate for everything deferred.

## 5. What Gets Cut or Deferred

| Item | Decision | Why |
|---|---|---|
| M07 Decision Agent (C13–C17, leases, cache epochs, preflight, registry, CI guard) | **Cut → "decision table v2"** | 1/3 of it manages host capabilities that don't exist (engines configure model/effort statically; Claude Code fixes at process start). The rest is a lookup `MODEL_TIER_BY_CONTRACT` + riskFloor already does deterministically. Its own fallback admits deterministic is always sufficient. −4 contracts, −4 milestones, 0 network calls inside a 3s hook deadline. |
| R0–R4 rigor ladder | **Cut → riskFloor enum** | Default mapping is 1:1 with modes; CONTRACT_RISK_PROFILES already encodes 3 bands. |
| C02 consumed counters | **Cut** | Unenforceable in a hook layer; permanently 'unknown'. |
| C05 plan invalidation + persisted history | **Cut** | Bookkeeping without a consumer; plans are advisory. |
| C03 capability object graph | **Cut → route-line text** | `suppress: X (reason)` segments; no schema. |
| M04.1 compact resumable state | **Defer** | Existing continuation machinery works (advanceContinuationState, AI_HANDOFF cursor, reinject-context, compact preserve-lists). Re-decide after core measurement. |
| M04.2 delta overlays | **Defer** | memoryV2 promotion flow with applyMode:'manual' already covers it. |
| M05.2 full conformance program | **Rescope** | Enforcement parity is structurally impossible (Codex lacks PreToolUse deny). New gate: "same logical route + same completion semantics where the host supports blocking; documented degradation elsewhere." |
| M06 experiments | **Keep deferred** | Disabled by default; explicit net-value verdict required. |

### Decision table v2 (replaces M07)

Extend `MODEL_TIER_BY_CONTRACT` with `(riskFloor, hostCapabilities) → tier/effort` columns. If a future per-engine spike proves a real host apply→acknowledge path exists, revisit a thin adapter then — the doc's own escape hatch. Until then: no registry, no leases, no outbound calls.

## 6. Cross-Cutting Mechanics Ported From pstack

Ranked by value/cost. Each maps to an existing UKit owner.

| # | Mechanic | UKit owner | Class |
|---|---|---|---|
| 1 | **Verbatim playbook→todo contract** with `skip:`/`n/a:` reasons | execution contracts + workflow policies (M02') | advisory |
| 2 | **Typed verdicts + verifier≠author + evidence pointers** | verificationPlan + execution ledger (M03.1') | state-checked |
| 3 | **Patch-id verdict currency** | execution ledger / Stop evaluation (M03.1') | state-checked |
| 4 | **Role→model inject rule** — one always-injected mapping block; skills reference role labels; never write an unconfirmed model id; `inherit-parent`/`auto` aliases; idempotent whole-file rewrite | model-tier config + RULES/hook injection | advisory |
| 5 | **Two-level principle index + cite-only-what-you-read** — ~20 one-line triggers (name + id + when-it-applies) always in context; leaf skills loaded lazily; replies cite principle + the decision it changed, only if the leaf was read | skill-router + a `principle-*` skill set | advisory |
| 6 | **Multi-model diversity review** — same template+rubric to a tier panel, consensus≥2 = high signal, lead-judgment buckets (Act on/Consider/Noted/Dismissed), Agreement Map | reviewer/code-review path, tiers as panel | advisory |
| 7 | **Exit-predicate-first autonomous loop** — checkable predicate before iteration 1; commit-if-advanced/discard-if-not; "plateau is not a stop; never relax the predicate" | unattended completion loop + handoff RUN gate | state-checked |
| 8 | **Append-only TSV decision log + cross-model audit** — pointer-only evidence, supersede-never-edit, `'` prefix on cells starting `=+-@` (formula-injection guard), transcript audit ("fix the log, not the story"), `reviewed by <model>` Attention section | execution ledger / WORKLOG format | state-checked |
| 9 | **Arena pick+graft** — hidden rubric, isolated worktrees, different-family cross-judge, hand-graft 1–2 ideas per loser; divergence = reframe, don't average | M06 experiment only | advisory |
| 10 | **Mechanical validators** — script-enforced plan/PR structure (required sections in order, verify blocks open with the rule, `Pass when <predicate>`), exit 1 | hooks/pre-PR checks | host-enforced |

Not ported (Cursor-specific): `mode: true` sticky sessions (UKit equivalent: RULES.md re-attach + reminder lines), cloud swarm workers, /loop, control-ui/control-cli (replaced by create-verification-skill-style project-local verify skills), transcript mining paths, AskQuestion.

## 7. Principle Index — the Cheapest High-Value Port

pstack's principle system: ~23 one-line index entries grouped Core/Architecture/Verification/Delegation/Meta, each `**Name** (**skill-id**). <trigger condition>.` — the trigger doubles as activation rule and summary. Leaves are short (why + imperatives + one memorable test) with `disable-model-invocation`. Enforcement is the reply contract: cite the principle AND the decision it changed, only if read this session.

UKit port: a grouped index block in the skill-router output (or RULES.md), leaf skills under `.claude/skills/principle-*/`, same citation contract. Candidate set adapted to UKit (drop Cursor-specific, keep the engineering core): laziness-protocol, foundational-thinking, subtract-before-you-add, minimize-reader-load, attack-the-premise, model-the-domain, boundary-discipline, migrate-callers-then-delete-legacy-apis, prove-it-works, fix-root-causes, sequence-verifiable-units, test-behavior-not-implementation, guard-the-context-window, never-block-on-the-human, encode-lessons-in-structure.

## 8. Program Gate

The six core milestones ship behind the existing named stage keys (`routing.rigor.stage`, `routing.fastPath.stage`, `routing.escalation.stage` — already in MIGRATION_ROLLBACK). M05.1' measures the ceremony delta. Only if the delta is real do the deferred items (M04.1, M05.2 rescope, M06) get re-decided. The program stops when the measured value stops.

Verdict recorded 2026-09-23 (C49): fresh harness run — 28 cases, suppressed 0→12, elapsedMs 48→31 (timing-noisy; suppressed/eligible stable), fastPathEligibleCount=3. Delta real but modest → M04.1, M04.2, M05.2-rescope-remainder, and M06 stay deferred; no canary promotion on this delta. Recorded in STATUS.md.

## 9. What Stays Exactly As Designed

- Ownership map + "no parallel router/verifier/evidence store" rule.
- M01.1 as implemented (stage-off additive route, validator, mirror parity).
- Fast Path merged into tiny-fix/local-fix, not a new lane.
- Fail-closed Stop completion gate + completionEvidence semantics.
- Hard risk floors + monotonic escalation + no mid-run de-escalation.
- off/shadow/canary/default staging + named keys.
- Redaction/telemetry rules; EN+VI fixture requirement.
- M06 disabled-by-default with net-value verdicts.

## 10. Delta From the 20-Milestone Plan

20 milestones → 6 core + 3 cross-cutting mechanics + 1 deterministic table. Contracts C01–C17 → keep C01 (implemented), C04 receipts (simplified to typed verdicts), C06 completion predicates; cut C02-consumed, C03 graph, C05 invalidation, C13–C17 entirely. The suite's own rule applied to itself: **no ceremony without evidence of need.**
