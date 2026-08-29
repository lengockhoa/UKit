# TASK-006 — Register the omp adapter (CLI + manifest + README)

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (Component A), §3 D10

## Goal

Make `ukit install --tools=omp` (and the default `--tools=all`) install the omp workspace, by
registering the adapter in the CLI, adding one explicit manifest item per omp template file, and
writing the adapter README.

## Target Files

- `src/cli/adapters.js` — append an `omp` entry to `OPTIONAL_ADAPTERS` (after `opencode`, so the
  default ordering stays stable):
  - `key: 'omp'`, `label: 'Oh My Pi (omp)'`
  - `itemIds`: the 11 ids listed below, in manifest order
  - `managedPaths`: `.omp/AGENTS.md`, `.omp/RULES.md`, `.omp/config.yml`, `.omp/README.md`,
    `.omp/hooks/pre/ukit-bridge.js`, `.omp/agents`
  Add `['omp','omp']` and `['oh-my-pi','omp']` to `TOOL_ALIASES`. Extend `TOOLS_FLAG_HELP` to
  `'all|none|claude,codex,opencode,omp'`.
- `src/cli/index.js` — line ~99: extend the `Values: ...` help line to
  `claude, codex, opencode, omp`.
- `src/manifest/selectItems.js` — add the 11 `multi-omp-*` ids to `OPTIONAL_ADAPTER_ITEM_IDS`.
- `manifests/platform.full.yaml` — add a `# --- omp (Oh My Pi) ---` block where the Antigravity block
  used to be (after the Multi-tool Adapters banner, before `# --- OpenAI Codex ---`), with these 11
  items. `autoDiscoverTemplates: false` — a file without an item is silently never installed.

| item id | type | sourceTemplate | targetPath |
|---|---|---|---|
| `multi-omp-agents-md` | config | `.omp/AGENTS.md` | `.omp/AGENTS.md` |
| `multi-omp-rules` | config | `.omp/RULES.md` | `.omp/RULES.md` |
| `multi-omp-config` | config | `.omp/config.yml` | `.omp/config.yml` |
| `multi-omp-readme` | config | `.omp/README.md` | `.omp/README.md` |
| `multi-omp-hook-bridge` | config | `.omp/hooks/pre/ukit-bridge.js` | `.omp/hooks/pre/ukit-bridge.js` |
| `multi-omp-agent-bug-debugger` | config | `.omp/agents/bug-debugger.md` | `.omp/agents/bug-debugger.md` |
| `multi-omp-agent-code-reviewer` | config | `.omp/agents/code-reviewer.md` | `.omp/agents/code-reviewer.md` |
| `multi-omp-agent-feature-implementer` | config | `.omp/agents/feature-implementer.md` | `.omp/agents/feature-implementer.md` |
| `multi-omp-agent-handoff-planner` | config | `.omp/agents/handoff-planner.md` | `.omp/agents/handoff-planner.md` |
| `multi-omp-agent-ukit-small-task-maintainer` | config | `.omp/agents/ukit-small-task-maintainer.md` | `.omp/agents/ukit-small-task-maintainer.md` |
| `multi-omp-agent-ukit-vision-analyst` | config | `.omp/agents/ukit-vision-analyst.md` | `.omp/agents/ukit-vision-analyst.md` |

  `requires: []` for all. `mergeStrategy: overwrite_with_backup` for all (match the Codex adapter's
  README/settings items). `packs: [core]`, `enabledByDefault: true`. `variables:` only where the
  template actually carries a `{{ }}` placeholder — `multi-omp-readme` takes
  `project.name`, `project.stack`, `runtime.packageManager` (mirroring `multi-codex-readme`); the
  others take `[]` unless TASK-002/003/004 left a placeholder in them, in which case list it.

  **No `type: link` items.** Per §3 D10 there is deliberately no `.omp/skills`, `.omp/commands` or
  `.omp/ukit` link — omp's claude provider already reads `.claude/skills` and `.claude/commands`, and
  `.claude/ukit/index/*.mjs` are invoked by path.

