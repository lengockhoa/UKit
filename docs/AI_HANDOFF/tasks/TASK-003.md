# TASK-003 — Hook deadline audit + missing watchdogs

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 T5
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007; §8 error handling
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close the stall class where a wedged hook hangs the tool chain: every shipped
file in `templates/.claude/hooks/` must carry a bounded self-deadline
(`HOOK_DEADLINE_MS` arm, `deadlineMs` ctx param, or bounded
`ukit_stage_hook_input` staging) or a documented fail-open header — and the
existing coverage test must prove it for `.mjs` and non-node `.sh` hooks too,
not just node-spawning `.sh` files.

## Target Files

- `tests/consistency/hookWatchdogCoverage.test.js` — extend `scanHooksDir`
  (:105-161): (a) include `.mjs` hook files — pass when the file contains
  `HOOK_DEADLINE_MS`/`deadlineMs` usage (module-step contract) or an armed
  `setTimeout` watchdog; (b) `.sh` hooks with NO node spawn — pass when the
  file sources `hook-input.sh`/`ukit_stage_hook_input` (bounded staging) OR its
  header comment documents fail-open posture (`/fail-open|fail open|bounded/i`).
- `templates/.claude/hooks/*.sh` + `.claude/hooks/*.sh` — add the missing
  watchdog/staging/header ONLY where the extended scan reports a gap. Known
  suspects from the planner audit (verify, don't assume):
  `reinject-context.sh` (no `ukit_stage_hook_input`, no node spawn),
  `auto-prune-bash.sh`, `reset-compact-pressure.sh`, `session-episode.sh`
  (node spawns but no staging helper — check whether their stdin read is
  bounded). Mirror every template edit byte-identically into `.claude/hooks/`.
- `docs/AI_REPORT/archive/2026-09-20-AI_FREEZE_AUDIT.md` — only if a hook's
  posture row changes (e.g. a hook gains a watchdog it previously lacked);
  the c33FreezeAudit test pins surface names + verdict labels, not details.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | extended scan passes on the real shipped hook set | `scanHooksDir` reports zero unarmed hooks after fixes | `templates/.claude/hooks/` (22 .sh + 3 .mjs + session-start.md excluded — not executable) |
| 2 | edge (kind: synthetic gap) | self-check: a synthetic `.sh` with a bare `node -e` block and no arm is flagged | scanner returns the file in `unarmedInline` | inline synthetic source string (pattern already in file :244-257) |
| 3 | edge (kind: file class) | `.mjs` hook without any deadline mechanism is flagged; one with `deadlineMs` ctx passes | scanner covers `.mjs` files, not just `.sh` | synthetic `.mjs` sources |
| 4 | edge (kind: posture) | `.sh` with no node spawn AND no staging helper AND no fail-open header is flagged | three-way OR enforced | synthetic source |
| 5 | regression | pre-existing armed hooks still pass (skill-router.sh per-block arms, block-dangerous.mjs deadlineMs) | no new failures on already-compliant hooks | current shipped files |

## Test Files

- `tests/consistency/hookWatchdogCoverage.test.js` — extended scanner + all cases above.

## Verification Commands

```bash
yarn test tests/consistency/hookWatchdogCoverage.test.js tests/consistency/templateParity.test.js tests/hooks/hookInputBounds.test.js tests/hooks/hookStageTiming.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED first: extended scanner flags at least one real gap — `reinject-context.sh` is the prime suspect).
- [ ] Audit table appended to this file's Discussion listing every hook + its posture (deadline-armed / bounded-staging / documented fail-open).
- [ ] Every `templates/.claude/hooks/*` edit mirrored byte-identically into `.claude/hooks/`.
- [ ] No `execFileSync`/`Atomics.wait` introduced anywhere in hooks.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: existing scanner helpers in the test file (`extractInlineBlocks`, `wrapperSpawnSites`, `hookScriptPaths`, `INLINE_ARM`/`EXIT_ARM*` regexes); `ukit_stage_hook_input` from `templates/.claude/ukit/runtime/hook-input.sh`.
- Produces: none — test + hook posture only.

---

## Discussion

### 2026-09-22 · planner · devin/swe-2
Planner pre-audit (grep-based, executor must verify): hooks WITHOUT `ukit_stage_hook_input`: auto-prune-bash.sh, reinject-context.sh, reset-compact-pressure.sh, session-episode.sh. Of these, reinject-context.sh also has NO node spawn — it is the most likely true gap (pure bash, unbounded stdin read?). The .mjs hooks (block-dangerous, sensitive-data-guard, record-execution) all reference deadlineMs/HOOK_DEADLINE_MS already. `session-start.md` is documentation, not a hook — exclude it explicitly in the scanner.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
