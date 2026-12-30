# CI design: cross-platform test matrix

Status: workflow implemented in `.github/workflows/cross-platform-ci.yml` (helpers in `.github/ci/`), **not yet run**.
Triggers: **`workflow_dispatch` only** (permanent; no push, pull_request, schedule or workflow_run). It runs only when
the user invokes `/ukit:ci-check`. No secrets, `contents: read`. Windows and Linux are **not** native-verified until that workflow passes on those runners;
only macOS arm64 / Python 3.9 has run the tests below.

## Matrix
| runner | node | python |
|---|---|---|
| windows-latest | 22 | 3.12 |
| macos-latest | 22 | 3.12 |
| ubuntu-latest | 22 | 3.12 |

Local macOS dev uses Python 3.9; the lock must therefore stay valid for 3.9 and 3.12 (both have wheels for
every pin — verify per runner, see "Open verification").

## Steps (each job)
1. `actions/checkout`, `actions/setup-node` (22) with yarn cache, `actions/setup-python` (3.12).
2. `yarn install --frozen-lockfile`.
3. Restore **wheel cache** (pip cache dir), key = `${{ runner.os }}-${{ runner.arch }}-py${{ matrix.python }}-${{ hashFiles('tests/python/requirements-test.txt') }}`.
   Cache wheels only — never the venv itself (venvs are not relocatable across OS / Python / paths).
4. `yarn test:python:setup` — explicit provisioning: standard venv, `--only-binary=:all: --no-deps --require-hashes`, TLS untouched.
5. Targeted gates:
   - `yarn vitest run tests/consistency/testHomeIsolation.test.js tests/consistency/testHomeIsolationCrossPlatform.test.js`
   - `yarn vitest run tests/scripts/testPythonSite.test.js tests/scripts/c91ThumbnailArgs.test.js`
   - `yarn test:artifact` (npm pack contents, exclusion globs, path separators)
6. Before/after User Layer guard on the runner: hash `~/.ukit` and the Documents `UKit Support` dir; fail on any diff.
7. Full `yarn release:verify` stays a separate, manually approved job (not part of this matrix).

## Manual-only command: `/ukit:ci-check`
- Helper `template_project/.claude/ukit/index/ci-check.mjs` (installed to `.claude/ukit/index/`); command doc `.claude/commands/ukit/ci-check.md`.
- Modes: default run, `status [runId]` (never dispatches), `--ref <branch>`, `--dry-run` (preflight + cost estimate, never dispatches).
- At most one `gh workflow run` per invocation, no retry; run id persisted write-ahead in `.ukit/storage/ci-check/state.json`; an interrupted run is resumed with `status`.
- Fail-closed budget guard: standard runners only, explicit `timeout-minutes`, no `include`/`exclude` matrix, <= `ciCheck.maxJobs` (5) and <= `ciCheck.maxBilledMinutesPerRun` (400, worst case: Linux 1x / Windows 2x / macOS 10x multiplier). Billing is not verifiable from the CLI (`billingVerified:false`).
- Never pushes: a branch/commit missing from origin is reported as a blocker needing separate approval.

## Default-branch bootstrap (requires separate approval; not done)
`workflow_dispatch` only works for a workflow file that exists on the default branch. Minimal path, without merging C100:
1. Branch `ci/bootstrap-dispatch` from `main`; add ONE file, `.github/workflows/cross-platform-ci.yml`, copied from `.github/ci/bootstrap/cross-platform-ci.main-stub.yml` (manual-only, no-op job).
2. Open a PR to `main`, review, merge by the owner (this is the only change to `main`; nothing else of C100 lands).
3. Afterwards `/ukit:ci-check --ref <branch>` dispatches the workflow version found on `<branch>` (GitHub uses the workflow file at the selected ref, so the real matrix runs).
Do not enable a push trigger as a workaround.

## Notes
- Hook tests execute `skill-router.sh` directly: on windows-latest they need Git Bash or an explicit, reasoned skip.
- Pillow/lxml native extensions come from PyPI wheels matching OS/CPU/ABI; there is no source-build fallback.
- Pin changes require regenerating `tests/python/requirements-test.txt` hashes from PyPI metadata and review.

## Open verification (needs a real run on each OS)
- `os.homedir()` follows USERPROFILE under the isolated env on Windows; 8.3 short temp paths vs `realpath`.
- Each pinned wheel exists for windows-latest (x64), ubuntu-latest (x64), macos-latest (arm64) on Python 3.12.
- venv layout `Scripts\python.exe` on Windows; `py -3` launcher discovery.

## Whole test suite on GitHub, on demand (maintainers; never shipped)
`node .github/ci/full-suite/suite.mjs run [--out <dir>]` tests the commit at HEAD. It needs `gh` signed in and a clean tree.

- It pushes one throwaway branch, dispatches once, runs everything on 20 machines at the same time (14 Linux, 4 macOS, one Linux with the agent programs, one Linux for the handoff tests) and deletes the branch. Nothing is tested on this machine.
- `FULL_SUITE: PASS` means: every test file of the suite reported a result and nothing failed. A machine without a result, a file without a result or another file list is `INCOMPLETE`, never a pass. Cases that no machine ran are listed in `summary.json`.
- 20 is what a free account gets at once; more parts only wait in the queue. Five of them may be macOS. If GitHub finds no macOS machine within 15 minutes it drops that part; the tool asks again up to three times (only when no other part failed) and only then reports `INCOMPLETE`.
- A part that still has no machine after 4 minutes (while the run already has others) gets one second chance: a rescue run on its own throwaway branch (same head, the suite's workflow for those parts only). Its artifacts go to `<out>/rescue/`, `runs.json` records `{dir,id,done,never}` per run and `summary.json` has `rescueRun`. A rescue result counts only for a part in `runs[0].never` (a first-run job that was cancelled/skipped with no step); the first run's cancelled jobs are cancelled once everything is done, so neither run needs to end as `success`.
- `release:verify --suite` accepts such a suite under the same rule: each part is at top level, or in `rescue/` only when listed in `never`; the first run must be completed and every job of it a success, except never-parts' jobs that were cancelled/skipped with no step; the rescue run must be completed, built from the same head by the suite's own workflow for exactly its job names, have no failed job (unserved cancelled ones are fine) and a successful job for each never-part; every counted part has plan.head == head and the verdict is derived again. A suite without a rescue is checked exactly as before.
- `lists.json` says which files need macOS (`mac`) or the agent programs and offline package kits (`tools`), and how long each file takes (4 s and more). Refresh the times when one machine finishes long after the others.
- Files that compare two running times run one at a time after the others on their machine (`measures()` finds them), because next to other tests they fail for the load alone. 
- The whole suite takes about 10 minutes this way; one machine needed 136.5 minutes.
- It adds to `/ukit:ci-check` (Windows, macOS, Linux smoke) and does not replace it.
- A runner has no Codex account, so the two cases that call a Codex model (V5-01:001, V5-02:031) are skipped there and counted as skipped.
- A release check: `yarn release:verify --suite <dir>` with the `--out` folder of a finished run. The test phases then run no file again. They read every stored part again, require a result for each file they stand for, the same commit, a clean tree, and a GitHub run that succeeded on exactly that commit; any doubt fails the phase. Only the light phases run here (test audit, security, dead code, docs, skills, `npm pack --dry-run`).
- Owner rule 2026-12-26: tests of this repository never run on the owner's Mac; it hangs. Do not use `yarn test*`, vitest or `yarn release:verify` without `--suite` there.
