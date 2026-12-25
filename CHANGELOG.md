# Changelog

All notable changes to UKit are documented here.

## 5.2.89 - 2026-12-26

### Fixes
- **A request that asks only for a check, a comparison or research is finished by its answer**: "run the tests and tell me what fails" or "research only, recommend one" is no longer read as a code change. The agent is not told to edit files, and Claude Code no longer sends a finished answer back for an edit or for proof nobody asked for. A request that also names a change ("..., then fix it", "... and ship it") is held to it as before.
- **STOP holds in the session it was given in**: new work ordered in another session of the same project no longer releases a session you stopped. An order in the stopped session, or "continue" given anywhere, still does.
- **Project folders named like system folders can be written**: a relative path such as `bin/count.js` was refused by the file guard in some shell commands as if it were `/bin`. A command that first moves to a directory outside the project is judged by where it really writes.

Entries for 1.0.0 through 5.2.88 are archived in `docs/archive/CHANGELOG-*.md` (GitHub repository).
