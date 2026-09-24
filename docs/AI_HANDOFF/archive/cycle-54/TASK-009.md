# TASK-009 — UKit Support projector: OS paths, atomic sanitized snapshot

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W3)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR06, DF-FR10; §9; §10; §12
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Implement the sanitized, atomic `UKit Support` materialized view under an OS-native Documents directory — README/SUMMARY/manifest + failure-promoted digest — with typed degrade states, hard caps, and zero raw fallback.

## Target Files

- `src/core/observability/support/` (new dir, projector side) — `paths.js` (`resolveSupportDir({ homeDir, env, platform }): { ok: true, dir } | { ok: false, reason }`, XDG/macOS/Windows, explicit unresolved state — never assume `~/Documents`), `projector.js` (`projectSupport(snapshot): { status, reason?, bytes }`, atomic temp-rename write), `retention.js` (support-view cap/age pruning, separate from canonical retention) — ONE module target
- `tests/core/observability/support.test.js` (new)

## Progress

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | happy projection | sanitized snapshot (digest + summary + manifest + README) written atomically (temp-file rename) under cap; failure trace promoted over noisy traces; projection timestamp + lag declared in SUMMARY | fake home dir + corpus digest |
| 2 | unit | byte-level leak scan | concatenated support files scanned: zero leak-corpus forbidden strings, zero raw absolute paths from canonical store, zero prompt/tee/feedback content | leak-corpus.json |
| 3 | edge | Documents absent/unwritable | resolver returns `{ ok: false, reason }`; projector returns `degraded` with typed reason; nothing written to a fallback location (no leakier-path fallback) | env-injected fake home |
| 4 | edge | symlink/foreign content at target | existing symlink at support path or unowned files inside → never overwritten/deleted/traversed; typed skip reason; user-owned contents survive | pre-seeded fake dir |
| 5 | edge | project rename / same basename / cap reached | opaque per-project refs never cross-joined (per SPEC §14 memory-W1 default); cap/age eviction keeps important errors ahead of noisy traces; lag declared | two fake projects, tiny cap |

## Test Files

- `tests/core/observability/support.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/support.test.js tests/core/observability/privacy.test.js
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] `resolveSupportDir` + `projectSupport` exist with SPEC §8 signatures; README explains metadata/limitations/how to inspect-delete.
- [ ] Projection fails closed on unknown sensitive fields (double-gate: only `sanitizeForSupport`-passed records enter snapshots; byte scan re-verifies).
- [ ] Hard cap, atomic swap, user deletion/recreation, opt-out (stage off ⇒ no projection) tested.
- [ ] Redaction version stamped; support material invalidated when `REDACTION_VERSION` bumps.
- [ ] Tests PASS after RED.

## Dependencies

- TASK-004 (`sanitizeForSupport`), TASK-006 (`readSegments` snapshot source), TASK-008 (`renderTraceDigest` content)

## Interfaces

- Consumes: `sanitizeForSupport` (TASK-004); `readSegments` (TASK-006); `renderTraceDigest` (TASK-008); `REDACTION_VERSION`, `ALLOWED_FIELDS` (TASK-004)
- Produces: `projectSupport(snapshot)`, `resolveSupportDir(opts)` (TASK-011 import round-trip source, TASK-014 rollout/kill-switch target); snapshot manifest shape `{ generated_at, redaction_version, coverage, caps, project_ref_pseudonym }` (TASK-011 validator input).

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: this is the user-facing product surface — "always present" applies only where Documents resolves safely; folder failure must be visible, never silently relocated. Uninstall/upgrade ownership of this folder is TASK-014's concern; do not modify `src/core/uninstall.js` here.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: Exec009-2
- Status: PASS

### RED_OUTPUT

```
FAIL  tests/core/observability/support.test.js [ tests/core/observability/support.test.js ]
Error: Failed to load url ../../../src/core/observability/support/paths.js ... Does the file exist?
 Test Files  1 failed (1)
      Tests  no tests
