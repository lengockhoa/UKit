# Changelog

All notable changes to UKit are documented here.

## 5.2.98 - 2026-12-29

### Fixes
- **Memory**: a rule that is forgotten or purged also leaves `docs/MEMORY.md` and the older memory files; purging a project rule no longer removes the same rule of the user. Source notes survive two sessions writing at once and stay under their size limit. An unreadable cache no longer makes recall fail, and a damaged older memory file is kept aside before it is rewritten.
- **Compressed output**: the totals and the names of failing tests (up to 40 names) are kept for pytest, unittest, go, node:test, mocha, cargo, tsc, jest, vitest, dotnet, gradle, maven, phpunit and rspec. A git patch is passed through whole when the output starts with it, whichever command printed it (`gh pr diff`, `git stash show -p`). A summary always cites the log of its own output, and one session no longer sees the command output recorded for another session.
- **Install and update**: a full disk no longer truncates `settings.json`. An interrupted install is named as such, and an update run by this version that was rolled back is not reported as unfinished. Line endings of settings files are kept, host files that start with a byte order mark are read, and for projects first installed with this version, uninstall restores the original content of `settings.json`, with its formatting and key order.
- **Links**: `docs/MEMORY.md` that is a symbolic link stays one, and the font, gateway and self-improvement scripts work when their folder is a link.
- **Journals**: a journal or evidence file whose last line was cut by a crash keeps the next record, and a retried step of `ukit vm run` gets its result.
- **Word, PowerPoint and PDF skills**: deleting or restoring Word paragraphs with links, fields, numbering or text boxes gives a valid file; slides keep list numbers and a leading minus sign, and a line that is only wrapped in the HTML source is no longer broken on the slide; PDF check boxes and radio buttons are filled as such.
- **UI skill**: the component inventory reads props behind strings, comments, regular expressions and non-English letters and no longer lists the false ones they caused.
- **Web test skill**: `with_server.py` stops the servers it started and refuses a port that is already taken.
- Small faults: `ukit feedback` with the word help, an empty value of a `ukit decision` option, archived tasks proposed again, two skills with an unreadable header, and `find-polluter.sh` saying "all clean" without having run a test.

Entries for 1.0.0 through 5.2.97 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
