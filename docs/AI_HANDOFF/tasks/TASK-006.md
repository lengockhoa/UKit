# TASK-006 — uninstall: report out-of-scope tracked paths on real runs, not only `--dry-run`

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 Finding 6, §3 TASK-006

## Goal

`uninstall.js:169-171` warns about skipped paths only when `dryRun` is true. A real `ukit uninstall`
therefore leaves tracked-but-out-of-scope files on disk in total silence and reports success. Warn in
both modes — but only for the genuinely suspicious skips, because the same `skipped` array is also
fed by a benign case (files covered by a tracked symlink that is removed with its parent).

## Target Files

- `src/core/uninstall.js` — split the `skipped` array into two, and move the warning out of the
  `dryRun` guard. Deletion behaviour must not change.

### Reproduction (run this first, expect the bug)

```bash
node --input-type=module -e "
import fs from 'node:fs/promises'; import path from 'node:path'; import os from 'node:os';
const { uninstallUkit } = await import('./src/core/uninstall.js');
const root = await fs.mkdtemp(path.join(os.tmpdir(),'ukit-uninst-'));
const metaDir = path.join(root,'.claude','ukit','.ukit');
await fs.mkdir(metaDir,{recursive:true});
await fs.mkdir(path.join(root,'src'),{recursive:true});
await fs.writeFile(path.join(root,'src','user.js'),'user code');
await fs.writeFile(path.join(metaDir,'install.json'), JSON.stringify({ tool:'ukit', files:[{p:'src/user.js',t:'file'},{p:'CLAUDE.md',t:'file'}] }));
await fs.writeFile(path.join(root,'CLAUDE.md'),'x');
const warns=[]; const orig=console.warn; console.warn=(...a)=>warns.push(a.join(' '));
await uninstallUkit({ projectRoot: root, dryRun: false });
console.warn = orig;
console.log('warned:', warns.length);
console.log('user file survived:', await fs.stat(path.join(root,'src','user.js')).then(()=>true,()=>false));
await fs.rm(root,{recursive:true,force:true});
"
```

Today prints `warned: 0` (the out-of-scope `src/user.js` is silently ignored). After the fix:
`warned: 1`, and `user file survived: true` in both cases.

### Implementation notes

- Replace `const skipped = []` with two arrays:
  - `invalidPaths` — pushed at the `!isAllowedProjectPath(normalizedRelative)` site (line ~139-141).
    These indicate forged, hand-edited or corrupt metadata.
  - `linkChildPaths` — pushed at the `isUnderTrackedLinkPath` site (line ~161-163). Expected and
    benign: the parent link is removed anyway.
- Warn when `invalidPaths.length > 0`, in **both** dry-run and real runs. Keep the existing message
  prefix (`[UKit] Skipping invalid uninstall paths from install metadata:`) so existing muscle memory
  and any log scraping keep working. Never warn for `linkChildPaths`.
- Do not change `ALLOWED_UNINSTALL_PREFIXES`, `isAllowedProjectPath`, the fallback path list, the
  return shape (`{ removed, attempted, wasInstalled, wouldRemove? }`), or which paths get deleted.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `warns about out-of-scope tracked paths on a real (non-dry) run` | RED before fix (`console.warn` not called); GREEN after — warn called once, message contains `src/user.js` | `install.json` = `{ tool:'ukit', files:[{p:'src/user.js'},{p:'CLAUDE.md'}] }`, both files present, `dryRun: false` |
| 2 | happy | `out-of-scope paths are still not deleted` | `src/user.js` still exists after the uninstall; `CLAUDE.md` is gone | same fixture as #1 |
| 3 | edge | `does not warn when the only skips are children of a tracked link` | `console.warn` is never called with the "invalid uninstall paths" message | `files: [{p:'.codex/skills', t:'link'}, {p:'.codex/skills/a.md', t:'file'}]` |
| 4 | edge | `does not warn when nothing is skipped` | `console.warn` not called with that message | `files: [{p:'CLAUDE.md', t:'file'}]` |
| 5 | happy | `dry-run still warns (existing behaviour preserved)` | warn called; `removed === 0`; `wouldRemove` is returned and non-empty | fixture from #1 with `dryRun: true` |
| 6 | edge | `a forged install.json without tool:'ukit' is still refused` | returns `{ removed: 0, attempted: 0, wasInstalled: false }`; no warning; no file deleted | `install.json` = `{ tool: 'not-ukit', files:[{p:'CLAUDE.md'}] }` |

