# TASK-002 — install summary: count permission-denied skips against the action they actually cancelled

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 Finding 2, §3 TASK-002

## Goal

`applyDiffResults` returns one flat `skippedUpdates` counter that it increments for skipped
**creates** as well as skipped **updates**; `runInstallPipeline` then subtracts the whole thing from
`summary.update`. A fresh install with one permission-denied link create reports
`{ create: 3, update: -1, skip: 1 }` — a negative count shown to the user and persisted into
`install.json`. Break the counter down by planned action and subtract from the right bucket.

## Target Files

- `src/core/applyPlan.js` — return `skippedByAction: { create, update }` in addition to the existing
  `skippedUpdates` total. There are three increment sites (link-update refused, link-create/update
  permission denied, TCC-denied file write) plus the backup-failure site; each already has
  `entry.action` in scope.
- `src/core/runInstallPipeline.js` — replace the `plannedSummary.update - skippedUpdates` adjustment
  (lines ~296-303) with a per-bucket adjustment.

### Reproduction (run this first, expect the bug)

```bash
node --input-type=module -e "
import { summarizeDiff } from './src/core/report.js';
const planned = summarizeDiff([{action:'create'},{action:'create'},{action:'create'}]);
const skippedUpdates = 1; // one link create denied by EPERM
console.log('planned ', planned);
console.log('adjusted', {...planned, update: planned.update - skippedUpdates, skip: planned.skip + skippedUpdates});
"
```

Today prints `adjusted { create: 3, update: -1, unchanged: 0, skip: 1 }`.

### Implementation notes

- Keep `skippedUpdates` in the return shape (total across both buckets) so nothing else breaks;
  `runInstallPipeline` is currently the only consumer.
- New adjustment: `create: planned.create - skippedByAction.create`,
  `update: planned.update - skippedByAction.update`, `skip: planned.skip + skippedUpdates`.
  Keep the "no skips → return `plannedSummary` object untouched" shortcut.
- Invariant to preserve: `create + update + unchanged + skip === diffResults.length`, and no count is
  ever negative.
- Do not change which entries are skipped, the warning messages, or the `writes` array shape.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `a denied link create is subtracted from create, not update` | RED before fix (`update: -1`); GREEN after — `{ create: 2, update: 0, unchanged: 0, skip: 1 }`, no negative value | 3 diff entries all `action: 'create'`; one is a `type: 'link'` whose `createDirectoryLink` throws `EACCES` |
| 2 | happy | `a denied link update is subtracted from update` | `{ create: 0, update: 0, unchanged: 0, skip: 1 }` | 1 diff entry `action: 'update'`, `type: 'link'`, target is a real directory containing user content (existing skip path) |
| 3 | happy | `zero skips leaves the planned summary untouched` | adjusted summary deep-equals `summarizeDiff(diffResults)`; `skippedByAction` is `{ create: 0, update: 0 }` | 2 plain file entries, both writable |
| 4 | edge | `mixed create + update skips land in their own buckets` | `create` −1 and `update` −1, `skip` +2, `skippedUpdates === 2` | one denied link create + one refused link update in the same run |
| 5 | edge | `counts always sum back to the number of diff entries` | `create + update + unchanged + skip === diffResults.length` for every case above | assert as a shared helper across cases 1–4 |
| 6 | happy | `applyDiffResults still returns the same writes for a clean run` | `writes` contains one entry per successfully written file, unchanged `{ id, targetPath, action, type }` shape | 2 plain file creates |

Force the `EACCES` path with a temp dir made unwritable (`fs.chmod(dir, 0o500)`, restored in
`afterEach`), or by pointing `targetPath` at a path whose parent is a regular file. Skip case 1 on
`process.platform === 'win32'` and when running as root (`process.getuid?.() === 0`), where chmod does
not deny.

## Test Files

- `tests/core/installSummaryAccounting.test.js` — **new file**, owns all 6 cases. Uses `mkdtemp` +
  `afterEach` cleanup like `tests/core/applyPlan.test.js`. Do **not** edit
  `tests/core/applyPlan.test.js` (it is only run as a regression guard).

## Verification Commands

```bash
yarn test tests/core/installSummaryAccounting.test.js
yarn test tests/core/applyPlan.test.js
yarn test tests/integration/installPipeline.test.js
yarn test:release-core
node ./bin/ukit diff
```

## Acceptance Criteria

- [ ] All 6 test cases PASS; case 1 was observed RED before the fix (RED output pasted into the
      Executor Report).
