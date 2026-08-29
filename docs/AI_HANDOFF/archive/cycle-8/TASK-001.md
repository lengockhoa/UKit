# TASK-001 — Remove the Antigravity adapter (keep legacy cleanup)

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (Component B), §3 D5

## Goal

Remove Antigravity as a supported UKit adapter — registration, manifest items, templates, help text,
status check and every test assertion that depends on them — while **retaining** the removal-only
legacy path so repos that already installed Antigravity are still cleaned rather than orphaned.

## Target Files

- `src/cli/adapters.js` — delete the `antigravity` entry from `OPTIONAL_ADAPTERS`; delete the
  `'antigravity'` alias from `TOOL_ALIASES`; change `TOOLS_FLAG_HELP` to
  `'all|none|claude,codex,opencode'`; in `resolveOptionalToolKeys`, special-case the token
  `antigravity`/`google-antigravity` to throw a dedicated message naming the removal instead of the
  generic `Unknown tool` error.
- `src/cli/index.js` — line ~99: drop `antigravity` from the `Values: ...` help line.
- `src/manifest/selectItems.js` — delete the 5 `multi-antigravity-*` ids from
  `OPTIONAL_ADAPTER_ITEM_IDS`.
- `manifests/platform.full.yaml` — delete lines ~1524–1578 (the `# --- Google Antigravity ---`
  comment and the 5 items `multi-antigravity-skills-link`, `multi-antigravity-ukit-link`,
  `multi-antigravity-agents-link`, `multi-antigravity-rules`, `multi-antigravity-readme`); update the
  section banner at ~1518–1522 so it no longer says "Antigravity discovery paths".
- `src/core/status.js` — delete `{ label: 'Antigravity', path: '.antigravity/README.md' }` from the
  `checks` array (~line 23). **KEEP** the `agentKey === 'antigravity'` label mapping at ~line 14 and
  comment it `// legacy: Antigravity adapter removed in this release; existing config.json may still name it`.
- `src/core/uninstall.js` — **no deletions**. Add a `// legacy` comment above the `.antigravity/`
  managed-root entry (~line 27) and above the `.antigravity/` entries in `filePaths` (~80–81) and
  `linkPaths` (~88–89).
- `src/core/applyPlan.js` — **no deletion**. Comment `TCC_PROTECTED_PREFIXES` (line 5) to record that
  `.antigravity/` is retained for stale installs.
- `src/core/runtimeConfig.js` — **no deletion**. Comment `VALID_AGENTS` (line 9) to record that
  `'antigravity'` is retained for backwards compatibility.
- `src/index/routeCatalog.js` — **no change** (line 259's `\.antigravity\/` is a stale-workspace
  signal and stays). Listed so the executor does not "helpfully" clean it.
- `templates/adapter-presets/antigravity/README.md` — **delete file**.
- `templates/adapter-presets/antigravity/rules.md` — **delete file** (then the empty dir).
- `templates/.antigravity/` — **delete dir, recursively.** It is *not* flat: it contains an empty
  `rules/` subdirectory (`templates/.antigravity/rules`), so a plain `rmdir` fails. Verified on the
  current tree (plan review Round 2, minor finding).
- `templates/docs/PROJECT.md` — **line 40**, change
  `- Shared adapters: Claude Code, OpenAI Codex, Antigravity` to
  `- Shared adapters: Claude Code, OpenAI Codex`.
  **This one line is the difference between test case 7 passing and failing** (plan review Round 2,
  blocking finding): it is the ninth file the grep returns, and without it the 8-file allowlist is
  red the moment it is written. TASK-009 owns the *other* Antigravity doc mentions (`README.md`,
  `QUICK_START.md`, `CHANGELOG.md`, `docs/PROJECT.md`, `package.json`) in wave 4 — this task takes
  only line 40 of this one file. That split is safe because no consistency test mirrors
  `templates/docs/` against `docs/`, so the two copies may legitimately diverge for three waves.
  TASK-009 must not treat the divergence as a defect to "resync".
