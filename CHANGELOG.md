# Changelog

All notable changes to UKit are documented here.

## 5.2.95 - 2026-12-27

### Fixes
- **Command guard**: a heredoc whose text is handed to `git submodule foreach`, `git rebase --exec`, `git bisect run`, `git filter-branch` or `su -c`, one inside a `case` branch, and one behind any `-c` option group of a shell is now checked for destructive commands. Messages and files stay allowed.

Entries for 1.0.0 through 5.2.94 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