- `templates/.omp/README.md` **(new)** — adapter README. Must document: the 11 installed paths; the
  four `modelRoles` and which agent uses which; that the six agent names are shared verbatim with
  Claude Code; that the hook bridge executes `.claude/hooks/*.sh` rather than reimplementing them,
  with its fail-closed/fail-open split; and the D10 rationale (why there are no skills/commands
  symlinks). Mirror the tone and `{{ }}` variable usage of `templates/.codex/README.md`.
- `package.json` — **no change.** The `files` array already contains `templates/`, which covers
  `templates/.omp/`. Listed so the executor does not add a redundant entry (TASK-009 owns the
  metadata edits).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `omp is selectable and in the default set` | `TOOLS_FLAG_HELP === 'all\|none\|claude,codex,opencode,omp'`; `resolveOptionalToolKeys(null)` deep-equals `['codex','opencode','omp']`; `resolveOptionalToolKeys('claude,omp')` deep-equals `['omp']`; `formatSelectedTools(['omp'])` contains `Oh My Pi` | none |
| 2 | unit (happy) | `both omp aliases resolve` | `resolveOptionalToolKeys('omp')` and `resolveOptionalToolKeys('oh-my-pi')` both deep-equal `['omp']`; `resolveOptionalToolKeys('OMP')` (case-insensitive) likewise | none |
| 3 | unit (happy) | `toSelectedAdapterItemIds returns the 11 omp ids` | `toSelectedAdapterItemIds(['omp'])` deep-equals the 11 `multi-omp-*` ids in manifest order | none |
| 4 | edge — **registry sync** | `adapter registries agree in both directions` | `tests/manifest/adapterSync.test.js` passes: every `OPTIONAL_ADAPTERS[].itemIds` entry is in `OPTIONAL_ADAPTER_ITEM_IDS` and vice versa; the omp `itemIds` set equals the set of manifest ids starting with `multi-omp-` | manifest + src |
| 5 | edge — **manifest completeness (silent-miss)** | `every templates/.omp file has an explicit item` | for every file found by walking `templates/.omp/`, there is exactly one manifest item whose `sourceTemplate` resolves to it. A file with no item **fails**, and an item whose `sourceTemplate` names a non-existent file **also fails** | repo files |
| 6 | edge — **absent-by-design links** | `no omp link items exist` | `manifest.items.filter(i => i.targetPath.startsWith('.omp/') && i.type === 'link')` deep-equals `[]`; no item targets `.omp/skills`, `.omp/commands` or `.omp/ukit` | manifest |
| 7 | edge — **rejected input still rejected** | `--tools=antigravity remains a clean removal error` | `resolveOptionalToolKeys('antigravity')` still throws the TASK-001 removal message; adding omp did not reintroduce the alias | none |
| 8 | edge — **ordering / dependency resolution** | `selecting only omp yields only omp adapter items` | `selectManifestItems({items, detectedPacks:['core'], selectedAdapterItemIds: toSelectedAdapterItemIds(['omp'])})` returns zero items whose id starts with `multi-codex-` or `multi-opencode-`, and all 11 `multi-omp-*` items, with no dependency-cycle throw | manifest |
| 9 | edge — **manifest validity** | `manifest still validates` | `validateManifest` returns zero errors; all 11 new `targetPath`s are relative and traversal-free; all 11 ids are unique | manifest |

## Test Files

- `tests/cli/adapters.test.js` — cases 1, 2, 3, 7 (extend the existing `optional adapter parsing`
  describe block).
- `tests/manifest/adapterSync.test.js` — case 4 (already implemented generically; add the
  omp-specific set-equality assertion).
- `tests/manifest/selectItems.test.js` — cases 5, 6, 8.
- `tests/manifest/validateManifest.test.js` — case 9.

## Verification Commands

```bash
yarn test tests/cli/adapters.test.js tests/manifest/adapterSync.test.js tests/manifest/selectItems.test.js tests/manifest/validateManifest.test.js tests/cli/index.test.js
node ./bin/ukit install --tools=omp --help
```

