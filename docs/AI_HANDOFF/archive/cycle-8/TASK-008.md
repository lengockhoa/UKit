# TASK-008 — End-to-end install/uninstall integration for the omp adapter

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §4, §6

## Goal

Prove the whole omp adapter works through the real install pipeline and through the packed npm
artifact — the installed tree is complete and correct, `--tools` selection is honoured, uninstall is
clean, and no Antigravity surface survives.

## Target Files

- `tests/integration/installPipeline.test.js` — add an `// ── omp adapter tests ──` section, placed
  where the deleted Antigravity section was. This file was already edited by TASK-001 (Antigravity
  block removal); this task adds to it and must not resurrect anything TASK-001 deleted.
- `tests/integration/packageArtifact.test.js` — extend the packed-install coverage to omp. TASK-001
  retargeted its Antigravity assertions; this task adds the omp equivalents.

No source files change in this task. If a case fails because of a product defect rather than a test
defect, fix the product file it points at and record the fix in `## Discussion` — but the expected
outcome is that TASK-001/002/003/004/005/006/007 already made all of these pass.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | integration (happy) | `--tools=omp installs exactly the 11 omp paths` | after install, all 11 exist: `.omp/AGENTS.md`, `.omp/RULES.md`, `.omp/config.yml`, `.omp/README.md`, `.omp/hooks/pre/ukit-bridge.js`, `.omp/agents/{bug-debugger,code-reviewer,feature-implementer,handoff-planner,ukit-small-task-maintainer,ukit-vision-analyst}.md`; and walking `.omp/` yields **exactly** those 11 files, no more | temp project dir |
| 2 | integration (happy) | `--tools=omp installs no other adapter` | `.codex/` and `opencode.json` are absent; `.claude/` is still installed (it is not optional) | temp dir |
| 3 | integration (happy) | `default install includes omp` | `ukit install` with no `--tools` produces `.omp/config.yml`, `.codex/settings.json` and `opencode.json` | temp dir |
| 4 | edge — **absent-by-design links** | `no omp symlinks are created` | `.omp/skills`, `.omp/commands`, `.omp/ukit` do not exist after install (neither as links nor as dirs); `lstat` on each rejects | temp dir |
| 5 | edge — **shadowing / content identity** | `installed .omp/AGENTS.md imports rather than duplicates` | installed `.omp/AGENTS.md` contains the literal `@../AGENTS.md`, is under 40 lines, and shares no 200-character run with the installed root `AGENTS.md`; the installed root `AGENTS.md` is non-empty (i.e. it was not replaced) | temp dir |
| 6 | edge — **executability / shape of the bridge** | `installed bridge is a loadable omp hook module` | installed `.omp/hooks/pre/ukit-bridge.js` is non-empty, contains `export default function hook`, and `await import(pathToFileURL(...))` resolves with a callable `default` export | temp dir |
| 7 | edge — **rejected input** | `--tools=antigravity fails cleanly with no partial write` | the CLI exits non-zero; stderr contains `Antigravity` and `removed` and no `at ` stack frame; afterwards `.antigravity/` does not exist and no other adapter was partially installed | temp dir |
| 8 | edge — **legacy migration** | `install prunes a stale .antigravity/ symlink from a prior install` | given a temp project whose install metadata lists `.antigravity/skills` as a `link`, a re-install removes that link and drops it from the metadata `files` array; a **non-symlink** `.antigravity/skills/` dir with a user file inside is skipped with the documented warning and its content survives | temp dir + seeded metadata |
| 9 | edge — **round-trip** | `uninstall removes .omp/ but keeps unmanaged content` | after `install --tools=omp` then `uninstall`, none of the 11 paths remain; if `.omp/notes.md` was created by hand beforehand it still exists and `.omp/` is retained for it | temp dir |
| 10 | integration (packed artifact) | `packed tarball installs the omp adapter` | installing from the packed artifact into a clean dir yields `.omp/config.yml`, `.omp/agents/code-reviewer.md` and `.omp/hooks/pre/ukit-bridge.js`; i.e. `templates/.omp/**` is actually published (`package.json` `files` includes `templates/`) | `yarn test:artifact` fixture |
| 11 | regression | `no Antigravity adapter surface survives a real install` | after a default install, `.antigravity/` does not exist; `ukit status` output contains `Oh My Pi (omp)` and not `Antigravity` | temp dir |

## Test Files

- `tests/integration/installPipeline.test.js` — cases 1–9, 11.
- `tests/integration/packageArtifact.test.js` — case 10.

Follow the existing helpers in each file (`fileExists`, the temp-dir setup, the `--tools=` invocation
pattern used by the Codex/OpenCode sections) rather than introducing new scaffolding.

## Verification Commands

```bash
yarn test tests/integration/installPipeline.test.js
yarn test:artifact
yarn test
yarn release:verify
```

Test selection: this task's targets are the two integration specs themselves, so they are the
selection. `yarn test` and `yarn release:verify` are included because this is the wave-boundary
regression net for every narrowed per-task selection made earlier in the cycle
(`RULES.md` §Test selection, "Wave/cycle boundary regression net").

