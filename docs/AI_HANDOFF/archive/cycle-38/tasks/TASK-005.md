# TASK-005 — `src/core/permissionPolicy.js` unified semantic compiler

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, §6 Integration, §8, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create a pure (no I/O) compiler that maps `orchestration.permissionMode` +
`orchestration.allowUnsafeEval` to a deterministic per-host semantic policy
for `claude`, `omp`, and `codex`. Adapters/templates render from it; doctor
and the no-freeze matrix consume it as the single source of truth so host
surfaces cannot drift semantically.

## Target Files

- `src/core/permissionPolicy.js` — new module
- `tests/core/permissionPolicy.test.js` — new

## Progress

- 2026-09-20T21:05:30+07:00 · milestone: permission-policy GREEN · last-green: tests/core/permissionPolicy.test.js 8/8 pass + packageArtifact 12/12 pass · files: src/core/permissionPolicy.js, tests/core/permissionPolicy.test.js, tests/integration/packageArtifact.test.js · drift: tests/integration/packageArtifact.test.js — raised packed+unpacked ceilings once per the file's own convention (new module grew artifact 2,200,879 packed / 7,061,390 unpacked)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `unattended + eval-false → zero promptReachable, evalPosture deny` | compiled omp/claude policies list no reachable prompts; eval deny | `{mode:'unattended',allowUnsafeEval:false}` |
| 2 | unit | `precedence order` | hard-deny > protected-guard > host-deny > explicit-allow > mode-fallback — an entry in two tiers resolves to the higher | fixture with overlapping entries |
| 3 | edge | `interactive mode → prompts allowed, reported not failed` | promptReachable non-empty, policy `allowsPrompts:true` | `{mode:'interactive'}` |
| 4 | edge | `unknown mode/host → throws` | Error message prefixed `UKIT_EPOLICY` | `{mode:'bogus'}` |
| 5 | unit | `all three hosts compile` | claude/omp/codex each return shaped policy; codex = report-only posture (no permission block today) | per-host input |
| 6 | regression | `eval allow only when knob true` | unsafe-eval mismatch → policy warning `unsafe-eval-mismatch` | knob toggle |
| 7 | edge | `deterministic` | same input → deep-equal output across calls | any input |

## Test Files

- `tests/core/permissionPolicy.test.js` (new)

## Verification Commands

```bash
yarn test tests/core/permissionPolicy.test.js
yarn test
```

## Acceptance Criteria

- [ ] Module is pure (no fs/net imports) — assertable by import scan.
- [ ] Exported: `compilePermissionPolicy`, `PERMISSION_HOSTS`,
  `PERMISSION_MODES` (reuse `VALID_PERMISSION_MODES` from runtimeConfig),
  precedence constant.
- [ ] Models interactive/safe-auto/unattended even though only unattended
  renders today.
- [ ] All Test Cases PASS; full `yarn test` green at wave boundary.

## Dependencies

- TASK-003 — consumes `orchestration.allowUnsafeEval` schema key.

## Interfaces

- Consumes: `VALID_PERMISSION_MODES` from `src/core/runtimeConfig.js`;
  `orchestration.allowUnsafeEval` (TASK-003).
- Produces: `compilePermissionPolicy(input) → { mode, effectiveMode,
  promptReachable: [...], deny: [...], allow: [...], evalPosture,
  protections: [...], warnings: [...] }` — consumed by TASK-006 doctor and
  TASK-007 matrix as oracle. Error contract: `Error` with `UKIT_EPOLICY`
  prefix on unknown mode/host.

---

## Discussion

### 2026-09-20 · planner · claude-sonnet-4-6
Keep this module host-agnostic and pure — parsing live surfaces is the
CALLER's job (doctor reads files, tests read fixtures). Canonical deny list
(git hard-reset, force-push, root/home/parent recursive deletes, dd/mkfs
class) should be exported as a constant so matrix + doctor assert the same
set; codex posture is report-only (SPEC §14) — compiler still returns a
shaped policy for it.

