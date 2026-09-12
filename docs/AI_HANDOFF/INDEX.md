# Handoff Task Index

<!--
Status values (xem RULES.md §Status state machine):
ready | in_progress | pending_review | changes_requested | critical_block | approved | approved_minor | blocked | done

Owner = tool đang giữ task: claude-code | kilo-code | codex | opencode | -
-->

## Cycle 13 — bug sweep on C12 code: task-budget validator + milestone guard

Plan: `PLAN.md` (planning done, pending plan review) · Base: `main` (dfc8fef, 2.3.17) · Waves are
inferred from each task's `Dependencies` field.

Fix-only cycle per user directive ("CHỈ fix bug rõ ràng, nghiêm trọng — không sáng tạo"). Audit of
the least-soaked C12 code found 2 serious wrong-result bugs: (1) the shipped task-budget validator
false-fires `missing-field` on EVERY template-conformant task file (real heading is
`## Test Cases (REQUIRED — TDD)`, validator matches only exact `## Test Cases`) and silently never
enforces `test-case-count` on real files, plus `target-file-count` counts indented sub-bullets
(TASK-016: counted 12, real 6); (2) the milestone guard reads only the FIRST `## Progress` section
and false-fires `stale-milestone` when the newest entry lives in an appended later section (real
TASK-014/015 append pattern; probe: "540 min old" for a 5-minute-old entry). Everything else
observed (watchdog ISO string-compare display label, estimator non-flag tokens, fence attributes)
is advisory-grade and explicitly out of scope — see PLAN §2/§3.

| ID | Title | Priority | Size | Status | Owner | Reviewer | File |
|----|-------|----------|------|--------|-------|----------|------|
| TASK-017 | Fix validator false `missing-field` + target-file miscount on real task files (src + twin + parity test) | high | M | ready | - | - | tasks/TASK-017.md |
| TASK-018 | Fix milestone guard: evaluate Progress entries across ALL `## Progress` sections | high | S | ready | - | - | tasks/TASK-018.md |
| TASK-019 | Release record 2.3.18: version bump, CHANGELOG, WORKLOG, STATUS | medium | S | ready | - | - | tasks/TASK-019.md |

Dependency graph:

```
TASK-017 ─┬─► TASK-019
TASK-018 ─┘
```

Waves: **1** = TASK-017, TASK-018 (both `Dependencies: none`, file-disjoint — PLAN §2 table;
`handoff.maxParallelAgents=2` → exact width) · **2** = TASK-019 (release record, depends on both
fixes).

File ownership — no two same-wave tasks share a file:

| wave | task | owns |
|---|---|---|
| 1 | TASK-017 | `src/core/taskBudgetValidator.js`, `templates/.claude/ukit/index/task-budget-validator.mjs` (+ gitignored active mirror `.claude/ukit/index/task-budget-validator.mjs`, main-tree refresh step), `tests/core/taskBudgetValidator.test.js` |
| 1 | TASK-018 | `src/core/taskProgressGuard.js`, `tests/core/taskProgressGuard.test.js` |
| 2 | TASK-019 | `package.json` + `tests/core/packageVersion.test.js` (one version unit), `CHANGELOG.md`, `docs/STATUS.md` + `docs/WORKLOG.md` (docs-record unit) |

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

Updated: 2026-09-12 (Cycle 13 planned: 3 tasks, all `ready`, waves 1×2 + 1. C11/C12 task files
remain in `tasks/` with executor reports + reviewer verdicts and will be cleared at the next
`clear handoff`.)
