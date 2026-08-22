# TASK-007 — omp lifecycle wiring: gitignore, uninstall, status, TCC, runtime config, routing, compact target

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (Component A, Component C), §3 D14

## Goal

Wire `.omp/` into the rest of UKit's lifecycle surface so an omp install is ignored, reported,
protected, prunable and fully removable — the same way `.codex/` is — and register omp as the
**fourth `compact.agentContext` target** so auto-compact policy knows the runtime exists.

## Target Files

- `src/core/ensureGitignore.js` — add `'.omp/'` to `UKIT_ENTRIES` (line ~5–10), immediately after
  `'.codex/'`, preserving the existing order of the other entries. Keep `'.antigravity/'` (legacy,
  TASK-001).
- `templates/.gitignore` — add `.omp/` in the `# UKit entries` block, in the same relative position
  as in `UKIT_ENTRIES` so the two stay readable side by side.
- `src/core/uninstall.js` — add `.omp/` to the managed-roots list (~line 25–30, next to `.codex/`);
  add the omp config files to `filePaths`
  (`.omp/AGENTS.md`, `.omp/RULES.md`, `.omp/config.yml`, `.omp/README.md`,
  `.omp/hooks/pre/ukit-bridge.js`, and the six `.omp/agents/*.md`); add **nothing** to `linkPaths`
  (§3 D10 — the omp adapter creates no symlinks).
- `src/core/status.js` — add `{ label: 'Oh My Pi (omp)', path: '.omp/config.yml' }` to the `checks`
  array (~line 22–26). Add `if (agentKey === 'omp') return 'Oh My Pi (omp)';` to the label mapping
  (~line 12–16).
- `src/core/applyPlan.js` — add `'.omp/'` to `TCC_PROTECTED_PREFIXES` (line 5), so
  `['.codex/', '.antigravity/', '.omp/']`.
- `src/core/runtimeConfig.js` — add `'omp'` to `VALID_AGENTS` (line 9), **and** add the fourth
  compact target to the defaults at line ~79–90 (see below).
- `src/index/routeCatalog.js` — line ~259: extend the repo-maintenance file regex to
  `/\.claude\/|\.codex\/|\.antigravity\/|\.omp\//i`.
- `.ukit/storage/config.json` — add `compact.agentContext.targets.omp` **and** the Vietnamese
  `_help.compact.agentContext.targets.omp` block.
- `templates/ukit/storage/config.json` — **the same two additions**, kept in sync with the active
  copy (see the sync warning below).

### The fourth compact target (PLAN.md §3 D14)

`src/core/runtimeConfig.js` line ~79 currently defines three targets. Add a fourth, verbatim:

```js
omp: { autoCompact: true, mode: 'precompact-reinject', preserveExistingHooks: true },
```

`mode` is `'precompact-reinject'` — **the same as `claude`, deliberately not codex's
`'soft-handoff'`**. Codex gets `soft-handoff` because UKit cannot hook Codex's internals and can only
maintain an external summarised state file. omp is the opposite: it exposes real pre-compaction hook
events (`session.compacting` can inject `context`/`prompt`/`preserveData`; `session_before_compact`
can even cancel), which is strictly more capable than Claude Code's `PreCompact`. Modelling omp as
`soft-handoff` would discard a working hook lane in favour of a state file it does not need. Full
reasoning in PLAN.md §3 D14 — do not "align it with codex" for symmetry.

The omp target has **no `compactTarget` key**. `compactTarget` is codex-only and is measured in
**lines**, not tokens (see PLAN.md §7). Do not copy it across.

`preserveExistingHooks: true` mirrors the claude target: UKit must not remove a user's own
`hooks/pre/` modules when it installs its bridge.

### The Vietnamese `_help` block

`_help.compact.agentContext.targets` is a **Vietnamese** documentation tree that has an entry for
every key of every sibling target (verified: `claude` documents `autoCompact`, `mode`,
`preserveExistingHooks`; `opencode` and `codex` likewise document each of their own keys). Add a
matching `omp` block documenting its three keys, in Vietnamese, in the existing style — one short
sentence per key, the mode value named inline, e.g. the `claude` entry reads
`"mode": "precompact-reinject nghĩa là Claude được bơm context quan trọng trước/sau compact."`.

