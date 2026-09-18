# TASK-060 — Lane-A audit: hook scripts + stdin staging + post-fix regression surface

- Status: `in_progress`
- Size: `M`
- Owner: `claude-code`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-003, §6 lane A, §8 contract, §10 edges
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit all 22 hook scripts, the shared stdin-staging helper, and their settings registration for remaining hang/idle/silent-block defects — INCLUDING the post-C21 regression surface (51 `await fsp.*` sites each verified inside an armed deadline; C21-01 announce-shims verified on every degrade path they claim to cover). Produces `docs/AI_HANDOFF/audit/lane-a-hooks.md` with confirmed-or-cleared verdicts per SPEC §7 style rows. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-a-hooks.md` — the ONLY file this task writes.
- Audit surface (read-only): `.claude/hooks/*.sh` (22 scripts, incl. `handoff-resume.sh` — the R2 residual surface, SHARED-READ with lane D), `templates/.claude/hooks/*.sh`, `.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.*`, `.claude/settings.json` + `templates/.claude/settings.json` (registration/timeout table only — lane D owns wiring semantics; SHARED-READ with lane D — audit reads may overlap across lanes, only writes must be disjoint; `hook-input.*` is also shared-read with lane B).

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-A seed resolved | each seed is `confirmed` (root cause + evidence) or `cleared` (proof of why safe) | seed list in SPEC §1 (A-lane items: reset-compact-pressure swallow-all, compress-output `cat ""` re-verify, auto-prune-bash silent, completion-gate loud-loop, timer classification, exit-0 sweep, R2 presence) |
| 2 | edge (completeness) | every `exit 0`/`exit 2` path + every `await fsp.*` + every `setTimeout` classified | each exit path labeled `legal-silent` (§8) or `silent-block`/`silent-skip` (bug); each await labeled `inside-deadline` or `deadline-escape` (bug); each timer labeled deadline-killer / ref'd-sleep / missing-unref | per-script enumeration |
| 3 | edge (proof) | no unproven confirmation; no `.bak`-sourced evidence | every `confirmed` row carries repro output OR file:line + mechanism from a SHIPPED file; greps exclude `**/.ukit/backups/**`, `**/*.bak` | register rows |
| 4 | regression (scope) | C21 posture respected | no re-flag of C21-fixed mechanisms without NEW regression evidence; C21-01 announce-shim presence VERIFIED (not re-fixed) in each gated hook | archive/cycle-21/BUGS-2.6.2.md |

## Test Files

- `docs/AI_HANDOFF/audit/lane-a-hooks.md` — rows follow SPEC §7 entry shape minus fix fields (Status, Severity, Lane: A, Source, Surface, Symptom, Root cause, Evidence).

## Verification Commands

```bash
git status --porcelain          # only the audit file appears
bash -n .claude/hooks/*.sh      # parse-check while auditing (no mutation)
grep -rn "await fsp\.\|await fs\.promises" .claude/hooks/*.sh   # enumerate converted reads (exclude *.bak)
```

## Acceptance Criteria

- [ ] All 22 scripts + hook-input helpers enumerated; each exit path classified per SPEC §8; each `await fsp.*` site classified inside/outside an armed deadline.
- [ ] Every lane-A seed in SPEC §1 has a verdict with evidence (incl. R2 presence check at `handoff-resume.sh` — currently :93/:109 sync fs, and each C21 SUS item touching a hook file).
- [ ] New findings beyond seeds recorded with the same evidence bar.
- [ ] No shipped source modified (`git status` shows only the audit file); no `.bak`/backups-dir evidence in any row.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map, §8 output contract, archive/cycle-21/BUGS-2.6.2.md (SUS list + fixed-mechanism list).
- Produces: `docs/AI_HANDOFF/audit/lane-a-hooks.md` — consumed by TASK-064 merge.

---

## Discussion

(chưa có comment)

---