- [ ] `applyDiffResults` returns `{ writes, skippedUpdates, skippedByAction }`; `skippedUpdates`
      still equals `skippedByAction.create + skippedByAction.update`.
- [ ] No summary field can be negative for any combination of skips.
- [ ] `tests/core/applyPlan.test.js` and `tests/integration/installPipeline.test.js` pass unmodified.
- [ ] `node ./bin/ukit diff` exits 0 and prints no negative count.
- [ ] `yarn test:release-core` green.
- [ ] Only `src/core/applyPlan.js`, `src/core/runInstallPipeline.js` and
      `tests/core/installSummaryAccounting.test.js` appear in `git status --porcelain`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

The bug is a mismatch between where the counter is *incremented* (any skipped entry) and where it is
*applied* (always `update`). Both permission-denied sites in `applyPlan.js` can fire on `create`
entries: `createDirectoryLink` at line ~43 and the TCC-protected `writeFileAtomic` at line ~104 — the
latter guarded by `isTccProtectedPath`, which matches new `.codex/` and `.antigravity/` files on a
first install.

→ @executor: the backup-failure site (line ~80) is genuinely update-only, so it belongs in the
`update` bucket. Do not "simplify" by deriving the buckets from `writes` — unchanged/skip entries
never reach `writes`, so that reconstruction is lossy. See §3 of PLAN.md for the rejected alternative.

→ @reviewer: the tightest single check is invariant #5 — the four counts must sum to
`diffResults.length` in every scenario.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer
Verification Output:

RED (before fix, ran against stashed/original applyPlan.js + runInstallPipeline.js):
```
 × a denied link create is subtracted from create, not update
   → expected undefined to deeply equal { create: 1, update: +0 }
 × a denied link update is subtracted from update
   → expected undefined to deeply equal { create: +0, update: 1 }
 × zero skips leaves the planned summary untouched
   → expected undefined to deeply equal { create: +0, update: +0 }
 × mixed create + update skips land in their own buckets
   → expected undefined to deeply equal { create: 1, update: 1 }
 × counts always sum back to the number of diff entries
   → adjustSummaryForSkips is not a function
 Test Files  1 failed (1)
      Tests  5 failed | 1 passed (6)
```

GREEN (after fix): `yarn test tests/core/installSummaryAccounting.test.js`
```
 ✓ tests/core/installSummaryAccounting.test.js (6 tests) 14ms
 Test Files  1 passed (1)
      Tests  6 passed (6)
```

`yarn test tests/core/applyPlan.test.js`
```
 ✓ tests/core/applyPlan.test.js (3 tests) 8ms
 Test Files  1 passed (1)
      Tests  3 passed (3)
```

`yarn test tests/integration/installPipeline.test.js`
```
 ✓ tests/integration/installPipeline.test.js (124 tests) 26994ms
 Test Files  1 passed (1)
      Tests  124 passed (124)
```

`yarn test:release-core`
```
 Test Files  49 passed (49)
      Tests  736 passed (736)
 Duration  27.49s
```

`node ./bin/ukit diff`
```
[UKit] Summary: create=208, update=0, unchanged=5, skip=13
[UKit] Providers: unic=true, all=true
EXIT CODE: 0
```
No negative counts anywhere in the summary.

Status: PASS
Note: none

## Reviewer Verdict
VERDICT: approved_minor
REVIEWER_MODEL: claude-opus-5 (config handoff.reviewer.model = unic-smart)
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS (installSummaryAccounting 6/6, applyPlan 3/3, installPipeline 124/124, test:release-core 52 files / 765 tests, `node ./bin/ukit diff` exit 0 → create=0, update=4, unchanged=208, skip=14, no negative count)
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/core/installSummaryAccounting.test.js:39-41,115-117 — cases 1 and 4 bail out with a bare `return` when chmod cannot deny (root / win32), so they report GREEN while asserting nothing. `it.skipIf(!canDenyWithChmod)` would make the skip visible in CI output.
    - src/core/runInstallPipeline.js:56-67 — `adjustSummaryForSkips` is exported purely for the test; fine, but if a future caller passes `skippedUpdates > 0` with `skippedByAction` undefined the `?? 0` fallbacks keep create/update intact while `skip` still grows, silently breaking the sum invariant. A single `skippedByAction` required-arg assumption (or deriving the total from the buckets) would be tighter.
NEXT_STATUS_FOR_INDEX: done
NOTES: Bucket split is correct at all four increment sites; the backup-failure site is hard-coded to `update` per the planner note. Invariant `create+update+unchanged+skip === diffResults.length` verified in every scenario and no count can go negative.
