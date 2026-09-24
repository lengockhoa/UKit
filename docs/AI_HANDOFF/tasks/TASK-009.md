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
