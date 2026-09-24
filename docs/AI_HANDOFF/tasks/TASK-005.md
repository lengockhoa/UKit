# TASK-005 — unic-decision config binding: modelRoles.decision

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W0)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 UD-FR02, §9, §12; §14 (binding default)
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Make `unic-decision` a first-class omp capability lane: add `decision: unic-decision` to `modelRoles` in both config copies with load-bearing comments (pointing at TASK-001's guide), update the rendered overlay note, and keep every consistency suite green.

## Target Files

- `.omp/config.yml` — add `decision: unic-decision` under `modelRoles` + comment block
- `template_project/.omp/config.yml` — same addition (template is source of truth; the two copies must stay in sync per `tests/consistency/configDocsSync.test.js` conventions)
- `template_project/instructions/overlays/omp-rules.md` — extend the modelRoles note: `decision` is a capability lane (like `vision`), maps to the LOCAL JEV/Lava typed-decision model, see `docs/pstack/UNIC_DECISION_GUIDE.md`

## Progress

<!-- milestone entries per template format -->

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | both config copies carry the role | YAML-parse both `.omp/config.yml` files: `modelRoles.decision === 'unic-decision'` in each; three cost tiers + `vision` unchanged | file read |
| 2 | edge | comment block survives | `modelRoles` block retains its explanatory comments (at minimum the `decision` capability-lane note); aliases lite/code/smart untouched | text assertions |
| 3 | regression | merge union semantics | `mergeOmpConfig(existingText, renderedText)` where existing lacks `decision` but rendered has it → merged output contains `decision` AND all existing user roles (per-key union, `src/core/ompConfigMerge.js:168`); render idempotency invariant for template-matching installs still holds | existing `tests/core/ompConfigMerge.test.js` patterns |
| 4 | regression | render check | `yarn docs:render:check` exits 0 (overlay edit rendered correctly into root AGENTS/CLAUDE surfaces) | repo state |

## Test Files

- `tests/consistency/ompModelRolesDecision.test.js` (new) — cases 1-3 (case 3 modeled on existing `tests/core/ompConfigMerge.test.js` fixtures)

## Verification Commands

```bash
yarn vitest run tests/consistency/ompModelRolesDecision.test.js
yarn vitest run tests/core/ompConfigMerge.test.js
yarn vitest run tests/consistency/ompAgentParity.test.js
yarn docs:render:check
yarn docs:render --write
```

(If `docs:render:check` fails after the overlay edit, run `yarn docs:render --write` once to regenerate rendered surfaces, then re-run the check.) Lint/typecheck: N/A.

## Acceptance Criteria

- [ ] `modelRoles.decision: unic-decision` present in BOTH config copies; cost tiers + vision untouched.
- [ ] Overlay note renders; `docs:render:check` green.
- [ ] New + existing omp config/merge/parity suites all PASS.
- [ ] No literal model vendor names substituted for the alias.

## Dependencies

- (none — TASK-001's guide is referenced by comment text only; both are W0, file-disjoint)

## Interfaces

- Consumes: `mergeOmpConfig(existingText, renderedText)` (existing export, regression target only)
- Produces: `modelRoles.decision` key (consumed by omp agents as `@decision` role binding; documented surface for TASK-001's guide and future decision-plane tasks).

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: `.omp/config.yml` and `template_project/.omp/config.yml` are near-identical copies — keep them byte-synced for the modelRoles block. The `handoff-model-guard.sh` tierOf mapping (@slow→smart etc.) is NOT extended: `@decision` is a capability lane, not a handoff tier — do not add it to tier maps.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
