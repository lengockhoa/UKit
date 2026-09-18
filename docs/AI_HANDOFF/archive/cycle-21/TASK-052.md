# TASK-052 — Lane-D audit: wiring, state machinery, config drift

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-004, §6 lane D, §10 edge cases
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit hook wiring (settings matchers/timeouts/duplicates), manifest↔shipped-file coverage, omp config, handoff state machinery (RUN.md cursor staleness, task state machine), and runtime-config defaults drift for defects that produce silent blocking or idle loops. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-d-wiring.md` — the ONLY file this task writes.
- Audit surface (read-only): `.claude/settings.json` (SHARED-READ with lane A — lane A reads it for the registration/timeout table; audit reads may overlap, only writes must be disjoint), `.claude/settings.local.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/RUN.md` + `docs/AI_HANDOFF/ACTIVE.md` + `docs/AI_HANDOFF/INDEX.md` state semantics (staleness, stuck `in_progress`, live cursor blocking stops), `.ukit/storage/config.json` defaults vs `src/core/runtimeConfig.js`, `templates/adapter-presets/**` wiring.

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-D seed resolved | stale RUN.md cursor block, settings/matcher duplication, config drift each `confirmed` or `cleared` with proof | seed list in SPEC §1 |
| 2 | edge (block-loop) | every indefinite-block mechanism has a loud terminal path | RUN.md cursor, watchdog hard-block, continuation cap, stale in_progress tasks each reach release-with-notice or block-with-instructions within cap (SPEC FR-004) | state-machine trace |
| 3 | edge (drift) | template↔installed wiring divergence found or cleared | every registration/matcher/timeout diff between `templates/` and installed files is either manifest-explained or `confirmed` | side-by-side diff |
| 4 | regression (scope) | docs-state only audited, not "fixed" | stale task rows in INDEX/history noted as data, not code bugs | audit file only |

## Test Files

- `docs/AI_HANDOFF/audit/lane-d-wiring.md` — SPEC §7 row shape minus fix fields.

## Verification Commands

```bash
git status --porcelain    # only the audit file appears
diff -rq templates/.claude/settings.json .claude/settings.json   # drift check (read-only)
```

## Acceptance Criteria

- [ ] All wiring surfaces enumerated; every indefinite-block mechanism has a terminal-path verdict.
- [ ] RUN.md stale-cursor mechanism resolved (confirmed bug or proven safe) — this is the prime "does nothing forever" suspect.
- [ ] Template↔installed drift list complete with verdicts.
- [ ] No shipped source modified.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, FR-004 terminal-state contract.
- Produces: `docs/AI_HANDOFF/audit/lane-d-wiring.md` — consumed by TASK-053 merge.

---

## Discussion

### Executor Report — TASK-052

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-5 (reported as best-known exact ID; runtime did not expose a literal model string)
- EXECUTOR_SUBAGENT: feature-implementer (this session)
- RED_OUTPUT (key evidence excerpts):
  - `grep 'verification-guard' templates/.claude/settings.json` → 0 hits; absent from `ukit-bridge.js` HOOK_EVENT_MAP — shipped/manifested hook registered nowhere (BUG-LD-02).
  - `comm` templates-file list vs manifest `sourceTemplate:` values → `.claude/ukit/index/task-budget-validator.mjs` is the only uncovered index file; installed `install.json` `files[]` confirms it was never shipped (BUG-LD-01).
  - `handoff-resume.sh:135`, `context-window-guard.sh:385`, `context-hardcap-gate.sh:123` exempt only `/^done\b/i` while `stop-coordinator.mjs:507` also exempts `/^blocked\b/i` — a correctly closed `Phase: blocked` run stays "in flight" to 3 of 4 consumers forever; no mtime/staleness check anywhere (BUG-LD-03).
  - Flatten-diff `buildDefaultRuntimeConfig()` vs `templates/ukit/storage/config.json`: only semantic diff = `subagents.decisionPolicy.decisions` missing `codex-context-budget` in shipped file (BUG-LD-04).
  - Stale-cursor seed CLEARED: `stop-coordinator.mjs:513-523` releases with a loud advisory after `stopGateMaxStalledBlocks` (12) identical-signature blocks.
- Verification Output:
  - `git status --porcelain` → `?? docs/AI_HANDOFF/audit/` only (no shipped source touched).
  - `diff -rq templates/.claude/settings.json .claude/settings.json` → differs (exit 1): placeholder render `{{compact.autoCompactWindow}}`→`350000` + gateway-resilience env keys injected by `src/core/gatewayResilienceEnv.js` — manifest-explained, recorded in audit drift table.
  - Hook↔registration cross-check: all registered scripts exist; `verification-guard.sh` is the only shipped-but-unregistered hook.
  - Manifest↔templates coverage sweep: `task-budget-validator.mjs` is the sole gap under `.claude/ukit/`.
- Status: PASS
- Note: 4 confirmed bugs (BUG-LD-01..04) + 1 suspect (BUG-LD-05, fail-closed Stop block lacks a crash-streak breaker). All indefinite-block mechanisms otherwise reach a loud terminal path. Findings consolidated in `docs/AI_HANDOFF/audit/lane-d-wiring.md`.
