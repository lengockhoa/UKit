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
