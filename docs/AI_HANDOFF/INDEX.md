# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## Cycle 16 — prompt-caching research + unified prompt-assembly rules, applied to UKit (+ 2.3.21)

Plan: `PLAN.md` · Base: `main` (release 2.3.20 — published to npm 2026-09-13, registry verified;
npm latest = 2.3.20)

User request (translated): research prompt-caching across LLM providers and UNIFY the rules for
how UKit assembles/sends prompt content upstream so caching is optimal — cache reads are far
cheaper, cached processing is faster, and a well-structured prompt cuts tool-call count. User
submitted a full research roadmap (`docs/UNIC-CACHING-ROADMAP.md`, PROPOSAL ONLY — orchestrator
decides adopt/reject/defer; be selective, UKit already has hooks/skill-router/compact/templates
foundations). P0 decisions (binding): NOT docs-only — apply the adopted CTX-01..10 ruleset to
UKit's own prompt-assembly surfaces (hooks, skill-router, templates); vendor list per roadmap §2
= Anthropic, OpenAI, DeepSeek, GLM, MiniMax (Gemini/Kimi non-items) as hypothesis sources only —
UKit calls UNIC exclusively, no vendor whitelist/adapters. Real `npm publish` = orchestrator R5
only (Release Policy: same-cycle publish, never ask; repo-only policy).

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-026 | Canonical rules doc `docs/PROMPT_CACHING.md`: distill UNIC-CACHING-ROADMAP + web-verify 5 vendors (evidence-labeled) + CTX-01..10 + adopt/adapt/reject matrix | high | L | approved_minor | bao-opus | 2026-09-13 | tasks/TASK-026.md |
| TASK-027 | Audit + fix UKit prompt-assembly surfaces (hooks, skill-router ordering) against CTX-01..10; determinism tests; history untouched | high | M | approved_minor | - | bao-opus | tasks/TASK-027.md |
| TASK-028 | Ship the ruleset: `templates/docs/PROMPT_CACHING.md` (CTX + never-do + short tool policy) + manifest item + CLAUDE/AGENTS pointers + PROPOSAL-C17 queue | medium | S | approved_minor | - | bao-opus | tasks/TASK-028.md |
| TASK-029 | Release record 2.3.21 (version ×3 pins, CHANGELOG, WORKLOG/STATUS, dry-run verify; publish = orchestrator post-R5) | medium | S | approved_minor | - | bao-opus | tasks/TASK-029.md |

Dependency graph:

```
TASK-026 ─┬─► TASK-027 ─┐
          └─► TASK-028 ─┴─► TASK-029
```

Waves: **1** = TASK-026 (research — audit criteria and shipped rules both derive from it),
**2** = TASK-027 + TASK-028 (both depend only on TASK-026; file-disjoint → parallel),
**3** = TASK-029 (release record, depends on both fixes). Width bounded by the real data
dependency on the research doc; wave 2 is the wide one.

File ownership — no two same-wave tasks share a file (template↔gitignored live twin = one
logical unit):

| task | owns |
|---|---|
| TASK-026 | `docs/PROMPT_CACHING.md` (new, repo-local) |
| TASK-027 | `templates/.claude/hooks/*` + `.claude/hooks/*` twins (13 audit surfaces, edit = violating subset), `templates/.claude/settings.json` (only if reordering needed), `tests/hooks/promptAssemblyDeterminism.test.js` (new), `tests/hooks/skillRouterHook.test.js` |
| TASK-028 | `templates/docs/PROMPT_CACHING.md` (new), `manifests/platform.full.yaml`, `templates/CLAUDE.md` + `templates/AGENTS.md` (parity pair), `CLAUDE.md` + `AGENTS.md` (repo-local pointers), `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md` (new) |
| TASK-029 | `package.json`, `tests/core/packageVersion.test.js`, `.ukit/storage/config.json` (untracked), `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md` |

## Cycle 15 — close the silent-stop class + publish 2.3.20 (completes the class on top of published 2.3.19)

Plan: `PLAN.md` · Base: `main` (release 2.3.19 — published to npm 2026-09-13, registry verified;
npm latest = 2.3.19)