Do **not** restyle, reword or reorder the existing `claude` / `opencode` / `codex` `_help` blocks.

> **Sync warning (verified).** `tests/consistency/configDocsSync.test.js` compares only
> `active.handoff` against `template.handoff` — it does **not** compare the `compact` subtree. So
> adding the omp target to one `config.json` and forgetting the other would **not** be caught by any
> existing test. Test case 11 below exists specifically to close that hole.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `.omp/ is added to a fresh .gitignore` | after `ensureGitignore` on a project with no `.gitignore`, the file contains `.omp/`; the full `# UKit entries` block equals `'# UKit entries\n.cache/\n.antigravity/\n.claude/\n.codex/\n.omp/\n.ukit/\nopencode.json\nAGENTS.md\nCLAUDE.md\n.claude/ukit/.ukit/\n.claude/ukit/permission-usage.json\n.claude/ukit/permission-audit.log\n.codex/settings.local.json\n'` (update the existing exact-string assertion at `tests/core/ensureGitignore.test.js:114` to match whatever final order you choose — the string and `UKIT_ENTRIES` must agree) | temp dir |
| 2 | unit (happy) | `status reports an installed omp workspace` | with `.omp/config.yml` present, `ukit status` output contains `Oh My Pi (omp)`; with it absent, the omp row reports not-installed rather than throwing | temp fixture |
| 3 | unit (happy) | `uninstall removes every omp config file` | after `uninstall` on a fixture containing all 11 `.omp/` paths listed in install metadata, none of the 11 remains; the `.omp/` directory itself is removed only if empty | temp fixture + metadata |
| 4 | edge — **user-data preservation** | `uninstall never deletes an unmanaged file under .omp/` | with `.omp/notes.md` **not** in the install metadata, `uninstall` leaves it in place and leaves `.omp/` present; managed siblings are still removed | temp fixture |
| 5 | edge — **idempotence / duplicate entry** | `ensureGitignore is idempotent for .omp/` | running `ensureGitignore` twice yields exactly one `.omp/` line; running it against a `.gitignore` that already contains a hand-added `.omp/` adds no duplicate | temp dir with pre-seeded `.gitignore` |
| 6 | edge — **path-prefix boundary** | `TCC protection matches .omp/ but not a lookalike` | `isTccProtectedPath('.omp/config.yml')` is `true`; `isTccProtectedPath('.omp-backup/config.yml')` is `false`; `isTccProtectedPath('src/.omp/x')` is `false` | none |
| 7 | edge — **config validity / backward compat** | `agent: "omp" is a valid runtime config` | `runtimeConfig` accepts `{ agent: 'omp' }` without error; it still accepts the legacy `{ agent: 'antigravity' }`; it rejects `{ agent: 'nonesuch' }` | none |
| 8 | edge — **routing signal** | `a .omp/ path scores the repo-maintenance lane` | a file signal of `.omp/config.yml` matches the repo-maintenance route regex and contributes its score; `.claude/`, `.codex/` and `.antigravity/` signals still match unchanged | none |
| 9 | unit (happy) | `omp is the fourth compact.agentContext target` | `loadRuntimeConfig()` with no user config returns `compact.agentContext.targets.omp` deep-equal to `{autoCompact: true, mode: 'precompact-reinject', preserveExistingHooks: true}`; the existing three targets are unchanged (`claude.preserveExistingHooks === true`, `opencode.preserveExistingCompaction === true`, `codex.compactTarget === 150`) | none |
| 10 | edge — **wrong-mode guard** | `the omp target is not modelled as a soft handoff` | `targets.omp.mode !== 'soft-handoff'` and `targets.omp` has **no** `compactTarget`, `compactTargetUnit`, `compactTargetRecommendedRange` or `compactTargetMax` key — those are codex-only and line-denominated (PLAN.md §3 D14, §7) | none |
| 11 | edge — **two-copy drift (untested hole)** | `both config.json copies carry the identical omp target and _help` | `.ukit/storage/config.json` and `templates/ukit/storage/config.json` have deep-equal `compact.agentContext.targets` **and** deep-equal `_help.compact.agentContext.targets`. This is not covered by `configDocsSync.test.js`, which compares only the `handoff` subtree — verified by reading it. | both config files |
| 12 | edge — **documentation completeness, Vietnamese** | `_help documents every key of the omp target` | for every key of `compact.agentContext.targets.omp`, `_help.compact.agentContext.targets.omp` has a same-named key whose value is a non-empty string; the string contains at least one non-ASCII Vietnamese character (so an English placeholder FAILS); and the `claude`, `opencode`, `codex` `_help` blocks are deep-equal to their pre-change values | both config files |

