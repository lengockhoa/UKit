# Changelog

All notable changes to UKit are documented here.

## 5.2.87 - 2026-12-25

### Fixes
- **Code search without an index**: on a machine with ripgrep installed, a search that matches nothing answers with 0 results instead of an error.

## 5.2.86 - 2026-12-24

With the changes of 5.2.85, whose release page lists smaller fixes too.

### Verification engine
- **Building the code index takes less time**: the native engine prepares the import scan while the rest of each file is read, and a file is searched only for kinds of names whose key word it contains. The index holds the same content.

## 5.2.85 - 2026-12-24

### Security
- **Native engine without known advisories**: the Rust engine is rebuilt with a `serde_json` that no longer carries RUSTSEC-2026-0649, -0650 and -0659.
- **Release check**: `yarn release:verify` looks up every shipped npm and Rust dependency for known advisories and reads every packed file for credentials. A credential, a high or critical npm advisory, any Rust advisory or an unreachable advisory source refuses the release; lower npm advisories are listed.
- **Secret files on omp**: reading a secret file is refused there as on Claude Code.

### Owner orders
- **"Do not publish / push / tag / commit" holds without the word STOP**: on Claude Code and omp the matching command is refused before it runs; on Codex `ukit mission guard` gives the same answer. It holds in later sessions of the project too, until a later message asks for it or you say yes to a question about it. A short order such as "release this" allows it again; only talking about a release does not.
- **Two installs that meet after a killed one** no longer run at the same time.
- **An owner STOP holds for the whole task**, also for a session that joins later; a running job that cannot be identified is named "MAY STILL RUN" instead of being counted as stopped.
- `mission close-check` names each owner restriction that still lacks proof.

### Fixes
- **Code search**: a file that only forwards a name (`export { x } from './y'`) no longer ranks above the file that defines it; the index is rebuilt once after the update.
- **Python, Rust and Go tests**: a test is checked again when the version of a package it imports changes in `pyproject.toml`, `Cargo.toml` or `go.mod`, not only for `package.json`.
- **omp prompt hook**: when the skill router reaches its time limit, it now ends quietly instead of raising an unhandled error.
- **Update after a killed npm**: from this version on, `ukit update` also removes the old copy npm left beside the package after an install that succeeded.
- **Windows**: the worktree index is copied for paths with non-ASCII characters, and the snapshot of a test run works for paths longer than 260 characters.
- **Hung-shell notice**: only processes that work in this project are reported or cleaned up; a test run of another project on the same machine is left alone.
- **Test batches**: two runs started in the same millisecond no longer share a run folder; a batch that ran out of time confirms that its processes are gone.
- **Vitest 4**: test batches with more than one worker start again there.
- **Same request in two sessions**: repeating a prompt in a second session no longer changes the task of the first one or leaves a replaced request open.
- **Projects without the native engine**: the test suggestion after an edit names the related tests again; it could come back empty there.
- **Sessions**: a new session told only to go on takes the open Sol task along, and Sol gets the original prompt; mission commands know the session of the host; the same text sent in two sessions counts once per session.
- **Sol advisor**: a refused `/ukit:sol-review` says in plain text why and what to do.
- **Workers**: a worker of an ended host frees its slot and files when the host reconnects; job liveness works on Alpine.
- **Install and update**: an update killed inside a container no longer blocks the next one; an interrupted update says what to do next; a refused install leaves no empty folders; retired worker presets are removed.
- **Routing**: migrations get their playbook, and a plain "explain" gets none.

### Verification engine
- **Faster plan in large repositories**: a file that many tests share is examined once per plan instead of once per test.
- The test index is kept between runs, damaged index files are rebuilt, the test list is read once per run, and the native engine is chosen by project size. Go, JUnit (Maven, Gradle) and Playwright projects have their own adapter. The limit on waiting for free memory before a test batch can now be set (`lowMemWaitMs`).
- **Selection in the native engine**: which tests a change reaches, and which stored passes may be reused, is decided by the Rust program; without it nothing is skipped or reused. Worktrees of one repository share their stored passes, and a test runs again when an environment variable it reads has changed.
- **The native engine also starts and supervises the test batches**: time limits, cancelling, and ending the whole process group (macOS, Linux) or process tree (Windows). It follows the imports that decide which stored pass is still valid, and counts the word matches of the edit graph. Where no native program fits, the JavaScript runner is used.
- Reading and hashing files in the background uses at most a quarter of the processors.
- **Restricted file access (opt-in)**: tests can be run so that they cannot read or change files in home folders and on other disks (macOS sandbox, Linux bubblewrap).
- **Background calibration (opt-in, `autoCalibrate`)** after a green selective run.
- `ukit mission results` lists the test, review and build results and marks those of older code.

Entries for 1.0.0 through 5.2.84 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
