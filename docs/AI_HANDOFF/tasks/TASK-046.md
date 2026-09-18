# TASK-046 — Security/liveness/cache/artifact regression gate (Phase 9)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-046 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §17 Phase 9

## Goal

Run and green the Phase-9 regression net (hooks, liveness, install pipeline, consistency) and extend `tests/integration/packageArtifact.test.js` so the npm tarball MUST contain `templates/PROJECT_IMPORTANT.md`, `templates/.claude/hooks/project-important.sh`, `templates/.claude/ukit/runtime/project-important.mjs`, `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs`. Packed-install smoke must prove: seed created from tarball, runtime hook installed + executable, settings wiring present, owner edits survive packed reinstall, omp install contains bridge mapping. Artifact ceiling = measured `npm pack --dry-run --json` delta + modest justified headroom — never a guessed limit.

## Target Files

- `tests/integration/packageArtifact.test.js` — add the 4 required assets + measured-ceiling update.
- `tests/integration/installPipeline.test.js` — packed-install smoke additions if not covered by TASK-040.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | tarball contains all 4 new assets | `npm pack --dry-run --json` file list includes the four spec §17 Phase-9 paths | packed manifest |
| 2 | happy | packed-install smoke | install from tarball seeds file, installs executable hook, wires settings, maps omp bridge | tarball → tmp install |
| 3 | edge (boundary) | artifact ceiling measured | threshold = measured delta + documented headroom; test fails if someone guesses a large limit or omits justification | ceiling constant + measurement note |
| 4 | edge (survival) | owner edits survive packed reinstall | modified `PROJECT_IMPORTANT.md` byte-identical after packed reinstall | pre-seeded owner file |
| 5 | regression | Phase-9 suite list green | all listed suites pass on the cycle's combined diff | suite run |

## Test Files

- `tests/integration/packageArtifact.test.js`
- `tests/integration/installPipeline.test.js`

## Verification Commands

```bash
yarn vitest run tests/hooks/reinjectContextHook.test.js tests/hooks/hookInputBounds.test.js tests/hooks/promptAssemblyDeterminism.test.js tests/liveness/ tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js tests/consistency/
npm pack --dry-run --json
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] All Phase-9 suites green on the combined C20 diff.
- [ ] Packed-install smoke evidence recorded in Executor Report.
- [ ] Artifact ceiling is measured, not guessed (spec bug #44).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-036, TASK-037, TASK-038, TASK-039, TASK-040, TASK-041, TASK-042, TASK-043, TASK-044, TASK-045

## Interfaces

- Consumes: all landed C20 artifacts.
- Produces: green regression net + packed-artifact evidence required by TASK-047 review and TASK-048 release gates.

---

## Discussion

(chưa có comment)

---
