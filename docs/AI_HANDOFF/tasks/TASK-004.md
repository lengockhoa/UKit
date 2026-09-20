# TASK-004 — Final test sweep + release 2.7.2 + npm publish

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §FR-015, §12, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Sweep any remaining opencode test references, verify package artifact is clean,
bump 2.7.2, update CHANGELOG/WORKLOG, publish to npm in the same cycle (release policy).

## Target Files

- `tests/integration/packageArtifact.test.js` — assert tarball has zero `adapter-presets/opencode` entries
- Any remaining test file with opencode refs not covered by TASK-001/002/003 — sweep (`grep -rln "opencode\|OpenCode" tests/`); `installPipeline.test.js` is owned by TASK-002, NOT this task
- `package.json` — version `2.7.1` → `2.7.2` + strip opencode from `description` (:4), `keywords` (:12), `files` entry for deleted preset (:41)
- `.npmignore` — remove dead `!templates/adapter-presets/opencode/` un-ignore lines (:23-24)
- `CHANGELOG.md` — entry: removed OpenCode support; detection steers to removal
- `docs/WORKLOG.md` — C37 entry (docs/PROJECT.md etc. swept by TASK-003, not here)

## Progress

(pending)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | package tarball contains no `adapter-presets/opencode` path | zero entries in `npm pack` listing | packed artifact |
| 2 | edge | full-suite grep gate | `grep -rni opencode src/ manifests/ templates/ tests/` → only intentional keepers (SPEC §12) | repo tree |
| 3 | unit | version bump consistent | `package.json` = `2.7.2`; `npm view` post-publish = `2.7.2` | package.json |

## Test Files

- `tests/integration/packageArtifact.test.js` — case 1

## Verification Commands

```bash
yarn test tests/integration/packageArtifact.test.js
yarn test                                    # full suite — cycle regression net
npm publish --dry-run
npm publish                                  # release policy: real publish, no permission needed
npm view @ngockhoale/ukit version            # expect 2.7.2
```

## Acceptance Criteria

- [ ] Full `yarn test` green.
- [ ] `npm view @ngockhoale/ukit version` = `2.7.2` (published, not just committed).
- [ ] CHANGELOG + WORKLOG updated; docs synced where surface changed.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001, TASK-002, TASK-003 (artifact + grep gate cần toàn bộ removal đã land)

## Interfaces

- Consumes: opencode-free `templates/` (TASK-003), clean registry + steer surfaces (TASK-001/002).
- Produces: published `@ngockhoale/ukit@2.7.2` — cycle completion evidence.

---

## Discussion

(chưa có comment)

---
