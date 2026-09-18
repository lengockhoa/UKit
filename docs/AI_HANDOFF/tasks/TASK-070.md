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