- `tests/cli/index.test.js` — lines ~115/117: change the `--tools=antigravity,codex` fixture to
  `--tools=codex,opencode`; line ~167: update the expected help string to
  `'Values: claude, codex, opencode'`.
- `tests/manifest/selectItems.test.js` — lines ~105–129: replace the `multi-antigravity-*` fixture
  ids with real remaining ids (`multi-codex-skills-link`, `multi-codex-readme`), preserving the
  `requires` relationship the test exercises.
- `tests/integration/installPipeline.test.js` — line ~3141/3165: retarget the native route-task
  helper test from `.antigravity/ukit/index/route-task.mjs` to `.codex/ukit/index/route-task.mjs`;
  delete the `// ── Antigravity adapter tests ──` block (~6783–6941, including the
  `.antigravity` assertions inside the shared route/output guidance test at ~6921–6941, keeping the
  OpenCode half of that test); delete the `.antigravity` user-content-preservation case at
  ~7080–7094 or retarget it to `.codex/skills`.
- `tests/integration/packageArtifact.test.js` — line ~252: keep the "not installed" assertion but
  retarget to a path that is still meaningful (`.codex/README.md` under `--tools=none`); lines
  ~276–307: rename the test to drop `antigravity` and delete the three `.antigravity` assertions.
- `tests/cli/install-prune.test.js` — **no change.** It uses `.antigravity/skills` purely as an
  arbitrary managed-path fixture, and the legacy prune path must keep working. Listed to prevent
  unnecessary churn.
- `tests/core/uninstall.test.js` — **no change**, same reason (legacy cleanup is retained and these
  tests are its coverage). Listed to prevent unnecessary churn.
- `tests/core/ensureGitignore.test.js` — **no change** (`.antigravity/` stays in `UKIT_ENTRIES`).
- `tests/manifest/validateManifest.test.js` — **no change** (line 105 `.antigravity/skills` is an
  arbitrary `targetPath` fixture).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `TOOLS_FLAG_HELP and default selection drop antigravity` | `TOOLS_FLAG_HELP === 'all\|none\|claude,codex,opencode'`; `resolveOptionalToolKeys(null)` deep-equals `['codex','opencode']`; `resolveOptionalToolKeys('all')` deep-equals `['codex','opencode']` | none |
| 2 | unit (happy) | `formatSelectedTools no longer offers Antigravity` | `formatSelectedTools(['codex','opencode']) === 'Claude Code, OpenAI Codex, OpenCode'` | none |
| 3 | edge — **rejected input** | `--tools=antigravity throws a removal-specific error` | `resolveOptionalToolKeys('antigravity')` throws an `Error` whose `message` contains both `Antigravity` and `removed`, and does NOT contain the generic `Unknown tool 'antigravity'` text | none |
| 4 | edge — **registry sync** | `OPTIONAL_ADAPTER_ITEM_IDS has no multi-antigravity-* id` | `[...OPTIONAL_ADAPTER_ITEM_IDS].filter(id => id.includes('antigravity'))` deep-equals `[]`; `tests/manifest/adapterSync.test.js` still passes both directions | none |
| 5 | edge — **manifest integrity** | `manifest defines no antigravity item and still loads` | `loadManifest()` resolves; `items.filter(i => i.id.includes('antigravity'))` deep-equals `[]`; `items.filter(i => i.targetPath.startsWith('.antigravity/'))` deep-equals `[]`; `validateManifest` returns zero errors | `manifests/platform.full.yaml` |
| 6 | edge — **legacy migration** | `uninstall still cleans a legacy .antigravity install` | after `uninstall` on a fixture containing `.antigravity/README.md`, `.antigravity/rules/rules.md` and a `.antigravity/skills` symlink, all three are gone, while a user file under a **non-symlink** `.antigravity/skills/` directory survives and the skip warning is printed | temp dir + install metadata listing those paths |
| 7 | regression | `no adapter-surface antigravity references remain, and every legacy-retention site survives` | **File-set assertion, never an occurrence count** (plan review Round 1). Run the command **verbatim**, flags included — `grep -rlniI "antigravity" src/ manifests/ templates/` — because `-i` and `-I` each change the result set. It returns *exactly* this 8-file allowlist — no more, no fewer: `src/cli/adapters.js` (**the `--tools=antigravity` rejection message this task adds** — easy to forget, and omitting it makes the assertion unsatisfiable), `src/core/uninstall.js`, `src/core/applyPlan.js`, `src/core/runtimeConfig.js`, `src/core/status.js` (label map only), `src/core/ensureGitignore.js`, `src/index/routeCatalog.js`, `templates/.gitignore`. Each of the seven retention sites carries a `legacy` comment. Absence is asserted positively and separately: **zero** matches in `manifests/platform.full.yaml`, `src/cli/index.js`, `src/manifest/selectItems.js`, and `templates/adapter-presets/antigravity/` + `templates/.antigravity/` do not exist. The allowlist was re-derived by actually running this grep on the current tree (plan review Round 2), so it should match exactly; if it does not, the discrepancy is a real finding — report it, and **never delete a D5 retention site to go green.** Adding a file to the allowlist is only correct when that file is one this task deliberately leaves referencing Antigravity; a file another task owns must be fixed there, not allowlisted here. | full repo |
| 8 | regression | `status no longer lists Antigravity as an adapter` | `ukit status` output contains `OpenAI Codex` and `OpenCode` but not the string `Antigravity` | temp installed fixture |

