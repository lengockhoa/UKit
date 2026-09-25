# TASK-003 — W4 support contract doc + consistency proof

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §2 G4-FR08, G4-FR12; §4, §6
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Close GAP-f and pin G4-FR08: write the W4 support contract document and
a consistency test proving the doc claims only what the suite proves —
including the zero-network no-auto-upload guarantee as a source scan,
not a promise.

## Target Files

- `docs/AI_HANDOFF/inventory/w4-support-contract.md` — NEW: per-platform
  resolver semantics table (darwin/linux/win32, injected-platform
  boundary, host-FS vs target-path distinction), per-project
  `proj-<12-hex>` layout + `project_id_source` precedence, ownership +
  stage-off invalidation rules, import single-prefix unwrap + full
  reject-reason map (`symlink_entry`, `unsafe_entry_name`,
  `unsupported_entry_type`, `zip_bomb_suspected`, `mixed`-root observed
  reason, …), no-upload guarantee, explicit unknowns carried from SPEC
  §6 (memory-W1 identity unlinked, Windows host run pending, cap values
  heuristic).
- `tests/consistency/w4Support.test.js` — NEW, mirrors
  `w3Measurement.test.js` conventions: every capability/assertion cell
  in the doc cited verbatim against source/test names; no
  zero-loss/zero-cost/raw-path-allowed claim; `unknown` cells preserved;
  **source scan**: `src/core/observability/support/*.js` contains no
  `node:http`, `node:https`, `fetch(`, `net.connect`, `axios`, or
  socket import — the no-auto-upload guarantee is structural.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | doc capability cells ↔ source/test existence | every cited function (`resolveSupportDir`, `projectSupport`, `invalidateSupportView`, `validateSupportBundle`, `pruneSupportView`, `isOwnedName`) and every cited test name exists verbatim | doc + source |
| 2 | edge | no-upload structural proof | `support/*.js` source contains no network import/call patterns | source scan |
| 3 | edge | honesty guard | doc contains no zero-loss/no-caps-claims; reject-reason literals in doc match literals in `import.js`/`projector.js`/`paths.js`; `project_id_source` values match `projector.js` | doc + source literals |

## Test Files

- `tests/consistency/w4Support.test.js` — chứa các test ở trên.

## Verification Commands

```bash
yarn vitest run tests/consistency/w4Support.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.
- [ ] Docs consistency conventions match `w3Measurement.test.js` pattern.

## Dependencies

- TASK-001 (per-project layout, `invalidateSupportView`,
  `project_id_source` must exist before the doc names them)
- TASK-002 (unwrap rule + `symlink_entry`/`unsupported_entry_type`
  reason literals must exist before the doc maps them)

## Interfaces

- Consumes: `invalidateSupportView(dir)` signature, manifest
  `project_id_source` values, per-project `proj-<12-hex>` convention,
  `symlink_entry`/extension reject reasons — all from TASK-001/002.
- Produces: contract doc consumed by W5/W6 planning and future
  import-path decisions; consistency test is the ongoing guard.

## Discussion

(chưa có comment)

## Executor Report

EXECUTOR_MODEL: devin/swe-2

- `docs/AI_HANDOFF/inventory/w4-support-contract.md` — NEW. Per-platform
  resolver table (darwin/linux/win32, injected-platform boundary,
  host-FS probe vs target-path grammar), `proj-<12-hex>` layout +
  `project_id_source` precedence (project_key > project_root > 'unknown'),
  ownership + stage-off/`REDACTION_VERSION` invalidation rules, import
  single-prefix unwrap + full reject-reason map with real literals
  (`symlink_entry`, `unsafe_entry_name`, `unsupported_file_type`,
  `zip_bomb_suspected`, mixed-root → `unsafe_entry_name`, …), structural
  no-upload section, SPEC §6 unknowns carried.
- `tests/consistency/w4Support.test.js` — NEW, mirrors
  `w3Measurement.test.js`: symbol↔export existence, `test:` citations →
  real `it()`/`describe()` titles (39 citations), doc reason literals ↔
  source literals (`import.js`/`projector.js`/`paths.js`/`manifest.js` +
  `ioReason`), `project_id_source` vocabulary match, overclaim scan, and
  the **no-upload source scan** across all 6 `support/*.js` files.
- Counts pinned to reality: support.test.js 33 `it(`, import.test.js 34
  `it(` — doc claims recomputed by test, never hardcoded.

RED (doc absent — `mv` to /tmp, then restored):

```
 FAIL  tests/consistency/w4Support.test.js > w4-support-contract.md (G4 TASK-003) > exists and names implemented W4 symbols verbatim, each exported by its named file
AssertionError: docs/AI_HANDOFF/inventory/w4-support-contract.md missing: expected false to be true // Object.is equality
 FAIL  ... > every test-name citation resolves to a real it()/describe() in the named file
 FAIL  ... > reject/skip reason literals cited in the doc exist verbatim in the support sources
 FAIL  ... > project_id_source values in the doc match projector.js exactly
 FAIL  ... > makes no forbidden claim: no zero-loss/zero-cost/raw-path-allowed/unknown-as-0
 FAIL  ... > suite-size claims in the doc match real it( counts
      Tests  6 failed | 1 passed (7)
```

GREEN:

```
 ✓ tests/consistency/w4Support.test.js (7 tests)
      Tests  7 passed (7)
 ✓ tests/core/observability/support.test.js + import.test.js — 67 passed (no regression)
```

Uncommitted, per instructions.

## Reviewer Verdict

REVIEWER_MODEL: devin/swe-2
Override: EXECUTOR_MODEL == REVIEWER_MODEL (same-model review recorded per plan).

**APPROVED**

- Verification re-run: `yarn vitest run tests/consistency/w4Support.test.js` → 7/7 pass.
- Doc↔impl agreement is structural, not editorial: every `test:` citation resolves
  to a real `it()`/`describe()` title (≥10 enforced; ~65 present), 33 pinned
  reason literals verified verbatim in `support/*.js` + `internal.js`,
  `project_id_source` vocabulary matches `projector.js` exactly and invented
  values are rejected.
- No-upload scan is non-vacuous: 13 network-primitive patterns across all 6
  support source files; doc §7 correctly frames it as structural.
- Honesty guard real: overclaim regexes + `## 8` unknowns must stay `unknown`;
  suite-size claims recomputed, never hardcoded.
- Minor (non-blocking): OVERCLAIM patterns and the non-reason skip-list in the
  test are curated heuristics; a future doc could overclaim with unlisted
  phrasing — acceptable residual for a consistency guard.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C74 precedent). Reviewer independently re-ran Verification Commands.
