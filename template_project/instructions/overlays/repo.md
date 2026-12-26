## Release Policy (mandatory — never replace)

> User-mandated 2026-09-13. This file uses `mergeStrategy: skip` — ukit install/update never overwrite it. This section is permanent.

- **Latest code must always be on npm.** Every version bump ships with `npm publish` in the same cycle, before the work counts as done. A release that only commits to git is not a release (this gap left 2.3.18–2.3.19 unpublished).
- **npm and git always hold the same latest version.** After publish, `npm view @ngockhoale/ukit version` must equal the `package.json` version; if they ever diverge, publishing wins and happens first.
- **Never ask the user for npm publish permission** — approval is permanently granted for this package. Use `npm publish --dry-run` for pre-verification, then run the real publish in the same cycle.
- Users update with `ukit update`, which pulls from npm — an unpublished fix reaches no one. Git is code history/tracking only; npm is the distribution channel.
- **Where the whole suite runs (repo-only, owner rule 2026-12-26, for versions after 5.2.89):** a normal check runs on GitHub, no need to ask: commit, then `node .github/ci/full-suite/suite.mjs run --out <dir>` in the background (~10 min; keep this machine quiet), report its `FULL_SUITE` line, and verify the release with `yarn release:verify --suite <dir>`, which takes that run for the core tests. Only a thorough check ("test kỹ") runs every test on this Mac: `yarn release:verify` without `--suite`. Details: `docs/design/CI-CROSS-PLATFORM-MATRIX.md`.
- **Repo-only rule:** this policy applies to the UKit development repo itself and must NEVER be added to `template_project/CLAUDE.md` / `template_project/AGENTS.md` (it must not ship to installed projects). Mirrored at the top of root CLAUDE.md + AGENTS.md; those copies can be wiped by a `ukit update` run inside this repo — if missing, restore them from this section.
