# Changelog archive: 5.2.94

## 5.2.94 - 2026-12-27

### Fixes
- **Command guard**: a heredoc behind another command inside a substitution that a shell runs, such as `bash -c "$(cd x && cat <<'EOF' ...)"`, `eval`, `ssh` or `source <(...)`, is now checked for destructive commands. The same text in a commit message, a pull request body or a file stays allowed.
- **Output compression**: a line with tens of thousands of blanks no longer keeps the hook busy for many seconds.
