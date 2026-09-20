# TASK-233 — Performance audit + machine-readable findings

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1, §2 (FR-001)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Measure every UKit subsystem on the per-call / per-prompt hot path, attribute the
slowdown to concrete features (incl. C29–C32 additions), and emit machine-readable
findings the fix tasks and report consume.

## Target Files

- `docs/AI_REPORT/perf-findings.json` — NEW: `{generatedAt, findings:[{id, area, evidence, p50ms, p95ms, totalMs, invocations, rootCause, fixTask, status}]}`
- `docs/AI_REPORT/perf-measure.md` — NEW: raw measurement notes/commands (appendix source for the report)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | findings JSON schema valid | parses; every finding has id/area/evidence/rootCause/status | generated file |
| 2 | edge | telemetry absent | audit still emits findings for measurable areas; marks telemetry-sourced rows `evidence:'unavailable'` | tmp dir without .ukit |
| 3 | regression | every finding >50ms p50 has a rootCause + fixTask or explicit `status:'deferred'` with reason | no unexplained hotspot | generated file |

## Test Files

- `tests/handoff/c33/perfFindings.test.js` — validates perf-findings.json schema + completeness rules.

## Verification Commands

```bash
yarn test tests/handoff/c33/perfFindings.test.js
node -e "const f=require('./docs/AI_REPORT/perf-findings.json');if(!f.findings?.length)process.exit(1);console.log(f.findings.length+' findings')"
```

## Acceptance Criteria

- [ ] perf-findings.json covers all SPEC §2 areas (hook chains, project-important tail, C29–C32 hot-path additions, record-execution triple-fire, index/router cold-start, any other >50ms p50).
- [ ] Each finding carries measured numbers (not guesses) or `evidence:'unavailable'`.
- [ ] Tests green; reviewer APPROVED.

## Dependencies

- (none)

## Interfaces

- Consumes: `.ukit/storage/cache/hook-latency/*.jsonl` telemetry; SPEC §1 measurements.
- Produces: `docs/AI_REPORT/perf-findings.json` — consumed by TASK-236 (report) and referenced by TASK-234/235.

---

## Discussion

(chưa có comment)

---
