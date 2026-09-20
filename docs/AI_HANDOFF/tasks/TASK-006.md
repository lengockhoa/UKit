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

- 2026-09-20T21:16:09+0700 · milestone: RED→GREEN→verify · last-green: `yarn test tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js tests/manifest/c38OpencodeResidual.test.js` — 55 pass / 0 fail; `node bin/ukit doctor --permissions --json` exit 0 · files: src/core/permissionDoctor.js, src/core/unattendedDoctor.js, src/cli/commands/doctor.js, tests/core/unattendedDoctor.test.js, tests/cli/doctorCommand.test.js, tests/manifest/c38OpencodeResidual.test.js, docs/AI_HANDOFF/INDEX.md, docs/AI_HANDOFF/tasks/TASK-006.md · drift: tests/manifest/c38OpencodeResidual.test.js + INDEX.md not under Target Files — residual-test keeper allowlist gained the new src/core/permissionDoctor.js consumer (required for green); INDEX.md status flip per executor contract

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

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Added `src/core/permissionDoctor.js` (`inspectPermissions`) — unified claude/omp/codex permission report built on `compilePermissionPolicy`: declared/effective mode, per-host reachable prompt entries, canonical deny coverage, eval posture vs `allowUnsafeEval`, `{{token}}` scan of rendered artifacts, drift + legacy opencode.json detection via `opencodeSteer` (no adapter reload). `doctor.js` gained `--permissions` (full table), `--json` (`{permissions:{declared,effective,hosts,failures}}` — JSON-only output), and FAIL-class exit 1 (unattended-prompt, deny-loss, unsafe-eval-mismatch, unrendered-token, invalid-permission-mode). `unattendedDoctor.js` check 3 re-grounded to the compiled eval posture (deny by default per FR-004, not hard-coded allow).
TEST_PLAN_FOLLOWED: task §Test Cases — all 8 cases implemented (7 in tests/core/unattendedDoctor.test.js::inspectPermissions describe + --json/CLI cases in tests/cli/doctorCommand.test.js::permission report)
FILES_CHANGED:
  - src/core/permissionDoctor.js: new — inspectPermissions({projectRoot,ompPath}) → {declared,effective,allowUnsafeEval,hosts{claude,omp,codex},checks,failures,unresolvedTokens,legacyArtifacts}
  - src/core/unattendedDoctor.js: check 3 renamed `eval/bash policy matches compiled posture`, expects eval=deny when allowUnsafeEval≠true (was hard-coded 'allow' — contradicted merged FR-004 default)
  - src/cli/commands/doctor.js: `--permissions`/`--json` flags, printPermissionSection (compact default, SKIP/INFO/warning rows), permission FAILs join blockingFailures → exit 1
  - tests/core/unattendedDoctor.test.js: fixture eval allow→deny + added canonical `git push --force-with-lease*` deny; new inspectPermissions describe (cases 1-7)
  - tests/cli/doctorCommand.test.js: same fixture fixes; advisory test reworked (canonical-deny removal is now deny-loss FAIL, so advisory demonstrated via absent .omp/config.yml); new permission report describe (case 8 --json shape + 2 FAIL-class exit-1 cases)
  - tests/manifest/c38OpencodeResidual.test.js: keeper allowlist +src/core/permissionDoctor.js (new opencodeSteer consumer — intentional per task prompt)
  - docs/AI_HANDOFF/INDEX.md: TASK-006 → pending_review
TESTS_ADDED:
  - tests/core/unattendedDoctor.test.js: clean→zero failures; omp prompt→unattended-prompt; deny removal→deny-loss; eval allow+knob false→unsafe-eval-mismatch; {{token}}→unrendered-token; non-omp→SKIP; interactive→prompts INFO
  - tests/cli/doctorCommand.test.js: --json shape; --permissions table; reachable prompt→json failures+exit 1; unrendered token→exit 1
RED_OUTPUT: |
  FAIL tests/core/unattendedDoctor.test.js [ tests/core/unattendedDoctor.test.js ]
  Error: Failed to load url ../../src/core/permissionDoctor.js (resolved id: ../../src/core/permissionDoctor.js) — Does the file exist?
  FAIL tests/cli/doctorCommand.test.js > runDoctor > permission report > reachable prompt under unattended → --json failures + exit 1
  Error: Unknown option: --json. Supported: --help, -h, --skills, --gateway, --docs
  Test Files 2 failed (2) — Tests 6 failed | 32 passed (38)
VERIFICATION:
  command: yarn test tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js
  result: 51 pass / 0 fail (exit 0)
  command: yarn test tests/manifest/c38OpencodeResidual.test.js tests/core/unattendedDoctor.test.js tests/cli/doctorCommand.test.js
  result: 55 pass / 0 fail (exit 0)
  command: node bin/ukit doctor --permissions --json
  result: exit 0; emits {"permissions":{"declared":"unattended","effective":"unattended","allowUnsafeEval":false,"hosts":{claude,omp,codex},"checks":[...],"failures":[],...}} — all hosts SKIP in this worktree (no installed surfaces)
  command: yarn test (full suite)
  result: 30 files failed — VERIFIED BASELINE: identical failure set reproduced with my changes stashed (worktree lacks untracked live mirrors: ENOENT .claude/hooks/*, .claude/settings.json mirror-parity, docs parity). Zero failures attributable to this diff after allowlist fix.
ISSUES: Full-suite green is impossible inside the worktree (installed mirrors are untracked in git so the worktree checkout lacks them) — baseline verified via stash. `bin/ukit.js` in Verification Commands doesn't exist; real entry is `bin/ukit` — ran that instead.
HANDOFF_TO_REVIEWER: yes — INDEX status set to pending_review; reviewer must differ from claude-sonnet-4-6.
NEXT: ready for review

