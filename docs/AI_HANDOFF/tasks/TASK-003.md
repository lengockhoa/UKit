# TASK-003 — Audit: core hooks/policy/doctor/security

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,c,d), FR-003; §6 row TASK-003
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the security/policy core — `hookChainDoctor`, `permissionDoctor`,
`permissionPolicy`, `unattendedDoctor`, `repairBrokenHooks`, `sensitiveValueScanner`,
`projectImportant`, `gatewayProbe`, `gatewayResilienceEnv`, `opencodeSteer`,
`skillProfile` (11 files) — for permission bypasses, secret-scanning gaps, unsafe
defaults, network/probe hangs, and doctor misdiagnosis; fix real defects with
regression tests.

## Target Files

- `src/core/{hookChainDoctor,permissionDoctor,permissionPolicy,unattendedDoctor,repairBrokenHooks,sensitiveValueScanner,projectImportant,gatewayProbe,gatewayResilienceEnv,opencodeSteer,skillProfile}.js` — audit scope; edit only files with confirmed defects

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `permissionPolicy` denies a command matching a deny rule even when an allow rule also matches | deny wins (fail-closed) | policy with overlapping allow+deny |
| 2 | edge (security) | `sensitiveValueScanner` flags a high-entropy/token-shaped value in scanned text and does not leak the secret itself into findings/logs | finding emitted; secret value redacted/absent in output | text containing `sk-...`-style token |
| 3 | edge (boundary/hang) | `gatewayProbe` against an unreachable/blackhole host returns within its timeout budget — no unbounded await | resolves/rejects ≤ configured timeout | probe target `10.255.255.1` or closed port |
| 4 | edge (malformed input) | `projectImportant` parser on a malformed/truncated PROJECT_IMPORTANT.md → degrades (empty allowlist or safe default), no throw | no exception; conservative behavior | truncated markdown fixture |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/hooksPolicy.test.js` — new file for cases 1–5.
- Existing coverage: `tests/core/{permissionDoctor,permissionPolicy,unattendedDoctor,repairBrokenHooks,sensitiveValueScanner,projectImportant,gatewayProbe,gatewayResilienceEnv,opencodeSteer,skillProfile}.test.js`, `tests/cli/hookChainDoctor.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/hooksPolicy.test.js tests/core/permissionDoctor.test.js tests/core/permissionPolicy.test.js tests/core/unattendedDoctor.test.js tests/core/repairBrokenHooks.test.js tests/core/sensitiveValueScanner.test.js tests/core/projectImportant.test.js tests/core/gatewayProbe.test.js tests/core/gatewayResilienceEnv.test.js tests/core/opencodeSteer.test.js tests/core/skillProfile.test.js tests/cli/hookChainDoctor.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `scanForSensitiveValues`, permission-decision and doctor-report shapes consumed by `template_project/.claude/hooks/*.sh` and `src/cli/commands/doctor.js` — must remain stable.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Security-sensitive lane: fail-closed is the correct default for every policy decision —
any "allow on error" path is a defect by definition. `projectImportant` was a BUG-C23-04
fix site (import-time exit timer removed) — confirm no residual timer/arming logic.
`sensitiveValueScanner` also had a recent fix; check bound limits on scan input.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