User report: sessions still "đứng im" mid-task (VSCode + Claude Code extension, EPortal project
on another Mac on a stale UKit 2.3.0 install). C14 removed one valve; C15 closes the whole silent-release
class — no-else default, invisible blocker, empty evidence, malformed-stdin crash, fail-open
wrappers, omp reentrant valve — and ships 2.3.20. Real `npm publish` = orchestrator R5 only
(Release Policy: same-cycle publish, never ask; repo-only policy, templates stay clean).

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-022 | execution-ledger: never release a routed stop silently (block bounded, then loud release; crash counter) | high | M | done | bao-sonnet | bao-opus | tasks/TASK-022.md |
| TASK-023 | Fail-loud completion-gate + record-execution wrappers (Claude Code) | high | S | done | bao-sonnet | bao-opus | tasks/TASK-023.md |
| TASK-024 | omp bridge: reentrant stop blocks, bounded by cap, cap releases loud | high | M | done | bao-sonnet | bao-opus | tasks/TASK-024.md |
| TASK-025 | Release record 2.3.20 (version, CHANGELOG, WORKLOG, STATUS, publish dry-run, `--post-publish` parity step) | medium | S | done | bao-sonnet | bao-opus | tasks/TASK-025.md |

Dependency graph:

```
TASK-022 ─┬─► TASK-025
TASK-023 ─┤
TASK-024 ─┘
```

Waves: **1** = TASK-022 + TASK-023 + TASK-024 (all `Dependencies: none`, file-disjoint;
`handoff.maxParallelAgents=2` → two parallel, third starts on first completion), **2** = TASK-025
(release record, depends on all three — version must not bump before the fixes land).

File ownership — no two same-wave tasks share a file (template↔gitignored live twin = one
logical unit):

| task | owns |
|---|---|
| TASK-022 | `templates/.claude/ukit/runtime/execution-ledger.mjs` (+ twin), `tests/hooks/executionLedgerCli.test.js` |
| TASK-023 | `templates/.claude/hooks/completion-gate.sh` (+ twin), `templates/.claude/hooks/record-execution.sh` (+ twin), `tests/hooks/completionGateWrapper.test.js` (new) |
| TASK-024 | `templates/.omp/hooks/pre/ukit-bridge.js` (+ twin), `tests/hooks/ompHookBridge.test.js` |
| TASK-025 | `package.json`, `tests/core/packageVersion.test.js`, `.ukit/storage/config.json` (untracked), `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md`, `scripts/release/verify-release.mjs` (`--post-publish`) |

## Cycle 14 — completion gate releases unfinished recovery stops silently (Claude Code)

Plan: `PLAN.md` · Base: `main` (release 2.3.18)

User-reported from a UKit-managed Claude Code session in another project: mid-task the session
"đứng im" and only typing "tiếp" resumed it. Exact defect: the gate's `stop_hook_active` valve
(`execution-ledger.mjs:948-957`) releases the recovery stop — the stop following the gate's own
block — with a user-side `systemMessage` only, no `decision`, while evidence is still missing;
the model never learns why. The shipped test (`executionLedgerCli.test.js:190-206`) codifies the
defect. Fix: reentrant stops are gated like any other stop (block with the reason; bounded by
the continuation cap and the visible verification-loop blocker).

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-020 | Completion gate: block the recovery stop with the reason instead of releasing it silently | high | M | done | bao-sonnet | bao-opus | tasks/TASK-020.md |
| TASK-021 | Release record 2.3.19 (version, CHANGELOG, WORKLOG, STATUS) | medium | S | done | bao-sonnet | bao-opus | tasks/TASK-021.md |

Dependency graph:

```
TASK-020 ──► TASK-021
```

Waves: **1** = TASK-020 (`Dependencies: none`), **2** = TASK-021 (release record, depends on
TASK-020). Deliberate 2-task chain — the release record must not bump the version before the fix
lands; width ≤ `handoff.maxParallelAgents` throughout.

File ownership — no two tasks share a file (template↔installed twin = one logical unit):