Capture warnings with `vi.spyOn(console, 'warn')` and restore in `afterEach`.

## Test Files

- `tests/core/uninstall.test.js` — extend the existing file with a
  `describe('uninstallUkit — skipped path reporting')` block. Do not modify existing test cases and do
  not touch `tests/cli/uninstall.test.js`.

## Verification Commands

```bash
yarn test tests/core/uninstall.test.js
yarn test tests/cli/uninstall.test.js
yarn test:release-core
```

## Acceptance Criteria

- [ ] All 6 test cases PASS; case 1 was observed RED before the fix (RED output pasted into the
      Executor Report).
- [ ] The reproduction snippet prints `warned: 1` and `user file survived: true`.
- [ ] A normal uninstall of a healthy install prints **no** warning (case 4).
- [ ] The set of deleted paths is unchanged — `tests/cli/uninstall.test.js` passes unmodified.
- [ ] Return shape unchanged.
- [ ] `yarn test:release-core` green.
- [ ] Only `src/core/uninstall.js` and `tests/core/uninstall.test.js` appear in
      `git status --porcelain`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

The naive fix — deleting `&& dryRun` — is wrong, and that is the whole substance of this task. The
`skipped` array is written at two sites with opposite meanings: one is "this path is not something
UKit is allowed to touch" (worth shouting about), the other is "this path lives under a symlink we are
about to remove anyway" (routine). Merging them would make every legacy uninstall print a scary
warning. Case 3 exists specifically to catch that mistake.

→ @executor: keep the existing message text; only its trigger condition changes.

→ @reviewer: verify that no deletion behaviour moved — this task is reporting-only.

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

RED (before fix, running new test case 1 alone among the full new describe block):
```
 ❯ tests/core/uninstall.test.js (38 tests | 1 failed) 77ms
   × uninstallUkit — skipped path reporting > warns about out-of-scope tracked paths on a real (non-dry) run 6ms
     → expected "warn" to be called 1 times, but got 0 times
 FAIL  tests/core/uninstall.test.js > uninstallUkit — skipped path reporting > warns about out-of-scope tracked paths on a real (non-dry) run
AssertionError: expected "warn" to be called 1 times, but got 0 times
 Test Files  1 failed (1)
      Tests  1 failed | 37 passed (38)
```
(Cases 2-6 were already GREEN pre-fix since they exercise pre-existing behaviour; only case 1 — the
real-run warning — reproduced the bug and was RED as expected.)

GREEN (after fix):
```
$ yarn test tests/core/uninstall.test.js
 ✓ tests/core/uninstall.test.js (38 tests) 77ms
 Test Files  1 passed (1)
      Tests  38 passed (38)
```

```
$ yarn test tests/cli/uninstall.test.js
 ✓ tests/cli/uninstall.test.js (8 tests) 4ms
 Test Files  1 passed (1)
      Tests  8 passed (8)
```

```
$ yarn test:release-core
 Test Files  48 passed (48)
      Tests  736 passed (736)
```

Reproduction snippet (from task spec) output:
```
warned: 1
user file survived: true
```

`git status --porcelain`:
```
 M src/core/uninstall.js
 M tests/core/uninstall.test.js
```

Status: PASS
Note: none

## Reviewer Verdict
VERDICT: approved
REVIEWER_MODEL: claude-opus-5 (config handoff.reviewer.model = unic-smart)
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS (core/uninstall 38/38, cli/uninstall 8/8, test:release-core 52 files / 765 tests, repro prints `warned: 1` / `user file survived: true` and `CLAUDE.md` is removed)
FINDINGS:
  critical: none
  important: none
  minor: none
NEXT_STATUS_FOR_INDEX: done
NOTES: Reporting-only as required — diff touches only the two array declarations, the two push sites and the warn condition; `regularPaths`/`linkPaths` construction, `ALLOWED_UNINSTALL_PREFIXES`, `isAllowedProjectPath` and the return shape are byte-identical, and `tests/cli/uninstall.test.js` passes unmodified. Warning text preserved verbatim; `linkChildPaths` never warns (case 3).
