# PLAN — Cycle 5: core install/uninstall pipeline correctness audit

- Cycle: 5   Date: 2026-08-02   Base: `main`
- Planner: handoff-planner (Phase 1)
- Scope root: `src/core/**` (the install → plan → diff → apply → metadata → uninstall pipeline)

---

## §1 Intent

The user asked for a full review of the core package to find remaining room for improvement, and
explicitly chose the full handoff pipeline (Plan → Implement → Review) rather than a read-only audit.

I read every file under `src/core/` (30 files, ~2.4k LOC) plus the manifest selector and the CLI
entrypoint, and probed the suspicious paths with live Node runs against temp directories. This plan
carries only findings that were **reproduced against the real code** — no speculative architecture work.

Six defects were reproduced. All of them live in the install/uninstall pipeline, all of them fail
*silently* (wrong output, wrong numbers, or an install that never happens) rather than loudly, and
none is covered by the existing 49-file test suite.

### Finding 1 — `ensureGitignore` silently gives up on an unterminated UKit block (P1)

`src/core/ensureGitignore.js:39-51` gates on `content.includes(MARKER_START)`, then rewrites via a
regex that requires **both** `MARKER_START` and `MARKER_END`. If a user (or a bad merge, or a truncated
write) leaves the start marker without the end marker, the regex matches nothing, `String.replace`
is a no-op, the function writes the file back unchanged — and returns `true`, claiming success.

Reproduced (`.gitignore` = `node_modules/`, `# UKit generated (do not edit)`, `.cache/`):

```
returned: true
has .ukit/ entry: false
```

Consequence: `.claude/`, `.ukit/`, `CLAUDE.md`, `AGENTS.md` and the permission audit log are never
ignored, and every subsequent `ukit install` repeats the no-op. The user ends up committing generated
runtime state and local permission logs. This is the highest-impact finding in the cycle.

### Finding 2 — install summary can report a negative `update` count

`applyDiffResults` returns a single `skippedUpdates` counter, but it increments that counter for
**three** distinct situations (`src/core/applyPlan.js:38,48,80,113`), two of which can fire on entries
whose planned action is `create` (link creation denied by `EPERM`/`EACCES`; TCC-denied write of a new
`.codex/` file). `runInstallPipeline.js:296-303` then blindly does
`update: plannedSummary.update - skippedUpdates` / `skip: plannedSummary.skip + skippedUpdates`.

Reproduced against the real `summarizeDiff` — a fresh install of 3 creates where one link create is
denied:

```
planned  { create: 3, update: 0, unchanged: 0, skip: 0 }
adjusted { create: 3, update: -1, unchanged: 0, skip: 1 }
```

`update: -1` is printed to the user, and `create: 3` still counts a file that was never written. The
same wrong summary is then persisted into `.claude/ukit/.ukit/install.json` by `writeInstallMetadata`.

### Finding 3 — the default runtime config version is 4 releases stale

`src/core/runtimeConfig.js:52` hardcodes `version: '1.5.2'`; `package.json` is `1.6.5`. The shipped
template `templates/ukit/storage/config.json` renders `{{ukit.version}}` correctly, so the drift only
surfaces on the two fallback paths — a missing `config.json`, or an invalid one (`loadRuntimeConfig`
returns `buildDefaultRuntimeConfig()` on validation failure). Both paths feed `buildStatusReport`,
which prints `UKit v1.5.2 — Status`. `tests/core/packageVersion.test.js` pins `package.json` to
`1.6.5` but nothing pins the default config to the same value, so the drift is free to recur at every
release.

### Finding 4 — `mergeObjects` merges attacker/typo-controlled `__proto__` from `config.json`

`buildDefaultRuntimeConfig` deep-merges the parsed contents of `.ukit/storage/config.json` — a file
that travels between projects, gets copied from templates, and is edited by hand — using plain
`merged[key] = value` assignment over `Object.entries` (`src/core/runtimeConfig.js:11-28`).
`JSON.parse` creates `__proto__` as an *own* property, so it survives into the merge. Reproduced:

```
cfg.polluted = yes
Object.getPrototypeOf(cfg) === Object.prototype: false
valid: true                     ← validateRuntimeConfig does not notice
cfg2.router.x = 1               ← nested objects are affected too
```

