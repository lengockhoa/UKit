# Changelog

All notable changes to UKit are documented here.

## 5.2.97 - 2026-12-28

### Fixes
- **Command guard**: text written to a file and run in the same command, a shell named by a variable, and a delete of several folders of which only one is a cleanup folder are now judged correctly. Commit messages read from standard input, messages after `git -c user.name=...` and text that is only stored or printed are no longer refused.
- **Publication intent**: more ways to forbid a release are understood ("stop publishing", "dừng phát hành", "publish đang bị cấm", "không sửa, commit, phát hành"); "chưa bị cấm" and "no known bugs, publish it" are no longer read as bans.
- **Stop and resume**: a stop word followed by a concrete order carries out the order, and a new session takes over the open work of an earlier one when told so in other words than "continue".
- **Evidence**: a check inside a skipped or failing-silently shell block no longer counts as a passed test run, and the last labelled review verdict decides; a doubtful approval counts as none.
- **Security**: the report of `/ukit:security` shows the result of the verification that just ran instead of a stale `fix-not-verified`.
- **Project index**: an apostrophe or an address in JSX text no longer hides imports, more symbols are found, and indexing is faster. The index is rebuilt once after the update.
- **Secret scanners**: more random passwords written like a call or a configuration path are hidden.
- **Task store**: a store filled with millions of links by a version before 5.0.1 is cut down to at most 16 related requirements each on the next write (measured: 198 MB to 15 MB).
- **Test audit**: saving a big result that holds one secret is about 300 times faster (50 s to 0.15 s for 300,000 entries).
- Small faults: test command of the impact report, orphan memory marker, choice of the newest ledger, empty message part, paths with non-English letters, and a clearer message when Windows refuses links.

Entries for 1.0.0 through 5.2.96 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
