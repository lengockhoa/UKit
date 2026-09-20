# TASK-002 — `{{compact.autoCompactWindow}}` literal: root cause + repair

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-002, §10, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Find why the literal `{{compact.autoCompactWindow}}` persists in live
`.omp/config.yml:128` through install/update, fix the source pipeline so
rendered artifacts can never retain a resolvable `{{...}}` literal, repair
the live file via the proper install path, and add a "no unresolved tokens
in rendered artifacts" test.

## Target Files

- `src/core/ompConfigMerge.js` — unresolved-token detection/repair +
  `unresolvedTokens: string[]` report field
- `src/core/diffPlan.js` — surface the new report field if needed
- `src/render/renderTemplate.js` or `src/core/buildPlan.js` — only if root
  cause lives in the render lane (renderedContent reaching diffPlan
  unrendered)
- `tests/core/ompConfigMerge.test.js` — extend
- `tests/manifest/c38RenderedTokens.test.js` — new, artifact-level scan
- live `.omp/config.yml` — healed by a real `yarn ukit install` run (not a
  hand-edit presented as the fix)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `merge repairs known-var literal in existing` | existing `thresholdTokens: {{compact.autoCompactWindow}}` → merged text has numeric value; `report.unresolvedTokens` empty for it | existing text w/ literal + rendered template |
| 2 | edge | `unknown token reported, never fabricated` | existing `{{bogus.key}}` → listed in report, text keeps literal or flag marks it — value never invented | fixture w/ unknown token |
| 3 | edge | `render output of full manifest has zero {{ tokens` | every text renderedContent lacks `{{` | buildInstallPlan fixture |
| 4 | regression | `live .omp/config.yml healed by install` | after `yarn ukit install`, file contains number, `.bak` kept | repo live state |

## Test Files

- `tests/core/ompConfigMerge.test.js` (extend)
- `tests/manifest/c38RenderedTokens.test.js` (new)

## Verification Commands

```bash
yarn test tests/core/ompConfigMerge.test.js tests/manifest/c38RenderedTokens.test.js
yarn ukit install && ! grep -n '{{' .omp/config.yml
yarn test
```

## Acceptance Criteria

- [ ] Root cause named in Executor Report (which lane let the literal persist).
- [ ] `unresolvedTokens` report field exists and is surfaced on install.
- [ ] Live `.omp/config.yml` contains no `{{` after real install.
- [ ] All Test Cases PASS; full `yarn test` green at wave boundary.

## Dependencies

- (none) — but TASK-003 touches `templates/.omp/config.yml` and
  `buildVariables.js`; keep this task's edits inside merge/diff/render-lane
  so W2 stays clean.

## Interfaces

- Consumes: (none)
- Produces: `mergeOmpConfig` report gains `unresolvedTokens: string[]` —
  consumed by TASK-006 doctor (unrendered-token FAIL class) and TASK-007
  matrix case.

---

## Discussion

### 2026-09-20 · planner · claude-sonnet-4-6
Root-cause hypotheses ranked: (1) renderedContent for `.omp/config.yml`
reaches diffPlan unrendered in some lane; (2) merge preserves a
literal-bearing user value; (3) apply path wrote raw template once and
merge then saw identical text. `renderTemplateString` returns unknown
tokens verbatim — check whether `compact.autoCompactWindow` was absent
from `buildTemplateVariables` at the writing version, and whether merge
output `===` existing caused a skip. Executor must name the actual
mechanism with a reproducing RED test before fixing.

---

