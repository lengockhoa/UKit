## Release Policy (mandatory — never replace)

> User-mandated 2026-09-13. This file uses `mergeStrategy: skip` — ukit install/update never overwrite it. This section is permanent.

- **Latest code must always be on npm.** Every version bump ships with `npm publish` in the same cycle, before the work counts as done. A release that only commits to git is not a release (this gap left 2.3.18–2.3.19 unpublished).
- **npm and git always hold the same latest version.** After publish, `npm view @ngockhoale/ukit version` must equal the `package.json` version; if they ever diverge, publishing wins and happens first.
- **Never ask the user for npm publish permission** — approval is permanently granted for this package. Use `npm publish --dry-run` for pre-verification, then run the real publish in the same cycle.
- Users update with `ukit update`, which pulls from npm — an unpublished fix reaches no one. Git is code history/tracking only; npm is the distribution channel.
- **Tests run on GitHub Actions only (repo-only, owner rule 2026-12-26):** never on the owner's Mac, it hangs: no vitest, no `yarn test*`, no `yarn release:verify` without `--suite`, not even for one file. No need to ask: commit, then `node .github/ci/full-suite/suite.mjs run --out <dir>` in the background (~10-15 min), report its `FULL_SUITE` line, and verify a release with `yarn release:verify --suite <dir>`. The tool is in versions after 5.2.90; in an older checkout use a worktree of a branch or tag that has it. Details: `docs/design/CI-CROSS-PLATFORM-MATRIX.md`.
- **Repo-only rule:** this policy applies to the UKit development repo itself and must NEVER be added to `template_project/CLAUDE.md` / `template_project/AGENTS.md` (it must not ship to installed projects). Mirrored at the top of root CLAUDE.md + AGENTS.md; those copies can be wiped by a `ukit update` run inside this repo — if missing, restore them from this section.

## Skill Quality (maintainer-only)
- Editing `template_project/.claude/` skills/agents → read `.claude/skills/skill-quality/SKILL.md` first.
