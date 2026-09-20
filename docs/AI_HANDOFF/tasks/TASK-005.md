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

