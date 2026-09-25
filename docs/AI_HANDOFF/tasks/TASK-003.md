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