Test selection resolves via `.cache/index/tests-map.json` (step 1): `src/cli/adapters.js` →
`tests/cli/adapters.test.js`, `tests/manifest/adapterSync.test.js`; `src/manifest/selectItems.js` →
`tests/manifest/selectItems.test.js`; `src/cli/index.js` → the `tests/cli/*` set (narrowed to the
help-text spec). `manifests/platform.full.yaml` resolves by path convention to `tests/manifest/`.

## Acceptance Criteria

- [ ] All 9 test cases PASS.
- [ ] `manifests/platform.full.yaml` contains exactly 11 `multi-omp-*` items, none of `type: link`.
- [ ] `templates/.omp/README.md` exists and covers the 11 paths, the four model roles, the shared
      agent names, the bridge's fail-closed/fail-open split and the D10 no-symlink rationale.
- [ ] `package.json` is unmodified by this task.
- [ ] No regression in the related suite.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (owns `src/cli/adapters.js`, `src/cli/index.js`, `src/manifest/selectItems.js`,
  `manifests/platform.full.yaml` in wave 1 — this task edits the same four files and must land on top
  of the Antigravity removal, not race it)
- TASK-002 (the six `templates/.omp/agents/*.md` files that 6 of the 11 items point at)
- TASK-003 (`templates/.omp/AGENTS.md`, `RULES.md`, `config.yml`)
- TASK-004 (`templates/.omp/hooks/pre/ukit-bridge.js`)

## Interfaces

- Consumes:
  - `OPTIONAL_ADAPTERS`, `TOOL_ALIASES`, `TOOLS_FLAG_HELP`, `OPTIONAL_ADAPTER_ITEM_IDS` and the
    Antigravity-free `manifests/platform.full.yaml` — all produced by TASK-001 (see its
    §Interfaces → Produces for exact post-TASK-001 shapes).
  - The 10 template files produced by TASK-002/003/004 at the exact paths listed in the item table.
  - Existing manifest item shape: `{ id, type, sourceTemplate, targetPath, requires, mergeStrategy, variables, enabledByDefault, packs }`.
- Produces:
  - Adapter key `'omp'` with label `'Oh My Pi (omp)'` and the 11 `multi-omp-*` itemIds — TASK-007
    adds the matching `.omp/` lifecycle paths, TASK-008 asserts the installed tree, TASK-009
    documents the `--tools=omp` flag.
  - `templates/.omp/README.md`.

---

## Discussion

### 2026-08-22 · planner · claude-opus-5

→ @executor: `autoDiscoverTemplates: false` is the trap here and it fails **silently**. A template
file with no manifest item is simply never installed — no error, no warning, and the adapter looks
fine until someone wonders why the bridge never runs. Case 5 checks the mapping in *both* directions
for exactly that reason: a missing item and a dangling `sourceTemplate` are equally bad and neither
shows up in a normal install run.

Note the `type: link` asymmetry against Codex, because it looks like an oversight and is not.
`.omp/agents/` must be real files (omp explicitly skips `.claude/agents/*.md` —
`TASK_AGENT_CONFIG_SOURCE = ".omp"` — and the ported frontmatter differs anyway), while
`.omp/skills` / `.omp/commands` must *not* exist at all, because omp's claude provider already reads
`.claude/skills` and `.claude/commands` and adding a native-priority duplicate buys nothing. Case 6
locks that in so a later "make omp consistent with Codex" edit fails loudly.

I chose `mergeStrategy: overwrite_with_backup` for all 11 to match the Codex adapter's config items.
If any of these files is one a user would reasonably hand-edit — `config.yml` is the candidate, since
a non-UNIC provider must change `modelRoles` — `skip` may be the better strategy for it. Make the
call, and record it here with the reason.

---

### 2026-08-22 · executor · claude-opus-5 (orchestrator rescue)

**Why the orchestrator executed this task.** The assigned `feature-implementer` (claude-sonnet-5)
terminated mid-task on an account-level API error ("monthly spend limit"), and the retry for
TASK-007 died the same way — so this is not a task-specific failure and re-spawning the code tier
was not an option. The agent's partial work was real and was preserved, not discarded: it had
written the RED tests for cases 1, 2, 3, 4 and 7 plus the case 5/6/8 fixture scaffolding
(`walk()`, `loadManifest`, `templatesRoot`) into the three spec files, and those edits were copied
out of the worktree before it was torn down. Cases 5, 6, 8 and 9 and the whole implementation are
the orchestrator's work. Both wave-2 worktrees were removed and both `handoff/task-00N` branches
deleted; the remaining tasks ran directly in the main tree, since with no parallel lane left there
was nothing for worktree isolation to protect against.