Every later `config.someUnknownFlag` read resolves through the swapped prototype to attacker-chosen
values, and the validator reports the config as valid. This is cheap to close and the merge helper is
used for nothing else.

### Finding 5 — one missing template for a pack you do not use aborts the whole install

`buildInstallPlan` collects the source directories of **non-selected** manifest items so auto-discovery
skips them (`src/core/buildPlan.js:101-108`). That loop calls `await fs.stat(sourcePath)` with no
guard. Selected items get an `ENOENT` fallback (`isRootGitignoreItem`, added precisely because npm
strips `templates/.gitignore` from the published tarball) — excluded items get nothing.

Reproduced with a 2-item manifest where the `frontend`-pack item's template is absent and only `core`
is detected:

```
THREW: ENOENT | ENOENT: no such file or directory, stat '…/templates/ghost.md'
```

The install dies before writing anything, over a file the user was never going to receive, and the
error does not name the manifest item — leaving the maintainer to grep 127 manifest entries by hand.

### Finding 6 — uninstall hides its skipped paths exactly when it matters

`uninstall.js:169-171` guards the "skipping invalid uninstall paths" warning with
`skipped.length > 0 && dryRun`. So `ukit uninstall --dry-run` reports the problem and the **real**
`ukit uninstall` stays silent: files listed in `install.json` that fall outside
`ALLOWED_UNINSTALL_PREFIXES` are quietly left on disk, and the user is told the uninstall succeeded.

The same `skipped` array is also fed by a *benign* case (`uninstall.js:161-163`, tracked files that
live under a tracked symlink and are removed with their parent link), so the fix must separate the two
or every uninstall gains a bogus warning.

### Success looks like

Six reproduced defects fixed, each with a regression test that is RED before the fix and GREEN after,
`yarn test:release-core` green, and no behaviour change for the happy path (a normal install on a
clean project produces the same output as today).

---

## §2 Scope

### In scope

| File | Owner task | Change |
|------|-----------|--------|
| `src/core/ensureGitignore.js` | TASK-001 | repair unterminated UKit block |
| `src/core/applyPlan.js` | TASK-002 | report skips broken down by planned action |
| `src/core/runInstallPipeline.js` | TASK-002 | apply the per-action skip counts to the summary |
| `src/core/runtimeConfig.js` | TASK-003 → TASK-004 | default version, then prototype-safe merge |
| `src/core/buildPlan.js` | TASK-005 | tolerate missing excluded templates, name items in errors |
| `src/core/uninstall.js` | TASK-006 | warn on genuinely-skipped paths in real runs |

### Out of scope

- Anything outside `src/core/` — no `src/index/`, no hooks, no templates, no manifest content.
- No version bump and no `CHANGELOG.md` entry: this cycle is internal correctness only, and none of
  the six fixes changes a documented, user-facing contract. The maintainer bumps at release time.
- No refactor of `runInstallPipeline`'s prune/link-replacement helpers. They are dense but were read
  end-to-end and no defect was reproduced in them; rewriting working data-loss-adjacent code without a
  driving bug violates the surgical-changes rule.
- No perf work (the sequential `fs.stat` loop in `buildPlan` is ~127 stats, immeasurable).
- `templates/ukit/storage/config.json` is **not** edited — it already renders the right version.

### File-ownership constraint

**CONSTRAINT: tasks in the same wave must not modify the same file.** TASK-003 and TASK-004 both edit
`src/core/runtimeConfig.js`, so **TASK-004 depends on TASK-003** and lands in Wave 2. Every other task
owns a disjoint set of source files and a disjoint set of test files:

- TASK-001 → `tests/core/ensureGitignore.test.js` (existing, extended)
- TASK-002 → `tests/core/installSummaryAccounting.test.js` (new)
- TASK-003 → `tests/core/runtimeConfigVersion.test.js` (new)
- TASK-004 → `tests/core/runtimeConfigMergeSafety.test.js` (new)
- TASK-005 → `tests/core/buildPlan.test.js` (new)
- TASK-006 → `tests/core/uninstall.test.js` (existing, extended)

---

## §3 Approach

**TASK-001 — repair, don't bail.** Keep the existing fast path (well-formed block → regex replace).
Add a repair branch: when `MARKER_START` is present but the block regex does not match, treat the
file as damaged — excise every line from the first `MARKER_START` to end-of-file (or to the next
`MARKER_END` if one appears later), then append a fresh, well-formed block. Return value keeps its
current meaning (`true` = file changed).

