# Changelog

All notable changes to UKit are documented here.

## 5.2.93 - 2026-12-27

A bug hunt over the whole toolkit: every bug below was reproduced on 5.2.92 before it was fixed, and has a test.

### Fixes
- **Guards**: deletes and git discards hidden in `$( )`, brackets, `sudo`, `bash -c` or a continued line are stopped, while ordinary cleanup such as `rm -rf dist 2>/dev/null` is allowed again. Copying a secret file, shell globs such as `.e*`, PGP key blocks and quoted credential names are recognised; patches with several files and omp's own edit format are checked file by file.
- **Do not publish**: Vietnamese bans on "phát hành" are recognised, and so is a ban written after its subject ("publish là cấm"). A question or a failure report is no longer read as an order or a ban.
- **Missions and STOP**: two sessions started together keep one mission and their own todos; a later failure withdraws an earlier pass; a check whose exit status is hidden by a pipe is not accepted as proof; "stop the dev server, then ..." is no longer read as a pause.
- **Code index**: functions and classes are no longer lost or invented in TypeScript, SQL, Python, PHP, Java, C# and files with a byte order mark; edits in new folders and in projects below the repository root are noticed.
- **Routing and memory**: Vietnamese typed without accents or stored in decomposed form is understood like normal text; shortened output keeps the error line and its `file:line`; memory entries with Windows line endings are read, changed and forgotten correctly.
- **Install, update, uninstall**: files you edited or restricted keep their content and permissions, a failed update cleans up after itself, and `ukit update` in the home folder no longer installs there.
- **Security scan and UI checks**: a failed dependency audit is no longer shown as clean, fixed findings are verified, and the UI checks report the right lines.
- **Document skills**: Word, PowerPoint and PDF scripts keep comments, spacing, links, group positions and form fields.
- **Test tools**: ci-check no longer reports PASS for a cancelled run, a failed `describe` hook is reported, and tests are selected in packages below the repository root.

Entries for 1.0.0 through 5.2.92 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
