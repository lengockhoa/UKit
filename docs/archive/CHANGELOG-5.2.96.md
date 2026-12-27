# Changelog archive: 5.2.96

## 5.2.96 - 2026-12-27

### Fixes
- **Command guard**: the usual ways to write a commit, tag, stash or merge message or a pull request, issue or release text that only names a destructive command (`git commit -m "$(cat <<'EOF' ...)"`, `git commit -m '...'`, `gh pr create --body ...`) are no longer refused. Substitutions in the message and commands after it are still checked.
