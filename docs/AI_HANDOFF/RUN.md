# AI_HANDOFF RUN — cycle-41

Cycle: 41
Phase: P2
Started: 2026-09-20
Branch: main

## Goal
Loosen omp permission prompts to match Claude Code posture — auto-allow routine commands (edit/build/test/git-non-destructive), keep gates only for destructive ops (data wipe / mass deletion).

## Problem (user verbatim)
"có vẻ như các lệnh của omp bị chặn khá nhiều trong khi bên claude code không hề bị chặn. nghiên cứu xem mở ra cho tôi, thường tôi chỉ lo lắng về xoá sạch data hay xoá nhiều thứ thôi. chứ cũng chưa quan tâm mấy tới mấy cái lệnh edit hay npm build này nọ đâu"

## Constraint (security-relevant — mandatory)
Keep approval gates ONLY for destructive operations: mass deletion, data wipe, `rm -rf` scope, force-push/history rewrite, credential/secrets exfiltration. Routine commands — file edits, npm/yarn build/test/install, git commit/checkout — must pass without `ask` prompts on omp, matching Claude Code's posture.

## Scope (initial suspects)
- `templates/.omp/config.yml` — approvalMode, allow/ask/deny lists, `{{omp.evalApproval}}` gate
- `templates/.claude/settings.json` — canonical deny list parity
- `src/core/permissionPolicy.js` — compiled precedence (deny > guard > host-deny > allow > fallback)
- `src/core/permissionDoctor.js` — doctor checks may need updating to reflect new posture
- `manifests/platform.full.yaml` — only if new/renamed template files appear

## Evidence
- Screenshots #19–#21 (user-provided): omp approval dialogs firing on routine commands that Claude Code auto-allows.
- C38 design rule: "deny is only mode-safe posture on static surfaces" — allow-list expansion must not weaken deny coverage for destructive patterns.

## Milestones
- [x] P1 lite context read (INDEX / ACTIVE / RULES / _TEMPLATE)
- [x] P2 handoff-planner → SPEC + PLAN + tasks
- [x] P2.5 plan review (≤2 rounds) — APPROVED round 1 (reviewer: plan-review, 2026-09-20)
- [ ] Implement waves (worktrees, batches of 2)
- [ ] Reviews (opus reviewers ≠ sonnet executors)
- [ ] R4.5 fix loop (≤2)
- [ ] R5 push + publish (npm, same cycle — Release Policy)
- [ ] Phase F archive → docs/AI_HANDOFF/archive/cycle-41/

## Next
Implement wave 1 (TASK-001 + TASK-002) — P2.5 review APPROVED round 1; only fix applied: TASK-004 gate inventory extended with stale-spec-guard + sensitive-data-guard.

## Watchdog
Cron `d539b392` — every 5 min resume prompt while Phase ≠ done/blocked. Delete on terminal phase.

## Log
- 2026-09-20: cycle opened from C40 `Phase: done`. User report: omp over-blocks routine commands vs Claude Code.
- 2026-09-20: P2 complete — PLAN.md + SPEC.md + TASK-001..004 written; INDEX/ACTIVE updated. Root cause: `rm -rf *` static catch-all outranks hook allowlist; merge prompt→deny coercion can brick preserved patterns; doctor blind spot on unpinned approvalMode. `eval` stays `deny` (payload invisible to text gates).
- 2026-09-20: P2.5 plan review APPROVED round 1 — verified against source: block-dangerous.mjs gates all non-allowlisted rm (ask→block omp / deny claude, fail-closed); doctor prompt/ask-only blind spot confirmed; no un-inventoried prompt source outside bridge pre-map. Fix applied in-place: TASK-004 audit inventory gained stale-spec-guard + sensitive-data-guard.