```

### Implementation notes

- `support/paths.js` — `resolveSupportDir({ homeDir, env, platform })` async; XDG on linux, `~/Documents` on darwin, `%USERPROFILE%\Documents` on win32; explicit typed unresolved reasons (`no_home`, `documents_not_found`, `documents_not_directory`, `documents_not_writable`, `io_*`); never assumes `~/Documents`, never falls back to a leakier path. Documents itself may be a symlink (redirected folders); the `UKit Support` component may not.
- `support/projector.js` — `projectSupport(snapshot, options)`; stage gate (`off` → `skipped/stage_off`), double-gate `validateSemanticRecord` + `sanitizeForSupport`, age cap, bundle-local pseudonyms (per-projection salted sha256 → `ref-*`/`proj-*`, raw IDs never written), per-trace `summarizeTrace` + `renderTraceDigest` with failure-promoted ordering, hard byte cap (digests dropped lowest-rank first, records.jsonl tail-truncated O(n)), per-file atomic temp-rename writes with `manifest.json` last as commit point, stale owned-file cleanup, `REDACTION_VERSION` invalidation, best-effort `pruneSupportView`. Foreign/symlinked files never overwritten/deleted/traversed; blocked required file → `degraded/required_file_blocked`. Ownership requires a prior manifest carrying `format: 'ukit-support/1'`.
- `support/retention.js` — `pruneSupportView(dir, policy)`; owned = manifest-listed or `digest-<16hex>.md` regular files only; age pass then byte-cap eviction (digests → records → SUMMARY → README → manifest); foreign files/symlinks/dirs untouched. Separate from canonical `segments/retention.js`.
- Manifest shape: `{ format, generated_at, redaction_version, metric_version, project_ref_pseudonym, coverage, caps, files: {name: {sha256, bytes}} }` (TASK-011 validator input).
- Note: `node_modules` symlinked from repo root inside the worktree for vitest (gitignored, not committed).

### Verification Output

```
$ node_modules/.bin/vitest run tests/core/observability/support.test.js tests/core/observability/privacy.test.js
 ✓ tests/core/observability/support.test.js (21 tests) 48ms
 ✓ tests/core/observability/privacy.test.js (118 tests) 76ms
 Test Files  2 passed (2)
      Tests  139 passed (139)
```

### FILES_CHANGED

- `src/core/observability/support/paths.js` (new)
- `src/core/observability/support/projector.js` (new)
- `src/core/observability/support/retention.js` (new)
- `tests/core/observability/support.test.js` (new, 21 tests)

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 (executor model unverified — human confirm; PLAN.md Model-Tier Guard Override applied)
- EXECUTOR_MODEL: devin/swe-2
- VERIFICATION_RERUN: `node_modules/.bin/vitest run tests/core/observability/support.test.js tests/core/observability/privacy.test.js` → 139/139 PASS (21 support + 118 privacy), re-run by reviewer 2026-09-24.

### FINDINGS

- critical: none.
- important: none.
- minor:
  1. `digest-untraced.md` (records with no `trace_id`) does not match `DIGEST_NAME_RE` (`digest-<16hex>.md`), so it is owned only via manifest listing — if manifest.json is lost/corrupt, a stale `digest-untraced.md` survives pruning forever. Cosmetic; bounded by one file.
  2. Ownership of `manifest.json` itself is conferred by any parseable manifest carrying `format: 'ukit-support/1'` — a user hand-writing that marker grants overwrite rights to listed names. Acceptable trust boundary, documented in code.
  3. `resolveSupportDir` iterates candidates but only returns the last failure reason; on multi-candidate platforms (linux XDG+home) the reported reason may describe the second candidate while the first failed differently. Diagnostic nuance only.

### Review notes

- Double-gate (`validateSemanticRecord` + `sanitizeForSupport`) verified in `projector.js:284-301`; byte-level leak scan test covers forbidden corpus, raw paths, prompt/feedback.
- Atomicity: per-file `writeFileAtomic` temp-rename, `manifest.json` written last as commit point; no `.tmp-` leftovers asserted.
- Symlink/foreign safety: `lstat` everywhere, no traversal, foreign files skipped with typed reasons; `required_file_blocked` degrade path tested.
- REDACTION_VERSION invalidation, stage-off opt-out, user-delete/recreate, cap/age eviction with failure promotion — all covered by tests and re-verified.
- Acceptance criteria all satisfied; SPEC §8 signatures match (`resolveSupportDir`, `projectSupport`, manifest shape for TASK-011).

- NEXT_STATUS_FOR_INDEX: approved

OVERRIDE_APPROVED_BY: human (2026-09-24) — single-model host; reviewer==executor unavoidable; see PLAN.md ## Model-Tier Guard Override