*Alternative rejected:* "if the regex misses, just append a second block". That leaves the orphan
start marker behind, so `includes(MARKER_START)` keeps hitting the damaged branch forever and the file
accumulates blocks on every install.

**TASK-002 — count skips by the action they cancelled.** `applyDiffResults` already knows
`entry.action` at every `skippedUpdates += 1` site. Return `skippedByAction: { create, update }`
alongside the existing `skippedUpdates` total (kept for back-compat; `runInstallPipeline` is the only
consumer today, but the shape is exported). `runInstallPipeline` then subtracts from the matching
bucket: `create -= skippedByAction.create`, `update -= skippedByAction.update`,
`skip += skippedUpdates`. Counts stay non-negative and sum correctly.

*Alternative rejected:* recomputing the summary from the returned `writes` array. That silently
reclassifies genuinely-unchanged entries and would need `applyDiffResults` to report unchanged/skip
entries it currently never sees.

**TASK-003 — one source of truth for the version.** Read `package.json` once at module load with
`createRequire(import.meta.url)` and use `version` as the default. `package.json` is always present at
the package root (`../../package.json` from `src/core/`), both in-repo and in the published tarball
(`bin/ukit` already reads it the same way). Lock it with a test that asserts
`buildDefaultRuntimeConfig().version === pkg.version`, so the next release cannot re-open the drift.

*Alternative rejected:* bumping the literal to `'1.6.5'`. That fixes today and guarantees the same bug
at 1.6.6.

**TASK-004 — refuse dangerous keys in the merge.** In `mergeObjects`, skip keys `__proto__`,
`constructor` and `prototype` while iterating the override. Two lines, no behaviour change for any
legitimate config (no real UKit config key uses those names — verified against the full default tree
and the shipped template).

*Alternative rejected:* `structuredClone` + `Object.create(null)` throughout. It changes the returned
object's prototype, which would break `isPlainObject` checks and JSON round-tripping downstream, for
no extra safety over key filtering.

**TASK-005 — excluded items are advisory, selected items must be loud.** In the exclusion loop, wrap
`fs.stat` and `continue` on `ENOENT` (an excluded item contributes nothing but an auto-discovery
filter, so a missing source is harmless). Non-`ENOENT` errors still throw. Separately, wrap the
*selected*-item `fs.stat` failure so the thrown message names the manifest item id and its
`sourceTemplate` — the existing `isRootGitignoreItem` fallback must keep working unchanged.

*Alternative rejected:* pre-filtering the manifest by "does the template exist". That would silently
drop items the user *did* select, converting a loud packaging bug into a silent partial install.

**TASK-006 — split the two skip reasons.** Replace the single `skipped` array with `invalidPaths`
(failed `isAllowedProjectPath` — genuinely suspicious, possibly forged metadata) and
`linkChildPaths` (expected: covered by a tracked link that is removed anyway). Warn on
`invalidPaths` in both dry-run and real runs; never warn on `linkChildPaths`. Deletion behaviour is
unchanged — out-of-scope paths are still refused.

*Alternative rejected:* simply dropping the `&& dryRun`. That would fire a scary warning on every
legacy uninstall that has tracked files under a tracked link.

---

## §4 Test Plan

Vitest, `tests/**`, temp dirs via `fs.mkdtemp(path.join(os.tmpdir(), …))` and `afterEach` cleanup —
matching the existing convention in `tests/core/ensureGitignore.test.js` and `tests/core/applyPlan.test.js`.

