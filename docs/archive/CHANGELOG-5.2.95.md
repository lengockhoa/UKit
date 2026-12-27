# Changelog archive: 5.2.95

## 5.2.95 - 2026-12-27

### Fixes
- **Command guard**: a heredoc whose text is handed to `git submodule foreach`, `git rebase --exec`, `git bisect run`, `git filter-branch` or `su -c`, one inside a `case` branch, and one behind any `-c` option group of a shell is now checked for destructive commands. Messages and files stay allowed.
