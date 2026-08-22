# TASK-009 — Documentation + package metadata for omp / Antigravity removal

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §6

## Goal

Make every user-facing document and the package metadata describe the omp adapter and stop
advertising Antigravity — without rewriting the historical records that must stay frozen.

## Target Files

- `README.md` — verified sites:
  - line 3: adapter list in the opening sentence → drop `Antigravity`, add `omp`.
  - lines 60–61: replace the `.antigravity/skills/` and `.antigravity/rules/` bullets with the omp
    installed tree (`.omp/AGENTS.md`, `.omp/RULES.md`, `.omp/config.yml`, `.omp/agents/`,
    `.omp/hooks/pre/ukit-bridge.js`).
  - line 195: the adapter table row → replace the `Antigravity` row with an `omp (Oh My Pi)` row.
    Columns are `| tool | context file | skills | config |`; for omp the context file is
    `.omp/AGENTS.md` (a thin `@../AGENTS.md` import), skills are read from `.claude/skills/` via
    omp's claude provider (**no symlink** — §3 D10), config is `.omp/config.yml` + `.omp/RULES.md`.
- `QUICK_START.md` — line 16: supported-tool list → drop `Antigravity`, add `omp`.
- `docs/PROJECT.md` — line 41: `Shared adapters: Claude Code, OpenAI Codex, Antigravity` →
  `Claude Code, OpenAI Codex, OpenCode, omp (Oh My Pi)`.
- `templates/docs/PROJECT.md` — line 40: same edit, same wording (this is the template installed into
  user projects; the two must stay consistent).
  **Expect this line to be already done.** TASK-001 makes exactly this one-line edit back in wave 1,
  because its file-set grep assertion is red without it (plan review Round 2). So: verify, do not
  re-edit. If the `Shared adapters:` line already reads `Claude Code, OpenAI Codex`, that is the
  correct state — leave it and note it in the Executor Report. Your remaining job here is the
  `docs/PROJECT.md` copy, which converges the two (case 5). Waves 1 and 4 are three waves apart and
  nothing mirror-tests these two files against each other, so the interim divergence is expected and
  is not drift to "fix".
- `CHANGELOG.md` — add **one new entry at the top** for this release, above `## 2.1.5 - 2026-08-19`.
  Follow the existing entry shape: a version + date heading, a short lead paragraph explaining *why*,
  then `### Added` / `### Changed` / `### Removed` sections. Must state: the omp adapter and what it
  installs; the six shared agent names and the four `modelRoles`; the hook bridge (executes the
  existing `.claude/hooks/*.sh`, one source of truth); the `/ukit:*` cross-runtime phrasing; the
  Antigravity removal **and** the retained legacy cleanup (`ukit uninstall` still cleans
  `.antigravity/`, `--tools=antigravity` now errors with a removal message).
  **Do not edit any existing CHANGELOG entry** — lines 628–715 mention Antigravity as historical
  record and are frozen.
- `package.json` — `description`: replace `Antigravity` with `omp`; `keywords`: replace
  `"antigravity"` with `"omp"` and add `"oh-my-pi"`. Do **not** touch `files` or `scripts`
  (TASK-006 already confirmed `templates/` covers `templates/.omp/`).

### Frozen — must not be modified

