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

### 2026-09-19 · orchestrator · swe-2-medium

**Resolution on DOC-004 finding #1 (`.gitignore`):** the `# UKit generated (do not edit)` managed block is deliberate, documented product behavior — `.gitignore` policy is `managed-block`, not `seed-once`. Contract: install preserves user-authored lines byte-for-byte and appends the managed block if absent; update is idempotent (no duplicate block); uninstall removes the managed block and restores user bytes exactly; only the FIRST marker block is managed and user content between/around markers is never touched. Fix round 1: amend `tests/integration/ownerPreservation.test.js` to classify `.gitignore` under managed-block assertions while keeping strict byte preservation for the other 23 installed paths. The `packageArtifact` size-budget failure is pre-existing and out of scope.

---

## Executor Report

- EXECUTOR_TOOL: Claude Code (API agent)
- EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
- EXECUTOR_SUBAGENT: none (inline execution)
- Status: FAIL (legitimate spec/product gap — REAL finding, test kept strict per acceptance criteria)

### RED_OUTPUT (first run, actual)

```
 ❯ tests/integration/ownerPreservation.test.js (6 tests | 1 failed) 621ms
   × owner-file preservation (mergeStrategy: skip) > keeps pre-seeded sentinel bytes identical through install, update, and uninstall 127ms
     → install rewrote owner files: .gitignore: expected [ '.gitignore' ] to deeply equal []

 FAIL  tests/integration/ownerPreservation.test.js > owner-file preservation (mergeStrategy: skip) > keeps pre-seeded sentinel bytes identical through install, update, and uninstall
AssertionError: install rewrote owner files: .gitignore: expected [ '.gitignore' ] to deeply equal []
 ❯ tests/integration/ownerPreservation.test.js:169:85

 Test Files  1 failed (1)
      Tests  1 failed | 5 passed (6)
```

### REAL FINDING (DOC-004 finding #1 — `.gitignore` managed-block conflict)

`gitignore-root` is a manifest `mergeStrategy: skip` item (→ installed `.gitignore`), so the spec's "pre-seeded sentinel bytes survive install byte-identical" matrix covers it. However `src/core/ensureGitignore.js` runs unconditionally inside `runInstallPipeline` (after `applyDiffResults`) and inserts the delimited `# UKit generated (do not edit)` block into any existing `.gitignore`, bypassing the applyPlan skip contract. Observed lifecycle (probe):

- after install: `SENTINEL\n\n# UKit generated (do not edit)\n/.cache/\n/.antigravity/\n/.claude/\n/.cod...` — owner lines preserved, UKit block appended (mutated, not byte-identical)
- after update: identical to post-install (idempotent)
- after uninstall: `SENTINEL\n` — `removeGitignoreBlock` restores owner bytes exactly

So `.gitignore` is effectively a *managed-block* file (owner lines preserved; UKit region added/removed reversibly), not a *seed-once* file — while the manifest declares `mergeStrategy: skip` and FR-005 demands byte-identical. This is a spec/product contradiction, not a test bug: either `.gitignore` needs a distinct merge strategy/registry note (`managed-block`), or `ensureGitignore` must stop touching pre-existing owner `.gitignore` (product decision — would leave installed UKit files un-ignored in existing repos). Not fixed here: outside this task's target files and requires owner decision. All other 23 installed paths pass the full sentinel lifecycle (install → update → uninstall, byte-identical, still present).

### Verification Output

`yarn test tests/integration/ownerPreservation.test.js` (run as `./node_modules/.bin/vitest run tests/integration/ownerPreservation.test.js`):

```
 Test Files  1 failed (1)
      Tests  1 failed | 5 passed (6)
```
1 failure = the `.gitignore` REAL finding above. The other 5 tests pass: registry-driven matrix (14 items → 24 paths), BOM+CRLF byte-exactness, symlink no-write-through/no-replace, absent-seed (all 24 seeded; 9 top-level `.md` byte-exact vs rendered template; second install no rewrite), and install.json tracking exclusion (no skip path recorded).

`yarn test tests/integration tests/core/applyPlan.test.js tests/core/uninstall.test.js`:

