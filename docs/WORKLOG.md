# Worklog

Track session-level execution details.

For each significant action, append:
- Date/time
- Action taken
- Files changed
- Verification run
- Outcome

## 2026-03-22

- Date/time: 2026-03-22
- Action taken: Removed manual MCP registration requirement from setup flow and aligned generated AGENTS/install docs for automated `ukit install` behavior.
- Files changed:
  - `templates/scripts/setup-mcp.sh`
  - `templates/docs/INSTALL.md`
  - `templates/AGENTS.md`
- Verification run:
  - `yarn test tests/integration/installPipeline.test.js`
- Outcome: Pass (20/20 tests). `setup-mcp.sh` now auto-creates/updates `.claude/settings.local.json` with `mcpServers.delegator`; install docs no longer instruct manual MCP registration.

---

- Date/time: 2026-03-22
- Action taken: Release v0.3.1 — fix `ukitRoot` bug + skill over-triggering optimization.
- Details:
  - **Bug fix**: `buildPathConfig` in `src/core/paths.js` missing `ukitRoot` field → `doctor` always reported `ukitStateDirExists: false`. Added `ukitRoot` field; verified doctor now shows `true`.
  - **Perf**: Disabled `testing-anti-patterns` skill (302 lines) — fully covered by `testing-quality`. Narrowed `debugging-toolkit` description to exclude "test failure" so it no longer co-triggers with `testing-quality` on test-related tasks.
  - **Release**: Bumped version to `0.3.1`, tagged, linked globally via `yarn link`.
- Files changed:
  - `src/core/paths.js` — add `ukitRoot`
  - `package.json` — version 0.3.0 → 0.3.1
  - `manifests/platform.full.yaml` — `testing-anti-patterns-skill` enabledByDefault: false
  - `templates/.claude/skills/debugging-toolkit/SKILL.md` — narrow description
  - `.claude/skills/debugging-toolkit/SKILL.md` — sync installed copy
- Verification run:
  - `yarn test` — 98/98 pass
  - `ukit doctor` — all checks true
- Outcome: Production-ready. Skills active by default: `debugging-toolkit`, `testing-quality`. No overlap, no co-trigger conflict.

---

- Date/time: 2026-03-22
- Action taken: Enforce docs-update discipline into core workflow templates.
- Details:
  - `delivery/SKILL.md` — expanded Docs Routine: specify exactly when/what to write to WORKLOG, MEMORY.md, PROJECT.md
  - `build.md` — added explicit step 5 "Document" with what to log (built what, files, verification, outcome; update MEMORY/PROJECT if architecture/structure changed)
  - `fix.md` — added explicit step 5 "Document" for non-trivial bugs (root cause, fix, files, verification; update MEMORY if systemic pattern found)
- Files changed:
  - `templates/.claude/skills/delivery/SKILL.md`
  - `templates/.claude/commands/ukit/build.md`
  - `templates/.claude/commands/ukit/fix.md`
  - `.claude/skills/delivery/SKILL.md` (synced)
  - `.claude/commands/ukit/build.md` (synced)
  - `.claude/commands/ukit/fix.md` (synced)
- Verification run: `yarn test` — 98/98 pass
- Outcome: All non-trivial build/fix workflows now have a mandatory Document step covering WORKLOG + MEMORY + PROJECT as applicable.