`docs/AI_HANDOFF/archive/**`, `docs/RELEASE_*.md`, `docs/research/**` (except the *new* file created
by TASK-002), `docs/plans/**`, `docs/UKIT_CODEV_PRINCIPLES.md`, `docs/_baseline/test-output.txt`, and
every pre-existing `CHANGELOG.md` entry. These record what shipped at the time; editing them
falsifies history.

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `user docs advertise omp` | `README.md`, `QUICK_START.md`, `docs/PROJECT.md` and `templates/docs/PROJECT.md` each contain `omp`; `README.md` contains `.omp/config.yml` and `ukit-bridge.js` | repo files |
| 2 | unit (happy) | `package metadata names omp, not antigravity` | `package.json.keywords` contains `omp` and `oh-my-pi` and does **not** contain `antigravity`; `package.json.description` contains `omp` and not `Antigravity` | `package.json` |
| 3 | unit (happy) | `CHANGELOG has a new top entry describing both halves` | the first `## ` version heading in `CHANGELOG.md` is newer than `2.1.5`, and its section (up to the next `## `) contains all of: `omp`, `modelRoles`, `ukit-bridge`, `Antigravity`, `uninstall` | `CHANGELOG.md` |
| 4 | edge — **frozen history** | `historical records are untouched` | `git diff --name-only HEAD` (restricted to the cycle's commits) contains no path under `docs/AI_HANDOFF/archive/`, `docs/plans/`, `docs/RELEASE_`, `docs/_baseline/`, `docs/UKIT_CODEV_PRINCIPLES.md`, nor any pre-existing file under `docs/research/`; and every `CHANGELOG.md` line below the new top entry is byte-identical to `git show HEAD:CHANGELOG.md` | git |
| 5 | edge — **template/doc drift** | `PROJECT.md and its template agree` | the `Shared adapters:` line in `docs/PROJECT.md` and in `templates/docs/PROJECT.md` are byte-identical after the edit | repo files |
| 6 | edge — **stale advertisement** | `no user-facing doc still offers Antigravity as installable` | `README.md`, `QUICK_START.md`, `docs/PROJECT.md`, `templates/docs/PROJECT.md` contain zero case-insensitive `antigravity` matches; `CHANGELOG.md` matches occur only at line ≥ the start of the pre-existing `## 2.1.5` entry, plus the deliberate mentions inside the new top entry | repo files |
| 7 | edge — **documented behaviour matches code** | `docs do not promise symlinks the adapter never creates` | `README.md` contains no `.omp/skills` or `.omp/commands` path; the omp table row states skills are read from `.claude/skills/` | repo files |

## Test Files

- `tests/consistency/ompDocsSync.test.js` **(new)** — cases 1, 2, 3, 5, 6, 7. Follow the style of
  `tests/consistency/configDocsSync.test.js` (vitest, `node:fs`, `root` from
  `fileURLToPath(import.meta.url)`).
- Case 4 is verified by the Verification Command below plus the reviewer's diff read; if it can be
  expressed as a `git show`-based assertion inside the same spec without making it flaky, do that
  instead and note it in `## Discussion`.

## Verification Commands

```bash
yarn test tests/consistency/ompDocsSync.test.js tests/consistency/configDocsSync.test.js tests/core/packageVersion.test.js
git diff --name-only main -- docs/AI_HANDOFF/archive docs/plans docs/research docs/_baseline docs/UKIT_CODEV_PRINCIPLES.md 'docs/RELEASE_*'
yarn test
yarn release:verify
```

Test selection: targets are docs plus `package.json`. `.cache/index/tests-map.json` has no entry for
them (step 1 empty) and `RULES.md` §Test selection's path conventions do not cover them (step 2
empty), so this task creates the dedicated spec above and pairs it with the existing consistency and
package-version specs — a non-empty selection without falling back to `yarn test:release-core`. The
full `yarn test` + `yarn release:verify` run here is the cycle-boundary regression net.

## Acceptance Criteria

- [ ] All 7 test cases PASS.
- [ ] The `git diff --name-only` command above prints **nothing**.
- [ ] `CHANGELOG.md` has exactly one new top entry; every pre-existing entry is byte-identical to
      `git show HEAD:CHANGELOG.md`.
- [ ] `package.json` `files` and `scripts` are unmodified.
- [ ] `yarn test` and `yarn release:verify` are green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-008 (docs must describe what actually ships; the installed tree and its exact 11 paths are
  only settled once the end-to-end integration passes)

TASK-001 through TASK-007 are transitive dependencies via TASK-008.

## Interfaces

- Consumes:
  - The 11 installed `.omp/` paths and the adapter label `'Oh My Pi (omp)'` (TASK-006).
  - The `--tools=omp` / `--tools=oh-my-pi` aliases and the `--tools=antigravity` removal error
    message (TASK-001, TASK-006) — the CHANGELOG must describe the error the code actually throws.
  - The four `modelRoles` names and the six shared agent names (TASK-002, TASK-003).
  - `docs/research/2026-08-22_omp-agent-parity.md` (TASK-002) — link it from the CHANGELOG entry as
    the rationale record for the agent port.
- Produces: (none — final task of the cycle)

---

## Discussion

### 2026-08-22 · planner · claude-opus-5

→ @executor: the trap in this task is the opposite of the usual one — it is over-reach, not
under-reach. `grep -ri antigravity` returns 38 files, and most of them must stay exactly as they are.
`CHANGELOG.md` lines 628–715, every `docs/RELEASE_*.md`, `docs/plans/`, `docs/research/` and
`docs/AI_HANDOFF/archive/` describe what shipped at the time. Rewriting them does not "clean up" the
repo, it makes the project's own history lie about itself. Case 4 and the `git diff --name-only`
check exist to make that failure loud rather than tidy.

Case 7 is a small thing that matters more than it looks. Every other adapter in the README table
advertises a skills **symlink**, and the natural instinct is to write the omp row the same way. omp
deliberately has none (§3 D10) — it reads `.claude/skills/` directly through its claude provider. A
README promising `.omp/skills/` would send users looking for a path that will never exist and that
TASK-008 case 4 actively asserts is absent.

For the CHANGELOG version number: `package.json` is at `2.1.5`. Removing a supported adapter is a
user-visible breaking change for anyone passing `--tools=antigravity`, so `2.2.0` is the honest
floor. Whether this cycle also bumps `package.json.version` is a release decision, not a docs
decision — do not bump it here unless `yarn release:verify` demands it; if it does, say so here.

