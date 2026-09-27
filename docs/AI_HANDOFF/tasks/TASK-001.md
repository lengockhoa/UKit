# TASK-001 — Codex capability probes: subagent consumption + review-lane reachability (BL-001 + BL-002)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` FR-008, §4 journey 4, §10 (Codex ceiling)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Convert the `unknown`/`unverified` Codex capability cells into tested values: (a) can a
Codex session consume `.codex/agents` subagent definitions (BL-001), and (b) can it reach
the review lane (`review-verdict.mjs`, `review-panel-aggregate.mjs`) via the
`.codex/agents` symlink or instruction-mediated Bash (BL-002). Evidence is written to
`docs/pstack/c84/codex-capability-probe.md` and the manifest cells flip only to values the
probe output supports — `INCONCLUSIVE` is a legitimate result, a guessed value is not.

## Target Files

- `manifests/hostCapabilities.yaml` — flip `codex.subagents` (currently `{ state: unknown }`,
  ~line 14) and any review-lane-relevant cell to tested values with an `evidence:` line.
- `manifests/engineConformance.yaml` — update `codex` rows the probe resolves (leave the
  stale `routeParity: shared-mirror` auto-route correction to TASK-006).
- `docs/pstack/c84/codex-capability-probe.md` (new) — probe method, verbatim command output,
  per-cell verdict. (Read-only probe surfaces, not edits: `.codex/agents` symlink,
  `.claude/agents/{code-reviewer,handoff-planner}.md`.)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `hostCapabilityMatrix` test accepts the probed cell values | `codex.subagents.state` ∈ {`tested`,`observed`,`unknown`} with matching `evidence:`/`note:` when not `unknown` | `manifests/hostCapabilities.yaml` post-probe |
| 2 | edge (missing-capability) | probe run when Codex CLI is absent on host | script records `codex-cli: absent` and cells land `unknown`→`INCONCLUSIVE`-equivalent note, never `tested` | no `codex` binary on PATH |
| 3 | edge (evidence-shape) | evidence doc completeness check | `docs/pstack/c84/codex-capability-probe.md` contains verbatim command output + one verdict line per probed cell (`subagents`, review-lane reachability) | probe artifacts |

## Test Files

- `tests/consistency/hostCapabilityMatrix.test.js` — extend to assert every non-`unknown`
  `codex` cell carries `evidence` or `note` (guards the honesty rule for future flips).
- `tests/consistency/engineConformance.test.js` — extend if cells change.

## Verification Commands

```bash
command -v codex || true
yarn test tests/consistency/hostCapabilityMatrix.test.js tests/consistency/engineConformance.test.js
```

## Acceptance Criteria

- [ ] Probe executed; method + verbatim output pasted into `docs/pstack/c84/codex-capability-probe.md`.
- [ ] `codex.subagents` cell flipped from `unknown` to a tested value **or** stays `unknown`/INCONCLUSIVE-class with the probe limitation named.
- [ ] Review-lane reachability verdict recorded (reachable via `.codex/agents` symlink / instruction-mediated Bash / unsupported → advisory wording bound named).
- [ ] No cell claims a capability the probe did not demonstrate.
- [ ] Mọi test ở §Test Cases PASS; no regression in touched consistency tests.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: (none) — reads `.codex/agents` symlink + agent docs as data.
- Produces: tested capability values in `manifests/hostCapabilities.yaml` +
  `manifests/engineConformance.yaml` consumed by TASK-006 (`codex.subagents`,
  review-lane cells); evidence doc path `docs/pstack/c84/codex-capability-probe.md`.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
BL-001 + BL-002 merged into one task — both probe the same Codex surface and edit the
same two manifest files; separate tasks in one wave would violate the same-file rule.
If no Codex CLI exists on the executor host, run the scripted `.codex/` surface probe
(instruction files + symlink inventory + documented route-task invocation) and record
`INCONCLUSIVE`-class results — SPEC §14 makes this the chosen default, not a failure.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).

---
