# Changelog

All notable changes to UKit are documented here.

## 5.2.85 - 2026-12-24

### Security
- **Native engine without known advisories**: the Rust engine is rebuilt with a `serde_json` that no longer carries RUSTSEC-2026-0649, -0650 and -0659.
- **Release check**: `yarn release:verify` looks up every shipped npm and Rust dependency for known advisories and reads every packed file for credentials. A credential, a high or critical npm advisory, any Rust advisory or an unreachable advisory source refuses the release; lower npm advisories are listed.
- **Secret files on omp**: reading a secret file is refused there as on Claude Code.

### Owner orders
- **"Do not publish / push / tag / commit" holds without the word STOP**: on Claude Code and omp the matching command is refused before it runs; on Codex `ukit mission guard` gives the same answer. It holds in later sessions of the project too, until a later message asks for it or you say yes to a question about it. A message that talks about a commit or a release without asking for it changes nothing; a short order such as "release this" allows it again.
- **Two installs that meet after a killed one** no longer run at the same time.
- **An owner STOP holds for the whole task**, also for a session that joins later; a running job that cannot be identified is named "MAY STILL RUN" instead of being counted as stopped.
- `mission close-check` names each owner restriction that still lacks proof.

### Fixes
- **Code search**: a file that only forwards a name (`export { x } from './y'`) no longer ranks above the file that defines it; the index is rebuilt once after the update.
- **Python, Rust and Go tests**: a test is checked again when the version of a package it imports changes in `pyproject.toml`, `Cargo.toml` or `go.mod`, not only for `package.json`.
- **Long prompts**: a very long one-line prompt no longer slows the skill router down, and in omp a router run that reaches its time limit ends quietly instead of raising an unhandled error.
- **Windows**: the worktree index is copied for paths with non-ASCII characters, and the snapshot of a test run works for paths longer than 260 characters.
- **Hung-shell notice**: only processes that work in this project are reported or cleaned up; a test run of another project on the same machine is left alone.
- **Closing a task without a worker**: a verified `mission close-check` is recorded once, so `mission metrics` counts the task as completed.
- **Test batches**: two runs started in the same millisecond no longer share a run folder; a batch that ran out of time confirms that its process tree is gone; the kept output of a failed check still shows the counts and the first failing test.
- **Vitest 4**: test batches with more than one worker start again there (two options that version dropped are no longer passed), and a runner that refuses to start is quoted in the report.
- **Safe patch**: a small edit in a very large shared file is counted exactly instead of being refused as a broad rewrite.
- **Same request in two sessions**: repeating a prompt in a second session no longer changes the task of the first one or leaves a replaced request open.
- **Long failure lines**: a very long error line is cut at twice the output budget instead of being passed on whole.
- **Inline-script edits**: a shell command that edits files through an inline script counts as an edit.
- **Projects without the native engine**: the test suggestion after an edit names the related tests again; it could come back empty there.
- **Triage** never suggests test fixtures, mocks or helpers as the cause.
- **Workers**: a start reads the host's own subagent limit.
- **CI check report**: `/ukit:ci-check` counts the tests of each platform again; it said "tests n/a" and a total of 0.
- **Sessions**: a new session told only to go on takes the open Sol task along, and Sol gets the original prompt; mission commands know the session of the host; the same text sent in two sessions counts once per session.
- **Sol advisor**: a refused `/ukit:sol-review` says in plain text why and what to do.
- **Workers**: a worker of an ended host frees its slot and files when the host reconnects; job liveness works on Alpine.
- **Install and update**: an update killed inside a container no longer blocks the next one; an interrupted update says what to do next; a refused install leaves no empty folders; retired worker presets are removed.
- **Routing**: migrations get their playbook, and a plain "explain" gets none.

### Verification engine
- **Faster plan in large repositories**: a file that many tests share is examined once per plan instead of once per test.
- The test index is kept between runs, damaged index files are rebuilt, the test list is read once per run, and the native engine is chosen by project size. Go, JUnit (Maven, Gradle) and Playwright projects have their own adapter. Waiting for memory has a limit (`lowMemWaitMs`).
- **Selection in the native engine**: which tests a change reaches, and which stored passes may be reused, is decided by the Rust program; without it nothing is skipped or reused. Worktrees of one repository share their stored passes, and a test runs again when an environment variable it reads has changed.
- **The native engine also starts and supervises the test batches**: time limits, cancelling and ending the whole process tree on macOS, Linux and Windows. It follows the imports that decide which stored pass is still valid, and counts the word matches of the edit graph. The JavaScript runner is used where no native program fits; without one, no test is skipped.
- The dependency graph of a project is kept between runs; the index is rebuilt once after the update. Reading and hashing files in the background uses at most a quarter of the processors.
- **Restricted file access (opt-in)**: tests can be run so that they cannot read or change files in home folders and on other disks (macOS sandbox, Linux bubblewrap).
- **Background calibration (opt-in, `autoCalibrate`)** after a green selective run.
- `ukit mission results` lists the test, review and build results of the present code state and marks those of an older one.

### Package
- Repo-only tools of the release evidence (live runs, cost records, final reports) are no longer shipped.

## 5.2.84

Archived in `docs/archive/CHANGELOG-5.2.84.md` (GitHub repository).

## 5.2.65 – 5.2.83

Archived in `docs/archive/CHANGELOG-5.2.65-5.2.83.md` (GitHub repository).

## 5.2.53 – 5.2.64

Archived in `docs/archive/CHANGELOG-5.2.53-5.2.64.md` (GitHub repository).

## 5.2.37 – 5.2.52

Archived in `docs/archive/CHANGELOG-5.2.37-5.2.52.md` (GitHub repository).

## 5.2.36
Archived in `docs/archive/CHANGELOG-5.2.36.md` (GitHub repository).

## 5.2.26 – 5.2.35
Archived in `docs/archive/CHANGELOG-5.2.26-5.2.35.md` (GitHub repository).

## 5.2.21 – 5.2.25
Archived in `docs/archive/CHANGELOG-5.2.21-5.2.25.md` (GitHub repository).

## 5.2.16 – 5.2.20
Archived in `docs/archive/CHANGELOG-5.2.16-5.2.20.md` (GitHub repository).

## 5.2.11 – 5.2.15

Archived in `docs/archive/CHANGELOG-5.2.11-5.2.15.md` (GitHub repository).

## 5.2.1 – 5.2.10

Archived in `docs/archive/CHANGELOG-5.2.1-5.2.10.md` (GitHub repository).

## 5.1.5 – 5.2.0

Archived in `docs/archive/CHANGELOG-5.1.5-5.2.0.md` (GitHub repository).

## 5.1.0 – 5.1.4

Archived in `docs/archive/CHANGELOG-5.1.0-5.1.4.md` (GitHub repository).

## 3.5.21 – 3.5.40

Archived in `docs/archive/CHANGELOG-3.5.21-3.5.40.md` (GitHub repository).

## 3.5.9 – 3.5.20

Archived in `docs/archive/CHANGELOG-3.5.9-3.5.20.md` (GitHub repository).

Entries for 1.0.0 through 5.0.15 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