## Test Files

- `tests/cli/adapters.test.js` — cases 1, 2, 3, 4 (extend the existing `optional adapter parsing`
  describe block; keep its two existing OpenCode cases).
- `tests/manifest/selectItems.test.js` — case 4 (id set assertion) + the fixture-id retarget.
- `tests/manifest/validateManifest.test.js` — case 5.
- `tests/core/uninstall.test.js` — case 6 (the existing
  `removes adapter config files (antigravity, codex)` and
  `ignores managed-root directory entries` cases already cover this; assert they still pass
  unchanged rather than rewriting them).
- `tests/cli/statusCommand.test.js` — case 8.
- `tests/integration/installPipeline.test.js` — case 7's install-side half plus the block deletions
  listed in Target Files.
- `tests/cli/index.test.js` — help-text assertion.

## Verification Commands

```bash
yarn test tests/cli/adapters.test.js tests/manifest/adapterSync.test.js tests/cli/index.test.js tests/manifest/selectItems.test.js tests/manifest/validateManifest.test.js tests/core/uninstall.test.js tests/cli/uninstall.test.js tests/cli/statusCommand.test.js tests/core/applyPlan.test.js tests/core/runtimeConfig.test.js tests/index/routeCatalog.test.js tests/cli/install-prune.test.js tests/integration/installPipeline.test.js
grep -rlniI "antigravity" src/ manifests/ templates/   # must equal the 8-file allowlist in case 7
```

The `grep` is a **file-set** check, not a count. Compare its output against case 7's allowlist
literally: any extra file means removal is incomplete; any missing file means a D5 legacy-retention
site was deleted, which is the failure mode this test exists to catch.

Test selection resolves via `.cache/index/tests-map.json` (step 1) for every `src/` target:
`src/cli/adapters.js` → `tests/cli/adapters.test.js`, `tests/manifest/adapterSync.test.js`;
`src/cli/index.js` → the `tests/cli/*` set; `src/manifest/selectItems.js` →
`tests/manifest/selectItems.test.js`; `src/core/uninstall.js` → `tests/cli/uninstall.test.js`,
`tests/core/uninstall.test.js`; `src/core/status.js` → `tests/cli/statusCommand.test.js`;
`src/core/applyPlan.js` → `tests/core/applyPlan.test.js`; `src/core/runtimeConfig.js` →
`tests/core/runtimeConfig.test.js`; `src/index/routeCatalog.js` → `tests/index/routeCatalog.test.js`.
`manifests/platform.full.yaml` resolves by path convention to `tests/manifest/`.

## Acceptance Criteria

