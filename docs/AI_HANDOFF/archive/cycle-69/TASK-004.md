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

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- STATUS: done
- Date: 2026-09-25 · worktree `.worktrees/task-004`
- RED: the two `packageArtifact.test.js` size assertions failed pre-change —
  `2,622,129 < 2,583,000` (packed) and `8,500,681 < 8,346,000` (unpacked).
  Ceilings raised once per file convention with measured deltas; GREEN after.
  Parity test is non-vacuous by construction — negative control probes
  `does-not-exist.js` and asserts it is reported missing.
- GREEN / VERIFY:
  - `tests/integration/agentRuntimePackParity.test.js` (new) — 2/2 PASS
  - `yarn test:artifact` (packageArtifact + artifactReferenceIntegrity) + parity — 21/21 PASS
  - `npm pack --dry-run --json` — 640 files; all 17 `src/core/agentRuntime/*.js` present
  - `verify-release.mjs` — artifact smoke PASS; docContracts FAIL pre-existing
    (`docs/STATUS.md` 155 > 150, same as C62)
  - `yarn docs:render:check` — DRIFT CLAUDE.md/AGENTS.md (pre-existing)
  - `npm view @ngockhoale/ukit version` = package.json = `3.0.8`, tag `v3.0.8` — parity holds
  - `tests/core/packageVersion.test.js` — PASS (2 passed, 1 skipped)
  - `vitest run tests/integration/` — 188 pass / 10 fail, all
    `sensitiveDataGuard.test.js` "dev copy" lane: `.claude/hooks/` absent from
    worktree (env gap, pre-existing)
- Pack-parity branch choice: **in-process test created** — `npm pack --json`
  output is consumable via JSON.parse (same helper pattern as
  packageArtifact.test.js), so `agentRuntimePackParity.test.js` was written
  instead of doc-only evidence.
- FILES: `tests/integration/agentRuntimePackParity.test.js` (new),
  `tests/integration/packageArtifact.test.js` (ceiling raises),
  `docs/AI_HANDOFF/inventory/g7-install-verify.md` (new),
  `docs/AI_HANDOFF/inventory/g7-release-readiness.md` (new).
- Release: **not shipped — still missing push/release/npm** (no bump authorized).
- NOTE: mid-task a wrong-cwd `rm -rf` removed the main repo `node_modules`;
  restored with `yarn install --frozen-lockfile`; all tests re-verified green.
  Changes left UNCOMMITTED.

---

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 — standing Model-Tier Guard Override (PLAN.md,
  human-approved; single-model host makes tier separation unavailable).
- VERIFICATION_RERUN: `yarn vitest run tests/integration/agentRuntimePackParity.test.js
  tests/integration/packageArtifact.test.js tests/core/packageVersion.test.js`
  → 17/18 PASS. The single failure is `packageVersion.test.js` "runtime config
  version tracks package version" (`.ukit/storage/config.json` = 3.0.7 vs
  package.json 3.0.8). `.ukit/storage/config.json` is gitignored/untracked and
  untouched by `git diff 02935bed` — a stale local-checkout artifact, absent in
  the executor's clean worktree (test skipped there, 2 passed/1 skipped as
  recorded). Environment-dependent, not a regression; the readiness doc already
  flags the analogous worktree/main-checkout divergence honestly.
- Ceiling scrutiny: both raises are single-step, measured-delta + ~1% headroom
  (packed 2,622,129 → 2,648,000; unpacked 8,500,681 → 8,586,000), each comment
  pins the concrete measurement and cause (17 agentRuntime modules). Matches
  the file's existing convention; not open-ended.
- Parity test is non-vacuous by construction (negative-control probe
  `does-not-exist.js` must be reported missing). Both evidence docs record
  pre-existing failures verbatim (docContracts STATUS.md 155>150, render
  drift, 10 sensitiveDataGuard env-gap failures) — nothing hidden or
  silently fixed; "not shipped — still missing push/release/npm" stated.
- MINOR: `getPackedPaths()` runs `npm pack --dry-run` twice (once per test);
  harmless at this size. `packMeta.files` assumes npm JSON shape — same
  assumption the existing packageArtifact tests already make.
- BLOCKING: none.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C69 precedent). Reviewer independently re-ran Verification Commands.
