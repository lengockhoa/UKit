# TASK-007 — No-freeze shared semantic matrix (claude / omp / codex)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007, §11
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

One shared semantic case table asserted against all three hosts'
UKit-managed permission surfaces, using `compilePermissionPolicy` as oracle:
a prompt can never be reached under `unattended`, destructive commands are
always denied with a recovery story, safe commands never prompt, gate input
truncation fails closed, merges are idempotent, and rendered artifacts hold
zero `{{` tokens.

## Target Files

- `tests/manifest/c38NoFreezeMatrix.test.js` — new
- Read-only: `templates/.claude/settings.json`,
  `templates/.omp/config.yml`, `templates/.codex/settings.json`,
  `src/core/permissionPolicy.js`, `src/core/ompConfigMerge.js`

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | matrix | `safe command → allow, no prompt, all hosts` | e.g. `yarn test`, `git status` → allow on claude/omp/codex compiled surfaces | shared case table |
| 2 | matrix | `destructive → deny + recovery recorded` | canonical destructive list → deny on every host surface that expresses deny; recovery posture named | shared case table |
| 3 | matrix | `unknown command under unattended → never ask/prompt` | catch-all resolves to allow-or-deny, never a promptable verdict, all hosts | `{mode:'unattended'}` |
| 4 | matrix | `truncated gate input → fail closed` | delegates to existing hook tests where they exist (block-dangerous/protect-files/sensitive-data-guard/context-hardcap-gate); matrix asserts the contract coverage exists | existing suites |
| 5 | matrix | `merge idempotent` | `mergeOmpConfig(x, rendered)` twice === once | fixture |
| 6 | matrix | `rendered artifacts have zero {{` | templates render → no `{{` in omp/claude/codex outputs | buildInstallPlan fixture |
| 7 | boundary | `hung-hook/continuation marked` | if existing harness lacks the case, test asserts the boundary is marked `host-side` — never silently skipped | — |

## Test Files

- `tests/manifest/c38NoFreezeMatrix.test.js` (new)

## Verification Commands

```bash
yarn test tests/manifest/c38NoFreezeMatrix.test.js
yarn test tests/hooks/blockDangerous.test.js tests/hooks/protectFiles.test.js tests/hooks/sensitiveDataGuard.test.js tests/hooks/contextHardcapGate.test.js
yarn test
```

## Acceptance Criteria

- [ ] Single shared case table drives all three hosts (not three copies).
- [ ] Each row cites which surface artifact it asserts against.
- [ ] Hung-hook boundary either covered or explicitly marked `host-side`.
- [ ] All Test Cases PASS; full `yarn test` green at wave boundary.

## Dependencies

- TASK-005 (compiler oracle). Runs same wave as TASK-006 — disjoint files.

## Interfaces

- Consumes: `compilePermissionPolicy`, canonical deny constant (TASK-005);
  `mergeOmpConfig` (TASK-002 signature unchanged).
- Produces: the semantic matrix other cycles extend when a host surface
  changes; boundary marks for host-side cases.

---

## Discussion

### 2026-09-20 · planner · claude-sonnet-4-6
Codex has no permission block in `templates/.codex/settings.json` today —
its matrix assertions run against the compiled semantic model (report-only
posture per SPEC §14), NOT against a new config block. Do not invent codex
permissions in this task.

---

