# TASK-049 — Lane-A audit: hook scripts + stdin staging + registration

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-003, §6 lane A, §8 contract
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit all 22 hook scripts, the shared stdin-staging helper, and their settings registration for remaining hang/idle/silent-block defects, producing a lane audit file with confirmed-or-cleared verdicts per SPEC §7 style rows. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-a-hooks.md` — the ONLY file this task writes.
- Audit surface (read-only): `.claude/hooks/*.sh` (22 scripts), `templates/.claude/hooks/*.sh`, `.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.*`, `.claude/settings.json` + `templates/.claude/settings.json` (registration/timeout table only — lane D owns wiring semantics; SHARED-READ with lane D — audit reads may overlap across lanes, only writes must be disjoint; `hook-input.*` is also shared-read with lane B).

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-A seed resolved | each seed is `confirmed` (root cause + evidence) or `cleared` (proof of why safe) | seed list in SPEC §1 |
| 2 | edge (completeness) | every `exit 0` path classified | each exit path labeled `legal-silent` (irrelevant event/no-op per SPEC §8) or `silent-block`/`silent-skip` (bug) | exit-path enumeration per script |
| 3 | edge (proof) | no unproven confirmation | every `confirmed` row carries repro output OR file:line + mechanism | register rows |
| 4 | regression (scope) | C19 posture respected | no re-flag of C19-fixed mechanisms without NEW regression evidence | C19 task files |

## Test Files

- `docs/AI_HANDOFF/audit/lane-a-hooks.md` — rows follow SPEC §7 entry shape minus fix fields (Status, Severity, Lane: A, Surface, Symptom, Root cause, Evidence).

## Verification Commands

```bash
git status --porcelain          # only the audit file appears
bash -n .claude/hooks/*.sh      # parse-check while auditing (no mutation)
```

## Acceptance Criteria

- [ ] All 22 scripts + hook-input helpers enumerated; each exit path classified per SPEC §8.
- [ ] Every lane-A seed in SPEC §1 has a verdict with evidence.
- [ ] New findings beyond seeds recorded with the same evidence bar.
- [ ] No shipped source modified (`git status` shows only the audit file).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, §8 output contract.
- Produces: `docs/AI_HANDOFF/audit/lane-a-hooks.md` — consumed by TASK-053 merge.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: Claude Code (Agent/feature-implementer subagent)
- EXECUTOR_MODEL: claude-opus-4-1
- EXECUTOR_SUBAGENT: feature-implementer (worktree handoff/task-049)
- RED_OUTPUT (key evidence excerpts):

```
$ grep -rn 'UKIT_INPUT_TRUNCATED' .claude/hooks/*.sh .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs | grep -v hook-input
(no output — flag set by hook-input.sh, consumed NOWHERE)

$ diff <(grep -o 'hooks/[a-z-]*\.sh' .claude/settings.json | sort -u) <(ls .claude/hooks/*.sh | sed 's|.*/|hooks/|')
20a21
> hooks/verification-guard.sh      # cleared: intentionally unwired per installPipeline.test.js:867

sensitive-data-guard.sh:44-46:  ukit_stage_hook_input 2097152 refuse; STAGE_RC=$?;
    if [ "$STAGE_RC" -ne 0 ]; then exit "$STAGE_RC"; fi   # exit 2, NO reason emitted (BUG-A2)
sensitive-data-guard.sh:85:     setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();  # fail-OPEN deadline on fail-closed gate (BUG-A3)
task-watchdog.sh:93-96 vs :101: header asserts "all I/O is async ... a sync read on a stalled
    mount would block the loop and the timer below would never fire" — then fs.readFileSync at :101 (BUG-A4)
settings.json: completion-gate timeout=4 vs staging 2000ms + node 3000ms ≈ 5s internal (BUG-A5);
    compress-output timeout=8 vs 2000+8000 ≈ 10s internal
stale-spec-guard.sh:68: worktree pre-check deadline exits 0 = "match" → skips real check (BUG-A6)
```

- Verification Output (full):

```
$ git status --porcelain          # worktree, after audit write
?? docs/AI_HANDOFF/audit/          # only the audit file (lane-a-hooks.md) — no shipped source touched

$ bash -n .claude/hooks/*.sh      # 22 scripts
(no output — all parse clean)

$ diff -q per-script parity: all 22 .sh pairs identical; hook-input.sh/.mjs identical;
  session-start.md differs only in {{ }} template vars (by design)
```

- Status: PASS
- Note: 6 confirmed defects (BUG-A1 truncated-stdin fail-OPEN/silent degrade across all gates;
  BUG-A2 sensitive-guard staging refusal exits 2 with zero reason — the literal "silent block";
  BUG-A3 fail-closed secret gate fails OPEN on deadline/crash; BUG-A4 sync fs defeats unref'd
  self-deadline → hang + orphan on stalled mount, incl. post-C19 regression at task-watchdog.sh:101;
  BUG-A5 internal budget > registered host timeout on 4 hooks → mid-evaluation kill/orphan;
  BUG-A6 stale-spec pre-check deadline conflates stall with match). 3 suspects recorded.
  Seeds: staged-stdin race CONFIRMED (truncation unannounced + fail-open), exit-0 sweep CONFIRMED,
  `.claude/ukit/.ukit/` CLEARED. No C19 re-flag without new evidence. Lane-D wiring note: BUG-A5's
  settings-timeout fix belongs to lane D.
