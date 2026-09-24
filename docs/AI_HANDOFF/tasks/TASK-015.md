# TASK-015 — Rollout flags, cross-engine gates and release

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W6)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR13; §12; §13; §12 (acceptance)
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Close the loop: verify the full evidence chain end-to-end under staged flags (`off→shadow→canary→default` per seam with kill switch), prove cross-engine/package/privacy/perf gates, and execute the release ship chain per PROJECT_IMPORTANT §4 (version bump → commit/push → GitHub Release → npm publish with parity check).

## Target Files

- `src/core/observability/rollout.js` (new) — stage resolution per seam (recorder, projector, evaluation) + kill-switch semantics; composes `resolveStage` (TASK-007)
- `tests/core/observability/rollout.test.js` (new) — end-to-end chain: corpus → recorder → segments → analytics → support → import round-trip with zero leak bytes
- release surfaces (one group) — `package.json` version bump (3.0.7 — 3.0.6 already shipped: tag v3.0.6 = HEAD 7319c4da, npm = 3.0.6), `CHANGELOG.md` C54 entry, `docs/AI_HANDOFF/inventory/c54-release-evidence.md` (gate evidence record)

## Progress

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | staged promotion per seam | `stage: 'shadow'` → recorder writes, projector skipped; `canary` → both run (projector only when Documents resolvable); `off` at any seam → that seam produces zero writes and zero throws; kill switch flips mid-run respected on next call | temp roots, fake config |
| 2 | unit | end-to-end evidence chain | corpus → emit → segments → rebuild → digest → support projection → bundle import round-trip completes; byte-scan of ALL written files finds zero leak-corpus strings; `telemetry_complete` correctly false where drops simulated | full fixture chain |
| 3 | edge | security gates independent | with recorder+projector force-enabled AND writer failure injected → existing security/permission hook behavior unaffected (suite rerun), user task path never blocked | injected faults |
| 4 | edge | update/uninstall ownership | support dir containing user-created foreign files → upgrade simulation never deletes them (docs/assertion level here; functional uninstall coverage stays in its own suites) | seeded fake dir |
| 5 | regression | version + artifact + docs parity | `npm pack --dry-run --json` version === package.json version; `yarn release:verify` green; `yarn docs:render:check` green | repo state |

## Test Files

- `tests/core/observability/rollout.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/
yarn test:release-core
yarn test:artifact
yarn docs:render:check
yarn release:verify
npm pack --dry-run --json
```

Release ship chain (after all green): `git push origin main && git push --tags` → `gh release create v3.0.7` → `npm publish --dry-run` → `npm publish` → parity: `npm view @ngockhoale/ukit version` + `gh release list` + `git tag` all = 3.0.7. Lint/typecheck: N/A.

## Acceptance Criteria

- [ ] Staged flags + kill switch tested per seam; default remains `off` for recorder and projector.
- [ ] End-to-end chain green with zero synthetic-leak bytes in any written artifact.
- [ ] Full `yarn test` green at this wave boundary (regression net).
- [ ] Version 3.0.7 + CHANGELOG entry; ship chain executed IN THIS TASK: git push → GitHub Release v3.0.7 → npm publish → three-source parity verified (package.json = tag/Release = npm).
- [ ] Release evidence file records actual command outputs (no pasted-from-memory claims).

## Dependencies

- TASK-007 (recorder/stage), TASK-009 (projector), TASK-011 (import), TASK-013 (KB), TASK-014 (evaluation evidence)

## Interfaces

- Consumes: `resolveStage` (TASK-007), `createRecorder` (TASK-007), `projectSupport` (TASK-009), `validateSupportBundle` (TASK-011), `buildEvaluatorPacket` (TASK-013), `evaluateVariant` (TASK-014)
- Produces: `resolveSeamStages(config): { recorder, projector, evaluation }` + `killSwitch(seam)` (runtime config surface consumed by future cycles); `docs/AI_HANDOFF/inventory/c54-release-evidence.md` (audit trail).

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: PROJECT_IMPORTANT §4 is explicit — a release is DONE only after npm publish + parity verification; if the ship chain cannot complete inside this task, STOP before `Phase: done` and report "not shipped — still missing push/release/npm" with exact state. No feature claim of "daily improvement" anywhere in CHANGELOG — evidence-gated wording only.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
