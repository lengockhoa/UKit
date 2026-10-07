# TASK-004 — Pin `*.sh` to LF (repo + shipped `.claude/.gitattributes`) and document the Windows fix

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-004 row), §3 (Docs/LF), §4, §5
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 (CRLF risk), §5 FR-008, FR-009, §13
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Guarantee hook `.sh` files stay LF (a CRLF checkout makes bash fail on `\r`), ship that rule into
installed `.claude/` trees without touching the user's root `.gitattributes`, and document the
Windows launcher, `spawn-unavailable`, `UKIT_BASH_BIN` and the troubleshooting path.

## Target Files

- `.gitattributes` (new) — `*.sh text eol=lf` (one comment line above it is fine).
- `template_project/.claude/.gitattributes` (new) — `*.sh text eol=lf`.
- `manifests/platform.full.yaml` — new item next to `ukit-runtime-scripts` (≈:1502):
  `id: claude-gitattributes`, `type: config`, `sourceTemplate: .claude/.gitattributes`,
  `targetPath: .claude/.gitattributes`, `requires: []`, `mergeStrategy: skip`, `variables: []`,
  `enabledByDefault: true`, `packs: [core]`.
- `CHANGELOG.md` — new top section `## Unreleased (3.4.22)` above `## 3.4.21 - 2026-10-07` (see Discussion).
- `docs/UKIT_INTERNALS.md` and `template_project/docs/UKIT_INTERNALS.md` — taxonomy paragraph
  (:278-289) adds `spawn-unavailable` and one bullet on the win32 bash launcher
  (absolute `UKIT_BASH_BIN` → `CLAUDE_CODE_GIT_BASH_PATH` → Git default paths → absolute PATH
  entries with System32/WindowsApps skipped → none = `spawn-unavailable`; forward-slash path;
  `spawn-unavailable` is win32-launcher-only — POSIX spawn errors stay fail-closed;
  `UKIT_HOOK_SHELL_PLATFORM` diagnostic override). Files must stay byte-identical.
- `docs/INSTALL.md` — under `## Troubleshooting` (:149) add `### Windows: every Edit/Write/Bash is denied by a UKit hook`.
- `tests/manifest/shellLfAttributes.test.js` (new).

## Progress

(none yet)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | `root and shipped .gitattributes pin *.sh to LF` | both `.gitattributes` and `template_project/.claude/.gitattributes` match `/^\*\.sh\s+text\s+eol=lf\s*$/m` | files on disk |
| 2 | unit (happy) | `manifest ships .claude/.gitattributes without overwriting user files` | YAML-parsed `manifests/platform.full.yaml` has exactly one item with `id === 'claude-gitattributes'`, `sourceTemplate === '.claude/.gitattributes'`, `targetPath === '.claude/.gitattributes'`, `mergeStrategy === 'skip'`, `packs` includes `'core'`; `template_project/.claude/.gitattributes` exists | `yaml` package (already a dependency) |
| 3 | edge (repo invariant) | `every tracked .sh is stored and checked out LF` | `git ls-files --eol -- '*.sh'` (cwd repo root) yields ≥ 1 line and every line starts with `i/lf` and contains `w/lf` | git working tree |
| 4 | edge (attribute resolution, nested path) | `git resolves eol=lf for hook and nested runtime scripts` | `git check-attr eol -- template_project/.claude/hooks/protect-files.sh template_project/.claude/ukit/runtime/hook-input.sh` → both lines end with `eol: lf` | needs #1 files present |
| 5 | unit (docs) | `changelog and docs describe the fix` | first `## ` heading of `CHANGELOG.md` is `## Unreleased (3.4.22)` and its section contains `spawn-unavailable`, `UKIT_BASH_BIN`, `Git for Windows`; `/^## \d+\.\d+\.\d+ - /m` first match is still `## 3.4.21 - `; `docs/UKIT_INTERNALS.md` byte-equals `template_project/docs/UKIT_INTERNALS.md` and contains `` `spawn-unavailable` ``; `docs/INSTALL.md` contains `### Windows: every Edit/Write/Bash is denied by a UKit hook` and `UKIT_BASH_BIN` | files on disk |

## Test Files

- `tests/manifest/shellLfAttributes.test.js` (new) — vitest; `spawnSync('git', …, { cwd: ROOT, encoding: 'utf8' })`; `ROOT = path.resolve(import.meta.dirname, '../..')`.

## Verification Commands

No lint/typecheck script exists in `package.json`.

```bash
yarn test tests/manifest/ tests/consistency/instructionRender.test.js tests/consistency/releaseTruthfulness.test.js tests/consistency/staleVersionProse.test.js tests/integration/artifactReferenceIntegrity.test.js
yarn docs:render:check
```

## Acceptance Criteria

- [ ] All 5 tests pass; #1, #2, #4, #5 fail (RED) before the change.
- [ ] `tests/manifest/` (incl. `validateManifest.test.js`) and the consistency suites above stay green.
- [ ] `releaseTruthfulness.test.js` still green (no versioned 3.4.22 heading yet).
- [ ] No version number is written into `docs/INSTALL.md` / `UKIT_INTERNALS.md` (stale-version prose guard).
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- none (docs/config only; describes the SPEC FR-001..FR-007 contract, no code import)

## Interfaces

- Consumes: SPEC FR-001 candidate order, FR-004 warning text/`spawn-unavailable`, FR-007 doctor remedy — for documentation only.
- Produces: `.claude/.gitattributes` install item `claude-gitattributes`; `CHANGELOG.md` `## Unreleased (3.4.22)` section the orchestrator renames to `## 3.4.22 - 2026-10-07` at release.

---

## Discussion

### 2026-10-07 · planner · claude-opus-5-5
- The heading is `## Unreleased (3.4.22)` on purpose: `tests/consistency/releaseTruthfulness.test.js`
  requires the first `## X.Y.Z - <date>` heading to equal `package.json` (3.4.21) until the
  orchestrator bumps. → @orchestrator: rename it at the 3.4.22 bump.
- CHANGELOG content (3-6 bullets): Windows `.sh` hooks now launched via Git Bash
  (`UKIT_BASH_BIN` / `CLAUDE_CODE_GIT_BASH_PATH` / default Git paths / absolute PATH entries,
  never WSL or a cwd `bash.exe`); on Windows a `.sh` hook whose bash cannot be found or started is
  reported as `spawn-unavailable` and warned instead of denying every Edit/Write/Bash;
  POSIX behaviour is unchanged, and timeouts/real blocks/missing gate files/`block-dangerous.sh`
  stay fail-closed; `ukit doctor` flags Windows launch failures; `*.sh` pinned to LF.
- If `validateManifest.test.js` requires items in a particular group/order, follow its rule; do not
  edit that test.

### 2026-10-07 · planner · claude-opus-5-5 — task-budget dismissal
- Validator `VERDICT: needs_breakdown` dismissed: 7 target files > maxTargetFiles: 2 one-line .gitattributes files, 1 manifest item, and 4 docs files of a few lines each (2 are byte-identical twins); total diff is small and one test file covers all of it; the caller caps the cycle at 4 tasks.