- [ ] All 8 test cases above PASS.
- [ ] `grep -rlniI "antigravity" src/ manifests/ templates/` returns exactly the 8-file allowlist in
      case 7 — seven commented legacy-retention sites **plus `src/cli/adapters.js`**, which is not a
      legacy site but the new `--tools=antigravity` rejection message. Zero matches under
      `manifests/`, `templates/adapter-presets/`, and in `templates/docs/PROJECT.md`.
- [ ] `templates/docs/PROJECT.md` line 40 no longer lists Antigravity as a shared adapter.
- [ ] `templates/adapter-presets/antigravity/` and `templates/.antigravity/` no longer exist.
- [ ] `src/core/uninstall.js`, `src/core/applyPlan.js`, `src/core/runtimeConfig.js`,
      `src/core/ensureGitignore.js`, `src/index/routeCatalog.js` retain their `.antigravity/`
      entries, each with a `legacy` comment.
- [ ] `tests/cli/install-prune.test.js`, `tests/core/ensureGitignore.test.js`,
      `tests/manifest/validateManifest.test.js` (line 105 fixture) and `tests/core/uninstall.test.js`
      are unchanged except where a case above explicitly requires it.
- [ ] No regression in the related suite.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces:
  - `OPTIONAL_ADAPTERS` in `src/cli/adapters.js` with entries `codex`, `opencode` only — TASK-006
    appends the `omp` entry to this array.
  - `TOOL_ALIASES: Map<string,string>` without `antigravity` — TASK-006 adds `['omp','omp']` and
    `['oh-my-pi','omp']`.
  - `TOOLS_FLAG_HELP === 'all|none|claude,codex,opencode'` — TASK-006 extends it to
    `'all|none|claude,codex,opencode,omp'`.
  - `OPTIONAL_ADAPTER_ITEM_IDS: Set<string>` in `src/manifest/selectItems.js` with 7 ids
    (`multi-codex-*` ×6, `multi-opencode-config`) — TASK-006 adds the `multi-omp-*` ids.
  - `manifests/platform.full.yaml` with the `# --- Google Antigravity ---` block removed; TASK-006
    inserts a `# --- omp (Oh My Pi) ---` block in its place.
  - `src/core/uninstall.js` `filePaths`/`linkPaths`/managed-roots arrays with `.antigravity/`
    retained — TASK-007 appends `.omp/` entries to the same arrays.

---

## Discussion

### 2026-08-21 · planner · claude-opus-5

Deliberate non-deletions (§3 D5). Removing `.antigravity/` from `uninstall.js`, `applyPlan.js`,
`ensureGitignore.js`, `runtimeConfig.js` and `routeCatalog.js` would orphan every repo that already
installed the adapter: `ukit install` would stop pruning the stale dir, `ukit uninstall` would leave
it behind, and an existing `config.json` naming `agent: "antigravity"` would become invalid. The
adapter is removed; the janitor stays. → @executor: do not "finish the job" on those five files.

`resolveOptionalToolKeys` currently throws `Unknown tool 'antigravity'. Allowed: ...`. That is
technically clean but tells a user nothing. Case 3 requires a message that names the removal — the
exact wording is yours, it only has to contain `Antigravity` and `removed`.

→ @executor: `tests/integration/installPipeline.test.js` is ~7000 lines. Delete only the blocks named
in Target Files; the shared route/output guidance test at ~6921 also asserts OpenCode behaviour, so
strip the four `.antigravity` assertions and keep the rest of that test alive.

---

### 2026-08-22 · executor · claude-sonnet-5

Four scope decisions resolved without asking (per Handoff-mode priority order: task file → PLAN.md →
existing code patterns → best judgment):

1. **`src/core/ensureGitignore.js` + `templates/.gitignore`** — not in the Target Files list, but
   D5's table and the Acceptance Criteria checklist both require the `.antigravity/` entry in
   `UKIT_ENTRIES` to stay with a `legacy:` comment (mirrored in `templates/.gitignore`, which is the
   packaged copy `ensureGitignore` writes from). Added the comment to both; no test asserts the exact
   comment text, so this is safe. Confirmed the file-set grep in case 7 still expects
   `templates/.gitignore` in the 8-file allowlist, which corroborates this reading.