**`mergeStrategy` decision (the planner's open question): `overwrite_with_backup` for all 11.**
`skip` is right for Codex's `settings.local.json` because that file is a *local override* — the
adapter ships `settings.json` separately and expects the user to own the `.local` copy. omp's
`config.yml` has no such split: it is the shipped config, and there is no `.omp/config.local.yml`
concept in this cycle's scope. Choosing `skip` would mean a user who edited `modelRoles` once never
receives any later change to `bash.patterns` or the compact window — a silent, permanent freeze on
the file that carries the dangerous-command denylist. `overwrite_with_backup` keeps upgrades
flowing and does not lose the edit: it writes a backup, so the user's `modelRoles` values move
rather than vanish. If a `.local` split is wanted later, that is a follow-up, not a strategy change
on this item.

**Verification-command defect found (minor, in the task file itself).** The second listed command,
`node ./bin/ukit install --tools=omp --help`, cannot pass as written: `install` has no `--help`
option, so `parseToolsArg` throws `Unknown option: --help` — on `main` before this task as well.
It is not a regression. The check it was reaching for does hold, from two angles: that very error
message now reads `Supported: --tools=all|none|claude,codex,opencode,omp`, and
`node ./bin/ukit --help` prints `Values: claude, codex, opencode, omp`. Substituted the latter.

**RED evidence for case 5** (the silent-miss check, the one that matters most here): with
`templates/.omp/README.md` temporarily moved aside, `selectItems.test.js` went to `1 failed | 21
passed` on exactly that case; restoring the file returned it to green. So the assertion genuinely
detects an uncovered template rather than passing vacuously.

## Executor Report

- TASK: TASK-006
- STATUS: PASS
- EXECUTOR_MODEL: claude-opus-5 (orchestrator rescue after claude-sonnet-5 hit an account spend limit)
- FILES: `src/cli/adapters.js`, `src/cli/index.js`, `src/manifest/selectItems.js`,
  `manifests/platform.full.yaml`, `templates/.omp/README.md` (new), `tests/cli/adapters.test.js`,
  `tests/manifest/adapterSync.test.js`, `tests/manifest/selectItems.test.js`,
  `tests/manifest/validateManifest.test.js`
- RED: confirmed (case 5 probe above; cases 1-4/7-9 were red before the registry + manifest edits)
- VERIFY: targeted suite 84/84 pass; `yarn test` 1025/1025 pass, 66/66 files
- `package.json`: unmodified, as the task requires.

---

## Phase 4 Review — fix applied (2026-08-22)

**`.omp/agents` in `OPTIONAL_ADAPTERS[].managedPaths` was a single entry; it is now six.** Reported
by the src-wiring reviewer and reproduced directly. The entry was shaped after Codex's
`.codex/agents`, but Codex's is a symlink and omp's is a real directory of real files (omp skips
`.claude/agents/*.md`, per the manifest's own design note). In `pruneDeselectedAdapters`,
`removeFileOrLinkOnly` refuses real directories and returns `false`, so deselecting omp deleted
nothing — while `removeTrackedPathsFromMetadata` still stripped all six descendants from
`install.json`. Net effect: six files left on disk, permanently untracked, under a console message
("because it is not a symlink") written for a different situation entirely.

Fixed by listing the six agent files individually, matching `buildFallbackPaths` in
`src/core/uninstall.js` 1:1, with a comment explaining why omp's entry cannot follow Codex's shape.
Regression test added to `tests/cli/install-prune.test.js` ("deselecting omp removes every agent
file instead of orphaning the directory"): it asserts all six files are gone, that `install.json`
retains nothing that still exists on disk, and the `Removed 7` count. Full `ukit uninstall` was
never affected — its own path list was already correct.
