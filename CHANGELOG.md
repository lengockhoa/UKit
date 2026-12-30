# Changelog

All notable changes to UKit are documented here.

## 5.3.1 - 2026-12-30

### Fixes
- **omp context warning**: the per-prompt context warning on omp never fired, even at 225k tokens. It read only Claude Code transcripts; it now also reads omp session files (usage and compaction entries).
- **Dangerous command guard**: `mkfs /dev/sdb` (and `mkfs ext4 /dev/sdb`, `sudo mkfs /dev/sdb1`) passed the guard; a `mkfs` with a `/dev/` device is now blocked.
- **Stop gate, one order**: "Fix X and verify the fix", "verify it works" and "verify the fix with the tests" were read as a second order, so a passing check did not close the prompt.
- **Stop gate, file orders**: a clause such as "src/b.js must export c" was dropped as a standing rule, so a verified stop was released with that file not done. A must/should clause that names a file now counts as an order; rules like "only touch src/" still do not.
- **.gitignore from npm**: npm renames the shipped `.gitignore` template to `.npmignore` when it installs the package, so a project without a `.gitignore` got a 4-line file. Install now uses the shipped template.
- **Vietnamese compaction report**: said "trong the shell environment"; now Vietnamese.

Entries for 1.0.0 through 5.3.0 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
