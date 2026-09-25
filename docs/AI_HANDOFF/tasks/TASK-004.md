# TASK-004 — G7: install/update path verification + release readiness (evidence-only)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3 W2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G7-FR05/06, §6, §8
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Prove the shipped install/update path carries the full G1–G7 runtime, and
produce the release-readiness evidence — **prepare-only default (C62
convention)**: verify/pack evidence + optional CHANGELOG draft, ending
`not shipped — still missing push/release/npm` unless the owner approval
chain explicitly authorizes a bump inside this cycle (then the full
Git → GitHub Release → npm publish chain + parity is mandatory in-cycle).

## Target Files

- `docs/AI_HANDOFF/inventory/g7-install-verify.md` — new evidence doc.
- `docs/AI_HANDOFF/inventory/g7-release-readiness.md` — new evidence doc.
- `CHANGELOG.md` — draft entry ONLY if release prep warrants (version
  not bumped without approval).
- `tests/integration/agentRuntimePackParity.test.js` — new test asserting
  the pack file list contains the runtime modules (if the pack --dry-run
  JSON is consumable in-process; otherwise the assertion lives in the
  evidence doc and this file is omitted — record choice).

## Progress

(milestone entries appended by executor per template)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | pack file list contains all 17 `src/core/agentRuntime/*.js` + new G7 files | every module present in `npm pack --dry-run --json` output | live dry-run |
| 2 | unit | `yarn test:artifact` parity suites | packageArtifact + artifactReferenceIntegrity green | existing tests |
| 3 | edge | a file missing from tarball → test/doc fails loudly | deliberately probed absent name (e.g. `does-not-exist.js`) reported missing — proves the check isn't vacuous | negative-control entry in the file list |
| 4 | edge | `verify-release.mjs` + `docs:render:check` + packageVersion test | each command's real exit/output recorded verbatim; pre-existing failures (e.g. docs/STATUS.md budget, render drift per C62) recorded as pre-existing, not silently fixed or hidden | live commands |
| 5 | edge | version parity state | `tests/core/packageVersion.test.js` result recorded; package.json vs npm view vs git tag state listed honestly (no bump committed → parity trivially holds) | `npm view @ngockhoale/ukit version` |

## Test Files

- `tests/integration/agentRuntimePackParity.test.js` — if viable (see Target Files note).
- Otherwise: `inventory/g7-install-verify.md` records command output as the test artifact.

## Verification Commands

```bash
yarn test:artifact
npm pack --dry-run --json
node scripts/release/verify-release.mjs
yarn docs:render:check
npm view @ngockhoale/ukit version
yarn vitest run tests/core/packageVersion.test.js tests/integration/   # regression
```

## Acceptance Criteria

- [ ] All §Test Cases PASS (RED→GREEN with real RED_OUTPUT).
- [ ] `inventory/g7-install-verify.md` lists every agentRuntime module as present in the dry-run file list (or records the packaging bug + fix).
- [ ] `inventory/g7-release-readiness.md` follows the C62 format: inputs, verify-release output, docs:render:check, pack stats, parity table, ship checklist; ends `not shipped — still missing push/release/npm` unless approval authorized a bump.
- [ ] No version bump, tag, or publish without explicit approval-chain authorization; if authorized, full chain + `npm view` parity same cycle.
- [ ] No fabricated numbers; any pre-existing check failure recorded verbatim as pre-existing.

## Dependencies

- TASK-001, TASK-002, TASK-003 — pack parity must cover the final tree.

## Interfaces

- Consumes: `scripts/release/verify-release.mjs`, `tests/integration/packageArtifact.test.js`, `tests/integration/artifactReferenceIntegrity.test.js`, `npm pack --dry-run --json` file list, C62 report format (`inventory/c62-release-readiness.md`).
- Produces: `inventory/g7-install-verify.md`, `inventory/g7-release-readiness.md` (final-gate evidence).

---

## Discussion

(chưa có comment)

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 — reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52–C68 precedent). Reviewer independently re-ran Verification Commands.