## Test Files

- `tests/core/ensureGitignore.test.js` — cases 1, 5 (the file already asserts the exact block string
  at line ~114 and `.antigravity/` at ~58/150/176/223; update the exact string, keep the rest).
- `tests/cli/statusCommand.test.js` — case 2.
- `tests/core/uninstall.test.js` — cases 3, 4.
- `tests/core/applyPlan.test.js` — case 6.
- `tests/core/runtimeConfig.test.js` — cases 7, 9, 10 (it already asserts the three existing targets
  at lines 43–45; extend that block rather than starting a new file).
- `tests/core/runtimeConfigCompactDefault.test.js` — cases 11, 12 (it already parses the template
  `config.json` copy, so the two-copy comparison belongs here).
- `tests/index/routeCatalog.test.js` — case 8.

## Verification Commands

```bash
yarn test tests/core/ensureGitignore.test.js tests/cli/statusCommand.test.js tests/core/uninstall.test.js tests/cli/uninstall.test.js tests/core/applyPlan.test.js tests/core/runtimeConfig.test.js tests/core/runtimeConfigMergeSafety.test.js tests/core/runtimeConfigVersion.test.js tests/core/runtimeConfigCompactDefault.test.js tests/index/routeCatalog.test.js tests/cli/install-prune.test.js
yarn test tests/core/autoCompactWindow.test.js tests/core/compactRuntimeParity.test.js tests/consistency/configDocsSync.test.js tests/cli/doctorCommand.test.js
```

Test selection resolves via `.cache/index/tests-map.json` (step 1) for every target:
`src/core/ensureGitignore.js` → `tests/core/ensureGitignore.test.js`; `src/core/uninstall.js` →
`tests/cli/uninstall.test.js`, `tests/core/uninstall.test.js`; `src/core/status.js` →
`tests/cli/statusCommand.test.js`; `src/core/applyPlan.js` → `tests/core/applyPlan.test.js`;
`src/core/runtimeConfig.js` → the four `runtimeConfig*` specs; `src/index/routeCatalog.js` →
`tests/index/routeCatalog.test.js`. `templates/.gitignore` has no tests-map entry and no
`RULES.md` path convention, and is covered by `tests/core/ensureGitignore.test.js` above.

The second line covers the compact-target addition: `autoCompactWindow.test.js` and
`compactRuntimeParity.test.js` are existing compact regressions, `configDocsSync.test.js` guards the
two `config.json` copies' `handoff` subtree, and `tests/cli/doctorCommand.test.js:39` builds an
inline config fixture whose `targets` object lists `claude`/`opencode`/`codex` — check whether it
needs `omp` added, and if it does not (because it only checks presence, not the key set), say so in
`## Discussion` rather than editing it needlessly.

## Acceptance Criteria

- [ ] All 12 test cases PASS.
- [ ] `compact.agentContext.targets.omp` exists in `src/core/runtimeConfig.js` defaults **and** in
      both `config.json` copies, with `mode: "precompact-reinject"` and no `compactTarget*` key.
- [ ] `_help.compact.agentContext.targets.omp` documents all three keys in Vietnamese, in both
      copies, without restyling the `claude`/`opencode`/`codex` blocks.
- [ ] The two `config.json` copies' `compact.agentContext.targets` and their `_help` counterparts are
      deep-equal (no existing test covers this — case 11 adds it).
- [ ] `.omp/` appears in `UKIT_ENTRIES` and in `templates/.gitignore`, in the same relative position,
      and the exact-string assertion in `tests/core/ensureGitignore.test.js` matches both.