| task | owns |
|---|---|
| TASK-020 | `templates/.claude/ukit/runtime/execution-ledger.mjs`, `.claude/ukit/runtime/execution-ledger.mjs` (gitignored live twin, byte-identical), `tests/hooks/executionLedgerCli.test.js` |
| TASK-021 | `package.json`, `tests/core/packageVersion.test.js`, `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md` |

## Cycle 13 — C13 bug sweep (wrong-results fixes)

Plan: `PLAN.md` · Base: `main`

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-017 | Task-budget validator: real-heading match + top-level-only test-case counting (false `missing-field` fix) | high | S | done | - | bao-opus | tasks/TASK-017.md |
| TASK-018 | Task-progress guard: scan all `## Progress` sections (false `stale-milestone` fix) | high | S | done | bao-sonnet | bao-opus | tasks/TASK-018.md |
| TASK-019 | Release record 2.3.18 (version, CHANGELOG, WORKLOG, STATUS) | medium | S | done | bao-sonnet | bao-opus | tasks/TASK-019.md |

Dependency graph:

```
TASK-017 ─┬─► TASK-019
TASK-018 ─┘
```

Waves: **1** = TASK-017 + TASK-018 (`Dependencies: none`, file-disjoint), **2** = TASK-019 (depends on both).

## Cycle 12 — long-task decomposition + anti-hang resilience

Plan: `PLAN.md` (planning done, pending plan review) · Proposal: `PROPOSAL-C12-long-task-resilience.md`
· Base: `main` · Waves are inferred from each task's `Dependencies` field.

A 40-minute executor run holds 40 minutes of unsaved reasoning in one turn; C11 proved a turn can die
and take it all. C12: the planner gets a quantitative split gate (`needs_breakdown` as validator
output), executors land timestamped `## Progress` entries + milestone commits on their worktree branch
(resume from last green), and a wall-clock watchdog hook cuts an over-budget task and keeps the cycle
running — P0 decision: hard budget = auto-split + continue (`hardPolicy: "split"`, default; `pause`
selectable). Budgets: S 8/15, M 15/30, L 25/45 min; `milestoneIntervalMin: 5`.

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-014 | Task-budget validator: `needs_breakdown` as data + planner contract wiring | high | M | done | - | bao-opus | tasks/TASK-014.md |
| TASK-015 | Executor milestone protocol: `## Progress`, worktree milestone commits, drift rule, resume | high | L | done | - | - | tasks/TASK-015.md |
| TASK-016 | Wall-clock watchdog hook: soft advisory, hard auto-split-and-continue | high | L | done | - | - | tasks/TASK-016.md |

Dependency graph:

```
TASK-014 ─┬─ (independent)
TASK-015 ─┤
TASK-016 ─┘
```

Waves: **1** = TASK-014, TASK-015, TASK-016 — all `Dependencies: none`; file-disjoint (verified in
PLAN §2), so one wide wave. (`handoff.maxParallelAgents=2` → two run in parallel, the third starts on
first completion.) TASK-016 consumes TASK-015's Progress/Size format by CONVENTION only — no build
dependency, both spec the same fixed format in their task files.

File ownership — no two tasks share a file (template↔active mirror pairs = one logical unit):

| task | owns |
|---|---|
| TASK-014 | `src/core/taskBudgetValidator.js` (new), `templates/.claude/ukit/index/task-budget-validator.mjs` (new), `templates/.claude/agents/handoff-planner.md`, `templates/.omp/agents/handoff-planner.md`, `tests/core/taskBudgetValidator.test.js` (new), `tests/handoff/cycle12/taskBudgetValidatorShip.test.mjs` (new) |
| TASK-015 | `templates/docs/AI_HANDOFF/tasks/_TEMPLATE.md`, `docs/AI_HANDOFF/tasks/_TEMPLATE.md`, `templates/.claude/agents/feature-implementer.md`, `templates/.omp/agents/feature-implementer.md`, `templates/.claude/commands/ukit/handoff-fullstack.md`, `src/core/taskProgressGuard.js` (new), `tests/core/taskProgressGuard.test.js` (new), `tests/handoff/cycle12/milestoneProtocol.test.mjs` (new) |
| TASK-016 | `templates/.claude/hooks/task-watchdog.sh` (new), `templates/.claude/ukit/runtime/task-watchdog.mjs` (new), `templates/.claude/settings.json`, `manifests/platform.full.yaml`, `templates/ukit/storage/config.json`, `tests/hooks/taskWatchdog.test.js` (new) |

