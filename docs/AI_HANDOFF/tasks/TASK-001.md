# TASK-001 — Ground-truth audit: production call-path trace + module status

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, §6 Backend, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Trace UKit's real production call path — engine adapters → router → skill/agent selection → hooks →
execution ledger → verification/completion gate → telemetry → memory → self-improve — and classify
every module as `running-real | coded-not-wired | config-only | docs-only | unverified`, per engine
(Claude Code / Codex / omp), with a `path:symbol` or command+output anchor for every claim.

## Target Files

- `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` (new) — the audit deliverable; create the `docs/pstack/c82/` dir.
- Read-only audit targets (do NOT modify): `bin/ukit`, `src/cli/`, `src/core/` (incl.
  `observability/adapters/*`, `memory/*`, `reviewPanelAggregate.js`, `skillProfile.js`,
  `gatewayProbe.js`), `src/decision/`, `src/learning/`, `src/skill/`, `.claude/hooks/`,
  `template_project/.claude/`, `.ukit/storage/config.json` (config-only read).

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Call-Path Trace` + `## Module Status` + `## Per-Engine` sections present | `test -f` + 3×`grep -q` all pass | repo at HEAD |
| 2 | doc-contract-edge | status-enum + anchor floor | `grep -cE 'running-real\|coded-not-wired\|config-only\|docs-only\|unverified'` ≥ 9 AND `grep -cE 'src/\|scripts/\|\.claude/\|\.ukit/storage/'` ≥ 9 — every status row carries an anchor | audit doc written |
| 3 | doc-anti-pattern | no unanchored or cross-engine-inferred claims | no status cell empty; every engine row names Claude Code / Codex / omp explicitly; no `presumably|likely` in status table | audit doc written |
| 4 | doc-contract-edge | per-engine separation | `grep -c 'Claude Code'` ≥ 1 AND `grep -c 'Codex'` ≥ 1 AND `grep -c 'omp'` ≥ 1 inside a `## Per-Engine` section | audit doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/GROUND_TRUTH_AUDIT.md
grep -q '## Call-Path Trace' docs/pstack/c82/GROUND_TRUTH_AUDIT.md
grep -q '## Module Status' docs/pstack/c82/GROUND_TRUTH_AUDIT.md
grep -qiE 'per.?engine' docs/pstack/c82/GROUND_TRUTH_AUDIT.md
grep -cE 'running-real|coded-not-wired|config-only|docs-only|unverified' docs/pstack/c82/GROUND_TRUTH_AUDIT.md   # >= 9
grep -cE 'src/|scripts/|\.claude/|\.ukit/storage/' docs/pstack/c82/GROUND_TRUTH_AUDIT.md                          # >= 9
grep -c 'Claude Code' docs/pstack/c82/GROUND_TRUTH_AUDIT.md && grep -c 'Codex' docs/pstack/c82/GROUND_TRUTH_AUDIT.md && grep -c 'omp' docs/pstack/c82/GROUND_TRUTH_AUDIT.md  # all >= 1
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Every module status row has a `path:symbol` or pasted command+output anchor.
- [ ] Status stated per engine; unverifiable segments marked `unverified` with reason.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — reads source tree directly.
- Produces: `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` with `## Module Status` table (columns:
  `Module | Path | Claude Code | Codex | omp | Evidence`) and `## Per-Engine Findings` section —
  consumed verbatim by TASK-003 gap analysis.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Coded-not-wired vs config-only distinction: `coded-not-wired` = implementation exists but no
production caller reaches it; `config-only` = only a config key/flag exists with no code path.
When in doubt after reasonable tracing effort, mark `unverified` — that's the honest answer and
feeds the gap analysis correctly.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->
