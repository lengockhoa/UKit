# Changelog

All notable changes to UKit are documented here.

## 1.0.0 - 2026-04-16

### Product promise

- Teammates should remember only **`ukit install`** for normal in-project workflow.
- The same command handles first-time workspace setup and refresh inside a project.
- The AI should absorb the complexity: routing, hidden skill activation, context pulling, verification scope, and selective delegation.

### Core capabilities

- **Index-first code localization** so Claude Code, Codex, and Antigravity can find the right files/tests quickly without broad repo reads.
- **Automatic skill routing** from prompt + file/tool evidence, including hidden lanes such as Docker packaging and DuraOne.
- **Scoped verification** that prefers related tests and only widens when shared/risky scope justifies it.
- **Shared multi-adapter workspace** authored once and reused across Claude, Codex, and Antigravity.

### Release hardening

- Made index freshness **source-aware**, not just age-based:
  - stale detection now rebuilds when indexed source/style files changed immediately after the last build
  - symlinked source directories are deduplicated to avoid duplicate/cyclic indexing
  - shipped helpers/mirror follow the same freshness rule after **`ukit install`**
- Broadened hidden index test handling for co-located `.test.mjs`, `.spec.mjs`, `.test.cjs`, and `.spec.cjs`, and kept likely test files out of normal query top matches unless the prompt explicitly asks for tests/specs.
- Tightened the Claude auto-allow hook so interpreter entrypoints (`node`, `python`, `bash`, etc.) are not silently whitelisted as generic safe Bash rules.
- Removed empty `frontend-vue` placeholder components from the shipped hidden skill bundle by replacing them with real reference wrappers for mobile dropdown and form-view usage.
- Cut one extra stale-path freshness reread from shipped index helpers by returning `generatedAtMs` directly from index rebuild summaries and reusing it after rebuild.
- Added packed-artifact smoke coverage proving the published npm tarball can:
  - run `ukit install`
  - ship working index helpers
  - build the shipped index
  - route Docker packaging work
  - support default adapters
  - support nested DuraOne monorepo activation
- Fixed index graph resolution for extensionless React-style internal imports (`.jsx`, `.tsx`, and directory `index.jsx` / `index.tsx`) so rerunning **`ukit install`** rebuilds correct relations/analogs in JSX/TSX projects too.
- Fixed source discovery for supported **symlinked source files** in both the repo runtime and the shipped installed mirror, so alias file paths inside the project remain indexed/searchable even when the real file lives elsewhere.
- Stopped `ukit install` from claiming success before the required source-code index actually finishes; if index build fails, the command now tells maintainers to fix the repo state and rerun **`ukit install`**.
- Slimmed the bundled hidden `canvas-design` asset lane to a curated built-in font set, cutting the published tarball from roughly **3.3 MB** to **1.5 MB** while preserving immediate post-install usability and the one-command `ukit install` workflow.
- Deduped the heavy hidden **OOXML** support bundle used by PPTX/DOCX into a shared installed lane, preserving the same skill paths after `ukit install` via symlinks and safely migrating previously managed real directories on reinstall.
- Reused relations/analogs safely for alias-based projects when code + alias config stay unchanged, reducing wasted rebuild work on repeated refreshes.
- Fixed package file modes so published regular files are readable and shipped hook/bin entrypoints stay executable in the npm artifact.
- Installed full hidden-skill companion bundles (references/scripts/assets) for default skill packs that need them, while keeping the teammate workflow unchanged: remember only **`ukit install`**.
- Cleared stale routed state when a later prompt has no matching skill, preventing old verification policies from leaking into unrelated work.
- Expanded explicit “full suite” verification intent detection so Vietnamese prompts like `chạy full test suite` are honored too.
- Hardened packaging for release-critical templates and adapter presets so publish artifacts match repo behavior.
- Added maintainer-facing production release checklist and completed the missing npm/GitHub release metadata.

### Migration notes

- The old legacy delegation stack is **not** part of the UKit 1.0.0 product surface.
- If you are upgrading an older workspace, rerun **`ukit install`** to refresh the installed files and hidden routing logic.
