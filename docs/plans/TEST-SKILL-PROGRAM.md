# Test-skill improvement program (continuous, P1-P4)

Source research and gap list (G1-G14): `docs/design/TEST-SKILL-RESEARCH.md` (§3 gaps, §4 program). Related: `docs/plans/TEST-SUITE-REVIEW-PLAN.md` (converting UKit's own suite). Single source of budget numbers: `template_project/.claude/skills/testing-quality/SKILL.md` § Sizes and budgets.

## Principles

- **Never delete or weaken tests for a metric.** No skip, xfail, exclusion or looser assertion to hit a number.
- **Gates are advisory on legacy files and enforced on new or changed files.**
- Every metric is measured the same way: quiet machine, median of 3, same commit.
- One behaviour for Claude Code, Codex and omp: same SKILL.md and `.mjs` tools, nothing engine-specific.

## Status

| Phase | Rank | Item | Gaps | Status | Acceptance metric |
|---|---|---|---|---|---|
| P1 | 1 | Single source of numbers (one budget table; docs link to it) | G13 G14 | **done** (this commit) | grep finds no conflicting budget numbers; SKILL.md <= ~15 KB; `yarn skill:audit:template` PASS |
| P1 | 2 | Resource-based sizes + `@test-size` + `size-violation` audit | G5 | **done** (this commit) | audit reports size violations on new files; 0 new small files with spawn/sleep findings |
| P1 | 3 | Double ladder, DB lane, Vue fix, Playwright, property tests | G6 G7 G8 G11 | **done** (this commit) | review checklist has one line per new rule; eval set (P4) Vue/pytest cases improve |
| P1 | 4 | Measurement upgrade: top-10 slowest tests, setup-vs-body, flaky candidates, time per size | G10 | open | report has the 4 sections on vitest, jest, pytest; overhead <= 2% |
| P2 | 5 | Improve-suite playbook hardened (root-cause classes, per-stack recipes, automated equivalence check) | - | open | UKit wave 1: >=50% time cut, cases >= baseline, 0 new skips |
| P2 | 6 | Order/isolation sweep (`--shuffle`, sampled run-alone) | G9 | open | shuffled verdict == ordered verdict; order-dependent tests tracked to 0 |
| P3 | 7 | New-test stability gate (K runs, shuffled) | G1 | open | 0 flaky new tests merged per release; gate time <= 5x file median |
| P3 | 8 | FLAKY verdict + quarantine with owner/expiry/cap | G2 G4 | open | quarantine <= cap; FLAKY reported separately, never PASS |
| P3 | 9 | Sampled mutation gate on diffs | G3 | open | <= 2 min per diff; >= 70% actionable; kill rate on new tests >= 70% |
| P4 | 10 | Eval set "bad test to good test" (40-60 pairs) | G12 | open | baseline recorded; no category regresses per skill release |
| P4 | 11 | Opt-in local project metrics | G12 | open | >= 3 projects reporting; trend per release |

Update this table when an item lands; an item is done only with its metric measured.

## Next

Rank 4 (measurement upgrade) is the next P1 item; P2-P4 follow in rank order. Note for the wp16 branch: its `docs/design/FAST-TESTS-GUIDE.md` still restates "split giant files (>40 unit, >20 integration)" and the time budgets; when merged, those lines must link to the SKILL.md table instead.