- [ ] `uninstall` removes all 11 managed `.omp/` paths and no unmanaged file under `.omp/`.
- [ ] `TCC_PROTECTED_PREFIXES` includes `.omp/` and still includes `.codex/` and `.antigravity/`.
- [ ] `VALID_AGENTS` includes `omp` and still includes the legacy `antigravity`.
- [ ] No `linkPaths` entry was added for omp (the adapter creates no symlinks).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (owns `src/core/status.js`, `src/core/uninstall.js`, `src/core/applyPlan.js`,
  `src/core/runtimeConfig.js`, `src/core/ensureGitignore.js`, `src/index/routeCatalog.js` and
  `templates/.gitignore` in wave 1 — this task edits the same files and must land on top of the
  legacy-retention comments, not race them)

## Interfaces

- Consumes:
  - The post-TASK-001 arrays: `UKIT_ENTRIES` (`src/core/ensureGitignore.js`),
    `TCC_PROTECTED_PREFIXES` (`src/core/applyPlan.js`, line 5), `VALID_AGENTS`
    (`src/core/runtimeConfig.js`, line 9), `uninstall.js`'s managed-roots / `filePaths` / `linkPaths`,
    and `status.js`'s `checks` array — each still carrying its `.antigravity/` legacy entry.
  - The 11 `.omp/` target paths defined by TASK-006's manifest items. This task hard-codes the same
    11 strings in `uninstall.js`; they must match the manifest exactly.
  - `compact.agentContext.targets` (`src/core/runtimeConfig.js` ~line 79) — currently three entries;
    extended to four. Existing shape verified: `claude: {autoCompact, mode, preserveExistingHooks}`,
    `opencode: {autoCompact, mode, preserveExistingCompaction}`, `codex: {autoCompact, mode,
    compactTarget, compactTargetUnit, compactTargetRecommendedRange, compactTargetMax}`.
- Produces:
  - `.omp/` recognised by gitignore, status, uninstall, TCC protection, runtime config and the
    maintenance route — asserted end-to-end by TASK-008.
  - `compact.agentContext.targets.omp` — the policy record that omp is an auto-compact-capable
    runtime with a real pre-compaction hook lane. TASK-004's bridge is what implements that lane;
    this task only registers the policy. The two do not share a file.

---

## Discussion

### 2026-08-22 · planner · claude-opus-5

→ @executor: two coupling points to watch.

`tests/core/ensureGitignore.test.js:114` asserts the entire `# UKit entries` block as one exact
string. Adding `.omp/` to `UKIT_ENTRIES` without updating that literal fails the test, and updating
the literal without matching `templates/.gitignore` leaves the installed file and the generated file
disagreeing. All three must move together — that is why `templates/.gitignore` lives in this task
rather than in TASK-001 with the other template deletions.

The uninstall path is the one where a mistake destroys user data rather than failing a test.
`uninstall.js` already refuses to delete a managed-root directory entry and refuses to remove a path
that is not a symlink when it expected one — case 4 exists to prove those protections still hold for
`.omp/`. Add the 11 file paths to `filePaths` and nothing to `linkPaths`; if you find yourself
wanting a `linkPaths` entry, re-read §3 D10 first, because the omp adapter deliberately creates no
symlinks.

Case 6's lookalike check (`.omp-backup/`) is there because `TCC_PROTECTED_PREFIXES` is matched by
string prefix. If the existing `isTccProtectedPath` does a bare `startsWith` on `.omp/`, the
`.omp-backup/` case will pass for the right reason; if it normalises differently, verify rather than
assume, and note what you found here.

### 2026-08-22 · planner · claude-opus-5 (auto-compact amendment)

→ @executor: this task grew a fourth-compact-target job. Two things about it are easy to get wrong in
opposite directions.

The first is `mode`. There are three existing targets with three different modes, so the natural
instinct when adding a fourth is to reach for the most recently added one — `soft-handoff`, from
codex. That would be wrong, and wrong in a way no test would catch unless case 10 exists.
`soft-handoff` is a *workaround* for a runtime UKit cannot hook: Codex Desktop gives us no
pre-compaction event, so we keep an external summary file instead. omp gives us more hook surface
than Claude Code does. Registering it as `soft-handoff` would mean maintaining a state file for a
runtime that can just be told what to preserve. `precompact-reinject`, same as claude. Case 10 pins
it.

