# TASK-059 — Docs + atomic 2.6.2 release

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 5
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-010, §12, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Update durable docs to landed truth, then ship the atomic release: bump `package.json` `2.6.0` → `2.6.2` + `.ukit/storage/config.json` version, truthful CHANGELOG enumerating every fixed BUG-ID, and `npm publish` in the SAME cycle with post-publish registry parity. Per repo release policy: no version bump without same-cycle publish; never re-ask publish permission.

## Target Files

- `CHANGELOG.md` — 2.6.2 entry listing every `verified` BUG-ID + one-line user-facing description.
- `docs/WORKLOG.md` — cycle summary entry (budget rules at file top apply).
- `docs/STATUS.md` — current state after cycle.
- `docs/MEMORY.md` — durable lessons only (e.g. announcement-contract rule, cache-bound rule) if genuinely durable.
- `package.json` — version `2.6.2`.
- `.ukit/storage/config.json` — `version: "2.6.2"` (packageVersion.test.js parity).
- `docs/AI_HANDOFF/ACTIVE.md`, `docs/AI_HANDOFF/INDEX.md` — close cycle C21.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | release sequence green | `yarn test` + `yarn test:liveness` + `yarn release:verify` pass before publish | release run |
| 2 | edge (atomicity) | no bump without publish | version bumped only when the same cycle ships it | release ordering |
| 3 | edge (parity) | registry == package.json | `npm view @ngockhoale/ukit version` === `2.6.2` after `--post-publish` | post-publish check |
| 4 | edge (completeness) | CHANGELOG covers every fix | every `verified` BUG-ID appears in the 2.6.2 entry | register sweep |
| 5 | regression | release docs suite green | `tests/core/releaseDocs.test.js` (or its successor pinning) updated for 2.6.2 and passing | existing release gate |

## Test Files

- `tests/core/releaseDocs.test.js` (version-pin update if it pins literals — C20 noted the pin is by-design).
- `tests/integration/packageArtifact.test.js` (packed artifact carries every fixed file).

## Verification Commands

```bash
yarn test
yarn test:liveness
yarn release:verify
npm publish
yarn release:verify --post-publish
npm view @ngockhoale/ukit version    # 2.6.2
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] `package.json` = `2.6.2`; npm registry = `2.6.2`; runtime config version = `2.6.2`.
- [ ] CHANGELOG 2.6.2 entry enumerates every `verified` BUG-ID truthfully.
- [ ] Packed artifact contains every fixed file (artifact suite green).
- [ ] ACTIVE.md/INDEX.md closed for C21; WORKLOG entry appended.
- [ ] Real `npm publish` executed (orchestrator boundary respected — executor runs dry-run + everything pre-publish; publish itself per pipeline boundary).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-058

## Interfaces

- Consumes: `verified` register, green gate evidence.
- Produces: published `@ngockhoale/ukit@2.6.2`.

---

## Discussion

(chưa có comment)
