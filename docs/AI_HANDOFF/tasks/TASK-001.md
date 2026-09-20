# TASK-001 — OpenCode residual verification + stale audit row record

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, §12
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Verify the C37 OpenCode removal (shipped 2.7.2) is complete: run a
case-insensitive `opencode` inventory, classify every hit as keeper or
residual, remove any residual the C37 sweep missed, and extend the
no-regression test so residual classes fail. Record the audit's stale
opencode rows (`bash."*":"ask"` §4, §6, §8) in Discussion — the audit report
itself is dated history and is NOT edited.

## Target Files

- `tests/manifest/c37OpencodeRemoval.test.js` — extend, or create
  `tests/manifest/c38OpencodeResidual.test.js` (executor's choice; one file)
- Any residual source/template/doc hits the inventory surfaces (dead
  references only — never keeper files like `src/core/opencodeSteer.js`,
  its consumers `status.js`/`doctor.js`/`runInstallPipeline.js`/
  `uninstall.js`/`ensureGitignore.js`, `templates/.gitignore`, historical
  `docs/` entries, archive)

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `inventory classifies every live opencode hit` | every hit lands in an explicit keeper allowlist; classification table has zero unclassified | repo scan of src/templates/scripts/tests/docs minus node_modules/.git/archive |
| 2 | edge | `zero-hit inventory still passes` | empty hit list → pass, no crash | fixture dir with no matches |
| 3 | edge | `seeded residual outside allowlist fails` | a planted `opencode` ref in a live src/templates path → test RED | fixture/seeding mechanism |
| 4 | regression | `known keeper surfaces still present` | opencodeSteer + consumers + c37 test exist and are referenced | repo state |

## Test Files

- `tests/manifest/c38OpencodeResidual.test.js` (new) or extension of
  `tests/manifest/c37OpencodeRemoval.test.js` — inventory + classification.

## Verification Commands

```bash
rg -i opencode src/ templates/ scripts/ tests/ docs/ --glob '!docs/AI_HANDOFF/archive/**' -l
yarn test tests/manifest/c38OpencodeResidual.test.js tests/manifest/c37OpencodeRemoval.test.js
yarn test
```

## Acceptance Criteria

- [ ] Inventory output pasted in Executor Report; every hit classified.
- [ ] Residuals (if any) removed; zero remain.
- [ ] Test Cases all PASS; full `yarn test` green at wave boundary.
- [ ] Stale audit rows recorded in Discussion below.

## Dependencies

- (none) — runs same wave as TASK-002.
- **W1 disjoint guard (PLAN §2):** verify-only inside TASK-002-owned paths
  (`src/core/ompConfigMerge.js`, `src/core/diffPlan.js`, `src/render/**`).
  Residuals found there → record in Report/Discussion, defer edit to W2+;
  do NOT edit in-wave. Same rule for any wave-mate-owned file.

## Interfaces

- Consumes: (none)
- Produces: keeper allowlist list (in test file) that TASK-007 matrix may
  reference for boundary marking; `unresolved` count contract = 0.

---

## Discussion

### 2026-09-20 · planner · claude-sonnet-4-6
Stale audit rows to record (do NOT re-remove — C37 shipped this):
- §4 row `opencode bash."*": "ask"` catch-all — file deleted in C37.
- §6 `needs_breakdown` opencode row — superseded.
- §8 C35 deferral row (`flip to allow requires deny-set expansion`) — moot,
  surface no longer exists.
Known residual suspects to check: `src/core/opencodeSteer.js` consumer list
completeness, `.gitignore` keepers, `uninstall.js` cleanup, docs sweeps the
C37 test may not cover.

---

