# TASK-004 — c41OmpPosture.test.js: routine-vs-destructive posture + gate inventory audit

- Status: `done`
- Size: `M`
- Owner: `-`
- Reviewer: `claude-opus-4-6 (unic-smart)` — planned
- EXECUTOR_MODEL: `claude-sonnet-4-6 (unic-code)` — planned
- REVIEWER_MODEL: `claude-opus-4-6 (unic-smart)` — planned
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-001..008, §10, §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add `tests/manifest/c41OmpPosture.test.js` asserting the whole omp unattended
posture in one audited surface: (a) routine commands (file edits, npm/yarn
build/test/install, git add/commit/checkout-branch/status/diff) are NEVER
prompted or denied; (b) the destructive set (rm -rf root/home/cwd/parent,
force-push, reset --hard, clean -fd, checkout/restore dot, mkfs, dd,
raw-device write, fork bomb) is still denied on the surface AND by the
block-dangerous hook; (c) a gate inventory covering every prompt-producing
surface — stale-spec-guard on the Edit|Write gate, sensitive-data-guard on
Read|Grep|Glob + Bash + UserPromptSubmit + before_agent_start, the bridge
ask→block conversion, the canonical deny set, and the semantic protected
set — plus the TASK-001 boundary (generic `rm -rf <dir>` is hook-owned, not
surface-denied) and the TASK-002 merge coercion (legacy `prompt` patterns
merge to `allow`).

## Target Files

- `tests/manifest/c41OmpPosture.test.js` — NEW, suites A–E below.
- `src/core/permissionPolicy.js` — add `sensitive-data-guard` to
  `CANONICAL_PROTECTED` (the only real implementation gap found by RED:
  every prompt-gate hook wired on Edit|Write/Bash must appear in the
  semantic protected set; sensitive-data-guard was missing).

## Progress

