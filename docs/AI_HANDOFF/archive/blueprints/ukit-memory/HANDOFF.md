# Queued handoff — UKit Memory

- Status: `queued` — planning input, **not** a `ready` executor task.
- Created: `2026-09-24`; source baseline: UKit `3.0.3` (advisor used `2.6.7`).
- Parent plan: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` (W0–W6, M00-*–M06-*).
- Active cycle at creation: C53, full source audit + release 3.0.4; `RUN.md` Phase I3.
- Owner: future planner after C53 closes; no executor or reviewer assigned.

## Goal

Convert the evidence-backed Memory roadmap into an executable handoff **after** C53 completes. Start with W0 measurement, then W1 identity/read eligibility and W2 safe writes. Keep JSON v2 unless G3 measurements justify SQLite; memory graph/vector/decision are optional experiments. Do not treat this queued file as authorization to change source or ship a release.

## Activation boundary

Do not edit C53's `RUN.md`, `ACTIVE.md`, `INDEX.md`, `SPEC.md`, `PLAN.md`, or `tasks/TASK-xxx.md` to enqueue this request: TASK-006 already audits memory, and C53's task IDs/files belong to its current run. Wait for C53 `Phase: done` and archived cycle; then check what TASK-006 changed and rebase the Memory plan on the *new* source/package version. If C53 finds a safety defect, let its defect-fix workflow handle that defect rather than duplicating or racing it here.

When activating, use `RULES.md` Phase 1–2: create canonical `SPEC.md` (15 sections), `PLAN.md` (§1–§7, including TDD test plan), `INDEX.md`, `ACTIVE.md`, and bounded `tasks/TASK-xxx.md` with disjoint file ownership, concrete consumes/produces signatures, ≥1 happy + ≥2 distinct edge cases, test files, narrowed verification and wave-boundary full `yarn test`. Allocate task IDs **then**; Mxx IDs in the roadmap are planning labels only. Do not overwrite an active cycle or claim tasks `ready` until the gate is complete.

## First executable slice (W0; still queued)

- Targets: read-only inventory of `src/core/memory/**`, CLI, route-task, reinject, session hook, user-level store, migration and caches; synthetic corpus and baseline harness under `tests/`/`scripts/bench/` only after task ownership is assigned.
- Dependencies: C53 closed and source diff assessed; no storage migration, purge, project-ID writes, or feature flags in W0.
- Tests to specify during activation: (happy) same synthetic fixture returns equivalent current hits across CLI/route/PreCompact; (edge 1) corrupt v2 JSON is not overwritten or treated as trusted empty; (edge 2) same-name repositories and null-ID records do not gain authority; (concurrency) two process writes reveal or disprove lost updates. Tests must not claim current behavior already satisfies those requirements; record RED/baseline evidence.
- Verification: use `tests-map.json` and `RULES.md` test selection when task targets are final; `yarn test <resolved tests>` plus lint/typecheck scripts if present (otherwise explicitly N/A), `yarn test` at wave boundary. `npm pack --dry-run --json` for artifact baseline. No real secrets or raw prompts in fixtures/telemetry.
- Acceptance: version/SHA/environment recorded; reader/writer inventory covers shipped runtime; baseline failure modes and latency variance documented; G0 thresholds set from evidence, not advisor targets.

## Deferred dependency chain

W1 strict identity + effective-scope parity (M01); W2 guarded mutation/schema/redaction/forget-purge (M02); W3 benchmark and JSON-vs-SQLite ADR (M03); W4 single chosen store branch + migration (M04); W5 evidence-aware recall (M05); W6 flags, canary, security, package release (M06). See `PLAN.md` for per-task acceptance and G0–G6 gates. Do not turn EXP tasks into mandatory release scope without the relevant gate.

## Discussion

### 2026-09-24 · planner · Claude
→ @future-planner: C53's audit includes memory TASK-006, so re-check every claimed gap after C53. Current read-only inspection identifies *risks*, not measured race/performance defects. Preserve C53's run state and owner file policy. Verify `uninstallUkit` ownership before choosing a path for persistent identity or user DB. If a `queued/` folder is not automatically surfaced by handoff tools, the user must explicitly activate this file when the cycle closes; do not silently inject it into the live C53 index.

## Consumed

2026-09-24: Activated as cycles C55 (W0 baseline — done) and C56 (decision-first-runtime G0 — done). Remaining waves W1-W6 / G1-G7 stay queued here for future cycles.