```
 Test Files  2 failed | 5 passed (7)
      Tests  2 failed | 247 passed (249)
```
Failures: (1) the `.gitignore` finding above; (2) `tests/integration/packageArtifact.test.js > release artifact smoke` — `expected 6528253 to be less than 6520000` — PRE-EXISTING: re-ran with my test file stashed, still fails identically (wave-1's packed `manifests/documentation.yaml` pushed unpacked size over the 6,520,000 budget). Not caused by TASK-004. Required `.claude/` dev-copy mirror (gitignored) copied into worktree per TASK-001 note; without it `sensitiveDataGuard` failed 12× on missing hook files.

`git status --porcelain`: clean (only `tests/integration/ownerPreservation.test.js` added; committed `20cb4df` on `handoff/task-004`). Lint/typecheck: N/A (no scripts).

### Note

Matrix is fully registry-derived: a future manifest `mergeStrategy: skip` item auto-extends targets (update the 14/24 snapshot pin alongside). If the reviewer/product decision is "`.gitignore` is intentionally managed-block", the correct follow-up is a distinct strategy (e.g. `managed_block`) in manifest+registry+docs, and this test's sentinel matrix then legitimately covers only true seed-once items.

---

## Executor Report (fix round 1)

- EXECUTOR_TOOL: Claude Code (API agent)
- EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
- Status: PASS

### RED_OUTPUT

None — no new failing output. `yarn test tests/integration/ownerPreservation.test.js` is fully green (7/7). The `.gitignore` sentinel conflict from round 1 was reclassified as intended `managed-block` behavior per orchestrator resolution (see Discussion 2026-09-19), not a product bug.

### Changes

- `tests/integration/ownerPreservation.test.js`: added `GITIGNORE_REL`/`GITIGNORE_MARKERS` constants + `stripManagedBlock`/`normalizeUserLines` helpers; the strict byte-identical sentinel matrix now filters `.gitignore` out (23 paths); new test `treats .gitignore as a managed-block file (not seed-once)` asserts all 4 contract properties: install preserves user lines + appends exactly one block, update is idempotent (no duplicate block, user tail content untouched), uninstall removes the block and restores user bytes exactly, only the FIRST marker block is managed.

### Verification Output

`vitest run tests/integration/ownerPreservation.test.js`:

```
 Test Files  1 passed (1)
      Tests  7 passed (7)
```

`vitest run tests/integration tests/core/applyPlan.test.js tests/core/uninstall.test.js`:

```
 Test Files  1 failed | 6 passed (7)
      Tests  1 failed | 249 passed (250)
```

The single failure is `tests/integration/packageArtifact.test.js > release artifact smoke` — `expected 6528253 to be less than 6520000` — **PRE-EXISTING** (verified in round 1 with the test file stashed; identical failure, unrelated to TASK-004). All other 249 tests pass. Worktree prerequisites reproduced per round-1 note: `.claude/` dev-copy mirror copied in (gitignored, required by `sensitiveDataGuard`) and `node_modules` symlinked to the main repo's (required by `packageArtifact`'s packed-artifact dep resolution).

`git status --porcelain`: only `tests/integration/ownerPreservation.test.js` + this task file modified. Lint/typecheck: N/A (no scripts).

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5 (unic-smart — code-reviewer agent binding; deployment ID not introspectable in this harness)
EXECUTOR_MODEL: claude-sonnet (unic-code — feature-implementer agent binding; deployment ID not introspectable in this harness)
VERIFICATION_RERUN: PASS (main tree) — `yarn test tests/integration/ownerPreservation.test.js` → 7/7 green; `yarn test tests/integration tests/core/applyPlan.test.js tests/core/uninstall.test.js` → 7 files / 250 tests ALL PASS, including `packageArtifact.test.js` (the worktree failure was environment-specific — missing `node_modules` symlink / `.claude` dev-copy — not a code regression). Independent recount of `manifests/platform.full.yaml` + `manifests/documentation.yaml`: 14 `mergeStrategy: skip` items → 24 installed paths, all registry `merge_strategy: skip`; snapshot pin `14/24` matches exactly.

FINDINGS:
- critical: none
- important: none
- minor:
  - `stripManagedBlock` test helper uses `lines.indexOf(MARKER_END)` (first end), while production `locateBlock` in `src/core/ensureGitignore.js:89` deliberately consumes the LAST end marker within the next-start bound to absorb stray/duplicate end markers. Divergence is helper-only and contract assertions still hold; a fixture with duplicate end markers would compare differently than production removal. Not blocking.
  - Unterminated-block edge (start marker with no end marker before EOF/next start — production `locateBlock` treats it as a bounded block) is not covered by the managed-block test; current coverage asserts the 4 documented contract properties (append, idempotent, restore, first-block-only) which all pass.
  - `.gitignore` managed-block classification is correctly encoded: strict byte-identical sentinel matrix covers the other 23 installed paths; the dedicated managed-block test asserts install-append/update-idempotent/uninstall-restore/first-block-only, matching the orchestrator-resolved contract and `ensureGitignore.js` markers (`# UKit generated (do not edit)` / `# /UKit`) exactly.
  - BOM+CRLF+multibyte byte-exact (`Buffer.compare`), symlink no-write-through/no-replace, absent-seed byte-exact vs rendered template (9 `.md` targets), and `install.json` tracking exclusion all verified. Matrix is fully registry-derived — a future skip item auto-enters.
- process flag: EXECUTOR_MODEL = `unknown` → model isolation cannot be positively confirmed (R2 "proceed but flag" lane applied).

<!-- model-note: EXECUTOR_MODEL/REVIEWER_MODEL declare the agent frontmatter binding tier (this harness does not introspect deployment model IDs); self-reported values preserved in report bodies above. -->