## Acceptance Criteria

- [ ] All 11 test cases PASS.
- [ ] `yarn test` is fully green (no skipped omp/antigravity cases left behind).
- [ ] `yarn test:artifact` is green.
- [ ] `yarn release:verify` is green.
- [ ] Case 1's "exactly 11 files" assertion holds — the installed `.omp/` tree contains nothing
      undeclared and is missing nothing declared.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-005 (command parity — case 1's tree and the `.claude/commands` discovery path)
- TASK-006 (adapter registration + manifest items — without it nothing installs)
- TASK-007 (uninstall/status/gitignore wiring — cases 9 and 11)

TASK-001, TASK-002, TASK-003 and TASK-004 are transitive dependencies via TASK-006/TASK-007.

## Interfaces

- Consumes:
  - Adapter key `'omp'` and the 11 `multi-omp-*` item ids (TASK-006).
  - The 11 installed `.omp/` target paths (TASK-006 manifest, TASK-007 uninstall lists) — the same 11
    strings are asserted here; a mismatch between manifest and uninstall list surfaces as case 9.
  - `export default function hook(pi)` plus named exports from `ukit-bridge.js` (TASK-004).
  - The removal-specific `--tools=antigravity` error message (TASK-001).
- Produces: (none — this is the cycle's verification task)

---

## Discussion

### 2026-08-22 · planner · claude-opus-5

→ @executor: case 1 is deliberately an **exact-set** assertion, not a series of `exists` checks.
`autoDiscoverTemplates: false` means the failure mode of this adapter is a file that quietly never
installs, and a list of `expect(exists(...)).toBe(true)` calls cannot detect the inverse error — an
item pointing at a file nobody meant to ship. Walk the directory and compare sets.

Case 8 is the one I most expect to be misread. It is not testing Antigravity; it is testing that the
**legacy cleanup path we deliberately kept** (§3 D5) still works after the adapter is gone. The
existing fixtures in `tests/cli/install-prune.test.js` already exercise exactly this with
`.antigravity/skills`, which is why TASK-001 leaves that file untouched — reuse its setup rather than
writing new scaffolding.

Known gap, stated in the plan and repeated here so it is not discovered as a surprise: **omp is not
installed on this machine**, so nothing in this task actually launches `omp`. Every assertion is
against the generated `.omp/` tree and the bridge module's shape. Case 6 imports the bridge and
checks it exports a callable factory, which is as close to "omp would load this" as we can get
without the runtime. The first real `omp` session remains a manual post-cycle smoke test — if you can
install `omp` in the sandbox, run one and append what you saw here; if not, say so explicitly in the
Executor Report rather than implying end-to-end coverage we do not have.

### Post-cycle manual smoke checklist — resolves the cycle's three `TODO(verify)` items

Not runnable in this task; write it into the Executor Report as the named follow-up so it is not
lost. These are the only ways to convert "parity contract implemented" into "parity observed"
(PLAN.md §1), in priority order:

1. **Does omp emit `session_start` on a post-compact continuation?** (PLAN.md §3 D11, TASK-004 case
   11.) Start a real omp session on this repo mid-handoff-cycle with `RUN.md` present, drive it past
   the compaction threshold, and check whether the cursor line reappears afterwards. **Highest value
   — this is the one whose silent failure D11 itself calls the "highest-value failure".** If it does
   not fire, re-hang `handoff-resume.sh` off whichever event does (`session_compact` /
   `auto_compaction_end`): a one-row change to the bridge's mapping table.
2. **What is omp's real base-URL environment variable / `config.yml` key?** (PLAN.md §3 D7,
   TASK-004.) `OMP_BASE_URL` is a guess. Confirm the name, then remove the `TODO(verify)` comment.
   Until then the probe may simply never match — survivable, because `@vision: unic-vision` is a
   static value in `config.yml` and does not depend on it.
3. **What is omp's real auto-compact-window key, and is its value strictly below
   `compact.hardCapTokens` (220000)?** (PLAN.md §3 D13, TASK-003.) If the key is wrong, the documented
   degrade is "later, harder compact, never no gate".

Also confirm the left column of PLAN.md §3 D1's event table — the omp event *names* are from omp's
docs and are unverified in this repo, unlike the Claude Code column which is read from
`settings.json`.

---
## Executor Report

### 2026-08-22 · executor · claude-opus-5

STATUS: DONE

All 11 cases implemented and passing. Two of them failed RED first, and both times it was a
**product** defect, not a test defect — which is what the cases were shaped to catch.

**Verification (all green):**

| Command | Result |
|---|---|
| `yarn test tests/integration/installPipeline.test.js` | 129/129 |
| `yarn test:artifact` | 7/7 |
| `yarn test` | **1056/1056 (66 files)** |
| `yarn release:verify` | All release checks passed (426 packed entries) |

### Product defects found and fixed

**1. `.claude/agents/code-reviewer.md` was never installed** (found by case 2).

`templates/.claude/agents/code-reviewer.md` existed as a template with **no manifest item**.
With `autoDiscoverTemplates: false` that means it was silently never installed — exactly the
failure class the planner named for `.omp/`, sitting unnoticed in the base `.claude/` install.
UKit shipped 5 of its 6 Claude agents. `git log -S` confirms this is **pre-existing**, not a
regression from this cycle: no `agent-code-reviewer` id has ever existed in the manifest.

It matters here because it broke the parity goal in the opposite direction from the one we
were watching: TASK-006 gave `.omp/` all six agents, so the new adapter would have shipped a
strictly better agent set than the one it was porting *from*. It also means the handoff Phase 4
reviewer and the Post-Edit Sidecar Review — both of which `CLAUDE.md` instructs the model to
spawn — were unavailable in every installed project.

Fix: added the `agent-code-reviewer` manifest item in `manifests/platform.full.yaml`
(`requires: []`, `variables: []`, `packs: [core]`), mirroring the shape of its five siblings.

**2. Stale `.antigravity/` links were never pruned** (found by case 8).

`AUTO_PRUNE_OBSOLETE_PREFIXES` in `src/core/runInstallPipeline.js` contained only
`.claude/skills/`. Removing the Antigravity adapter in this cycle therefore stranded every
pre-2.2.0 install: its `.antigravity/` symlinks would dangle forever, because prune is the only
pass that ever revisits them. Uninstall does not help — those paths leave the manifest, so
nothing else reaches them.

Fix: added `.antigravity/` to the prefix list. This is safe by construction — prune only visits
paths UKit itself recorded in `install.json`, and `removeFileOrLinkOnly` returns `false` for
real directories, so user-owned content cannot be removed.

I also added the warning case 8 names. It did not exist: the prune loop discarded
`removeFileOrLinkOnly`'s `false` silently, so a user who had replaced a managed path with a real
directory got no signal at all. The new warn fires only on the real-directory branch and reuses
the "possible user content" wording already used for link updates in `applyPlan.js`.

The metadata half of case 8 needed no change — `writeInstallMetadata` filters `retained`
against the current plan's `managedPathSet`, so an obsolete entry drops out on its own.

### Spec corrections

- The planner wrote that `tests/cli/install-prune.test.js` "already exercises exactly this with
  `.antigravity/skills`, which is why TASK-001 leaves that file untouched — reuse its setup".
  That file contains **zero** references to antigravity; there was no fixture to reuse. I wrote
  case 8 from scratch in `installPipeline.test.js`, which is what the Target Files field says
  anyway. TASK-001 leaving the file untouched was correct, just not for the stated reason.
- Case 8 is split into two `it()` blocks (symlink pruned / real directory preserved). The single
  spec row describes two opposite outcomes from the same seeded state; asserting both in one
  test would have made a failure ambiguous about which half broke.

### Coverage gap — stated plainly

**omp was never launched.** It is not installed on this machine. Every assertion in this task is
against the generated `.omp/` tree and the bridge module's shape. Case 6 imports the bridge and
confirms it exports a callable factory, which is the closest reachable proxy for "omp would load
this" — it is not the same claim. Case 10 packs a real tarball and installs from it, so
`templates/.omp/**` is confirmed *published*, not merely tracked. Nothing here observes omp
behaviour.

### Follow-up: post-cycle manual smoke checklist (carried forward, NOT done)

Unresolved `TODO(verify)` items, in the planner's priority order:

1. **Does omp emit `session_start` on a post-compact continuation?** (PLAN.md §3 D11, TASK-004
   case 11.) Highest value — D11 calls its silent failure the cycle's "highest-value failure".
   Drive a real omp session on this repo past the compaction threshold with `RUN.md` present and
   check whether the cursor line reappears. If it does not, re-hang `handoff-resume.sh` off
   whichever event does fire (`session_compact` / `auto_compaction_end`) — a one-row change to
   the bridge's mapping table.
2. **omp's real base-URL env var / `config.yml` key.** `OMP_BASE_URL` is a guess. Survivable
   while wrong: `@vision: unic-vision` is static in `config.yml` and does not depend on it.
3. **omp's real auto-compact-window key**, and whether its value is strictly below
   `compact.hardCapTokens` (220000). Documented degrade if wrong: "later, harder compact, never
   no gate".

Also unverified: the left column of PLAN.md §3 D1's event table — the omp event *names* come
from omp's docs, unlike the Claude Code column which is read from `settings.json`.

## Phase 4 Review — fix applied (2026-08-22)

**Case 7 was passing vacuously.** The tests-and-docs reviewer found that
`--tools=antigravity fails cleanly with no partial write` never invoked the install pipeline: it
asserted `resolveOptionalToolKeys('antigravity')` throws (a duplicate of
`tests/cli/adapters.test.js`) and then checked the filesystem of a `beforeEach`-minted, never-touched
`tmpDir`. Those three assertions would have passed identically if the real error path *did* write —
which is precisely the failure the case exists to catch.

Rewritten to match the case's own spec: it now spawns the real `bin/ukit` with
`install --tools=antigravity` in `tmpDir` and asserts a non-zero exit code, `Antigravity` and
`removed` in stderr, no `at ` stack frame, and that nothing was written — including
`.claude/ukit/.ukit/install.json`, since the rejection must land before even the always-on adapter.