---
## Executor Report

### 2026-08-22 · executor · claude-opus-5

STATUS: DONE

All 7 cases implemented in the new `tests/consistency/ompDocsSync.test.js` and passing.

**Verification (all green):**

| Command | Result |
|---|---|
| `yarn test tests/consistency/ompDocsSync.test.js tests/consistency/configDocsSync.test.js tests/core/packageVersion.test.js` | 82/82 |
| `git diff --name-only` over the frozen paths | **empty** |
| `yarn test` | **1063/1063 (67 files)** |
| `yarn release:verify` | All release checks passed; packed artifact reports `"version": "2.2.1"` |

`release:verify` reports 66 files / 1056 tests rather than 67 / 1063 — not a gap. It runs
`test:release-core` (`vitest run --exclude tests/integration/packageArtifact.test.js`) and then
`test:artifact` separately; the difference is exactly that one file's 7 tests.

### Version bump — 2.2.1, per explicit user instruction

The planner wrote "do not bump `package.json.version` here unless `yarn release:verify` demands
it". **The user overrode this directly**: *"lên version mới luôn, nâng cấp toàn diện lên 2.2.1"*.
So `package.json` goes `2.1.5 → 2.2.1` and the CHANGELOG's new top entry is headed `2.2.1`.

`tests/core/packageVersion.test.js` pins the exact version string (`it('version is 2.1.5')`), so
it was updated in the same change — it is a version pin, not a behavioural test, and leaving it
would have failed the suite for the intended bump.

The planner's reasoning that `2.2.0` is "the honest floor" still holds and is not contradicted:
removing a supported adapter is user-visible, and 2.2.1 clears that floor.

### Spec correction — cases 1 and 5 overrode the planner's `templates/docs/PROJECT.md` note

The planner said to **verify, not edit**, `templates/docs/PROJECT.md`, and that finding it read
`Claude Code, OpenAI Codex` would be "the correct state — leave it".

That state is not reachable together with the task's own test cases. Case 5 requires the
`Shared adapters:` line in `docs/PROJECT.md` and `templates/docs/PROJECT.md` to be
**byte-identical**, and case 1 requires `templates/docs/PROJECT.md` to contain `omp`. Leaving the
template at `Claude Code, OpenAI Codex` while setting `docs/PROJECT.md` to the full list fails
both. The two cases are the authoritative spec, so both files now read:

```
- Shared adapters: Claude Code, OpenAI Codex, OpenCode, omp (Oh My Pi)
```

I checked the surrounding context first: the line sits in the same `## Delivery Profile` block in
both files, with no `{{ }}` variables, so the two are meant to be literal mirrors.

### Case 4 promoted from manual check to assertion

The task allowed case 4 to stay a shell command plus reviewer eye. It is now a real test. It
resolves the cycle's base commit via `git log --grep='^handoff: plan' -1` and diffs the frozen
paths against `<base>^`, so "frozen" is checkable rather than trusted. It returns early if that
commit cannot be found, so a squash or a rewritten history degrades to a skip instead of a false
failure.

`docs/research/` is deliberately **not** in the test's frozen list even though the task names it:
TASK-002 legitimately adds `2026-08-22_omp-agent-parity.md` there, and a path-level diff cannot
tell a new file from an edited one. The `docs/RELEASE_*` glob is likewise omitted — no such file
exists, so the pattern would be inert. Both were verified by hand via the `git diff --name-only`
command in Verification Commands, which printed nothing.

### Files changed

- `README.md` — line 3 adapter list; the Adapters bullet block (Antigravity's two bullets replaced
  by the five omp paths); the Tool Support table row.
- `QUICK_START.md` — supported-tool list.
- `docs/PROJECT.md` + `templates/docs/PROJECT.md` — the converged `Shared adapters:` line.
- `CHANGELOG.md` — one new `## 2.2.1 - 2026-08-22` entry above `## 2.1.5`. Everything below it is
  byte-identical to `git show d94d99c^:CHANGELOG.md` (verified by `diff`, not by eye).
- `package.json` — `version`, `description`, `keywords`. `files` and `scripts` confirmed unmodified
  by direct JSON comparison against the base commit.
- `tests/consistency/ompDocsSync.test.js` — new.
- `tests/core/packageVersion.test.js` — version pin follows the bump.

### Note — this repo's own generated `CLAUDE.md`

The working copy still reads `## UKit v2.1.5 Shared Runtime`. That file is rendered from
`templates/CLAUDE.md`'s `{{ukit.version}}` at install time and is git-ignored, so it ships nothing
and is not drift. It refreshes on the next `ukit install`. Left alone deliberately rather than
hand-edited, which would only desynchronise it from its template.
