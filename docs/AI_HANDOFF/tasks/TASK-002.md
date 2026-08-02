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
