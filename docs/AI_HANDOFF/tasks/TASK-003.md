# TASK-003 — mergeOmpConfig: per-key modelRoles union + addedModelRoleKeys report

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004; §8; §10; §11 rows 5-7
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Upgrade `mergeOmpConfig`'s `modelRoles` handling from whole-block preserve (which never delivers new template role keys to existing installs) to a per-key union: existing entries win verbatim, rendered keys absent from existing are appended — so `smol`/`default`/`slow` reach C35-era installs while user-owned roles (`advisor`, custom overrides) are preserved.

## Target Files

- `src/core/ompConfigMerge.js` — replace §7.3 block:
  - Parse `existing.modelRoles` and `rendered.modelRoles` (both via already-parsed YAML objects).
  - If existing has a plain-object `modelRoles`: merged map = `{...existing.modelRoles}`, then for each `[k,v]` of rendered map absent in existing, `merged[k]=v`; collect added keys into `report.addedModelRoleKeys` (new field, `string[]`, default `[]`).
  - Regenerate the block in the rendered text via `YAML.stringify(merged, {indent:2})` lines under a `modelRoles:` line, replacing the rendered `modelRoles` span (reuse `extractScalarMapSpan` for the span bounds). Rendered header comments above the block survive (they precede `modelRoles:`). Known limitation (document in code comment + SPEC §10 edge cases): user comments *inside* the existing `modelRoles` block are dropped on regeneration — values are preserved, comment text is not.
  - If existing lacks `modelRoles` or it's not a map: leave rendered block untouched; `preservedModelRoles` stays false.
  - `report.preservedModelRoles = true` whenever an existing map was merged (unchanged semantics).
  - Update `emptyReport()` to include `addedModelRoleKeys: []`.
- `tests/core/ompConfigMerge.test.js` — update `RENDERED` fixture to the FR-001 7-key map; update case-3 expectations (PRESERVE_FIXTURE now gains smol/default/slow; `smart: my-model` still preserved; extras kept); add new cases below.

## Progress

(executor appends milestones here)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | merge(C35-shape existing, new RENDERED) adds smol/default/slow with UNIC values; all existing keys preserved | parsed map has 4 old + 3 new keys; `report.addedModelRoleKeys` = `['smol','default','slow']` | LEGACY/C35-shape fixture |
| 2 | edge | user override `default: my-model` is preserved; `smol`/`slow` still added | `parsed.modelRoles.default === 'my-model'`, `smol === 'unic-lite'` | fixture with `default: my-model` |
| 3 | edge | idempotent: merge(merge(x)) === merge(x); second pass `addedModelRoleKeys` empty | `second.text === first.text`; `second.report.addedModelRoleKeys` = `[]` | output of case 1 |
| 4 | edge | user-owned aux role (`advisor: x`) in existing preserved verbatim | `parsed.modelRoles.advisor === 'x'` | fixture with advisor key |
| 5 | regression | existing case-3 assertions still pass with new 7-key RENDERED | suite green | updated fixtures |
| 6 | edge | header comments above the `modelRoles:` line survive regeneration; in-block comments dropped (documented limitation, not asserted) | output retains header comment lines | fixture with header + in-block comments |

## Test Files

- `tests/core/ompConfigMerge.test.js` — fixtures + new cases.

## Verification Commands

```bash
yarn test tests/core/ompConfigMerge.test.js
yarn test   # wave-boundary regression net
```

## Acceptance Criteria

- [ ] Per-key union implemented; `report.addedModelRoleKeys` populated correctly.
- [ ] All 6 test cases PASS with RED evidence for new cases.
- [ ] In-block user-comment drop documented as known limitation (code comment + SPEC §10); header comments preserved.
- [ ] Idempotency preserved; no regression in approval/patterns/top-level splice behavior.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — rendered fixture in the test file mirrors SPEC FR-001 shape; no file conflict with TASK-001 (test file is self-contained).

## Interfaces

- Consumes: rendered `modelRoles` map shape per SPEC FR-001 (fixture inline, not imported from template).
- Produces: `mergeOmpConfig(existingText, renderedText) → { text, report }` where `report.addedModelRoleKeys: string[]`; output `.omp/config.yml` with merged `modelRoles` block.

---

## Discussion

(chưa có comment)

---
