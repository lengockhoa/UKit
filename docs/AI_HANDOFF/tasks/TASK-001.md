# TASK-001 — Create handoff-fullstack all-in-one command

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3

## Goal

Create `.claude/commands/ukit/handoff-fullstack.md` — a single slash-command document that
instructs the AI to run the whole handoff cycle end-to-end (plan → implement → review →
commit/push → cleanup) with a per-phase model split, auto-commit of the plan, auto-push on
approval, and a guaranteed clean git state at the end.

## Target Files

- `.claude/commands/ukit/handoff-fullstack.md` — NEW file. Full command content with preamble,
  Phase 1+2 (Plan), Phase 3 (Implement), Phase 4 (Review), and Cleanup Verification.

The file must contain, at minimum:

- **Preamble:** title + model split explanation (haiku/unic-lite = light work; sonnet/unic-code
  = implementation; opus/unic-smart = plan + review). Accept `$ARGUMENTS` as the problem
  description, with a note that if `$ARGUMENTS` is empty the command must ask the user for a
  problem description before proceeding.
- **Phase 1+2 — Plan (strong model):** P1 lite reads INDEX/ACTIVE/RULES/_TEMPLATE; P2 strong
  writes PLAN.md + TASK files + updates INDEX + ACTIVE; P3 lite runs
  `git add docs/AI_HANDOFF/ && git commit -m "handoff: plan — <goal>"`.
- **Phase 3 — Implement (code model):** I1 lite reads INDEX ready tasks + checks git clean;
  I2 infer waves from Dependencies; I3 per wave create worktrees + parallel TDD (code-model
  agents) + append Executor Report; I4 lite consolidates (copy changes, delete worktrees/
  branches) + updates INDEX.
- **Phase 4 — Review (strong model):** R1 lite reads INDEX pending_review + `git diff --stat`;
  R2 model isolation check (refuse if reviewer == executor); R3 re-run Verification Commands;
  R4 review unified diff + append Reviewer Verdict; R5 if all approved →
  `git add . && git commit -m "handoff: implement <goal>" && git push origin $BASE` + INDEX done;
  if any blocked → report + stop (no push).
- **Cleanup Verification (always):** `git worktree list` shows only main; `git branch | grep
  handoff` empty; `git status` clean when fully approved (or expected partial state); force-remove
  lingering worktrees/branches.
- **Final report format.**

## Test Cases (REQUIRED — TDD)

Document is an instruction file, not executable code → tests are structural/static assertions.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | structural (happy) | `file_created` | `test -f` succeeds (file exists) | file written |
| 2 | structural (happy) | `has_four_phases` | `grep -c "Phase"` ≥ 3; contains `Phase 1+2`, `Phase 3`, `Phase 4` | file written |
| 3 | structural (happy) | `has_cleanup_block` | contains `Cleanup Verification` | file written |
| 4 | structural | `model_split_present` | matches haiku/unic-lite, sonnet/unic-code, opus/unic-smart | file written |
| 5 | structural | `git_automation_present` | contains plan auto-commit `git add docs/AI_HANDOFF/` and approved-path `git push origin` | file written |
| 6 | edge | `empty_arguments_handled` | top note instructs handling empty `$ARGUMENTS` (ask for problem desc) | `$ARGUMENTS` empty |

## Test Files

- No separate test files (no test harness for markdown command docs). Verification is the
  shell grep/test assertions below, run by executor and reviewer.

## Verification Commands

```bash
test -f .claude/commands/ukit/handoff-fullstack.md && echo "EXISTS"
grep -c "Phase" .claude/commands/ukit/handoff-fullstack.md
grep -q "Phase 1+2" .claude/commands/ukit/handoff-fullstack.md && echo "P12-OK"
grep -q "Phase 3" .claude/commands/ukit/handoff-fullstack.md && echo "P3-OK"
grep -q "Phase 4" .claude/commands/ukit/handoff-fullstack.md && echo "P4-OK"
grep -q "Cleanup Verification" .claude/commands/ukit/handoff-fullstack.md && echo "CLEANUP-OK"
grep -Eiq "haiku|unic-lite" .claude/commands/ukit/handoff-fullstack.md && echo "LIGHT-OK"
grep -Eiq "sonnet|unic-code" .claude/commands/ukit/handoff-fullstack.md && echo "CODE-OK"
grep -Eiq "opus|unic-smart" .claude/commands/ukit/handoff-fullstack.md && echo "SMART-OK"
grep -q "git add docs/AI_HANDOFF/" .claude/commands/ukit/handoff-fullstack.md && echo "PLAN-COMMIT-OK"
grep -q "git push origin" .claude/commands/ukit/handoff-fullstack.md && echo "PUSH-OK"
grep -Eiq "\\\$ARGUMENTS" .claude/commands/ukit/handoff-fullstack.md && echo "ARGS-OK"
```

## Acceptance Criteria

- [ ] `.claude/commands/ukit/handoff-fullstack.md` exists.
- [ ] All verification echoes print (EXISTS, P12-OK, P3-OK, P4-OK, CLEANUP-OK, LIGHT-OK,
      CODE-OK, SMART-OK, PLAN-COMMIT-OK, PUSH-OK, ARGS-OK); `grep -c "Phase"` ≥ 3.
- [ ] Model split, plan auto-commit, approved commit+push, model isolation, and always-on
      cleanup are all present in the document.
- [ ] Empty `$ARGUMENTS` handling note present at top.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

(chưa có comment)

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-4-6
EXECUTOR_SUBAGENT: feature-implementer
Verification Output:
  EXISTS
  6
  P12-OK, P3-OK, P4-OK, CLEANUP-OK, LIGHT-OK, CODE-OK, SMART-OK, PLAN-COMMIT-OK, PUSH-OK, ARGS-OK
Status: PASS
Note: none

---

## Reviewer Verdict
VERDICT: approved
REVIEWER_MODEL: claude-opus-4-8 (reviewer lane, config handoff.reviewer.model=unic-smart)
EXECUTOR_MODEL: claude-sonnet-4-6
VERIFICATION_RERUN: PASS (EXISTS, Phase=6, P12/P3/P4/CLEANUP/LIGHT/CODE/SMART/PLAN-COMMIT/PUSH/ARGS all OK)
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: approved
