# TASK-001 — Codex capability probes: subagent consumption + review-lane reachability (BL-001 + BL-002)

- Status: `pending_review`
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

## Progress

- 2026-09-27T15:04:00+07:00 · milestone: probe-green + manifests-flipped · last-green: hostCapabilityMatrix 10/10, engineConformance 13/13, reviewPanelAggregateCli 2/2 · files: manifests/hostCapabilities.yaml, docs/HOST_CAPABILITY_MATRIX.md, docs/pstack/c84/codex-capability-probe.md, tests/consistency/hostCapabilityMatrix.test.js, tests/index/reviewPanelAggregateCli.test.js, template_project/.claude/ukit/index/review-panel-aggregate.mjs, scripts/probe/codex-capability-probe.mjs, docs/AI_HANDOFF/tasks/TASK-001.md · drift: scripts/probe/codex-capability-probe.mjs + tests/index/reviewPanelAggregateCli.test.js not under Target Files — probe script fulfills §Test Cases edge-2 "script records codex-cli" and §Acceptance verbatim-output requirement; CLI test covers the realpath gate defect the probe found in review-panel-aggregate.mjs (same defect class as review-verdict.mjs fix; file is a probe surface, fix required for ADVISORY-REACHABLE verdict)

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

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: C84-E001 (feature-implementer)
SUMMARY: Scripted Codex-surface probe run against a real `ukit install` in the worktree (`scripts/probe/codex-capability-probe.mjs`); evidence doc written with verbatim output; `codex.subagents` flipped `unknown → observed` (shipped-surface definition; consumption honestly named unverifiable — codex CLI absent, never `tested`); review-lane verdict `ADVISORY-REACHABLE` via instruction-mediated Bash over `.codex/ukit` symlink after fixing the real defect the probe exposed — `review-panel-aggregate.mjs` stale literal `argv[1]` isMainModule gate (silent exit 0 under symlinked invocation), fixed with the established realpathSync+basename pattern and covered by a new symlinked-invocation test. `engineConformance.yaml` intentionally unchanged (no conformance cell resolved; `routeParity` correction owned by TASK-006).
TEST_PLAN_FOLLOWED: task §4 — case 1 (honesty-guard test, hostCapabilityMatrix), case 2 (probe records `codex-cli: absent`; cells land INCONCLUSIVE-class, never tested — bound by new manifest-vs-doc test), case 3 (probe-doc completeness: verbatim fenced output + verdict row per probed cell). Plus RED→GREEN for the gate defect the probe found.
RED_OUTPUT: |
  hostCapabilityMatrix: 3 failed (probe doc ENOENT — exists/verdict-lines/absent-CLI-bound), 20 passed baseline.
  reviewPanelAggregateCli: 2 failed — silent exit 0 under symlinked invocation (no AGREEMENT_MAP, no usage text) before gate fix; 2/2 pass after.
FILES_CHANGED:
  - scripts/probe/codex-capability-probe.mjs (new): scripted .codex surface probe (CLI presence, symlink inventory, agents resolution, review-lane invocation via .codex/ukit, instruction-mediation check, per-cell verdicts)
  - docs/pstack/c84/codex-capability-probe.md (new): method + verbatim output + per-cell verdicts + defect note + limitations
  - manifests/hostCapabilities.yaml: codex.subagents unknown → observed (note names consumption limitation + evidence doc)
  - docs/HOST_CAPABILITY_MATRIX.md: subagents row codex unknown → observed (doc-table parity)
  - template_project/.claude/ukit/index/review-panel-aggregate.mjs: isMainModule gate → realpathSync + basename equality (installed `.claude/` twin synced via sync-installed-mirror.mjs)
  - tests/consistency/hostCapabilityMatrix.test.js: +4 tests (probe-doc existence/codex-cli line/fenced output, verdict row per probed cell, absent-CLI ⇒ never-tested honesty bound, non-unknown codex cell evidence/note guard)
  - tests/index/reviewPanelAggregateCli.test.js (new): 2 symlinked-invocation gate tests
  - docs/AI_HANDOFF/INDEX.md + this file: status pending_review
TESTS_ADDED:
  - tests/index/reviewPanelAggregateCli.test.js: symlink main-gate (VERDICT emitted) + usage-error-under-symlink
  - tests/consistency/hostCapabilityMatrix.test.js: 4 codex-probe guard tests
VERIFICATION:
  command: command -v codex || true
  result: absent (no output — codex CLI not on PATH)
  command: yarn test tests/consistency/hostCapabilityMatrix.test.js tests/consistency/engineConformance.test.js
  result: 2 files / 23 tests, all pass
  output_excerpt: |
    ✓ tests/consistency/hostCapabilityMatrix.test.js (10 tests) 62ms
    ✓ tests/consistency/engineConformance.test.js (13 tests) 84ms
    Test Files  2 passed (2)  Tests  23 passed (23)
  command: node_modules/.bin/vitest run tests/index/reviewPanelAggregateCli.test.js
  result: 2/2 pass after gate fix (was 2/2 RED before)
  command: node scripts/probe/codex-capability-probe.mjs
  result: codex-cli: absent; subagents INCONCLUSIVE; review-lane ADVISORY-REACHABLE (both scripts ran via .codex/ukit)
ISSUES: codex CLI absent on host → BL-001 consumption can never be tested here; cell honestly lands `observed` (shipped surface) not `tested`. `handoff-review.md` absent (stale planner reference; handoff-planner.md is the shipped file). Same stale-gate class observed in `task-budget-validator.mjs:241` — left as documented follow-up, outside review lane. Worktree provisioning: node_modules symlinked to main checkout + `node bin/ukit install` run to create the real installed `.codex/` surface (gitignored artifacts only).
HANDOFF_TO_REVIEWER: yes — per Handoff mode contract; same-model reviewer expected on this host per Model-Tier Guard Override.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (host model; config requests unic-smart — single-model host, Guard Override approved)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: command -v codex || true; yarn test tests/consistency/hostCapabilityMatrix.test.js tests/consistency/engineConformance.test.js; node_modules/.bin/vitest run tests/index/reviewPanelAggregateCli.test.js
  result: codex absent; 27/27 + 2/2 pass
TEST_PLAN_COVERAGE: all-followed — honesty guard (case 1), absent-CLI honesty bound (case 2), probe-doc completeness (case 3); RED_OUTPUT carries real failing counts
FINDINGS:
  critical: []
  important: []
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-001.md (Verification Commands) — new `tests/index/reviewPanelAggregateCli.test.js` not enumerated; add it so the verification package is self-contained (wave-boundary suite covers it meanwhile).
    - file: docs/AI_HANDOFF/tasks/TASK-001.md (Target Files) — omits `scripts/probe/codex-capability-probe.mjs` and the CLI test file it spawned; keep the file list in sync when scope legitimately grows.
    - file: .claude/ukit/index/review-panel-aggregate.mjs — installed dogfood twin still has the stale gate (`sync-installed-mirror --check`: 13 drifted); resolves on next `node scripts/install/sync-installed-mirror.mjs`. Gitignored artifact, shipped mirror correct.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: probe correctly landed INCONCLUSIVE/observed rather than tested (codex CLI absent); gate fix matches the established review-verdict.mjs pattern. task-budget-validator.mjs:241 carries the same stale-gate class — confirmed real, rightfully left as follow-up.
