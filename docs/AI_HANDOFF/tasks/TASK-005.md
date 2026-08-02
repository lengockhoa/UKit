# TASK-005 — buildInstallPlan: a missing template for a non-selected item must not abort the install

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 Finding 5, §3 TASK-005

## Goal

`buildInstallPlan` stats the source template of every **non-selected** manifest item (to build the
auto-discovery exclusion list) with no error guard, so a template that is absent for a pack the user
does not even have kills the entire install with a bare `ENOENT` that does not name the item. Make
excluded items tolerant of a missing source, and make selected-item stat failures name the offender.

## Target Files

- `src/core/buildPlan.js` — the excluded-source loop (lines ~101-108) and the selected-item
  `fs.stat` try/catch (lines ~128-149).

### Reproduction (run this first, expect the bug)

```bash
node --input-type=module -e "
import fs from 'node:fs/promises'; import path from 'node:path'; import os from 'node:os';
const { buildInstallPlan } = await import('./src/core/buildPlan.js');
const tmp = await fs.mkdtemp(path.join(os.tmpdir(),'ukit-bp-'));
const templates = path.join(tmp,'templates'), project = path.join(tmp,'project');
await fs.mkdir(templates,{recursive:true}); await fs.mkdir(project,{recursive:true});
await fs.writeFile(path.join(templates,'keep.md'),'hello');
const manifest = { autoDiscoverTemplates:false, items:[
  { id:'keep',  type:'config', sourceTemplate:'keep.md',  targetPath:'keep.md',  mergeStrategy:'overwrite_with_backup', packs:['core'],     requires:[] },
  { id:'ghost', type:'config', sourceTemplate:'ghost.md', targetPath:'ghost.md', mergeStrategy:'overwrite_with_backup', packs:['frontend'], requires:[] },
]};
try {
  const plan = await buildInstallPlan({ manifest, stackContext:{ detectedPacks:['core'] }, templatesRoot:templates, variables:{}, projectRoot:project, selectedAdapterItemIds:null });
  console.log('OK entries:', plan.entries.map(e=>e.id));
} catch (e) { console.log('THREW:', e.code, '|', e.message); }
await fs.rm(tmp,{recursive:true,force:true});
"
```

Today prints `THREW: ENOENT | … stat '…/templates/ghost.md'`. After the fix: `OK entries: [ 'keep' ]`.

### Implementation notes

- Excluded loop: wrap `await fs.stat(sourcePath)` in try/catch; on `error?.code === 'ENOENT'`,
  `continue` (an excluded item only contributes an auto-discovery filter, so a missing source is
  harmless). Re-throw every other error code — a permission problem is still a real failure.
- Selected items: keep the existing `isRootGitignoreItem` ENOENT fallback exactly as it is. For every
  other stat failure, re-throw an `Error` whose message names the manifest item id and its
  `sourceTemplate`, with `{ cause: error }` (same pattern `writeFileAtomic` already uses in
  `fileOps.js`). A selected item with a missing template must still **fail loudly** — do not skip it.
- Do not change `safeResolve`, `walkDirectory`, the binary-extension set, auto-discovery behaviour,
  or the shape of `planEntries`.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `ignores a missing template for a non-selected item` | RED before fix (throws `ENOENT`); GREEN after — resolves, `plan.entries.map(e => e.id)` equals `['keep']` | the 2-item manifest from the reproduction above, `detectedPacks: ['core']` |
| 2 | edge | `a missing template for a SELECTED item still throws, naming the item` | rejects; `error.message` contains `ghost` and `ghost.md`; `error.cause.code === 'ENOENT'` | same manifest but `detectedPacks: ['core','frontend']` |
| 3 | happy | `the gitignore-root ENOENT fallback still works` | plan contains an entry `id: 'gitignore-root'` whose `renderedContent` is the fallback text (contains `node_modules/` and `.DS_Store`) and `sourcePath === null` | selected item `{ id:'gitignore-root', sourceTemplate:'.gitignore', targetPath:'.gitignore' }` with no `.gitignore` in templatesRoot |
| 4 | happy | `a normal plan with all templates present is unchanged` | both items appear; `renderedContent` matches the rendered template text; entry order preserved | 2 selected items, both templates present |
| 5 | edge | `a non-ENOENT stat failure on an excluded item still throws` | rejects (does not silently swallow); error is not an `ENOENT` | excluded item whose `sourceTemplate` path traverses through a **regular file** (yields `ENOTDIR`) |
| 6 | edge | `auto-discovery still skips files under an excluded item's directory when that directory exists` | with `autoDiscoverTemplates: true`, a file inside the excluded item's existing source dir is not added as an `auto:` entry | excluded item pointing at a real directory containing `inner.md` |

## Test Files

- `tests/core/buildPlan.test.js` — **new file**, owns all 6 cases. Build manifests inline (no
  dependency on `manifests/platform.full.yaml`) and use `mkdtemp` + `afterEach` cleanup, matching
  `tests/core/applyPlan.test.js`. Pass `variables: {}` — `renderTemplateString` handles it.

## Verification Commands

```bash
yarn test tests/core/buildPlan.test.js
yarn test tests/manifest/selectItems.test.js tests/manifest/validateManifest.test.js
yarn test tests/integration/installPipeline.test.js
yarn test:release-core
node ./bin/ukit diff
```

## Acceptance Criteria

- [ ] All 6 test cases PASS; case 1 was observed RED before the fix (RED output pasted into the
      Executor Report).
- [ ] The reproduction snippet prints `OK entries: [ 'keep' ]`.
- [ ] A selected item with a missing template still throws, and the message names the item id.
- [ ] `tests/integration/installPipeline.test.js` passes unmodified (real manifest + templates).
- [ ] `node ./bin/ukit diff` exits 0.
- [ ] `manifests/**` and `templates/**` are untouched.
- [ ] `yarn test:release-core` green.
- [ ] Only `src/core/buildPlan.js` and `tests/core/buildPlan.test.js` appear in
      `git status --porcelain`.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

This is not hypothetical: `templates/.gitignore` is stripped from the published npm tarball (which is
exactly why `isRootGitignoreItem` exists as an ENOENT fallback in the selected branch). The excluded
branch never got the same treatment, so the same class of packaging gap becomes a hard install
failure for anyone whose pack set filters the item out. Reproduced with the snippet above.

→ @executor: the asymmetry is the point — excluded items **skip quietly**, selected items **fail
loudly with a better message**. Do not make selected items skip; see the rejected alternative in
PLAN.md §3 (silent partial installs are worse than a loud packaging error).

→ @reviewer: case 5 guards against the executor over-broadening the catch to `catch {}`.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