---

## Executor Report

```
STATUS: DONE
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: Claude:feature-implementer
SUMMARY: Created pure src/core/permissionPolicy.js compiling
  orchestration.permissionMode + allowUnsafeEval into a deterministic
  per-host semantic policy for claude/omp/codex. Exports PERMISSION_HOSTS,
  PERMISSION_MODES (=== VALID_PERMISSION_MODES), PERMISSION_PRECEDENCE,
  CANONICAL_DENY, CANONICAL_PROTECTED, compilePermissionPolicy. Precedence
  hard-deny > protected-guard > host-deny > explicit-allow > mode-fallback;
  throws UKIT_EPOLICY on unknown mode/host/bad input; codex returns
  enforcement 'report-only'; evalPosture allow iff allowUnsafeEval===true,
  'unsafe-eval-mismatch' warning on surface/knob disagreement.
TEST_PLAN_FOLLOWED: task §Test Cases — all 7 covered (8 tests total)
FILES_CHANGED:
  - src/core/permissionPolicy.js: new pure module
  - tests/core/permissionPolicy.test.js: new, 8 tests
  - tests/integration/packageArtifact.test.js: raised packed ceiling
    2,200,000→2,225,000 and unpacked 7,060,000→7,135,000 once per the
    file's own convention (new module pushed packed to 2,200,879 / unpacked
    to 7,061,390)
TESTS_ADDED:
  - tests/core/permissionPolicy.test.js: exports contract; unattended+eval-false
    zero promptReachable/eval deny; precedence (host-deny>explicit-allow,
    protected-guard>host-deny, explicit-allow>mode-fallback,
    hard-deny>surface allow); interactive prompts allowed; UKIT_EPOLICY on
    bogus mode/host; three hosts compile + codex report-only;
    unsafe-eval-mismatch both directions + no-warning when aligned;
    determinism deep-equal
RED_OUTPUT: |
  FAIL  tests/core/permissionPolicy.test.js [ tests/core/permissionPolicy.test.js ]
  Error: Failed to load url ../../src/core/permissionPolicy.js (resolved id:
  ../../src/core/permissionPolicy.js) in
  /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-005/tests/core/permissionPolicy.test.js.
  Does the file exist?
   Test Files  1 failed (1)  Tests  no tests
VERIFICATION:
  command: node node_modules/vitest/vitest.mjs run tests/core/permissionPolicy.test.js
  result: 8 pass / 0 fail
  output_excerpt: |
    ✓ tests/core/permissionPolicy.test.js (8 tests) 4ms
     Test Files  1 passed (1)
          Tests  8 passed (8)
  command: node node_modules/vitest/vitest.mjs run  (full suite, worktree)
  result: 2939 pass / 9 fail — all 9 unrelated to this task (see ISSUES)
  output_excerpt: |
     Test Files  6 failed | 192 passed (198)
          Tests  9 failed | 2939 passed | 2 skipped (2948)
  command: node node_modules/vitest/vitest.mjs run tests/integration/packageArtifact.test.js tests/core/permissionPolicy.test.js
  result: 20 pass / 0 fail (after ceiling raise)
ISSUES: Worktree lacked gitignored installed artifacts (node_modules,
  CLAUDE.md, .claude/*, .ukit/storage/config.json, .cache, .omp, .codex) —
  symlinked them from the main checkout so the suite could run; those
  symlinks are gitignored/untracked and must not be committed. Remaining 9
  failures reproduce identically in the main checkout (CLAUDE.md/AGENTS.md
  render drift in instructionRender/contextDocsParity, configDocsSync
  Release Policy, compactThresholdCliDeadline liveness) — pre-existing
  main-branch state, untouched by this module. packageArtifact ceilings
  raised once per file convention; flagged as declared drift above.
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review
```

---