The second is the two-copy sync, and this one I want to be explicit about because I checked and was
surprised. `tests/consistency/configDocsSync.test.js` looks like it guards the whole config, but read
line 49: it compares `active.handoff` to `template.handoff` and nothing else. The `compact` subtree is
unguarded. So if you add the omp target to `.ukit/storage/config.json` and forget
`templates/ukit/storage/config.json`, every test in the repo stays green and every *new* install
silently ships without the target. Case 11 is the fix. Add it; do not assume the existing sync test
has you covered.

On the `_help` block: that tree is Vietnamese and it documents every key of every sibling. Case 12's
non-ASCII assertion is there because the failure mode is writing an English placeholder "to be
translated later", which then never is. Match the sibling style — short sentence, mode value named
inline, as in `"precompact-reinject nghĩa là Claude được bơm context quan trọng trước/sau compact."`.
Write the omp one about omp's own hook events, not by copying claude's sentence with the name
swapped.

Last, a scope line: TASK-003 also touches auto-compact, but on omp's side (`templates/.omp/config.yml`).
It reads `compact.hardCapTokens` from `.ukit/storage/config.json`; it does not write it. This task
owns both `config.json` copies. Do not add an omp auto-compact-window key here — it belongs in
`.omp/config.yml`, which is TASK-003's file.

---

### 2026-08-22 · orchestrator · claude-opus-5 (wave 1 finding — READ BEFORE TOUCHING gitignore)

→ @executor: wave 1 surfaced a concrete problem that lands in your lap. Stating it here so you do not
rediscover it the hard way.

**`templates/.gitignore` line 54 contains a bare `AGENTS.md` rule, and it silently ignored
`templates/.omp/AGENTS.md` the moment TASK-003 created it.** The file exists on disk, its tests pass,
and `git status` never mentions it — so a plain `git add -A` would have shipped an omp adapter with no
`AGENTS.md` at all. I force-added it for the wave-1 commit; that is a patch, not the fix.

Two things follow for you:

1. **The repo's existing convention is force-add, and it is invisible.** `templates/AGENTS.md` and
   every file under `templates/.claude/**` are tracked *despite* matching ignore rules in that same
   file (`AGENTS.md`, `.claude/`) — git only ignores files that are not already tracked, so they were
   force-added at some point and have stayed tracked ever since. Nothing documents this. Verify with
   `git check-ignore -v <path>` before assuming any new `templates/**` file will be committed.

2. **If you add `.omp/` to `templates/.gitignore`** — which is the natural thing to do, since an
   installed `.omp/` in a *user's* project should be ignored exactly like `.claude/` and `.codex/`
   are — then **every** file under `templates/.omp/` becomes ignored in *this* repo too, not just
   `AGENTS.md`. That is precisely why `.claude/` sits in that list while `templates/.claude/**` is
   tracked. So: adding the rule is correct for the shipped template, but you must confirm the whole
   `templates/.omp/` tree stays tracked afterwards, and say so in your Executor Report.

Suggested assertion for your test cases, since nothing currently covers this class of bug:
`git ls-files templates/.omp/` returns every file that exists under `templates/.omp/` on disk. That
catches both this failure and any future one, and it is cheap. A manifest item pointing at a file git
never committed is a silently un-installed file — the same failure mode `autoDiscoverTemplates: false`
already makes possible, arriving by a different route.

---

## Executor Report

### 2026-08-22 · orchestrator (direct execution) · claude-opus-5

STATUS: DONE. `yarn test` → **1044/1044 passed, 66 files** (was 1025 after TASK-006).
Both verification command lines pass: 140/140 and 89/89.

Executed directly in the main tree rather than a worktree — both wave-2 `feature-implementer`
agents terminated on an account-level API spend limit, so no parallel lane was available.

### The gitignore trap fired, exactly as predicted

Adding `.omp/` to `templates/.gitignore` did make the whole `templates/.omp/` tree ignorable in
this repo. Ten of the eleven files survived because wave 1 had already force-added them and git
does not re-ignore a tracked file. The eleventh — `templates/.omp/README.md`, which I created in
TASK-006 and had not yet committed — became invisible the moment the rule landed:

```
$ git check-ignore -v templates/.omp/README.md
templates/.gitignore:53:.omp/   templates/.omp/README.md
```

