# TASK-070 — Docs sync + atomic 2.6.4 release (publish pre-approved)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 5
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-010, §12 acceptance, §13 migration
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship 2.6.4 atomically: docs sync (WORKLOG always; CHANGELOG enumerating every fixed BUG-ID; STATUS/MEMORY as needed), version bump `package.json` + `.ukit/storage/config.json` to `2.6.4`, `release:verify` pre-publish, real `npm publish` (PRE-APPROVED — never ask), `--post-publish` parity, `npm view` == 2.6.4.

## Target Files

- `CHANGELOG.md` — 2.6.4 entry listing every `verified` BUG-C22-ID + the two residual lineages (R1, R2).
- `docs/WORKLOG.md` — cycle-22 entry.
- `docs/STATUS.md`, `docs/MEMORY.md` — refresh only if state changed.
- `package.json` — `version: 2.6.4`.
- `.ukit/storage/config.json` — version field parity if present.
- Any manifest/version-stamp file the release pipeline requires (verify via `release:verify` output).

## Progress

## Test Cases (REQUIRED)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | bump + publish + registry parity | `npm view @ngockhoale/ukit version` == `2.6.4` after publish; `release:verify` clean pre + post | green TASK-069 gate |
| 2 | edge (atomicity) | no bump without publish | if publish fails, version bump is not left orphaned on main without an immediate retry/report in the same turn (release policy: npm is the channel) | publish pipeline |
| 3 | edge (completeness) | CHANGELOG enumerates every fixed BUG-ID | `grep -c 'BUG-C22' CHANGELOG.md` ≥ verified-row count; R1/R2 named with lineage | register vs CHANGELOG |
| 4 | regression | packed artifact carries fixes | `release:verify` artifact checks + spot-check that a fixed file (e.g. `compact-threshold.mjs`, `handoff-resume.sh`) ships in the tarball | `npm pack --dry-run` / release:verify output |

## Test Files

- N/A — release task; verification is command output, not unit tests (per RULES: N/A with reason stated).

## Verification Commands

```bash
yarn release:verify                  # pre-publish
npm publish --dry-run                # pre-verification
npm publish                          # real publish — PRE-APPROVED per repo policy
yarn release:verify --post-publish
npm view @ngockhoale/ukit version    # MUST print 2.6.4
```

## Acceptance Criteria

- [ ] `package.json` + `.ukit/storage/config.json` = `2.6.4`; CHANGELOG lists every fixed BUG-C22-ID.
- [ ] `release:verify` clean before publish; `npm publish` executed in the SAME cycle (never deferred, never asked).
- [ ] `npm view @ngockhoale/ukit version` == `2.6.4` — npm and git hold the same latest version.
- [ ] `docs/WORKLOG.md` updated; `docs/STATUS.md`/`MEMORY.md` refreshed if state changed.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-069

## Interfaces

- Consumes: `BUGS-2.6.4.md` `verified` rows (CHANGELOG enumeration source); repo Release Policy (CLAUDE.md — publish always, never ask).
- Produces: shipped 2.6.4 on npm; cycle-22 releasable state for archive.

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_TOOL: claude-code · EXECUTOR_MODEL: claude-sonnet (code tier) · EXECUTOR_SUBAGENT: none (orchestrator direct)

- CHANGELOG.md: 2.6.4 entry — headline fixes grouped by family + full 25-ID enumeration (`grep -c 'BUG-C22' CHANGELOG.md` = 44 ≥ 25), R1/R2 named with lineage (BUG-C22-01/02).
- docs/WORKLOG.md: cycle-22 entry added. docs/STATUS.md: active-work updated to C22. docs/MEMORY.md: durable decision recorded (no sync fs inside armed unref'd hook deadlines + companion invariants).
- Version bump: `package.json` + `.ukit/storage/config.json` → 2.6.4 (template uses `{{ukit.version}}` placeholder — no template bump needed).
- `yarn release:verify` (pre-publish): PASS — "All release checks passed."
- `npm publish --dry-run`: @ngockhoale/ukit@2.6.4, 453 files, tarball spot-check confirmed `compact-threshold.mjs`, `handoff-resume.sh`, `hook-chain-budget.mjs` present.
- `npm publish`: `+ @ngockhoale/ukit@2.6.4` — registry propagation took ~4 min (initial parity check failed at 2.6.3, resolved on retry).
- `npm view @ngockhoale/ukit version` → `2.6.4`; `time."2.6.4"` = 2026-09-18T21:55:21Z.
- `yarn release:verify --post-publish`: PASS — registry 2.6.4 == package.json 2.6.4.
- Commits: 1adca9f (docs sync), 9997f5b (review verdicts + INDEX), 9a62ea2 (release bump).

Acceptance: all boxes satisfied pending reviewer verdict.

---

## Reviewer Verdict

**Verdict: APPROVED** (minor note only)

REVIEWER_MODEL: claude-opus (smart tier) · phase-4 review · 2026-09-19

Findings — all acceptance criteria verified independently:

1. Registry parity: `npm view @ngockhoale/ukit version` → `2.6.4` (== package.json).
2. CHANGELOG completeness: `grep -c 'BUG-C22' CHANGELOG.md` = **44 ≥ 25**; all **25** unique IDs in `BUGS-2.6.4.md` appear in the CHANGELOG (`comm` diff: zero missing); R1 (BUG-C22-01, hardcap-gate sync fs) and R2 (BUG-C22-02, handoff-resume sync fs) named with lineage.
3. Atomicity: `git show 9a62ea2 --stat` → only `package.json` + `docs/AI_HANDOFF/INDEX.md` (2 files, 2 insertions, 2 deletions) — no stray files; `.ukit/storage/config.json` correctly absent (gitignored).
4. Docs sync: `docs/WORKLOG.md` has dated cycle-22 entry; `docs/STATUS.md` active-work reflects C22 (minor: tail says "release in flight" though publish completed — orientation-only, non-blocking; next update/archive cycle will correct).
5. Tarball spot-check: `npm pack --dry-run` (453 files) includes `templates/.claude/ukit/runtime/compact-threshold.mjs` (52.6kB), `templates/.claude/hooks/handoff-resume.sh` (8.6kB), `hook-chain-budget.mjs` (4.6kB).

Executor report (release:verify PASS pre+post, real publish in-cycle per Release Policy, commits 1adca9f/9997f5b/9a62ea2) is consistent with all observed evidence. 2.6.4 is live on npm; cycle-22 is in releasable state for archive.
