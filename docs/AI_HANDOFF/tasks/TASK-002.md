# TASK-002 — Recorder sampling policy (recorded, deterministic, fail-safe)

- Status: `ready`
- Size: `M`
- Wave: `2`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR02, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add config-driven sampling to the emit pipeline: `observability.sampling
.{policy_version, rates:{low,normal,high,critical}}` sampled pre-queue,
deterministically (seeded hash of record_id), with `critical` never
dropped and every sampled drop counted as `telemetry.dropped{reason_code:
'SAMPLED_OUT'}` (existing code — `SAMPLED` does not exist in
REASON_CODES). The active policy version is stamped on emitted records

## Target Files

- `src/core/observability/emit/config.js` — `resolveSampling(config)` → `{policy_version, rates}` | `null`; malformed → `null` + one-shot CONFIG_INVALID flag.
- `src/core/observability/emit/recorder.js` — sampling stage between validate and queue; deterministic decider; `telemetry.dropped` self-record (rate-limited, e.g. aggregate per flush — never recursively sampled); stamps `sampling` field.
- `src/core/observability/schema/registry.js` — REASON_CODES append: `CONFIG_INVALID` only (`SAMPLED_OUT` already exists at :210; `SAMPLED`/`QUEUE_FULL` do NOT exist — do not add them). New entry: `introduced_version:'1.1'`, `privacy_class:'internal'`, definition 'Sampling configuration was malformed; sampling disabled for this boot.'

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | rate 0.5 on `low` drops ~50% deterministically | dropped count within tolerance; same seed → same drops | 200 low-importance emits |
| 2 | edge-boundary | `critical` at rates.{critical:0, others:1.0} | zero drops | mixed-importance emits |
| 3 | edge-malformed | `sampling:{rates:'nope'}` | sampling off; CONFIG_INVALID counted once per boot; all records still queued | malformed config |
| 4 | unit | emitted record carries `sampling:{policy_version,rate}` | field present when policy active | active policy config |
| 5 | edge-empty | no `observability.sampling` key | no sampling, no stamp, zero overhead | absent config |
| 6 | unit | `telemetry.dropped` aggregate emitted on flush with reason `SAMPLED_OUT` | one record per flush carrying count | forced drops |

## Test Files

- `tests/core/observability/recorder.test.js` — extend existing file (rows 1-6).

## Verification Commands

```bash
npx vitest run tests/core/observability/recorder.test.js tests/core/observability/rollout.test.js
npx vitest run tests/core/observability
```

## Acceptance Criteria

- [ ] All Test Cases PASS; observability suite green.
- [ ] emit() stays synchronous/never-throws; sampling adds no IO/allocation growth on hot path.
- [ ] `critical` records provably never sampled.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (`sampling` envelope field must exist before recorder stamps it; shared file registry.js — sequenced wave 1→2)

## Interfaces

- Consumes: `resolveStage(config)` (existing); `SEMANTIC_REGISTRY['telemetry.dropped']` (existing); `sampling` envelope field (TASK-001 — optional field already in ENVELOPE_FIELDS; recorder stamps it only when set).
- Produces: `resolveSampling(config) → {policy_version:string, rates:{low:number,normal:number,high:number,critical:number}} | null` — consumed by lifecycle (TASK-005) and status CLI (TASK-009).

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Deterministic decider: `murmur-like hash(record_id) mod 10000 < rate*10000` — injectable seed for tests via `createRecorder({samplingSeed})`. Registry reality (verified registry.js:210): `SAMPLED_OUT` exists and is the drop-reason to reuse; `SAMPLED`, `CONFIG_INVALID`, `QUEUE_FULL` do NOT exist — this task appends ONLY `CONFIG_INVALID`. Same-file rule: registry.js is shared with TASK-001 → deps force wave-2, strictly after TASK-001 lands; append at the end of the REASON_CODES block, touch nothing else.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