| Type | Test Name | Expected |
|------|-----------|----------|
| regression | `ensureGitignore repairs a block with a start marker but no end marker` | RED today (returns `true`, `.ukit/` absent); GREEN after — file contains exactly one well-formed block with all 12 entries |
| edge | `ensureGitignore is idempotent after a repair` | second call returns `false`; content unchanged; exactly one `# UKit generated` line |
| happy | `ensureGitignore still replaces a well-formed stale block in place` | existing behaviour preserved; still returns `false` when already current |
| regression | `install summary never reports a negative update count` | RED today (`update: -1`); GREEN after — `update: 0`, `create: 2`, `skip: 1` for 3 planned creates with 1 denied |
| happy | `a denied update is subtracted from update, not from create` | `update` decremented by 1, `create` unchanged, `skip` +1 |
| edge | `zero skips leaves the planned summary untouched` | returned summary deep-equals `summarizeDiff(diffResults)` |
| regression | `default runtime config version equals package.json version` | RED today (`1.5.2` vs `1.6.5`); GREEN after |
| edge | `an explicit version override still wins over the package default` | `buildDefaultRuntimeConfig({ version: '9.9.9' }).version === '9.9.9'` |
| regression | `a config with __proto__ cannot swap the merged object's prototype` | RED today (`cfg.polluted === 'yes'`); GREEN after — `cfg.polluted === undefined`, prototype is `Object.prototype` |
| edge | `nested __proto__ / constructor / prototype keys are dropped too` | `buildDefaultRuntimeConfig({ router: { __proto__: { x: 1 } } }).router.x === undefined`; `router.defaultModel` still defaulted |
| happy | `legitimate deep overrides still merge` | `{ router: { defaultModel: 'zzz' } }` overrides only that key; siblings retained; result still `validateRuntimeConfig().valid === true` |
| regression | `buildInstallPlan ignores a missing template for a non-selected item` | RED today (throws `ENOENT`); GREEN after — plan contains only the selected item |
| edge | `a missing template for a SELECTED item still throws, naming the item` | throws; message contains the item id and its `sourceTemplate` |
| happy | `the gitignore-root ENOENT fallback still produces the fallback content` | plan entry for `gitignore-root` has the fallback template as `renderedContent` |
| regression | `uninstall warns about out-of-scope tracked paths on a real run` | RED today (no warn when `dryRun` is false); GREEN after — `console.warn` called with the offending path |
| edge | `uninstall does not warn when the only skips are children of a tracked link` | `console.warn` not called with the "invalid uninstall paths" message |
| happy | `out-of-scope paths are still not deleted` | the out-of-scope file survives the uninstall (existing safety preserved) |

Regression guard for the whole cycle: `yarn test:release-core` must stay green, and
`tests/integration/installPipeline.test.js` in particular must pass unchanged — it exercises the real
pipeline end-to-end against this repo's manifest and templates.

---

## §5 Verification

Run from the repo root, `/Users/lenk/DATA/WORKING/AI PROJECT/UKit`.

Per task:

```bash
yarn test tests/core/ensureGitignore.test.js            # TASK-001
yarn test tests/core/installSummaryAccounting.test.js   # TASK-002
yarn test tests/core/applyPlan.test.js                  # TASK-002 (no regression)
yarn test tests/core/runtimeConfigVersion.test.js       # TASK-003
yarn test tests/core/runtimeConfigMergeSafety.test.js   # TASK-004
yarn test tests/core/runtimeConfig.test.js              # TASK-003/004 (no regression)
yarn test tests/core/buildPlan.test.js                  # TASK-005
yarn test tests/core/uninstall.test.js                  # TASK-006
```

Whole-cycle gate (run once, after the last task):

```bash
yarn test:release-core
yarn test tests/integration/installPipeline.test.js
node ./bin/ukit diff            # must exit 0 and print a summary with no negative counts
node ./bin/ukit status          # must print "UKit v1.6.5 — Status"
git status --porcelain          # only src/core/**, tests/** and docs/AI_HANDOFF/** should appear
```

---

## §6 Acceptance

- [ ] `yarn test:release-core` is green.
- [ ] Each of the six new/extended test files passes on its own via the commands in §5.
- [ ] Every regression test in §4 was observed RED before its fix and GREEN after (the executor records
      the RED output in its Executor Report).
- [ ] `node ./bin/ukit status` prints `UKit v1.6.5 — Status`.
- [ ] `node ./bin/ukit diff` exits 0 and prints no negative count.
- [ ] `grep -n "1\.5\.2" src/core/runtimeConfig.js` returns nothing.
- [ ] `git status --porcelain` lists only files under `src/core/`, `tests/` and `docs/AI_HANDOFF/`.
- [ ] No file outside §2's in-scope table was modified; `templates/`, `manifests/`, `package.json`
      and `CHANGELOG.md` are untouched.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR on all six tasks.

---

## Planner Report
PLANNER_MODEL: claude-opus-5