## Cycle 11 — gateway stall: silent 300s stream death + non-Message HTTP-200 retry

Plan: `PLAN.md` (plan review Round 1: Approved — ready for executor)
· Base: `main` · Waves are inferred from each task's `Dependencies` field.

Incident: on a UNIC-gateway session, a streaming request stalled (no bytes/SSE pings for ~300s →
`StreamIdleTimeoutError`) and the single non-streaming retry returned HTTP 200 with an 888-byte
gateway error envelope (JSON, not an Anthropic Message, no `request-id`) → "API returned an empty
or malformed response", turn dead, no further retry. UKit owns the client side: managed resilience
env keys, a doctor probe that would have caught the broken route, and a written gateway contract.

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-011 | Gateway resilience env defaults: detect custom gateway, merge managed keys, never clobber | high | M | done | bao-sonnet | bao-opus | tasks/TASK-011.md |
| TASK-012 | `ukit doctor --gateway`: live probe for stream buffering + non-Message HTTP-200 | high | M | done | - | bao-opus | tasks/TASK-012.md |
| TASK-013 | Gateway requirements doc (GATEWAY.md) + release record 2.3.16 | medium | S | done | - | bao-opus | tasks/TASK-013.md |

Dependency graph:

```
TASK-011 ─┬─ (independent)
TASK-012 ─┤
TASK-013 ─┘
```

Waves: **1** = TASK-011, TASK-012, TASK-013 — all `Dependencies: none`; file-disjoint, so one wide
wave. (`handoff.maxParallelAgents=2` → two run in parallel, the third starts on first completion.)
Deliberate design: TASK-012 duplicates TASK-011's 3-probe gateway detection (~25 pure lines) to
avoid a shared-module dependency chain — see PLAN §3 trade-off.

File ownership — no two tasks share a file:

| task | owns |
|---|---|
| TASK-011 | `src/core/gatewayResilienceEnv.js` (new), `src/core/runInstallPipeline.js`, `src/cli/commands/install.js`, `tests/core/gatewayResilienceEnv.test.js` (new) |
| TASK-012 | `src/core/gatewayProbe.js` (new), `src/cli/commands/doctor.js`, `tests/core/gatewayProbe.test.js` (new), `tests/cli/doctorCommand.test.js` |
| TASK-013 | `docs/GATEWAY.md` (new), `CHANGELOG.md`, `package.json`, `tests/core/packageVersion.test.js`, `docs/WORKLOG.md`, `docs/STATUS.md` |

## Cycle 10 — vision image lane fails on nearly every image

Plan: `PLAN.md` (plan review Round 1: Approved — ready for executor)
· Base: `main` · Waves are inferred from each task's `Dependencies` field.

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-006 | extract-image: absolute paths, marker/image contract, session discovery | high | M | done | - | bao-opus | tasks/TASK-006.md |
| TASK-007 | vision-router: path capture, transcript handoff, hint purity, lane fallback | high | M | done | - | bao-opus | tasks/TASK-007.md |
| TASK-008 | lane fallback in route-task + vision agent file mode hygiene | medium | S | done | - | bao-opus | tasks/TASK-008.md |
| TASK-009 | Release record 2.3.12: changelog, version, worklog, status | medium | S | done | - | bao-opus | tasks/TASK-009.md |

Dependency graph:

```
TASK-006 ─► TASK-007 ─┬─► TASK-009
TASK-008 ─────────────┘
```

Waves: **1** = TASK-006, TASK-008 (2 parallel) · **2** = TASK-007 · **3** = TASK-009.
(`handoff.maxParallelAgents=2`; TASK-007 depends on TASK-006 for the real extractor-contract
reason given in PLAN §3 D6.2.)