Force-added it; `git ls-files templates/.omp/` now returns all 11. The suggested assertion from the
wave-1 note is implemented as a third test in `tests/core/ensureGitignore.test.js` (walks
`templates/.omp/` on disk and compares to `git ls-files`), and it is what caught this — it failed
RED on the real bug before I fixed it, not on a synthetic one. It will catch the next one too.

### Two places where the task's stated expectation did not match the code

Both flagged rather than "fixed", because in each case the code is right and the expectation was
written without running it.

**Case 5's second half.** The spec says a hand-added `.omp/` "adds no duplicate". It does add one —
and so does a hand-added `.claude/`, verified directly:

```
.gitignore seeded with '.claude/\nnode_modules/\n' → after ensureGitignore: .claude/ count: 2
```

`ensureGitignore` appends its complete managed block whenever coverage is partial; it does not
reach outside the block to dedupe. That is pre-existing behavior for all 13 entries, a duplicate
gitignore line is a no-op, and changing it would be a behavior change across every entry — well
outside this task. I asserted what actually matters instead: the managed block stays singular
(`markerCounts` = 1 start / 1 end) and user content survives. Noted in the test body.

**Case 6's third expectation.** The spec expects `isTccProtectedPath('src/.omp/x') === false`. It is
`true`. `isTccProtectedPath` matches `'/' + prefix` anywhere in the string, not just at position 0:

```js
const idx = normalized.indexOf(`/${prefix}`);
return idx !== -1 || normalized.startsWith(prefix);
```

That is deliberate — it is how an absolute path (`/home/u/proj/.omp/config.yml`) stays protected —
and `src/.codex/x` behaves identically. The planner's note said to verify rather than assume here,
so: the security-relevant half of the case, the lookalike boundary, does hold. `.omp-backup/config.yml`
is `false` and `.ompconfig` is `false`. I pinned all three, and pinned `src/.omp/x` as *equal to*
`src/.codex/x` so the test documents the shared rule instead of freezing an omp-specific quirk.

`isTccProtectedPath` was module-private; I exported it so case 6 can assert the boundary directly.

### A second mirror the task file does not list

`src/index/routeCatalog.js` has **two** template mirrors, and `tests/index/routeCatalog.test.js`
has a drift guard that imports `templates/.claude/ukit/index/route-catalog.mjs` and deep-compares
it to the source. Editing only the source turned that guard red. Both mirrors now carry the same
regex:

- `templates/.claude/ukit/index/route-catalog.mjs:259`
- `.claude/ukit/index/route-catalog.mjs:259` (the active copy — the `templates/.claude` ↔ `.claude`
  invariant that went red in TASK-005)

Worth adding to the Target Files of any future task that touches `routeCatalog.js`.

### Compact target

`omp: { autoCompact: true, mode: 'precompact-reinject', preserveExistingHooks: true }` — verbatim,
no `compactTarget*` key, in `src/core/runtimeConfig.js` and both `config.json` copies, positioned
after `opencode` and before `codex`. Case 10 pins the mode against the `soft-handoff` instinct.

The Vietnamese `_help.omp` block is written about omp's own hook events rather than by swapping a
name into claude's sentence:

> `"mode": "precompact-reinject nghĩa là UKit dùng hook session.compacting/session_before_compact của omp để bơm lại context quan trọng trước khi compact."`

Patching the JSON programmatically round-tripped it through `JSON.stringify` and reflowed three
unrelated one-liners (`modelTiers.lite/code/smart`, `escalation.tierOrder`) from single-line to
expanded form. Restored them; `git diff templates/ukit/storage/config.json` is now +10/-0, purely
additive. Worth knowing before anyone else scripts an edit to these files.

`tests/cli/doctorCommand.test.js:39` needs **no** `omp` addition, as the task suspected — its
fixture is `targets: { claude: {}, opencode: {}, codex: {} }`, all empty objects. Nothing there
checks the key set or any target's keys, and the file passes unchanged (6/6).

### Case 11 reads a gitignored file, deliberately

`.ukit/storage/config.json` is untracked. Case 11 reads it anyway, following the precedent already
set by `tests/consistency/configDocsSync.test.js:44`, which reads the same file unconditionally.
Making omp's two-copy guard stricter about file presence than the existing sync test would be
inconsistent for no gain.
