# Archive Note — cycle-40 (PERFORMANCE report closure)

Report: `docs/AI_REPORT/archive/2026-09-20-PERFORMANCE.md`
(archived at Phase F — moved from `docs/AI_REPORT/` into
`docs/AI_REPORT/archive/`; this note stays in `docs/AI_HANDOFF/archive/cycle-40/`).

## Report item → task mapping

| Report item | Status | Closed by |
|-------------|--------|-----------|
| P1 — 6–10 process spawns per tool call for hooks | done (C39) | cycle-39 chain-runner consolidation (`--emit-verdict` + `"<path>.sh":N` args); C40 extends it with in-proc `.mjs` steps |
| P2 — `project-important.sh` tail p95=1539ms | done (C39) | TASK-235 held-stdin fix; C39 re-verified real p95=61ms |
| P3 — `record-execution.sh` fires ×2–3 per call | done (C40) | TASK-004 — `record-execution.mjs` module step: repeat firings now run in-proc inside one runner spawn instead of separate bash+node processes |
| P4 — `block-dangerous.sh` ~89ms/call, heaviest single hook | done (C40) | TASK-002 (`sensitive-data-guard.mjs` in-proc port) + TASK-003 (`block-dangerous.mjs` in-proc port) — scanner logic executes inside the runner, no child node spawn |
| P5 — hook proliferation, no budget/cap on hot path | done (C40) | TASK-006 — hook budget guard: ≤8 steps/group, mandatory `:N`, outer ≥ Σ:N+10s, test-enforced; convention set: hot-path hooks ship as `.mjs` module steps |
| P6 — timeout/budget layering (outer hard-coded Σ+10s) | done (C40) | TASK-005 (wiring: all-declared chains, inner = Σ:N) + TASK-006 (budget guard test + `UKIT_INTERNALS.md → Hook budget` docs; env-knob invariant proven) |

Every report item maps to a done task — no open items remain.

## Release

`package.json` 2.7.4 → 2.7.5 (CHANGELOG 2.7.5 entry). `npm publish` runs at
orchestrator post-merge per Release Policy — npm version must equal
`package.json` before the cycle counts as released.