File ownership per wave — no wave contains two tasks touching one file:

| wave | task | owns |
|---|---|---|
| 1 | TASK-006 | `templates/.claude/ukit/index/extract-image.mjs`, `.claude/ukit/index/extract-image.mjs`, `tests/handoff/cycle10/extract-image-contract.test.mjs`, `tests/handoff/cycle4/extract-image.test.mjs` |
| 1 | TASK-008 | `templates/.claude/ukit/index/route-task.mjs`, `.claude/ukit/index/route-task.mjs`, `tests/handoff/cycle10/vision-lane-fallback.test.mjs`, `tests/handoff/cycle4/route-vision.test.mjs`, `.claude/agents/ukit-vision-analyst.md` (chmod 644) |
| 2 | TASK-007 | `templates/.claude/hooks/vision-router.sh`, `.claude/hooks/vision-router.sh`, `tests/handoff/cycle10/vision-router-hint.test.mjs`, `tests/handoff/cycle4/vision-hook.test.mjs` |
| 3 | TASK-009 | `CHANGELOG.md`, `package.json`, `tests/core/packageVersion.test.js`, `docs/WORKLOG.md`, `docs/STATUS.md` |

## Cycle 9 — omp sessions stop silently mid-task

Plan: `PLAN.md` (**final** — 2 review rounds, loop cap reached, round 2 findings applied directly)
· Base: `main` · All tasks done; plan superseded by Cycle 10's (C9 content in git history +
`archive/` when cleared).

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001 | Completion gate: cover `map-impact`, and never cap out silently | high | M | done | claude-code | claude-opus-5 | tasks/TASK-001.md |
| TASK-002 | Post-compact resume must reach the running turn, not only the next user turn | high | S | done | claude-code | claude-opus-5 | tasks/TASK-002.md |
| TASK-003 | Sticky rule: ending a turn with no output is a defect | medium | S | done | claude-code | claude-opus-5 | tasks/TASK-003.md |
| TASK-004 | Give the omp bridge a visible channel, and use it on every unfinished stop | high | M | done | claude-code | claude-opus-5 | tasks/TASK-004.md |
| TASK-005 | Release record: changelog, worklog, status, version bump | medium | S | done | claude-code | claude-opus-5 | tasks/TASK-005.md |

## Previous cycles

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-001..009 (C8) | omp (Oh My Pi) adapter + Antigravity removal | high/medium | S/M/L | done (9/9, shipped as v2.2.1) | claude-code | claude-sonnet-5 | archive/cycle-8/ |
| TASK-001..005 (C7) | handoff wall-clock — worktree hook early-exit, provisioner, test-selection policy | high/medium | M/L | cleared (3 done, 1 blocked, 1 unrun) | claude-code | claude-opus-5 | archive/cycle-7/ |
| TASK-007..008 (C6) | vision gate false-positive deadlock (`unicMode` detection + router remedy) | high | M | done | claude-code | claude-opus-5 | archive/cycle-6/ |
| TASK-001..006 (C5) | core install/uninstall pipeline correctness audit | high/medium/low | S/M | done | - | claude-opus-5 / claude-sonnet-5 | archive/cycle-5/ |
| TASK-001..010 (C4) | `unic-vision` enforced image lane + UNIC 4-model orchestration (10 tasks) | high | — | done | claude-code | claude-opus-5 | pruned — see HISTORY.md |

Updated: 2026-09-13 (Cycle 16 done: 026 + 027 + 028 approved_minor, 029 approved_minor —
shipped as 2.3.21, published to npm 2026-09-13, registry verified = package.json. Cycle 15
done: 022 approved_minor, 023 + 024 + 025 approved — shipped as 2.3.20, published to npm
2026-09-13, archived to `archive/cycle-15/`. Cycle 14 done: TASK-020 + TASK-021 approved,
shipped in-repo as 2.3.19,
published to npm 2026-09-13. Cycle 13 done: 017 approved_minor, 018 + 019 approved after fix
round 1. C11-C14 task files remain in `tasks/` with executor reports + reviewer verdicts and
will be cleared at the next `clear handoff`.)
