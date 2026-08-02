# TASK-005 — Harden `tierOf()` in handoff-model-guard.sh against vision/unknown models

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.3

## Goal

Introducing a fourth model name (`unic-vision`) creates a new way for a string to reach `tierOf()`
in the handoff model guard. Make that path explicit and safe: a vision model must **never** satisfy a
handoff role (planner/executor/reviewer), and unknown strings must keep hard-blocking exactly as
they do today.

## Target Files

- `templates/.claude/hooks/handoff-model-guard.sh` — extend `tierOf()` and the role checks.
- `.claude/hooks/handoff-model-guard.sh` — byte-identical mirror (verified in sync today).
- `tests/handoff/cycle4/model-guard-tier.test.mjs` — **NEW**.

No overlap with any other task's files.

### Current behaviour (lines 33-39, verbatim)

```bash
function tierOf(model) {
  if (!model) return null;
  if (/opus|unic-smart/i.test(model)) return 'smart';
  if (/sonnet|unic-code/i.test(model)) return 'code';
  if (/haiku|unic-lite/i.test(model)) return 'lite';
  return 'unknown';
}
```

The guard hard-blocks (`exit 2`) when `PLANNER_MODEL`/`REVIEWER_MODEL` is not `smart`, when
`EXECUTOR_MODEL` is `lite`, when any is missing/unknown, and when reviewer === executor. Header
comment line 11 documents the posture: *"Always hard-blocks (exit 2). No advisory/soft mode."*

### Required change (minimal and surgical)

Add a `vision` branch **before** the fallback so `unic-vision` is recognised rather than silently
landing in `unknown`:

```bash
if (/unic-vision/i.test(model)) return 'vision';
```

Then ensure the role checks treat `vision` as **not acceptable** for planner/executor/reviewer, with
a clear message — e.g. *"`unic-vision` is a capability lane, not a handoff role; use unic-smart for
planning/review and unic-code for implementation."*

**Ordering matters.** The `vision` test must come before the others so a hypothetical
`unic-vision-smart`-style string cannot be misclassified as `smart` by the `/unic-smart/` pattern.
Order the branches most-specific-first and cover this with test #6.

### Must NOT change

- `unknown` still returns `'unknown'` and still hard-blocks.
- The three existing mappings (opus|unic-smart→smart, sonnet|unic-code→code, haiku|unic-lite→lite)
  stay exactly as they are.
- No advisory/soft mode. Every current `block()` call site keeps `exit 2`.
- The `git push` branch (lines 122-158) keeps its current semantics.

## Test Cases (REQUIRED — TDD)

Exercise the guard by spawning the `.sh` with a JSON payload on stdin
(`spawnSync('bash',[hookPath],{input, cwd})`), writing PLAN/task fixtures into a `fs.mkdtempSync`
project root via `CLAUDE_PROJECT_DIR` so the real `docs/AI_HANDOFF/` is never touched.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | unit (happy) | `tierOf maps the three cost aliases` | unic-smart/opus→smart, unic-code/sonnet→code, unic-lite/haiku→lite | direct string checks |
| 2 | unit (happy) | `tierOf recognises unic-vision` | returns `vision`, **not** `unknown` | direct string check |
| 3 | integration (happy) | `valid smart PLANNER_MODEL still allowed` | Write to `PLAN.md` with `PLANNER_MODEL: claude-opus-4-6` → exit 0 | tmp project root |
| 4 | integration (happy) | `valid code EXECUTOR_MODEL still allowed` | task file with `EXECUTOR_MODEL: claude-sonnet-4-6` → exit 0 | tmp project root |
| 5 | edge (critical) | `unic-vision as PLANNER_MODEL is REJECTED` | **exit 2**; stderr explains vision is a lane, not a handoff role | `PLANNER_MODEL: unic-vision` |
| 6 | edge (critical) | `unic-vision as EXECUTOR_MODEL is REJECTED` | **exit 2** | `EXECUTOR_MODEL: unic-vision` |
| 7 | edge | `branch ordering — vision matched before smart` | a string containing both `unic-vision` and `smart`-ish text classifies as `vision`, never `smart` | direct string check |
| 8 | edge | `unknown model still blocks` | `PLANNER_MODEL: gpt-4` → **exit 2**, message says missing/unknown or not-smart | tmp project root |
| 9 | edge | `missing model still blocks` | `PLAN.md` with `## Planner Report` but no `PLANNER_MODEL` → **exit 2** | tmp project root |
| 10 | edge | `lite EXECUTOR_MODEL still blocks` | `EXECUTOR_MODEL: claude-haiku-4-5` → **exit 2** | tmp project root |
| 11 | edge | `reviewer === executor still blocks` | identical model strings → **exit 2** | tmp project root |
| 12 | edge | `unrelated file path is ignored` | Write to `src/app.js` → exit 0 regardless of models | tmp project root |
| 13 | regression | `no advisory/soft mode introduced` | every rejection above exits **2**, never 0 with a warning | all cases |
| 14 | regression | `mirror parity + exec bit` | the two copies byte-identical and both mode `0755` | both files |

## Test Files

- `tests/handoff/cycle4/model-guard-tier.test.mjs` — all 14 cases.

Plain Node script, `node:assert/strict`, prints `model-guard-tier OK`. **Not** a vitest spec.

## Verification Commands

