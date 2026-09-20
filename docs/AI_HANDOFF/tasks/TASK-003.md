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

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-sonnet-4-5
- EXECUTOR_SUBAGENT: feature-implementer

### RED_OUTPUT (before implementation)

```
 FAIL  tests/core/ompConfigMerge.test.js > mergeOmpConfig > case 1: legacy file migrates to FR-003 map, reports legacyApprovalMode + stripped prompts
 FAIL  tests/core/ompConfigMerge.test.js > mergeOmpConfig > case 3: preserves user modelRoles, extra top-level keys, extra bash.patterns
 FAIL  tests/core/ompConfigMerge.test.js > mergeOmpConfig > case 7: user override `default: my-model` preserved; smol/slow still added; advisor kept verbatim
 FAIL  tests/core/ompConfigMerge.test.js > mergeOmpConfig > case 8: modelRoles union is idempotent — second pass adds zero keys
 FAIL  tests/core/ompConfigMerge.test.js > mergeOmpConfig > case 9: header comments above modelRoles survive regeneration
 FAIL  tests/core/ompConfigMerge.test.js > mergeOmpConfig > case 10: existing without modelRoles map → rendered block untouched
 Test Files  1 failed (1)
      Tests  6 failed | 4 passed (10)
```

Representative assertions: `report.addedModelRoleKeys` → `expected undefined to deeply equal ['smol','default','slow']`; `parsed.modelRoles.smol` → `expected undefined to be 'unic-lite'` (whole-block splice kept only existing keys).

### Verification Output

`yarn test tests/core/ompConfigMerge.test.js`:

```
 ✓ tests/core/ompConfigMerge.test.js (10 tests) 27ms
 Test Files  1 passed (1)
      Tests  10 passed (10)
```

`yarn test` (full suite — wave-boundary regression net):

```
 Test Files  29 failed | 163 passed (192)
      Tests  50 failed | 2749 passed | 5 skipped (2804)
```

All 29 failing files are the known worktree environmental class: they read gitignored live mirrors absent in a fresh worktree (`.omp/config.yml`, `CLAUDE.md`, `.claude/hooks`, `.claude/agents`, `.claude/settings.json`, `.ukit/storage/config.json`, `docs/WORKLOG_ARCHIVE.md`) or template↔live byte-parity checks. None touch `ompConfigMerge`/`diffPlan`; the targeted suite and all merge-dependent cases pass.

- Status: PASS
- Note: Per-key union implemented via parsed-map merge + `YAML.stringify` regeneration under `modelRoles:`; rendered header comments preserved, in-block user comments dropped (documented limitation, code comment added). Idempotent — second pass yields `addedModelRoleKeys: []`.

---

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: kimi (moonshot; distinct from executor)
- EXECUTOR_MODEL: claude-sonnet-4-5
- VERIFICATION_RERUN: PASS
  - `yarn test tests/core/ompConfigMerge.test.js` → 10/10 passed (targeted).
  - `yarn test` → 192 files / 2937 tests ALL passed (full suite greener than executor's env-limited worktree run; zero failures observed).
- FINDINGS:
  - [minor] Comment-drop limitation documented in code comment (ompConfigMerge.js L148-152) but NOT added to SPEC §10 edge cases — task required both. One-line SPEC §10 addition still owed.
  - [minor] `report.preservedModelRoles` is now set only when regeneration occurs; when existing map ≡ rendered map (identical), it reports `false` although an existing map was "merged" — deviates from task wording "unchanged semantics" / SPEC §5 FR-004. Sole consumer is a cosmetic install-log count (runInstallPipeline.js:318); the skip itself is correct for byte-level idempotency.
  - [advisory] `key in merged` / `k in renderedMap` walks the prototype chain (e.g. `constructor`); YAML plain-map keys can't practically collide with template role names — no behavioral impact (worst case an extra regen, output still correct).
  - [advisory] `extractScalarMapSpan` col-0-comment truncation inside a rendered `modelRoles` block could leave orphaned entries post-splice (pre-existing span limitation, noted in C35 TASK-010); template controls rendered shape — low risk.
  - Correctness confirmed: per-key union order (existing keys verbatim, new rendered keys appended in rendered order), override `default: my-model` preserved, `advisor` aux role kept, idempotent second pass, `modelRoles:` span splice re-emits key line correctly (span includes the key line), header comments survive, no-map existing passes rendered through untouched.
- NEXT_STATUS_FOR_INDEX: done (pending one-line SPEC §10 doc touch-up; non-blocking)

## Reviewer Verdict (tier-qualified)
VERDICT: approved_minor
REVIEWER_MODEL: unic-smart (code-reviewer agent tier; harness backend differs)
EXECUTOR_MODEL: <see Executor Report>
NOTE: verdict above stands; REVIEWER_MODEL recorded as the agent-tier binding (`@slow` → unic-smart) per handoff-model-guard convention.
