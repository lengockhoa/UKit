# TASK-004 — DOC-004: owner-file preservation tests (install/update/uninstall byte + symlink matrix)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, §10 owner edges; roadmap §6.1 "owner-controlled files never overwritten/deleted/normalized"; `src/core/applyPlan.js` (`wx` exclusive create ~:179), `src/core/diffPlan.js` (:116-175), `src/core/fileOps.js` (:132-141)
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Add `tests/integration/ownerPreservation.test.js` proving the full lifecycle preserves owner files: for every registry `merge_strategy: skip` entry (enumerated from `manifests/documentation.yaml` — currently all 14 manifest items per SPEC §7.2: 12 file targets + 2 dir targets whose installed paths expand per-file — `docs/AI_HANDOFF` 9 files, `.ukit/storage/memory` 3 files = 24 installed paths), install→update→uninstall keep exact bytes, never follow/replace symlinks, seed exactly when absent, and never track skip files in `install.json`.

## Target Files

- `tests/integration/ownerPreservation.test.js` (new) — harness pattern from `tests/integration/installPipeline.test.js` (tmp project dir + install pipeline invocation; reuse its helper style, don't duplicate infrastructure if it exports helpers).

## Progress

## Test Cases (REQUIRED — TDD against existing behavior; RED only if a real gap is found)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | sentinel bytes survive full lifecycle | pre-seed each skip target with sentinel content → `ukit install` → byte-identical → `ukit update` (or re-install) → byte-identical → `ukit uninstall` → file still present AND byte-identical | tmp project per case |
| 2 | edge (encoding) | BOM + CRLF body preserved | pre-seed `PROJECT_IMPORTANT.md` with UTF-8 BOM + CRLF + multibyte chars → install → `Buffer.compare` equal (no normalization, no BOM strip) | synthetic BOM/CRLF bytes |
| 3 | edge (symlink) | symlinked owner file untouched | `PROJECT_IMPORTANT.md` as symlink → outside-target file: install does not write through (target bytes unchanged), does not replace the link (still `lstat.isSymbolicLink()`), does not fail the install | tmp project + symlink |
| 4 | edge (absent seed) | absent path gets seeded | no pre-seed → install creates every skip path (byte-exact rendered-template match asserted on the 9 `.md` targets; existence asserted on non-`.md`/dir-nested targets); a second install leaves them byte-identical (seed-once, no rewrite) | clean tmp project |
| 5 | edge (tracking) | skip files never enter install tracking | after install, `install.json`/install state does not list any `merge_strategy: skip` target path (per applyPlan contract — grep/manifest-level check) | post-install state |
| 6 | edge (registry-driven set) | test matrix derives from registry | the skip set is read from `manifests/documentation.yaml` entries with `merge_strategy: skip` mapped to their manifest `targetPath` (dir entries expand to every nested file, matching `buildPlan.js` per-file expansion — currently 14 items → 24 installed paths); adding a skip item to the manifest+registry auto-extends the matrix (assert set is non-empty and matches manifest count) | registry + manifest |

## Test Files

- `tests/integration/ownerPreservation.test.js` (new)

## Verification Commands

```bash
yarn test tests/integration/ownerPreservation.test.js
yarn test tests/integration tests/core/applyPlan.test.js tests/core/uninstall.test.js   # neighbors stay green
git status --porcelain     # only the test file
```

(No lint/typecheck script exists in this repo — N/A.)

## Acceptance Criteria

- [ ] Lifecycle matrix green for every registry `merge_strategy: skip` target: bytes identical through install→update→uninstall; file survives uninstall.
- [ ] BOM+CRLF case byte-identical; symlink case not followed/replaced; absent-seed gets exact rendered template bytes.
- [ ] Skip targets absent from `install.json` tracking.
- [ ] Test enumerates the skip set from the registry (not hardcoded paths) — a future manifest skip item auto-enters the matrix.
- [ ] If a case legitimately fails on current code, executor records it as a REAL finding in Executor Report (that's the point of DOC-004) — never weaken the test to pass.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (consumes `manifests/documentation.yaml` skip entries)

## Interfaces

- Consumes: `manifests/documentation.yaml` (`merge_strategy: skip` entries), `manifests/platform.full.yaml` (targetPath mapping), install/update/uninstall pipeline (`src/core/runInstallPipeline.js`, `applyPlan.js`, `uninstall.js`), `tests/integration/installPipeline.test.js` harness pattern.
- Produces: `tests/integration/ownerPreservation.test.js` — permanent lifecycle guard.

---

## Discussion

(chưa có comment)
