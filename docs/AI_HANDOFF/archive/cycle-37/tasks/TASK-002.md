# TASK-002 — Detection-steer: opencodeSteer helper + status/doctor/install rewiring

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-004, FR-005, FR-006, FR-007, FR-014
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Replace every "install/repair opencode" behavior with "detect → warn → advise
`rm opencode.json` → never write". One shared helper owns detection + canonical message.

## Target Files

- `src/core/opencodeSteer.js` — NEW: `findOpencodeArtifacts(projectRoot): string[]`
  (existsSync on `opencode.json`, extensible list, no parsing) +
  `opencodeSteerMessage(paths): string` (canonical copy per SPEC FR-004)
- `src/core/projectImportant.js` — delete OpenCode fallback wiring (:428-432); emit
  steer warning via helper instead (no installed-flag/agentsFallback for opencode);
  also strip stray opencode refs in JSDoc/comments at :341, :346 (`opencode: object`
  in return type), :400 (shared Codex/OpenCode fallback comment)
- `src/core/status.js` — remove `'OpenCode'` label/wiring (:17,27,174,229); print steer
  warning line when artifacts detected
- `src/cli/commands/doctor.js` — replace `piWiring.opencode` check (:206-210) with
  WARN-level detection row; never FAIL, never auto-fix
- `tests/core/opencodeSteer.test.js` — NEW
- `tests/cli/statusCommand.test.js`, `tests/cli/doctorCommand.test.js`,
  `tests/cli/install-prune.test.js`, `tests/integration/installPipeline.test.js` — update
  (sole owner of `installPipeline.test.js`; TASK-004 no longer claims it)

## Progress

(pending)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `findOpencodeArtifacts` returns path when file exists, `[]` when absent | exact array | tmp dir ± `opencode.json` |
| 2 | edge | malformed/binary `opencode.json` | still detected, no parse, no throw | tmp dir + garbage file |
| 3 | regression | install pipeline with pre-existing `opencode.json` | file mtime/content unchanged + warning emitted; never written by install | tmp project fixture |
| 4 | unit | status output contains steer message when detected, silent otherwise | line contains `rm opencode.json` | mock projectImportant result |
| 5 | edge | doctor with file present → WARN row, exit/summary not FAIL | WARN severity, no repair action | tmp project + file |

## Test Files

- `tests/core/opencodeSteer.test.js` — cases 1,2
- `tests/cli/statusCommand.test.js` — case 4
- `tests/cli/doctorCommand.test.js` — case 5
- `tests/integration/installPipeline.test.js`, `tests/cli/install-prune.test.js` — case 3

## Verification Commands

```bash
yarn test tests/core/opencodeSteer.test.js
yarn test tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js tests/cli/install-prune.test.js
yarn test tests/integration/installPipeline.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED paste trước khi implement).
- [ ] Không code path nào ghi/merge `opencode.json` (install status doctor).
- [ ] Canonical message identical ở cả 3 surface — single source từ helper.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (adapters registry + manifest phải sạch trước khi rewire detection)

## Interfaces

- Consumes: clean adapter registry + `VALID_AGENTS` from TASK-001.
- Produces: `src/core/opencodeSteer.js` exports
  `findOpencodeArtifacts(projectRoot: string): string[]` and
  `opencodeSteerMessage(paths: string[]): string` — TASK-003 docs text và TASK-004
  artifact test rely on this exact canonical message.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-6 (exact ID not exposed to executor session)
- EXECUTOR_SUBAGENT: feature-implementer

### RED_OUTPUT

```
FAIL  tests/core/opencodeSteer.test.js [ tests/core/opencodeSteer.test.js ]
  Error: Cannot find module '../../src/core/opencodeSteer.js'
FAIL  tests/cli/doctorCommand.test.js > runDoctor > project-important typed checks > a present opencode.json surfaces as a warning row, never a failure
  AssertionError: expected output to contain 'opencode.json detected'
FAIL  tests/cli/statusCommand.test.js > lists Oh My Pi (omp) only when .omp/config.yml is present
FAIL  tests/cli/statusCommand.test.js > reports ready state and Claude wiring when install is healthy
FAIL  tests/cli/statusCommand.test.js > marks unwired installed adapters with ✗ and omits absent adapters
  AssertionError: expected output not to contain 'OpenCode fallback'
FAIL  tests/cli/statusCommand.test.js > prints the opencode steer warning only when opencode.json is present
  AssertionError: expected 'UKit v1.4.0 — Status…' to contain 'opencode.json detected'
Test Files  3 failed | 1 passed (4)  ·  Tests  5 failed | 50 passed (55)
```

### Verification Output

```
$ yarn test tests/core/opencodeSteer.test.js
✓ tests/core/opencodeSteer.test.js (4 tests)
Test Files  1 passed (1)  ·  Tests  4 passed (4)

$ yarn test tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js tests/cli/install-prune.test.js
✓ tests/cli/doctorCommand.test.js (34 tests) · statusCommand + install-prune ✓
Test Files  3 passed (3)  ·  Tests  55 passed (55)

$ yarn test tests/integration/installPipeline.test.js
✓ tests/integration/installPipeline.test.js (139 tests)
Test Files  1 passed (1)  ·  Tests  139 passed (139)
```

- Status: PASS
- Note: One test-authoring fix during GREEN — `warnSpy.mockRestore()` clears call history, so warn calls are captured into an array before restore. Canonical steer message is the single source from `src/core/opencodeSteer.js` and is emitted verbatim on all three surfaces (status line, doctor WARN row, console.warn in install + inspectProjectImportantWiring). No code path writes/merges/prunes `opencode.json`; prune allowlist unchanged so obsolete-path pruning cannot delete it.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: claude-opus-4-6
EXECUTOR_MODEL: claude-sonnet-4-6
VERIFICATION_RERUN:
  command: yarn test tests/core/opencodeSteer.test.js; yarn test tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js tests/cli/install-prune.test.js; yarn test tests/integration/installPipeline.test.js
  result: 198 pass / 0 fail (4 + 55 + 139)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 implemented incl. both edge cases; RED_OUTPUT contains real failing-test output.
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - src/core/projectImportant.js:432 — `console.warn` inside `inspectProjectImportantWiring` duplicates the steer emission on `ukit status`/`ukit doctor` (status also prints `opencodeSteer` line at status.js:241; doctor adds WARN row at doctor.js:211). Message prints twice per command — cosmetic only.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Clean detect-only design; no write/merge/prune path for opencode.json remains; canonical message is single-sourced and identical on all three surfaces.
