# TASK-006 — Doctor unified permission report (`--permissions`, `--json`, FAIL exits)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006, §9, §12
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Extend `ukit doctor` into a unified permission report across claude/omp/codex
UKit-managed surfaces: declared vs effective `permissionMode`, reachable
ask/prompt count per host, deny coverage vs canonical set, eval posture vs
`allowUnsafeEval`, unresolved `{{...}}` tokens in rendered artifacts, drift vs
compiled policy. Non-zero exit on the four FAIL classes.

## Target Files

- `src/core/unattendedDoctor.js` — extend into permission report (or add
  `src/core/permissionDoctor.js` calling the compiler; keep the existing
  `inspectUnattendedMode` export stable)
- `src/cli/commands/doctor.js` — wire new checks, `--permissions` flag,
  `--json` output, exit-code logic
- `tests/core/unattendedDoctor.test.js` — extend
- `tests/cli/doctorCommand.test.js` — extend

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | integration | `clean repo → PASS, exit 0` | permission section reports declared+effective mode, zero failures | seeded clean project |
| 2 | integration | `unattended + reachable prompt → FAIL exit 1` | omp approval `prompt` seeded → named check fails | fixture |
| 3 | integration | `deny-loss → FAIL exit 1` | a canonical deny entry removed → named check fails | fixture |
| 4 | integration | `eval allow + knob false → FAIL exit 1` | `unsafe-eval-mismatch` check fails | fixture |
| 5 | integration | `unrendered {{ token in artifact → FAIL exit 1` | seeded literal → named check fails | fixture |
| 6 | edge | `non-omp install → SKIP not FAIL` | omp checks report SKIP; exit unaffected | fixture w/o .omp |
| 7 | edge | `interactive mode → prompts INFO not FAIL` | reachable prompts reported, exit 0 | fixture |
| 8 | unit | `--json shape` | `{permissions:{declared,effective,hosts:{claude,omp,codex},failures:[]}}` | fixture |

## Test Files

- `tests/core/unattendedDoctor.test.js` (extend)
- `tests/cli/doctorCommand.test.js` (extend)

## Verification Commands

```bash
yarn test tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js
node bin/ukit.js doctor --permissions --json
yarn test
```

## Acceptance Criteria

- [ ] Four FAIL classes each produce a named failing check + exit 1.
- [ ] SKIP semantics for absent host surfaces; INFO for interactive prompts.
- [ ] Human output follows existing PASS/WARN/FAIL/SKIP + remedy pattern.
- [ ] `--json` emits the SPEC §8 shape; `--permissions` shows the full table.
- [ ] All Test Cases PASS; full `yarn test` green at wave boundary.

## Dependencies

- TASK-005 (`compilePermissionPolicy` oracle) and TASK-003
  (`allowUnsafeEval` key, `unresolvedTokens` from TASK-002's merge report).

## Interfaces

- Consumes: `compilePermissionPolicy` + `UKIT_EPOLICY` contract (TASK-005);
  `unresolvedTokens: string[]` merge report field (TASK-002);
  `orchestration.allowUnsafeEval` (TASK-003).
- Produces: doctor JSON schema `{permissions:{declared,effective,hosts,
  failures}}` — documented in TASK-008 docs.

---

## Discussion

### 2026-09-20 · planner · claude-sonnet-4-6
`inspectUnattendedMode` (TASK-011/C35) already covers permissionMode-declared,
omp map, prompt-residual, deny-set checks — extend it rather than
duplicating. New FAIL classes to ADD: unsafe-eval-mismatch,
unrendered-token, drift-vs-compiled-policy. Default doctor output stays
compact; `--permissions` is the verbose surface.

---

