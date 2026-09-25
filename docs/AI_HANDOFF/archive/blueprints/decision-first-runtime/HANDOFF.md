# Queued handoff — Decision-first runtime for UKit

- Status: `queued_blueprint`, **not** an active cycle or executable `ready` task.
- Date: 2026-09-24. Source snapshot observed: `package.json` 3.0.5; recheck SHA/package and the active cycle before activation.
- Inputs: nine user-uploaded files `00_UKIT_DECISION_FIRST_AGENT_RUNTIME_MASTER_v2.md` through `08_HANDOFF_ACCEPTANCE_TEST_MATRIX.md`. Their recommendations are design hypotheses, not shipped UKit behavior or measured gains.
- Deliverables here: `SPEC.md` (15 sections), `PLAN.md` (phases and gates), `INDEX.md`, and `tasks/DR-*.md` (bounded blueprints).

## Activation boundary

`docs/AI_HANDOFF/RUN.md` still indicates a live C53 cursor, while archive/INDEX may already appear finalized. **Do not infer closure from INDEX alone.** This queued folder deliberately leaves `RUN.md`, `ACTIVE.md`, `INDEX.md`, `SPEC.md`, `PLAN.md`, `tasks/TASK-*.md`, and the current release untouched. Inspect these states and git together after the live run settles; do not overwrite concurrent modifications or archive files. Queue placement is the action requested, not a silent start of implementation.

Future planner: apply `docs/AI_HANDOFF/RULES.md` Phase 0/1/2 after closure. Rebase against current code/tests, combine overlapping work with `queued/data-foundation` and `queued/ukit-memory`, then promote a **bounded slice** to canonical SPEC/PLAN/INDEX/tasks with new `TASK-xxx` IDs, actual signatures, target files, test-map selection, one happy + two distinct edges per task, RED→GREEN and independent review. DR IDs are planning labels only. If another cycle owns an overlapping source file, establish explicit dependency and disjoint file ownership before activation. Do not treat this queue as authorization to bypass host/tool permissions, start a persistent daemon, run destructive commands or ship an unmeasured optimization.

## First action when activated

Reconcile C53 cursor and final diff; freeze an evidence-backed baseline and host capability map. Compare the current preflight decision plane and ledger with the proposed operation runtime, and choose an **opt-in standalone execution surface** only if host-supported APIs actually allow operation handles/events. Existing Claude/Codex/omp tool execution must not be hijacked by assuming UKit owns their process lifecycle. The first verifiable milestone is the contract/adapter feasibility gate, not a giant SQLite schema migration.

## Delivery guard

Code changes in a later cycle require source+shipped mirror and manifest parity, targeted tests, full `yarn test` at wave boundaries, package artifact smoke, security/permission review and off→shadow→canary rollout. Every version bump must include `npm publish --dry-run`, real `npm publish`, then `npm view @ngockhoale/ukit version` parity in the same release cycle per root CLAUDE.md. This planning-only queue does not bump or publish.

## Consumed

2026-09-24: Activated as cycle C56 (G0 feasibility/baseline — done; verdict: supported_path_found scoped to omp only). Remaining gates G1-G7 stay queued here for future cycles.
