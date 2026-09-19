# TASK-071 — Lane-A audit: hook scripts + stdin staging + post-C22 regression surface

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-003, §6 lane A, §8 contract, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit all 22 hook scripts, the shared stdin-staging helper, and their settings registration for remaining hang/idle/silent-block defects — INCLUDING the post-C22 regression surface (every C22-added `await fsp.*` verified inside an armed deadline; every C22-added §8 emission verified reachable; every new deadline verified firing) and the async-export/sync-caller class at `.sh` node-block call sites. Produces `docs/AI_HANDOFF/audit/lane-a-hooks.md` with confirmed-or-cleared verdicts per SPEC §7 style rows. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-a-hooks.md` — the ONLY file this task writes.
- Throwaway repro/scratch scripts go under `/tmp` ONLY — never a repo path (no `tests/fixtures/`); `git status` must show only the audit file.
- Audit surface (read-only): `.claude/hooks/*.sh` (22 scripts), `templates/.claude/hooks/*.sh`, `.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.*`, `.claude/settings.json` + `templates/.claude/settings.json` (registration/timeout table only — lane D owns wiring semantics; SHARED-READ with lanes D and E).

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-A seed resolved | each seed is `confirmed` (root cause + evidence) or `cleared` (proof of why safe) — incl. LA-05 coordinator spawn re-trial, LA-08 `exit $?` passthrough, compress-output sweep swallow `:502` consumer-side posture, task-watchdog posture | seed list in SPEC §1 |
| 2 | edge (completeness) | every `exit 0`/`exit 2` path + every `await` + every `setTimeout` classified | each exit path labeled `legal-silent` (§8) or `silent-block`/`silent-skip` (bug); each C22-added `await fsp.*` labeled `inside-deadline` or `deadline-escape` (bug); each C22-added §8 emission labeled `reachable` or `dead-code` (bug); each timer labeled deadline-killer / ref'd-sleep / missing-unref | per-script enumeration |
| 3 | edge (async-caller) | every `.sh` node-block call of a converted async export verified awaited | each call site of the 18 `compact-threshold.mjs` async exports (and any other converted module) in `.claude/hooks/*.sh` labeled `awaited` / `un-awaited` (bug) / `awaited-but-swallowed` (bug) | caller census per SPEC §1 |
| 4 | edge (proof) | no unproven confirmation; no `.bak`-sourced evidence | every `confirmed` row carries repro output OR file:line + mechanism from a SHIPPED file; greps exclude `**/.ukit/backups/**`, `**/*.bak` | register rows |
| 5 | regression (scope) | C21/C22 posture respected | no re-flag of fixed mechanisms without NEW regression evidence (lane E owns the systematic re-check; lane A only flags regressions it trips over) | archive/cycle-22/BUGS-2.6.4.md |

## Test Files

- `docs/AI_HANDOFF/audit/lane-a-hooks.md` — rows follow SPEC §7 entry shape minus fix fields (Status, Severity, Lane: A, Source, Surface, Symptom, Root cause, Evidence).

## Verification Commands

```bash
git status --porcelain          # only the audit file appears
bash -n .claude/hooks/*.sh      # parse-check while auditing (no mutation)
grep -rn "await fsp\.\|await fs\.promises" .claude/hooks/*.sh   # enumerate converted reads (exclude *.bak)
grep -n "compact-threshold\|buildCompact\|readCompact\|writeCompact\|syncCompact" .claude/hooks/*.sh  # async-caller census
```

## Acceptance Criteria

- [ ] All 22 scripts + hook-input helpers enumerated; each exit path classified per SPEC §8; each `await fsp.*`/`await import` call of converted exports classified awaited/un-awaited/inside-deadline.
- [ ] Every lane-A seed in SPEC §1 has a verdict with evidence (incl. LA-05/LA-08 re-trials touching hook files).
- [ ] New findings beyond seeds recorded with the same evidence bar.
- [ ] No shipped source modified (`git status` shows only the audit file); no `.bak`/backups-dir evidence in any row.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, §8 output contract, archive/cycle-22/BUGS-2.6.4.md (suspect list + fixed-mechanism list).
- Produces: `docs/AI_HANDOFF/audit/lane-a-hooks.md` — consumed by TASK-076 merge.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: claude-code · EXECUTOR_MODEL: swe-2-medium · EXECUTOR_SUBAGENT: feature-implementer
- Status: PASS
- Note: 7 confirmed rows (A01 stderr-only crash + `exit $?` passthrough in compress-output/reinject-context/post-edit-verify; A02 C22-15 deadline emission drop — buffered stdout write + same-tick exit(0); A03 safe-patch exit-2 stderr-only in stale-spec-check/post-edit-verify; A04 silent deadline exit in 4 .mjs + handoff-resume; A05 hardcap-gate fail-open catch stderr-only; A06 LA-05 re-trial — shell spawn unbounded, coordinator deadline defeasible by realpathSync park; A07 silent catch in skill-router/vision-router/task-watchdog) + 1 suspect (A08). All seeds resolved; cleared: async-export census, LA-06, LA-07, crash-streak file, deadline-inside-await ordering, emission reachability (except A02), hook-input staging, registration table.
