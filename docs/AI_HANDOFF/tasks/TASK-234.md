# TASK-234 — Consolidate settings.json hook groups through hook-chain-runner

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §3 (FR-002)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Cut per-tool-call hook overhead (~486–550ms measured) by routing each
settings.json hook group through the existing `hook-chain-runner.mjs` — one node
process per group instead of N bash spawns — with identical verdicts, ordering,
fail-closed posture, and telemetry.

## Target Files

- `templates/.claude/settings.json` — hook commands re-pointed to chain-runner
- `templates/.claude/ukit/runtime/hook-chain-runner.mjs` — extend ONLY if a capability settings.json needs is missing (e.g. stdin-payload forwarding per child, per-script env)
- `src/cli/` install/update path that writes `.claude/settings.json` (find exact file — likely `src/cli/install.js` or settings writer) — keep installed copy in sync
- `.claude/settings.json` — installed copy regenerated via the same writer (or byte-synced)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | chain-runner runs N scripts in one process | spawn count 1; per-script telemetry rows still emitted | fixture scripts |
| 2 | edge | mid-chain blocking verdict | block propagates identically to per-script path; fail-closed scripts never silently pass | fixture deny script |
| 3 | edge | missing script in chain | failureKind `error`; fail-closed scripts fail closed | chain with nonexistent path |
| 4 | regression | verdict parity matrix | Read/Edit/Bash×{safe,dangerous,secret} outputs identical old-vs-new | recorded fixtures from old path |

## Test Files

- `tests/hooks/hookChainConsolidation.test.js` — NEW
- `tests/hooks/outputCompressionHook.test.js` + existing hook tests — must stay green

## Verification Commands

```bash
yarn test tests/hooks/
yarn test tests/manifest/ tests/consistency/
yarn test
```

## Acceptance Criteria

- [ ] Every PreToolUse/PostToolUse/UserPromptSubmit group in settings.json invokes chain-runner once per group (matchers unchanged in settings.json).
- [ ] Verdict parity proven on the fixture matrix; fail-closed set unchanged.
- [ ] Telemetry rows still written per script (hook-latency jsonl).
- [ ] Template + installed settings.json in sync; parity tests green.
- [ ] Measured spawn count per Edit call drops from ~10 to ≤3; wall-time improvement recorded for the report.

## Dependencies

- TASK-233

## Interfaces

- Consumes: `hook-chain-runner.mjs` argv contract `<payload|@file> <script...>`; findings from `docs/AI_REPORT/perf-findings.json`.
- Produces: consolidated settings.json hook commands; before/after spawn+timing numbers recorded in this task's own Executor Report (TASK-236 re-measures for the report).

---

## Discussion

### 2026-09-20 · planner · orchestrator (user directive)
User constraint (verbatim): "chỉ tối ưu nếu nó dư thừa và làm nhiều việc chồng chéo nhau gây lãng phí" — consolidation may ONLY remove process-spawn overhead and duplicate fires. Every hook still runs, in the same order, with the same verdicts, timeouts, and telemetry. Do NOT skip, merge, or weaken any gate's logic; do NOT reduce per-script timeout headroom (skill-router keeps 20s via `:N` suffix).

---

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2 (orchestrator fallback — unic-code pool 503 after 10 retries; feature-implementer agent died twice on model-pool exhaustion)
EXECUTOR_SUBAGENT: - (inline by orchestrator)
RED_OUTPUT: |
  9 failed | 2 passed on first run — e.g.
  "expected 'node \"$CLAUDE_PROJECT_DIR/.claude/uki…' to contain 'skill-router.sh:20'"
  "The \"file\" argument must be of type string. Received undefined"
Verification Output: |
  tests/hooks/hookChainConsolidation.test.js: 11/11 PASS
  tests/hooks/ + tests/consistency/ + tests/manifest/: 1310/1310 PASS
  Verdict parity (dangerous payload): old per-script path vs new chain → STDOUT IDENTICAL (deny JSON), exit 0 both
  Timing: Edit PreToolUse chain old=420ms → new=135ms (-68%); spawns 6→1
Status: PASS
Note: |
  Implementation: (a) hook-chain-runner.mjs gained `<path>:<seconds>` per-script
  timeout suffix → per-child budget (absent → UKIT_HOOK_CHILD_BUDGET_MS fallback);
  total budget = max(existing formula, Σ declared budgets) under same ceiling.
  (b) `--emit-verdict` mode: replays the verdict-owning script's stdout — first
  script emitting hookSpecificOutput JSON wins (deny+exit0 contract preserved);
  exit 2 + stderr on child block or fail-closed verdict failure; non-fail-closed
  transport failures stay fail-open. UKIT_HOOK_CHAIN_RUNNER marker suppressed in
  this mode so children emit the direct Claude contract (deny+exit0), not the
  omp contract (ask+exit2). (c) '-' payload arg reads stdin (Claude hook form).
  (d) templates/.claude/settings.json: every group → one chain-runner command
  with per-script :N suffixes; group timeout = Σ+10s. Installed .claude/ mirrors
  byte-synced. Tests updated for new format: settingsTimeoutBudget (:N parser),
  ompHookBridge (extractScriptNames flatMap), projectImportantHook +
  promptAssemblyDeterminism (chain-cmd first-arg assertions).
  record-execution.sh per-group fires kept (each matcher group is distinct).
