# TASK-005 — C5: scoped mirror sync/check tool + wider parity coverage

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §4 (#11-#13), §7 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004, §6 Integration, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Replace hand-copying `.claude/` with a scoped sync/check tool that reuses the existing
install pipeline (render + gateway env injection), and extend parity coverage to
`.claude/ukit/index/` plus section parity for `settings.json`, so mirror drift is caught
mechanically instead of by whichever parallel lane remembers.

## Target Files

- `scripts/install/sync-installed-mirror.mjs` — new tool: `--check` (exit non-zero on drift) and default apply mode
- `tests/consistency/installedMirrorSync.test.js` — new suite for the tool
- `tests/consistency/templateParity.test.js` — add `.claude/ukit/index/` to the byte-parity pairs

## Progress

(no entries yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | `--check` on a clean tree exits 0 and prints no drift | exit 0, no drifted paths listed | fixture tree whose mirror matches the templates |
| 2 | happy | apply mode restores a deliberately drifted mirror file | after apply the file is byte-equal to the template | one file mutated in the fixture mirror |
| 3 | edge | rendered token plus gateway-injected env keys are accepted as equivalent | no drift reported for `settings.json` | rendered template vs installed copy carrying the two managed env keys |
| 4 | edge | a file present only in the mirror is reported, not deleted silently | non-zero exit, path listed as mirror-only | extra file added to the fixture mirror |
| 5 | regression | `.claude/ukit/index/` byte parity is enforced | missing and diverged lists empty | live repo tree |

## Test Files

- `tests/consistency/installedMirrorSync.test.js` — new file (cases 1-4).
- `tests/consistency/templateParity.test.js` — extend with the `ukit/index/` pair (case 5).

## Verification Commands

```bash
yarn test tests/consistency/installedMirrorSync.test.js tests/consistency/templateParity.test.js
node scripts/install/sync-installed-mirror.mjs --check
```

## Acceptance Criteria

- [ ] All 5 test cases pass with fresh output in the Executor Report.
- [ ] `node scripts/install/sync-installed-mirror.mjs --check` exits 0 on a clean tree and non-zero when any scoped target drifts.
- [ ] The tool writes only under the CLI· `templates/.claude/**`-derived `.claude/**` and `.omp/**` target paths; it never touches `src/`, `docs/`, or user-authored files.
- [ ] Render-tokenized files are compared in rendered form, and gateway-managed env keys are tolerated exactly as `src/core/diffPlan.js` already carves them out.
- [ ] The tool reuses `buildInstallPlan`/`diffInstallPlan`/`applyDiffResults`/`applyGatewayResilienceEnv` — no second install path and no duplicated renderer.
- [ ] `.claude/ukit/index/` is covered by `templateParity.test.js`.
- [ ] No regression in `tests/integration/installPipeline.test.js`.

## Dependencies

- (none)

## Interfaces

- Consumes: `buildInstallPlan({...})` from `src/core/buildPlan.js`, `diffInstallPlan(plan)` from `src/core/diffPlan.js`, `applyDiffResults(diffResults, {backupRoot, projectRoot})` from `src/core/applyPlan.js`, `applyGatewayResilienceEnv({projectRoot, homeDir, env})` from `src/core/gatewayResilienceEnv.js`.
- Produces: CLI `node scripts/install/sync-installed-mirror.mjs [--check]` — exit 0 clean, non-zero on drift in `--check`; every wave-1 task that edits `templates/.claude/**` continues to hand-edit the `.claude/**` mirror in the same task, since this tool does not exist while they run.

---

## Discussion

### 2026-09-21 · planner · unic/unic-code
Dismissal for the task-budget validator: 3 target files, 5 test cases, 2 verification
commands — within thresholds. No violation to dismiss.

Scope guard: this task does NOT try to make `settings.json` byte-identical — that is
impossible by construction (one rendered token + two gateway-injected env keys). Section
parity is the requirement (SPEC §14).

Do not add a `ukit sync` subcommand in this cycle. The CLI router change would drag
`src/cli/index.js` and its command-surface tests into a task that is otherwise self-contained;
the standalone script is the CI-safe surface the spec asked for.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
