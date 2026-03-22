# BUG INDEX

Append-only index for recurring bug signatures and fast lookup.

## Entry format
- Date:
- Signature:
- Repro command:
- Root cause:
- Files changed:
- Tests used:
- Commit/PR:

---

## Seed samples

- Date: 2026-03-22
- Signature: uninstall deletes files in projects never installed with UKit
- Repro command: `yarn test tests/core/uninstall.test.js`
- Root cause: missing install marker guard before deletion
- Files changed: `src/core/uninstall.js`, `src/cli/commands/uninstall.js`
- Tests used: `tests/core/uninstall.test.js`, `tests/cli/uninstall.test.js`
- Commit/PR: local history (2026-03-22 bug-fix round)

- Date: 2026-03-22
- Signature: ensureGitignore false-negative when entry appears only in comment
- Repro command: `yarn test tests/core/ensureGitignore.test.js`
- Root cause: includes() matched commented lines as active entries
- Files changed: `src/core/ensureGitignore.js`
- Tests used: `tests/core/ensureGitignore.test.js`
- Commit/PR: local history (2026-03-22 bug-fix round)

