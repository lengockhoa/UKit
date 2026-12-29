# Changelog

All notable changes to UKit are documented here.

## 5.2.98 - 2026-12-29

### Fixes
- **Memory**: a rule that is forgotten or purged also leaves `docs/MEMORY.md` and the older memory files; purging a project rule no longer removes the same rule of the user. Source notes survive two sessions writing at once and stay under their size limit. An unreadable cache no longer makes recall fail, and a damaged older memory file is kept aside before it is rewritten.
- **Compressed output**: the totals and the names of failing tests are kept for pytest, unittest, go, node:test, mocha, cargo, tsc, jest, vitest, dotnet, gradle, maven, phpunit and rspec. Patches printed by any command are passed through whole. A reused summary points at the right log, and one session no longer sees another session's command output.
- **Install and update**: a full disk no longer truncates `settings.json`. An interrupted install is named as such, and an update that was rolled back is not reported as unfinished. Line endings of settings files are kept, host files that start with a byte order mark are read, and uninstall restores the original `settings.json`.
- **Links**: `docs/MEMORY.md` that is a symbolic link stays one, and skills and runtime files work when their folder is a link.
- **Journals**: a journal or evidence file whose last line was cut by a crash keeps the next record, and a retried step of `ukit vm run` gets its result.
- **Word, PowerPoint and PDF skills**: deleting or restoring Word paragraphs with links, fields, numbering or text boxes gives a valid file; slides keep list numbers, a leading minus sign and the line breaks of the source; PDF check boxes and radio buttons are filled as such.
- **UI skill**: the component inventory reads props behind strings, comments, regular expressions and non-English letters, and lists no false ones.
- **Web test skill**: `with_server.py` stops every server it started and refuses a port that is already taken.
- Small faults: `ukit feedback` with the word help, an empty value of a `ukit decision` option, archived tasks proposed again, two skills with an unreadable header, and `find-polluter.sh` saying "all clean" without having run a test.

Entries for 1.0.0 through 5.2.97 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