- 2026-09-21T00:27+07:00 · milestone: RED — c41OmpPosture.test.js written first; 4/59 fail (CANONICAL_PROTECTED missing sensitive-data-guard; fork-bomb surface deny — test-helper artifact, fixed by whole-command matching) · last-green: n/a · files: tests/manifest/c41OmpPosture.test.js · drift: none
- 2026-09-21T00:28+07:00 · milestone: GREEN — added `sensitive-data-guard` to CANONICAL_PROTECTED; helper now matches deny globs against segments + whole command (fork bomb's `|`/`;` payload is denied whole) · last-green: c41OmpPosture 59/59 · files: src/core/permissionPolicy.js, tests/manifest/c41OmpPosture.test.js · drift: none
- 2026-09-21T00:29+07:00 · milestone: verify — Verification Commands run fresh · last-green: see Executor Report · files: docs/AI_HANDOFF/tasks/TASK-004.md · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (A) | 12 routine bash commands resolve `allow` — no deny/prompt/mode-fallback on rendered `bash.patterns` | `resolveBashPosture` → `allow`, approvalMode `yolo` | rendered `templates/.omp/config.yml` |
| 2 | unit (A) | `tools.approval.edit`/`write` = `allow`; every approval value ∈ {allow, deny} | no prompt/ask | same |
| 3 | unit (A) | routine commands pass block-dangerous `runHook` clean (no verdict, code 0) | no `permissionDecision` in stdout | in-proc module call |
| 4 | invariant (B) | 17 destructive commands each hit a surface `deny` | `resolveBashPosture` → `deny` | rendered config |
| 5 | invariant (B) | same 17 commands are denied by block-dangerous `runHook` | `"permissionDecision":"deny"`, code 0 | in-proc module call |
| 6 | regression (C) | `rm -rf dist|node_modules|./build` have NO surface deny; `rm -rf random-dir` still gated (ask chained / deny direct); `rm -rf node_modules` passes in realpath-able root | TASK-001 boundary: hook is authority for generic rm | rendered config + module calls |
| 7 | unit (D) | `mergeOmpConfig` on legacy prompt config → all approvals ∈ {allow,deny}, zero `prompt` patterns, routine set still `allow`, destructive set still `deny`, `docker *`/`make deploy` in `report.coercedPromptPatterns` | merge keeps posture prompt-free | legacy config fixture |
| 8 | unit (E) | stale-spec-guard wired on Edit|Write (claude settings chain + bridge `HOOK_EVENT_MAP` + `FAIL_CLOSED_SCRIPTS`) | present on all three surfaces | parsed settings.json + bridge import |
| 9 | unit (E) | sensitive-data-guard wired on Read\|Grep\|Glob, Bash, UserPromptSubmit, before_agent_start + both FAIL_CLOSED names | present everywhere | same |
| 10 | unit (E) | `CANONICAL_PROTECTED` + compiled `protections` include `stale-spec-guard` and `sensitive-data-guard`; `promptReachable` empty under unattended | RED before fix (sensitive-data-guard missing) | direct import |
| 11 | unit (E) | bridge still converts ask→block, never emits `prompt:` verdict | source assertions | bridge source |
| 12 | invariant (E) | every destructive command is covered by a `CANONICAL_DENY` omp glob | all matched | direct import |

## Test Files

- `tests/manifest/c41OmpPosture.test.js` (new — all cases).

## Verification Commands

```bash
yarn test tests/manifest/c41OmpPosture.test.js
yarn test tests/manifest/c41RmDenyScope.test.js tests/manifest/c38ApprovalInvariants.test.js \
  tests/manifest/c33ApprovalSurface.test.js tests/manifest/c34ApprovalMode.test.js
yarn test tests/core/permissionPolicy.test.js tests/core/ompConfigMerge.test.js
yarn test tests/hooks/blockDangerousModule.test.js tests/hooks/blockDangerous.test.js tests/hooks/ompHookBridge.test.js
yarn test tests/core/unattendedDoctor.test.js tests/manifest/c38NoFreezeMatrix.test.js
```

## Acceptance Criteria

- [x] All §Test Cases PASS fresh (RED first — real failing output in Executor Report).
- [x] Routine set never prompted/denied on rendered + merged omp posture.
- [x] Destructive set denied on surface AND hook; TASK-001 boundary asserted.
- [x] Gate inventory covers stale-spec-guard + sensitive-data-guard on all prompt-producing surfaces.
- [ ] Reviewer verdict APPROVED / APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (rm deny scope — boundary asserted here), TASK-002 (merge coercion — posture asserted here). Both landed on main.

## Interfaces

- Consumes: `mergeOmpConfig(existingText, renderedText)` → `{text, report}`
  with `report.coercedPromptPatterns`; `CANONICAL_DENY`, `CANONICAL_PROTECTED`,
  `compilePermissionPolicy` from `src/core/permissionPolicy.js`;
  `HOOK_EVENT_MAP`, `FAIL_CLOSED_SCRIPTS` from
  `templates/.omp/hooks/pre/ukit-bridge.js`; `runHook(ctx)` from
  `templates/.claude/hooks/block-dangerous.mjs`.
- Produces: `sensitive-data-guard` added to `CANONICAL_PROTECTED` /
  `policy.protections` (doctor + no-freeze matrix consumers).

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: claude-code (Agent tool task dispatch, worktree isolation)
- EXECUTOR_MODEL: claude-sonnet-4-6
- EXECUTOR_SUBAGENT: none — direct execution in worktree
  `.claude/worktrees/agent-a222d8a714643adc1`, branch
  `worktree-agent-a222d8a714643adc1` (merged latest main incl. TASK-001/002
  wave-1 first).
- RED_OUTPUT: `yarn test tests/manifest/c41OmpPosture.test.js` — 4 failed /
  55 passed (pre-implementation). Real failures:
  `AssertionError: CANONICAL_PROTECTED missing sensitive-data-guard:
  expected [ 'release-credentials', …(2) ] to include 'sensitive-data-guard'`
  · `:(){ :|:& };: must hit a deny entry: expected 'allow' to be 'deny'` (test
  helper split the fork bomb's `|` payload into segments — fixed by matching
  deny globs against segments + whole command; hook denies it regardless) ·
  `no CANONICAL_DENY omp glob covers: :(){ :|:& };:` (same artifact).
- GREEN: same file → `Test Files 1 passed (1)` · `Tests 59 passed (59)`.
- Verification Output:
  `yarn test tests/manifest/c41OmpPosture.test.js c41RmDenyScope
  c38ApprovalInvariants c33ApprovalSurface c34ApprovalMode
  tests/core/permissionPolicy.test.js tests/core/ompConfigMerge.test.js
  tests/hooks/blockDangerousModule.test.js tests/hooks/blockDangerous.test.js
  tests/hooks/ompHookBridge.test.js tests/core/unattendedDoctor.test.js
  tests/manifest/c38NoFreezeMatrix.test.js` → `Test Files 12 passed (12)` ·
  `Tests 416 passed (416)` · Duration 8.92s. New file alone: 59/59 —
  12 routine bash commands + edit/write approvals resolve allow (never
  prompt/deny/mode-fallback); 17 destructive commands denied on surface AND
  hook; TASK-001 boundary (generic rm hook-owned, allowlisted cleanup passes,
  `rm -rf random-dir` ask-chained/deny-direct); TASK-002 merge keeps a legacy
  prompt config prompt-free; gate inventory covers stale-spec-guard (Edit|Write
  chain + bridge + FAIL_CLOSED), sensitive-data-guard (all five wiring points +
  both FAIL_CLOSED names + CANONICAL_PROTECTED/protections), bridge ask→block,
  canonical deny coverage.
- Status: PASS
- Note: the only production change is `sensitive-data-guard` in
  `CANONICAL_PROTECTED` — the semantic protected set now covers every
  prompt-ingesting gate hook (Edit|Write + Bash + Read|Grep|Glob +
  UserPromptSubmit + before_agent_start). Hook behavior, surfaces, and deny
  sets are untouched; this is an inventory/doctor-level addition.

## Reviewer Verdict

- REVIEWER_MODEL: `claude-opus-4-6 (unic-smart)` — executor was
  `claude-sonnet-4-6` (different model, OK).
- Verdict: **approved**
- Date: 2026-09-20 (reviewed against merged main, commit `459026c2`)

### Assertion quality (verification item 2)

- Routine assertions are real, not tautological: `resolveBashPosture` resolves
  each command against the **actually rendered** `templates/.omp/config.yml`
  (via `renderTemplateString` + `buildTemplateVariables` + `yaml.parse`),
  asserts `approvalMode === 'yolo'` first, then requires verdict `allow`.
  Mode-fallback and prompt/deny hits fail the test.
- Destructive coverage complete: all required classes present —
  `rm -rf /`, `~`, `.`, `..`, `/*`, `~/docs`; force-push
  (`--force`, `-f`, `--force-with-lease`); `reset --hard`; `clean -fd`;
  `checkout .`/`restore .`; `mkfs.ext4`; `dd if=/dev/`; raw-device write;
  fork bomb (16 commands). Every entry asserted `deny` on the surface AND
  `"permissionDecision":"deny"` via real `runHook` calls against
  `templates/.claude/hooks/block-dangerous.mjs` — verified each command is
  covered by a `CANONICAL_DENY.omp` glob in source.
- Gate inventory enumerates all prompt-producing surfaces: stale-spec-guard on
  Edit|Write (settings chain + `HOOK_EVENT_MAP` + `FAIL_CLOSED_SCRIPTS`),
  sensitive-data-guard on Read|Grep|Glob + Bash + UserPromptSubmit +
  `before_agent_start` + both FAIL_CLOSED names, bridge ask→block source
  assertions, canonical deny coverage, and `promptReachable` empty under
  unattended.
- Suite D asserts merge coercion against real `mergeOmpConfig` output
  (routine→allow, destructive→deny, zero `prompt` patterns,
  `coercedPromptPatterns` names `docker *`/`make deploy`).

### permissionPolicy.js +1 line (verification item 3)

- Confirmed: single string `'sensitive-data-guard'` + comment appended to the
  frozen `CANONICAL_PROTECTED` array. `PERMISSION_PRECEDENCE` and `TIER_RANK`
  untouched — no precedence change. Inventory-level addition only.

### Minor observations (non-blocking)

- `resolveBashPosture` is a test-side approximation of omp matching (segment +
  whole-command). It's documented in-file, consistent with c41RmDenyScope
  semantics, and the authoritative verdict is independently asserted through
  the real hook — acceptable.
- Bridge ask→block is a source-text assertion, not a runtime call — lighter
  than the rest of suite E, but `ompHookBridge.test.js` covers the runtime
  path (in the executor's 416-test green run).

### Verification re-run (fresh, reviewer-executed)

```
yarn vitest run tests/core/permissionDoctor.test.js tests/manifest/c41OmpPosture.test.js \
  tests/manifest/c41RmDenyScope.test.js tests/core/ompConfigMerge.test.js
→ 4 files passed · 96/96 tests passed (59/59 c41OmpPosture)
```