```bash
node tests/handoff/cycle4/model-guard-tier.test.mjs
diff .claude/hooks/handoff-model-guard.sh templates/.claude/hooks/handoff-model-guard.sh
test -x .claude/hooks/handoff-model-guard.sh && test -x templates/.claude/hooks/handoff-model-guard.sh && echo "exec bit OK"
grep -n "unic-vision" templates/.claude/hooks/handoff-model-guard.sh
yarn test
```

## Acceptance Criteria

- [ ] All 14 test cases PASS; prints `model-guard-tier OK`.
- [ ] `tierOf()` returns `vision` for `unic-vision` instead of `unknown`.
- [ ] The `vision` branch is evaluated **before** the smart/code/lite branches (test #7).
- [ ] A vision model in `PLANNER_MODEL`, `EXECUTOR_MODEL`, or `REVIEWER_MODEL` is **rejected with exit 2** and a message explaining it is a capability lane, not a handoff role.
- [ ] Unknown, missing, lite-executor, non-smart-planner/reviewer, and reviewer===executor all still hard-block with exit 2.
- [ ] No advisory/soft mode introduced anywhere; the header comment's posture is preserved.
- [ ] The `git push` branch semantics are unchanged.
- [ ] Both copies byte-identical and mode `0755`.
- [ ] `yarn test` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none) — Wave 1. Only needs the *string* `unic-vision`, not the config entry.

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor This is a small, surgical change to a hook that can **block all handoff writes** if you
get it wrong. Keep the diff to the `tierOf()` branch plus the role-check messages. Do not refactor
the file, do not reformat, do not touch the `git push` branch.

→ @executor Note the guard is what enforces this very cycle's own handoff — if you break it, the
reviewer cannot record a verdict. Run test #3 and #4 (the happy paths) before and after so you can
prove you did not tighten the gate accidentally.

→ @executor Branch ordering (test #7) is the subtle one. `/unic-smart/i` would match a string like
`unic-vision-smart-preview`. Most-specific-first ordering avoids classifying a vision model as a
valid planner.

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer
Verification Output:

$ node tests/handoff/cycle4/model-guard-tier.test.mjs
Test 1 PASS: tierOf maps the three cost aliases
Test 2 PASS: tierOf recognises unic-vision
Test 3 PASS: valid smart PLANNER_MODEL still allowed
Test 4 PASS: valid code EXECUTOR_MODEL still allowed
Test 5 PASS: unic-vision as PLANNER_MODEL is REJECTED
Test 6 PASS: unic-vision as EXECUTOR_MODEL is REJECTED
Test 7 PASS: branch ordering — vision matched before smart
Test 8 PASS: unknown model still blocks
Test 9 PASS: missing model still blocks
Test 10 PASS: lite EXECUTOR_MODEL still blocks
Test 11 PASS: reviewer === executor still blocks
Test 12 PASS: unrelated file path is ignored
Test 13 PASS: no advisory/soft mode introduced
Test 14 PASS: mirror parity + exec bit
model-guard-tier OK

$ diff .claude/hooks/handoff-model-guard.sh templates/.claude/hooks/handoff-model-guard.sh
(no output — diff exit 0, files byte-identical)

$ test -x .claude/hooks/handoff-model-guard.sh && test -x templates/.claude/hooks/handoff-model-guard.sh && echo "exec bit OK"
exec bit OK

$ grep -n "unic-vision" templates/.claude/hooks/handoff-model-guard.sh
35:  if (/unic-vision/i.test(model)) return 'vision';

$ yarn test
 Test Files  49 passed (49)
      Tests  736 passed (736)
   Start at  18:06:02
   Duration  26.53s
Done in 27.01s.

Status: PASS
Note: Inherited state was already complete and correct — both `templates/.claude/hooks/handoff-model-guard.sh` and `.claude/hooks/handoff-model-guard.sh` already contained the `vision` branch in `tierOf()` (ordered before smart/code/lite, matching test #7's "most-specific-first" requirement) plus the three `tierOf(...) === 'vision'` role-check blocks (PLANNER_MODEL, EXECUTOR_MODEL, REVIEWER_MODEL) with the `VISION_LANE_MESSAGE` constant. No further edits were required; I re-ran the full test file and all verification commands fresh to confirm rather than trusting the partial-state description. `git diff` confirms only `templates/.claude/hooks/handoff-model-guard.sh` shows as tracked-modified (`M`); `.claude/hooks/handoff-model-guard.sh` is untracked/gitignored (`.gitignore:51`) so it never appears in `git status`, but content is verified byte-identical to the templates copy (test #14 + manual `diff`). Confirmed via repo-wide grep that `vision` never appears in any tier-order/config JSON — it stays a capability-lane string recognized only inside `tierOf()`, never a valid `modelTier`. `git push` branch (lines ~135-171) untouched, matching "Must NOT change". No `git add`/`commit`/`push` run.

## Reviewer Verdict

VERDICT: approved
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS (14/14 cycle3+cycle4 suites; yarn test 49 files / 736 tests)
FINDINGS:
  critical: none
  important: none
  minor: handoff-model-guard.sh:35 vision branch is ordered ahead of smart/code/lite and all three role checks (PLANNER/EXECUTOR/REVIEWER) block it. `vision` never enters escalation.tierOrder nor modelTier. Executor report claiming inherited-complete state is accurate — verified by diff and by re-running the suite.
NEXT_STATUS_FOR_INDEX: approved