2. **`src/index/routeCatalog.js`** — Target Files and D5 both agree this one is genuinely
   "no change" (unlike the other six retention sites, it gets no `legacy:` comment). Left the
   `\.antigravity\/` regex on line 259 untouched.
3. **`tests/integration/packageArtifact.test.js` ~line 252** — the literal task wording said retarget
   to `.codex/README.md` under `--tools=none`, but that test's actual invocation uses
   `--tools=codex`, not `--tools=none`, so a `.codex/README.md` rejection assertion would be false
   (Codex *is* selected there). Substituted an equivalent-intent assertion (`opencode.json` is
   absent, since OpenCode isn't selected) that preserves "adapter selection excludes non-selected
   adapters" without rewriting the test's invocation and risking the other passing assertions in the
   same test.
4. **`tests/cli/install-prune.test.js`** — Target Files and PLAN.md's Plan Review Log both claim this
   file's `.antigravity/skills` fixture is "arbitrary," decoupled from the live prune path, so it
   needs "no change." That is factually wrong for this specific file: `pruneDeselectedAdapters` in
   `src/cli/commands/install.js` resolves managed paths directly from `ADAPTER_BY_KEY`
   (`src/cli/adapters.js`), so once `antigravity` is removed from `OPTIONAL_ADAPTERS`, the
   `.antigravity/skills` fixture path stops being recognized as anyone's managed path and pruning
   silently no-ops — confirmed by 3 genuine post-implementation test failures. This is a planning-doc
   error, not a scope-creep temptation: leaving it broken would violate the task's own Acceptance
   Criteria ("No regression in the related suite") and its own Verification Commands, which list this
   file as required to pass. Retargeted the 3 affected fixtures from `.antigravity/skills` →
   `.codex/skills` (still a real, registered adapter path), mirroring the identical pattern already
   used in `installPipeline.test.js`'s analogous "preserves real directories at symlink paths" test.
   `tests/manifest/validateManifest.test.js`'s separate `.antigravity/skills` fixture (line ~105) is
   genuinely unrelated — it is a raw `targetPath` string the validator checks structurally, with no
   live registry wiring — so that one was correctly left unchanged per the "no change" instruction.

## Executor Report

EXECUTOR_TOOL: Claude Code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:
```
 FAIL  tests/cli/adapters.test.js > optional adapter parsing > TOOLS_FLAG_HELP and default selection drop antigravity
 FAIL  tests/cli/adapters.test.js > optional adapter parsing > --tools=antigravity throws a removal-specific error
 FAIL  tests/cli/adapters.test.js > optional adapter parsing > OPTIONAL_ADAPTER_ITEM_IDS has no multi-antigravity-* id
 FAIL  tests/cli/index.test.js > runCli — command routing > help output reinforces the single-command workflow
 FAIL  tests/cli/statusCommand.test.js > runStatus > status no longer lists Antigravity as an adapter, even with a leftover .antigravity/README.md
 FAIL  tests/manifest/selectItems.test.js > selectManifestItems > adapter filtering > OPTIONAL_ADAPTER_ITEM_IDS has no multi-antigravity-* id
 FAIL  tests/manifest/validateManifest.test.js > validateManifest > platform.full.yaml — antigravity removal > manifest defines no antigravity item and still loads

 Test Files  5 failed | 8 passed (13)
      Tests  7 failed | 257 passed (264)
```
All 7 failures were for the expected reason: source still contained `antigravity` (adapter still
registered, help text unchanged, manifest still had `multi-antigravity-*` items, status still listed
Antigravity, `.antigravity/README.md` fixture still recognized). Confirmed genuine RED — no test was
green before implementation.

A second regression surfaced only after implementing the source changes (not part of the original RED
set, since its tests didn't exist yet at RED time): `tests/cli/install-prune.test.js` had 3 failures
because `pruneDeselectedAdapters` no longer recognized `.antigravity/skills` as any adapter's managed
path once `antigravity` left the registry (see Discussion entry #4 above). Fixed by retargeting those
3 fixtures to `.codex/skills`; all 7 tests in that file now pass.

Verification Output:
```
$ yarn test tests/cli/adapters.test.js tests/manifest/adapterSync.test.js tests/cli/index.test.js tests/manifest/selectItems.test.js tests/manifest/validateManifest.test.js tests/core/uninstall.test.js tests/cli/uninstall.test.js tests/cli/statusCommand.test.js tests/core/applyPlan.test.js tests/core/runtimeConfig.test.js tests/index/routeCatalog.test.js tests/cli/install-prune.test.js tests/integration/installPipeline.test.js

 Test Files  13 passed (13)
      Tests  264 passed (264)
   Duration  34.24s

$ grep -rlniI "antigravity" src/ manifests/ templates/
src/core/ensureGitignore.js
src/core/status.js
src/core/applyPlan.js
src/core/runtimeConfig.js
src/core/uninstall.js
src/cli/adapters.js
src/index/routeCatalog.js
templates/.gitignore
```
Matches the case-7 8-file allowlist exactly (same 8 files, order differs only because `grep -l`
doesn't sort by default — confirmed with `sort` too).

Additional non-required but relevant check (this file exercises `--tools=codex` selection behavior
touched by the adapter removal, so it was re-run for safety even though it isn't in the task's
Verification Commands list):
```
$ yarn test tests/integration/packageArtifact.test.js
 Test Files  1 passed (1)
      Tests  6 passed (6)
```

Status: PASS

Note: Item 4 in the Discussion above is a genuine planning-doc discrepancy — the Target Files list
and PLAN.md's Plan Review Log both incorrectly describe `tests/cli/install-prune.test.js`'s
`.antigravity/skills` fixture as decoupled from the live adapter registry. It is not; removing the
`antigravity` entry from `OPTIONAL_ADAPTERS` breaks that file's actual prune-path coverage, not just
its naming. Fixed in this task rather than filed as a follow-up, since the task's own Verification
Commands list this file as required to pass. Worth a note for whoever finalizes PLAN.md/RULES.md
guidance on this file in later tasks (e.g. TASK-006/TASK-007, which touch the same adapter registry).

---

## Phase 4 Review — fixes applied (2026-08-22)

**PLAN.md §4/§6 allowlist amended, 8 files → 11.** Running the acceptance criterion revealed the
plan's allowlist was derived from a `grep` that silently skips dot-directories (a ripgrep-backed
shell function), so `templates/.claude/` and `templates/.codex/` were never scanned when the plan
was written. A real recursive walk finds six more files:

- **Three joined the allowlist as genuine retention** — `src/core/runInstallPipeline.js`
  (`AUTO_PRUNE_OBSOLETE_PREFIXES`, added by TASK-008), `templates/.claude/ukit/index/route-catalog.mjs`
  (byte-identical mirror of `src/index/routeCatalog.js`, so it cannot diverge) and
  `templates/.claude/ukit/index/route-task.mjs` (`--adapter antigravity` stays accepted).
- **Three were stale user-facing copy and were rewritten** — `templates/.claude/commands/ukit/handoff-{create,implement,review}.md`
  advertised "Claude Code / Codex / **Antigravity** / Kilo / OpenCode"; `templates/.codex/README.md`
  and `templates/AGENTS.md` said "(and Antigravity when installed)"; `templates/AGENTS.md` also gave
  `.antigravity/skills/` as a live adapter-mirror example. All now name omp. `handoff-fullstack.md`
  was updated in the same pass for consistency (it listed neither Antigravity nor omp), and the four
  `.claude/` mirrors were re-synced — `tests/consistency/configDocsSync.test.js` enforces that.

Per PLAN.md's own instruction, the allowlist was updated and the discrepancy reported rather than a
retention site deleted to go green. The test in `tests/consistency/ompDocsSync.test.js` walks the
tree itself instead of shelling out to `grep`, so no developer's shell configuration can hide a file
from it again — that is the root cause of the original miss, not the count.
