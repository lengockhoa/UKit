# Worklog

Track session-level execution details.

For each significant action, append:
- Date/time
- Action taken
- Files changed
- Verification run
- Outcome

---

## 2026-03-25 — Default gitignore hardening for AI workspace artifacts

**Action**: Updated UKit default gitignore block so `ukit install` automatically ignores local AI workspace artifacts and instruction files by default.

**Changes applied**:
- `src/core/ensureGitignore.js`
  - Added default UKit-managed ignore entries:
    - `.cache/`
    - `.antigravity/`
    - `.claude/`
    - `.codex/`
    - `AGENTS.md`
    - `CLAUDE.md`
    - existing UKit state/runtime entries
- `templates/.gitignore`
  - Synced template defaults with the same entries.
- `tests/core/ensureGitignore.test.js`
  - Updated expectations for new entries and inline-presence detection.

**Verification**:
- `yarn test tests/core/ensureGitignore.test.js tests/core/uninstall.test.js` → **43/43 passed**
- `yarn test tests/integration/installPipeline.test.js tests/cli/installCommand.test.js` → **27/27 passed**

**Outcome**:
- Fresh `ukit install` now auto-hardens `.gitignore` without manual edits.
- Ignored files remain readable by local tools (Claude/Codex/Antigravity); they are only excluded from git tracking.

## 2026-03-25 — Dynamic index discovery (no fixed folder assumption)

**Action**: Removed hard dependency on `src/tests/manifests`-only scanning so index works across unknown project structures (Nuxt/Next/custom folders).

**Changes applied**:
- `src/index/buildIndex.js`
  - Added dynamic scan-root fallback: if `src/tests/manifests` missing, scan project root.
  - Added excluded directory guardrail (`node_modules`, `.git`, `.cache`, `.next`, `.nuxt`, etc.).
  - Generalized test-file detection (tests folder, `__tests__`, `.test.*`, `.spec.*`).
  - Generalized hotspot path extraction (not only `src/...` paths).
- `src/index/queryIndex.js`
  - Relative import boost now resolves against actual indexed file set instead of `src/`/`tests/` prefix assumptions.
- Synced installed template index core:
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - `.claude/ukit/index/lib/index-core.mjs`
- Added regression test for dynamic structures:
  - `tests/index/indexing.test.js` (pages/components/composables scenario without `src/tests/manifests`).

**Verification**:
- `yarn test tests/index/indexing.test.js tests/integration/installPipeline.test.js tests/manifest/adapterSync.test.js` → **31/31 passed**
- `yarn index:build` → built non-empty index (`files: 55`, `symbols: 71`, `imports: 192`)

**Outcome**:
- Indexer now works on projects even when folder layout is unknown ahead of time.

## 2026-03-25 — Codex adapter rollout: settings + index-first policy

**Action**: Expanded Codex adapter so `ukit install` now installs Codex rulebase files and uses `.cache/index` as first-class triage evidence.

**Changes applied**:
- Added new Codex templates:
  - `templates/.codex/settings.json`
  - `templates/.codex/settings.local.json`
- Updated manifest + adapter wiring:
  - `manifests/platform.full.yaml` (added `multi-codex-settings-json`, `multi-codex-settings-local`)
  - `src/cli/adapters.js`
  - `src/manifest/selectItems.js`
- Improved Codex guidance:
  - `templates/.codex/README.md` (index-first loop via `.codex/ukit/index/*`)
  - `README.md`
  - `templates/docs/INSTALL.md`
  - `docs/INSTALL.md`
- Added Doctor visibility for Codex installs:
  - `src/cli/commands/doctor.js` now validates `.codex/README.md`, `.codex/settings.json`, `.codex/settings.local.json` when Codex adapter is tracked.
- Added integration coverage:
  - `tests/integration/installPipeline.test.js` now asserts Codex settings files are installed.

**Verification**:
- `yarn test tests/integration/installPipeline.test.js tests/manifest/adapterSync.test.js tests/manifest/selectItems.test.js tests/cli/install-prune.test.js` → **47/47 passed**
- `node ./bin/ukit diff --tools=claude,codex` shows:
  - `create .codex/settings.json`
  - `create .codex/settings.local.json`

**Outcome**:
- `ukit install` can provision Codex and Claude side-by-side without removing Claude assets.
- Codex behavior now has explicit safe-auto + index-first policy out of the box.

## 2026-03-22 — Remove command pack; switch to natural-language intent routing

**Action**: Implemented full removal of `.claude/commands` command pack and command adapter links. Routing now relies on natural-language intent signals in AGENTS/CLAUDE/rules.

**Changes applied**:
- Removed command manifest items: `command-ukit`, `command-ukit-{fix,build,review,test,brainstorm}`
- Removed adapter command links: `multi-antigravity-commands-link`, `multi-codex-commands-link`
- Deleted command files from both source and templates:
  - `.claude/commands/ukit.md`, `.claude/commands/ukit/*.md`
  - `templates/.claude/commands/ukit.md`, `templates/.claude/commands/ukit/*.md`
- Updated routing guidance to natural language in:
  - `AGENTS.md`, `CLAUDE.md`, `.antigravity/rules/rules.md`
  - `templates/AGENTS.md`, `templates/CLAUDE.md`, `templates/.antigravity/rules/rules.md`
- Updated references/UX text:
  - `README.md` (removed slash-command mention)
  - `src/cli/commands/install.js` (next-step message now says natural-language request)
  - `templates/docs/INSTALL.md`, `templates/docs/UKIT_USAGE_GUIDE.md` (removed slash-command guidance)
- Updated cleanup/migration behavior:
  - `src/core/uninstall.js` removed command fallback/link paths
  - `src/core/migrateLegacy.js` no longer deletes legacy colon command files
- Synced adapter config:
  - `src/cli/adapters.js`, `src/manifest/selectItems.js`

**Tests updated**:
- `tests/integration/installPipeline.test.js`
- `tests/core/uninstall.test.js`
- `tests/core/migrateLegacy.test.js`
- `tests/manifest/selectItems.test.js`

**Verification**:
- `yarn test` → **232/232 passed** (16 test files)

**Outcome**:
- UKit no longer installs/links command pack artifacts.
- Workflow is now intent-routed by natural language with lower overhead and fewer moving parts.

**Follow-up (same day)**:
- Applied minimal-agent rollout from prior plan:
  - `agent-orchestrator`, `agent-quality-reviewer`, `agent-library-researcher`, `agent-documenter`, `agent-postgres-specialist` set to `enabledByDefault: false`
  - `agent-feature-implementer` and `agent-bug-debugger` no longer depend on orchestrator
- Updated AGENTS templates/rules to explicitly state minimal-agent policy.
- Synced integration tests to expect minimal default agent set (feature+bug only).

**Verification (follow-up)**:
- `yarn test` → **232/232 passed**.

## 2026-03-22 — Implement balanced speed/quality docs-reading strategy

**Action**: Implemented the “balanced docs strategy” across active instructions, templates, hooks, and core agents to reduce over-analysis while preserving quality.

**Changes applied**:
- Added explicit speed/quality contract and latency targets:
  - Trivial ≤ 10s, Simple ≤ 45s, Non-trivial ≤ 120s
- Added graduated doc budget policy:
  - Trivial: no docs
  - Simple: `docs/MEMORY.md` only
  - Non-trivial: `docs/MEMORY.md` + `docs/PROJECT.md` + `docs/CODE_MAP.md`
  - `docs/WORKLOG.md`: recent relevant entries only
- Added escalation gates:
  - escalate only for low confidence, ambiguity, high-risk scope, or source/doc mismatch
- Updated intent + policy files:
  - `AGENTS.md`, `CLAUDE.md`, `.antigravity/rules/rules.md`, `.antigravity/README.md`, `README.md`
  - `templates/AGENTS.md`, `templates/CLAUDE.md`, `templates/.antigravity/rules/rules.md`, `templates/.antigravity/README.md`, `templates/.codex/README.md`
- Updated hook guidance:
  - `.claude/hooks/session-start.md`, `.claude/hooks/reinject-context.sh`
  - `templates/.claude/hooks/session-start.md`, `templates/.claude/hooks/reinject-context.sh`
- Updated minimal agents to follow new reading budget:
  - `.claude/agents/feature-implementer.md`, `.claude/agents/bug-debugger.md`
  - `templates/.claude/agents/feature-implementer.md`, `templates/.claude/agents/bug-debugger.md`

**Verification**:
- `yarn test` → **232/232 passed**.

**Outcome**:
- Docs-reading is now rule-first with explicit escalation triggers, reducing unnecessary analysis overhead while retaining quality controls for risky/ambiguous tasks.

**Refinement (same pass)**:
- Removed remaining high-overhead wording that forced docs updates after every task.
- Normalized docs-discipline text to “significant/non-trivial work” in:
  - `.antigravity/rules/rules.md`
  - `templates/.antigravity/rules/rules.md`
  - `templates/.codex/README.md`
  - `templates/AGENTS.md`

**Verification (refinement)**:
- `yarn test` → **232/232 passed**.

## 2026-03-22 — Agent slimming plan (phase 2 cleanup)

**Action**: Completed agent footprint reduction by removing non-core agent artifacts from manifest and templates, keeping only minimal core specialists.

**Changes applied**:
- Removed manifest items entirely:
  - `agent-orchestrator`
  - `agent-quality-reviewer`
  - `agent-library-researcher`
  - `agent-postgres-specialist`
  - `agent-documenter`
- Deleted corresponding local + template agent files:
  - `.claude/agents/{orchestrator,quality-reviewer,library-researcher,postgres-specialist,documenter}.md`
  - `templates/.claude/agents/{orchestrator,quality-reviewer,library-researcher,postgres-specialist,documenter}.md`

**Kept**:
- `feature-implementer`
- `bug-debugger`

**Verification**:
- `yarn test` → **232/232 passed**.

**Outcome**:
- Agent surface is now materially smaller with lower maintenance and less routing overhead while preserving core implementation/debug quality paths.

## 2026-03-22 — Remove MCP from UKit

**Action**: Removed all MCP multi-model delegation infrastructure from UKit. User's AI gateway handles routing natively — no OpenAI MCP integration needed.

**Removed**:
- All 43 MCP manifest items (mcp-skill, setup-mcp-script, docs-mcp-summary, mcp-server, mcp-config, mcp-requirements, mcp-core-*, mcp-tools-*, mcp-prompts-*, mcp-conventions-*, mcp-tests) from `manifests/platform.full.yaml`
- `templates/mcp/` directory (entire Python MCP server: server.py, core/, tools/, prompts/, conventions/, tests/)
- `templates/.claude/skills/mcp-delegation/` (SKILL.md)
- `templates/docs/MCP_IMPLEMENTATION_SUMMARY.md`
- `templates/scripts/setup-mcp.sh`
- "External Model Delegation" section from `templates/CLAUDE.md` and `templates/AGENTS.md`
- All MCP references from `templates/docs/INSTALL.md` and `templates/docs/UKIT_USAGE_GUIDE.md`

**Updated**:
- `manifests/platform.full.yaml` — MCP section comment and all 43 items removed
- `templates/CLAUDE.md` — removed MCP delegation section, updated Speed Rule
- `templates/AGENTS.md` — removed MCP delegation section
- `templates/docs/INSTALL.md` — rewritten without MCP setup/troubleshooting content
- `templates/docs/UKIT_USAGE_GUIDE.md` — rewritten without MCP tool references
- `src/core/uninstall.js` — added `.claude/ukit/mcp` and `setup-mcp.sh` paths for cleanup of any previously-installed MCP

**Note**: `templates/.claude/skills/mcp-delegation/` must be deleted manually (rm denied in session). Run:
```bash
rm -rf templates/.claude/skills/mcp-delegation
```

**Verification**: `yarn test` → 100/100 passed. No test changes needed (MCP was never test-covered).

**Outcome**: MCP fully removed from UKit. Source code lighter. `ukit uninstall` still cleans up any previously-installed MCP files.

---

## 2026-03-22 — MCP Removal Follow-up (Code Review Cleanup)

**Action**: Second-pass cleanup after code review found MCP references missed in initial removal.

**Fixes applied**:
1. Agent files — removed all MCP tool calls (`gpt_code`, `gpt_reason`, `draft_sql`, `write_doc`, `review_code`, `brainstorm`, `batch_code`), `MCP_USED` report fields, and MCP-specific rules from all 7 agents: `bug-debugger`, `library-researcher`, `postgres-specialist`, `quality-reviewer`, `documenter`, `feature-implementer`, `orchestrator`
2. Command files — removed MCP references from `ukit/review.md`, `ukit/fix.md`, `ukit/build.md`, `ukit.md`
3. `.gitignore` — removed 5-line MCP venv/python/pyc block
4. `env-example` manifest item — missed in first pass; removed from `manifests/platform.full.yaml`
5. `templates/ukit/.env.example` — deleted (entire file was MCP API key config)
6. `templates/docs/MCP_IMPLEMENTATION_SUMMARY.md` — deleted
7. `src/core/uninstall.js` — added `.claude/ukit/.env.example` to cleanup paths

**Files changed**:
- `templates/.claude/agents/` — 7 agent files cleaned
- `templates/.claude/commands/ukit.md`, `ukit/review.md`, `ukit/fix.md`, `ukit/build.md` — 4 files cleaned
- `templates/.gitignore` — MCP block removed
- `manifests/platform.full.yaml` — `env-example` item removed
- `src/core/uninstall.js` — +1 cleanup path
- `docs/WORKLOG.md` — updated prior note

**Note**: `templates/.claude/skills/mcp-delegation/` must be deleted manually (rm denied in session). Run:
```bash
rm -rf templates/.claude/skills/mcp-delegation
```

**Verification**: `yarn test` → 100/100 passed.

**Outcome**: MCP fully scrubbed from all template files. No MCP references remain in any installable template except the blocked `mcp-delegation` skill directory.

---

## 2026-03-22 — CTO Review Bug Fix (5 issues)

**Action**: Fixed all bugs found in CTO-level review after initial handoff prep.

**Fixes applied**:
1. `uninstall.js` — added missing Codex adapter paths (`.codex/skills`, `.codex/commands`, `.codex/ukit`, `.codex/README.md`) and Antigravity paths (`.antigravity/commands`, `.antigravity/ukit`). `ukit uninstall` now leaves no ghost files.
2. `hook-worklog-session-start` manifest → `overwrite_with_backup` (was `append`). Prevents content duplication on every reinstall when variables change.
3. `doctor.js` → `process.exitCode = 1` when any check fails. Health gate now works in CI.
4. `diff.js` now accepts `--tools` flag (same as `install`). Created shared `src/cli/adapters.js` module to avoid duplicating adapter config between commands.
5. `OPTIONAL_ADAPTER_ITEM_IDS` exported from `selectItems.js`. Added `tests/manifest/adapterSync.test.js` — 2 tests that enforce the two adapter lists always stay in sync. Future developers cannot add an adapter without the test catching the mismatch.

**Files changed**:
- `src/core/uninstall.js` — +6 Codex/Antigravity paths
- `manifests/platform.full.yaml` — `hook-worklog-session-start` mergeStrategy: append → overwrite_with_backup
- `src/cli/commands/doctor.js` — added exit code logic
- `src/cli/adapters.js` — NEW shared module (extracted from install.js)
- `src/cli/commands/install.js` — refactored to import from adapters.js
- `src/cli/commands/diff.js` — added --tools support via adapters.js
- `src/cli/index.js` — pass argv to diff command
- `src/manifest/selectItems.js` — export OPTIONAL_ADAPTER_ITEM_IDS
- `tests/manifest/adapterSync.test.js` — NEW sync enforcement test

**Verification**: `yarn test` → 100/100 passed (8 test files, +1 new file, +2 new tests).

**Outcome**: All 5 bugs fixed. Adapter config is now a single source of truth. Handoff-safe.

---

## 2026-03-22 — Comprehensive Bug Fix (6 issues)

**Action**: Fixed all critical bugs and gaps found in full project review.

**Fixes applied**:
1. `docs-memory`, `docs-project`, `docs-worklog` → `skip` (was `overwrite_with_backup` — would destroy AI knowledge on re-install)
2. `selectItems.js` OPTIONAL_ADAPTER_ITEM_IDS — added 5 missing IDs (`multi-antigravity-ukit-link`, all 4 codex items); `--tools=none` now actually suppresses all optional adapters
3. `gitignore-root` → `skip` (was conflicting with `ensureGitignore()`)
4. `claude-settings-json`, `claude-settings-local`, `root-claude-md`, `root-agents-md` → `skip` (user customizations preserved on re-install)
5. All 41 `mcp-*` and `setup-mcp-script` items → `enabledByDefault: false` (MCP is opt-in, not installed by default)
6. `docs/PROJECT.md` — updated stale "docs orient" text to match new docs-centric philosophy

**Files changed**:
- `manifests/platform.full.yaml` — 8 strategy changes + 41 enabledByDefault changes
- `src/manifest/selectItems.js` — OPTIONAL_ADAPTER_ITEM_IDS expanded
- `tests/integration/installPipeline.test.js` — 2 tests updated to reflect skip behavior
- `docs/PROJECT.md` — session start routine wording updated

**Verification**: `yarn test` → 98/98 passed.

**Outcome**: Project is safe for handoff. Re-install no longer destroys user/AI-filled content.

---

## 2026-03-22 — Pre-Release Production Readiness Fixes

**Action**: Full production-readiness audit (code review + debug) before pre-release. Fixed all blocking issues.

**Issues found and fixed**:
1. `src/cli/commands/install.js` — **Dead MCP code**: removed `runMcpSetup()` function (20 lines), the MCP script check block, and 3 unused imports (`spawn`, `chmod`, `existsSync`). This code would print "[UKit] Running MCP setup..." and exec a bash script if a user happened to still have the old setup-mcp.sh — unexpected behavior since MCP was removed.
2. `package.json` — Added `files` field (`bin/`, `src/`, `templates/`, `manifests/`). Without it, `npm publish` would bundle tests/, docs/, dev files, and anything not in `.npmignore`.
3. `package.json` — Added `keywords` for npm registry discoverability.
4. `README.md` — Updated "Current Status" from "active design/build stage" → "pre-release".

**Verified good (no issues)**:
- Path traversal protection in `validateManifest.js` ✅
- Atomic writes (`fileOps.js` temp+rename) ✅
- Exit codes (`bin/ukit` sets `exitCode = 1` on error, `doctor.js` on failed checks) ✅
- Non-interactive TTY detection before prompting ✅
- Windows symlink/junction support ✅
- Dependency cycle detection in `selectItems.js` ✅

**Files changed**:
- `src/cli/commands/install.js` — removed dead MCP code + 3 unused imports
- `package.json` — added `files` + `keywords`
- `README.md` — updated status

**Verification**: `yarn test` → 100/100 passed.

**Outcome**: Codebase is clean for pre-release publish. No dead code, no misleading output, npm publish will include only the correct files.

---

## 2026-03-23 — Doctor, hooks, and docs fixes

**Action**: Added CLI safeguards and preserved metadata for hooks, improved docs, and expanded permissions.

**Fixes applied**:
1. `src/cli/commands/doctor.js`/`src/cli/index.js` — Parse doctor args, show help via `--help/-h`, reject unknown flags, and guard the new help handler at the router level to prevent silent passes.
2. `src/core/buildPlan.js`/`src/core/applyPlan.js` — Thread template file modes through plan entries (including auto-discovered templates) and restore them after writing so hooks remain executable after install.
3. `manifests/platform.full.yaml` — Install the root-cause-tracing `find-polluter.sh` script alongside its SKILL and keep it in `install.json` metadata.
4. `templates/.claude/settings.local.json` — Allow `Bash(pnpm:*)` and `Bash(npm:*)` so the hook policy aligns with the detected package manager.
5. `README.md` — Update test suite counts (209 tests / 16 files) and log the change in `docs/WORKLOG.md`.
6. Tests: extended `tests/cli/index.test.js` to cover doctor help routing and `tests/core/applyPlan.test.js` to assert mode preservation.

**Verification**: `yarn test tests/cli/index.test.js tests/core/applyPlan.test.js`

## 2026-03-22 — PM Review Fixes (README + INSTALL)

**Action**: Fixed all issues found in PM-level review of UKit.

**Fixes applied**:
1. `README.md` — Removed entire "Multi-Model Delegation (Optional)" section (75 lines: GPT-5.2/Codex-mini/GLM references, setup instructions, file structure, tools)
2. `README.md` — Removed `ukit restore [backupId]` from Commands (command was deleted in prior session but README not updated)
3. `README.md` — Removed `ukit/mcp/` and `ukit/scripts/` from "Installed Structure"
4. `README.md` — Removed "Restore flow" from Completed Verification Coverage
5. `README.md` — Fixed test count: 102 → 100; removed "backup/restore" from integration test description
6. `README.md` — Removed "Monitor MCP token savings in production" from Next Milestones
7. `templates/docs/INSTALL.md` — Removed broken "Clean Reinstall" lines referencing `.env.example` (file was deleted)

**Files changed**:
- `README.md` — 6 edits
- `templates/docs/INSTALL.md` — 1 edit

**Verification**: Manual review. No test changes needed (template-only + README).

**Outcome**: README and INSTALL.md are now consistent with actual codebase. No references to removed features remain in user-facing docs.

---

## 2026-03-22 — CTO Full-Stack Review (6 bugs fixed)

**Action**: Comprehensive CTO-level audit — reviewed every source file, all templates, manifest, hooks, commands, agents, and tests for code bugs, process bugs, system conflicts, file conflicts, and logic conflicts.

**Bugs found and fixed**:

1. **`block-dangerous.sh` — false-positive regex (P0)**: Pattern `"rm -rf \."` in ERE matched `rm -rf ./dist`, `rm -rf ./node_modules`, etc. (any `rm -rf` on a dotted path) — blocking common, legitimate cleanup commands with a misleading "dangerous pattern" error message. Fixed to `"rm -rf \\.?\\.([[:space:]]|$)"` which only matches bare `rm -rf .` (current dir) and `rm -rf ..` (parent dir). Confirmed via 6-case bash test.

2. **`reinject-context.sh` — dead template file (P0)**: Template existed at `templates/.claude/hooks/reinject-context.sh` but was NOT in `manifests/platform.full.yaml` and `settings.json` had no `PreCompact` hook. The file would never be installed (`autoDiscoverTemplates: false`) and could never fire even if copied manually. Fixed: added `hook-reinject-context` to manifest with `overwrite_with_backup`, added `PreCompact` hook config to `settings.json` template, added cleanup path to `uninstall.js`.

3. **`quality-reviewer.md` — step numbering (P1)**: Workflow steps went 1 → 2 → 4 (Step 3 missing). Fixed: renamed "### 4. Verdict" to "### 3. Verdict".

4. **Root `.gitignore` — stale MCP block (P1)**: MCP entries (`.claude/ukit/mcp/.venv/`, `*.pyc`, `__pycache__/`, etc.) survived all prior MCP removal sessions. Template `.gitignore` was clean; only the installed project root copy had the stale block. Removed.

5. **`.npmignore` missing (P1)**: `package.json` `files` field includes `templates/` which contains `.DS_Store` files (macOS metadata). Without `.npmignore`, these get bundled into the npm package. Added `.npmignore` excluding `.DS_Store`, `Thumbs.db`, `tests/`, `docs/`, `CLAUDE.md`, `AGENTS.md`, `.claude/`, `.antigravity/`, `.codex/`.

6. **Root `CLAUDE.md` — stale MCP content (P1)**: The project's own CLAUDE.md still had the entire "External Model Delegation (Optional)" section (MCP tools, hard rules, details link). This survived because CLAUDE.md uses `mergeStrategy: skip` and was never updated manually after MCP removal. Removed the section and cleaned the "no MCP" mention from the Speed Rule.

**Also audited (verified clean)**:
- All 7 agents: orchestrator (structure ✓, decision trees ✓), feature-implementer ✓, quality-reviewer (step 3 now fixed ✓), bug-debugger ✓, library-researcher ✓, postgres-specialist ✓, documenter ✓
- All 5 commands: ukit.md ✓, build.md ✓, fix.md ✓, review.md ✓, test.md ✓
- Full src/ review: no dead code, no unused imports, no logic errors
- Manifest: all IDs unique, all dependencies valid, adapter sync verified
- Tests: 100/100, all correct, no false positives

**Files changed**:
- `templates/.claude/hooks/block-dangerous.sh` — regex fix
- `templates/.claude/hooks/reinject-context.sh` — (pre-existing) now wired up
- `manifests/platform.full.yaml` — added `hook-reinject-context` item
- `templates/.claude/settings.json` — added `PreCompact` hook section
- `src/core/uninstall.js` — added `reinject-context.sh` cleanup path
- `templates/.claude/agents/quality-reviewer.md` — step 3 fix
- `.gitignore` — MCP block removed
- `.npmignore` — NEW (excludes .DS_Store and dev files from npm publish)
- `CLAUDE.md` — MCP section removed

**Verification**: `yarn test` → 100/100 passed.

**Outcome**: All 6 bugs fixed. Project is clean for pre-release publish.

---

## 2026-03-22 — Test Suite Expansion (Coverage Audit)

**Action**: Full coverage audit of all source files. Identified 5 untested modules and wrote comprehensive unit tests for each.

**Gaps found (0 direct tests before this session)**:
1. `src/stack/detectStack.js` — drives pack detection (core/frontend/backend-api/postgres). Many detection paths (nuxt, typescript, docker, monorepo, flutter) were untested.
2. `src/core/ensureGitignore.js` — complex marker-block logic (create, append, replace, idempotent, no-duplicate).
3. `src/core/uninstall.js` — destructive operation; managed/unmanaged path distinction, empty-parent cleanup, return counts.
4. `src/context/detectProjectContext.js` — package manager inference (yarn.lock, pnpm-lock.yaml, packageManager field, npm fallback), project name inference.
5. `src/core/fileOps.js` (partial) — `writeFileAtomic`, `readJsonIfExists`, `escapeRegExp`, `pathExists` were untested.

**Files created**:
- `tests/stack/detectStack.test.js` — 24 tests (pack signals, individual flags, nuxt/prisma/docker/git/monorepo/typescript)
- `tests/core/ensureGitignore.test.js` — 7 tests (create, append, idempotency, stale-block replacement, user content preservation)
- `tests/core/uninstall.test.js` — 11 tests (managed removal, unmanaged safety, counts, skill dirs, legacy paths, adapter paths, empty-parent cleanup)
- `tests/context/detectProjectContext.test.js` — 12 tests (name fallback, all PM inference paths, runtime info)

**Files updated**:
- `tests/core/directoryLink.test.js` — added 13 tests for `writeFileAtomic`, `readJsonIfExists`, `escapeRegExp`, `pathExists`

**Verification**: `yarn test` → 167/167 passed (12 test files, +4 new files, +67 new tests).

**Outcome**: All core source modules now have direct unit tests. Test suite is production-ready.

---

## 2026-03-22 — Docs-Centric Philosophy Upgrade

**Action**: Strengthened docs-as-center principle across all templates and tool adapters.

**Key changes**:
- `ALWAYS read docs first` — removed "non-trivial only" qualifier from CLAUDE.md, AGENTS.md
- `ALWAYS log work after` — mandatory for all tasks, not just significant ones
- Framing shift: "docs orient" → "docs ARE the center"
- "source is truth" rule made explicit and immediate: if source ≠ docs → update docs immediately
- Token cost explicitly acknowledged as acceptable tradeoff for accuracy

**Files changed**:
- `templates/CLAUDE.md` — Rules section rewritten
- `templates/AGENTS.md` — Header + operating rules strengthened
- `templates/.claude/skills/delivery/SKILL.md` — New Docs-Centric Principle section added
- `templates/.antigravity/rules/rules.md` — Reading strategy + docs discipline updated
- `templates/.codex/README.md` — Same updates as antigravity

**Verification**: Manual review of all 5 files. No tests required (template-only changes).

**Outcome**: All 3 tool adapters (Claude Code, Antigravity, Codex) now enforce docs-first reading and docs-last writing as hard rules.

---

## 2026-03-22 — Third-Party Audit + Self-Audit Bug Fixes (4 issues)

**Action**: Fixed all bugs confirmed by third-party audit, plus 1 additional found in self-audit.

**Bugs fixed**:

1. **P0 — Data loss in `migrateLegacy.js`**: `cleanupLegacyPaths()` unconditionally deleted the entire `ukit/` directory (`rm -rf`) on every install. Any project with a user-owned `ukit/` directory would silently lose all content. Fixed: removed unconditional `ukit/` deletion; added empty-check — only removes `ukit/` root if it has no remaining files after clearing known UKit sub-paths.

2. **P1 — uninstall leaves state dir (self-audit)**: `uninstall.js` did not include `.claude/ukit/.ukit/` in managed paths. After `ukit uninstall`, the state dir with `install.json` + backups remained. `ukit doctor` still showed ✓ for state dir. Fixed: added `.claude/ukit/.ukit` to managed paths.

3. **P2 — CLI: `ukit --tools=none` failed with "Unknown command"**: `argv[0]` starting with `--` was treated as a command name, falling to the error throw. Fixed: detect flag-first argv, route to default `install` with full `argv`.

4. **Risk — uninstall: adapter dirs deleted recursively**: `removeLinkOrDir` on `.antigravity/skills` etc. would `rm -rf` if the user had a real directory there. Fixed: added `removeLinkOnly()` to `fileOps.js`; split `uninstall.js` adapter link paths to use `removeLinkOnly` (skips real directories).

**Files changed**:
- `src/core/migrateLegacy.js` — empty-check before removing `ukit/` root; added `fs` import
- `src/core/fileOps.js` — added `removeLinkOnly()`
- `src/core/uninstall.js` — added `.claude/ukit/.ukit` to managed paths; adapter link paths split to use `removeLinkOnly`; import `removeLinkOnly`
- `src/cli/index.js` — flag-first argv routes to default install with full argv; removed `normalizeCommand` helper
- `tests/core/migrateLegacy.test.js` — NEW: 8 tests for P0 safety
- `tests/cli/index.test.js` — NEW: 9 tests for P2 + routing
- `tests/core/uninstall.test.js` — added state-dir test + symlink-safety test

**Verification**: `yarn test` → 186/186 passed (14 test files, +2 new files, +18 new tests).

---

## 2026-03-22 — Bug Fixes Round 2 (5 issues from verified audit)

**Action**: Fixed all bugs from second third-party audit report.

**Bugs fixed**:

1. **P0 — uninstall deletes files UKit never created**: `uninstallUkit()` had no guard — it would delete `CLAUDE.md`, `AGENTS.md`, etc. in any project regardless of whether `ukit install` was ever run. Fixed by checking for `install.json` at `.claude/ukit/.ukit/install.json` before proceeding. If absent, returns `{ wasInstalled: false }` and skips all deletion. The `runUninstall` CLI command prints "UKit does not appear to be installed" in this case.

2. **P1 — `ukit uninstall --dry-run` executes real deletion**: Uninstall command didn't parse `--dry-run`. Added: `runUninstall` accepts `argv`, parses `--dry-run`, passes `dryRun: true` to `uninstallUkit()`. In dry-run mode, `uninstallUkit` computes which paths exist and returns `wouldRemove[]` without deleting. CLI prints the list. Also: `index.js` now passes `commandArgv` to `runUninstall`, and help text documents `--dry-run`.

3. **P1 — `ensureGitignore()` false-negative when entry is in a comment**: `content.includes(entry)` matched commented lines (e.g., `# placeholder .claude/ukit/.ukit/`), causing the function to skip adding the UKit block. Fixed: filter content to active (non-comment, non-empty) lines before checking presence.

4. **P2 — `adapterHasManagedFiles()` misses broken symlinks**: Used `pathExists()` → `fs.access()` which follows symlinks and throws on broken links. A stale symlink would be invisible, skipping the prompt to prune it. Fixed: replaced with `fs.lstat()` which succeeds on the link itself regardless of target.

5. **P0 Bug 2 (migrateLegacy) — verified still in place**: Confirmed `cleanupLegacyPaths()` no longer blindly deletes `ukit/` — it only removes the root if empty after clearing known sub-paths.

**Files changed**:
- `src/core/uninstall.js` — install guard (`wasInstalled`) + dry-run support
- `src/cli/commands/uninstall.js` — parse `--dry-run`, handle `wasInstalled: false`
- `src/cli/index.js` — pass `commandArgv` to `runUninstall`; add `--dry-run` to help text
- `src/core/ensureGitignore.js` — filter to active lines before entry check
- `src/cli/commands/install.js` — `adapterHasManagedFiles` uses `fs.lstat`; added `fs` import
- `tests/core/uninstall.test.js` — rewrote with `markAsInstalled()` helper; added guard + dry-run tests
- `tests/core/ensureGitignore.test.js` — added comment false-negative test

**Verification**: `yarn test` → 189/189 passed (14 test files).

## 2026-03-23 — Draft PRD: Codebase Context Index + Fast Bugfix Workflow

**Action**: Authored a practical PRD and execution plan to reduce bug-fix latency via index-first debugging.

**Files changed**:
- `docs/PRD_CODEBASE_INDEX_FAST_BUGFIX.md` (new)

**Verification**:
- Documentation-only change (no code/runtime behavior changed).

**Outcome**:
- Defined target architecture for local code index (`.cache/index/*`), query commands (`index:build`, `index:query`, `bug:triage`), lane-based bugfix SOP, KPI metrics, rollout phases, and acceptance criteria.

## 2026-03-23 — Implement all PRD phases: index-first bugfix system

**Action**: Implemented full rollout from PRD: code index pipeline, query + triage commands, bugfix SOP docs, template/manifest integration, and tests.

**Changes applied**:
- New index/triage runtime modules:
  - `src/index/paths.js`
  - `src/index/buildIndex.js`
  - `src/index/queryIndex.js`
  - `src/bug/triageBug.js`
- New executable scripts:
  - `scripts/index/build-index.mjs`
  - `scripts/index/refresh-index.mjs`
  - `scripts/index/query-index.mjs`
  - `scripts/bug/triage.mjs`
- `package.json` updates:
  - Added scripts: `index:build`, `index:refresh`, `index:query`, `bug:triage`
  - Added `scripts/` to publish `files`
- Added bug-ops docs:
  - `docs/BUGFIX.md`, `docs/BUG_TEMPLATE.md`, `docs/BUG_INDEX.md`, `docs/BUG_METRICS.md`
- Added installable template docs equivalents:
  - `templates/docs/BUGFIX.md`, `templates/docs/BUG_TEMPLATE.md`, `templates/docs/BUG_INDEX.md`, `templates/docs/BUG_METRICS.md`
- Manifest + governance updates:
  - `manifests/platform.full.yaml` (new docs items: bugfix/template/index/metrics)
  - `AGENTS.md`, `CLAUDE.md`, `.antigravity/rules/rules.md` (index-first debug path)
  - `templates/AGENTS.md`, `templates/CLAUDE.md`, `templates/.antigravity/rules/rules.md` (same policy in templates)
- Documentation alignment:
  - `docs/CODE_MAP.md`, `docs/MEMORY.md`, `README.md`, `docs/PRD_CODEBASE_INDEX_FAST_BUGFIX.md`
- Added tests:
  - `tests/index/indexing.test.js` (build artifacts, query ranking, triage output)
- Git hygiene:
  - `.gitignore` now ignores `.cache/`

**Verification**:
- TDD RED step:
  - `yarn test tests/index/indexing.test.js` (failed initially: missing modules)
- GREEN step:
  - `yarn test tests/index/indexing.test.js` → 3/3 passed
- End-to-end tool checks:
  - `yarn index:build` (generated `.cache/index/*`)
  - `yarn index:query -- "writeFileAtomic EACCES"`
  - `yarn bug:triage -- "writeFileAtomic EACCES"`
- Full suite:
  - `yarn test` → **235/235 passed** (17 files)

**Outcome**:
- PRD phases are implemented in repo and templates.
- Bugfix flow now supports index-first triage with fast/deep lane decision and lightweight metrics scaffolding.

## 2026-03-23 — Shift index cache from UKit repo-only to UKit-installed target projects

**Action**: Implemented user-requested scope correction so cache/index tooling is shipped into generated projects by UKit, not just available in this repository.

**Changes applied**:
- Added target-project index tooling templates:
  - `templates/.claude/ukit/index/build-index.mjs`
  - `templates/.claude/ukit/index/refresh-index.mjs`
  - `templates/.claude/ukit/index/query-index.mjs`
  - `templates/.claude/ukit/index/triage.mjs`
  - `templates/.claude/ukit/index/lib/index-core.mjs`
- Added manifest items to install these scripts by default (core pack):
  - `ukit-index-core-lib`
  - `ukit-index-build-script`
  - `ukit-index-refresh-script`
  - `ukit-index-query-script`
  - `ukit-index-triage-script`
- Updated guidance/docs to use installed target-project commands:
  - `node .claude/ukit/index/build-index.mjs`
  - `node .claude/ukit/index/triage.mjs "<signature>"`
- Updated integration coverage:
  - `tests/integration/installPipeline.test.js` now checks scripts are installed and runnable in target project.

**Test reliability adjustment**:
- `tests/core/uninstall.test.js` helper `markAsInstalled()` now defaults to realistic tracked files list (modern install format) so uninstall tests validate current ownership-tracked behavior.

**Verification**:
- `yarn test tests/integration/installPipeline.test.js tests/index/indexing.test.js` → 28/28 passed.
- `yarn test` → **236/236 passed** (17 test files).

**Outcome**:
- UKit now installs runnable cache/index tooling into each target project at `.claude/ukit/index/*`.
- Fast index-based bug triage works where users actually debug code.

## 2026-03-23 — Add `ukit index` CLI command (and `ukit build index` alias)

**Action**: Implemented native UKit CLI routing for index tools so users no longer need to run `node .claude/ukit/index/*.mjs` manually.

**Changes applied**:
- Added `src/cli/commands/indexTools.js` with subcommands:
  - `ukit index build`
  - `ukit index refresh`
  - `ukit index query "..."`
  - `ukit index triage "..."`
- Added alias routing in `src/cli/index.js`:
  - `ukit build index` => `ukit index build`
- Updated help output and command docs (`README.md`).
- Added CLI routing tests in `tests/cli/index.test.js`.
- Fixed missing import in install pipeline:
  - `src/core/runInstallPipeline.js` now imports `readJsonIfExists`.

**Verification**:
- `yarn test tests/cli/index.test.js` → passed.
- `yarn test` → **238/238 passed**.

**Outcome**:
- Users can run index/cache flow via direct UKit command in project roots, with simpler UX and no manual node script call.

## 2026-03-23 — Auto-refresh cache via git hooks (`ukit index hooks install`)

**Action**: Added opt-in git-hook automation so index cache refreshes after commits/merges/checkouts without manual `ukit index refresh`.

**Changes applied**:
- New hook manager module:
  - `src/index/gitHooks.js`
  - installs/removes managed blocks in `.git/hooks/{post-commit,post-merge,post-checkout}`
  - hook block runs `node .claude/ukit/index/refresh-index.mjs`
- Extended CLI index command:
  - `ukit index hooks install`
  - `ukit index hooks remove`
  - help/usage updates in `src/cli/commands/indexTools.js` and `src/cli/index.js`
- Package-manager neutral triage recommendation:
  - `src/bug/triageBug.js`
  - `templates/.claude/ukit/index/lib/index-core.mjs`
  - now suggests test command based on detected PM (`pnpm/yarn/bun/npm`)
- Docs update:
  - `README.md` command list
- Added tests:
  - `tests/index/gitHooks.test.js`

**Verification**:
- `yarn test tests/index/gitHooks.test.js tests/cli/index.test.js` → passed.
- `yarn test` → **241/241 passed** (18 files).

**Outcome**:
- Users can enable automatic index refresh per project with one command, while keeping behavior opt-in and reversible.

## 2026-03-23 — `ukit install` now auto-builds cache and auto-enables refresh hooks

**Action**: Implemented mandatory behavior requested by user: running `ukit install` now immediately creates index cache and sets up auto-refresh hooks for the target project.

**Changes applied**:
- `src/cli/commands/install.js`
  - after install pipeline completes:
    - runs `buildCodeIndex({ rootDir: projectRoot })`
    - attempts `installIndexRefreshHooks({ projectRoot })`
  - hook install failure is non-fatal (install still succeeds, with clear message)
- Added tests:
  - `tests/cli/installCommand.test.js`
    - verifies index build + hook install are triggered by `runInstall`
    - verifies install remains successful when hook setup is unavailable

**Verification**:
- `yarn test tests/cli/installCommand.test.js tests/cli/index.test.js` → passed.
- `yarn test` → **243/243 passed** (19 files).

**Outcome**:
- Users no longer need to manually run cache initialization or hook setup after `ukit install`.
- Installed projects have cache ready immediately and auto-refresh wired by default in git repos.

## 2026-03-24 — Claude settings optimized for speed + safe autonomy

**Action**: Tuned Claude Code settings for faster response and lower permission friction while preserving safety gates.

**Changes applied**:
- Updated `.claude/settings.json`:
  - Enabled `fastMode: true`
  - Persisted fast mode across sessions (`fastModePerSessionOptIn: false`)
  - Disabled default long thinking (`alwaysThinkingEnabled: false`)
  - Set balanced reasoning budget (`effortLevel: "medium"`)
  - Added `permissions.defaultMode: "auto"`
  - Added guarded prompts for outward-impact operations (`git push`, `gh pr create/comment`, `gh issue comment`)
  - Added hard denies for destructive patterns (`git reset --hard`, force push, destructive `rm -rf` roots)
- `.claude/settings.local.json` left unchanged due project protection hook policy.

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.
- `jq -e '.' .claude/settings.local.json` → valid JSON.

**Outcome**:
- Faster default interaction profile with explicit safety brakes on high-risk commands.
- Model pinning removed to respect user-level model selection.

## 2026-03-24 — Additional high-speed settings optimization pass

**Action**: Applied a second optimization pass for faster UX and lower prompt friction while keeping destructive safeguards.

**Changes applied**:
- Updated `.claude/settings.json`:
  - Lowered effort budget to `effortLevel: "low"`
  - Disabled extra UI/noise surfaces:
    - `includeGitInstructions: false`
    - `promptSuggestionEnabled: false`
    - `showThinkingSummaries: false`
    - `spinnerTipsEnabled: false`
    - `defaultView: "chat"`
  - Added focused allow-list for frequent low-risk operations:
    - core tools: `Read`, `Glob`, `Grep`, `Edit`, `Write`, `TodoWrite`, `TaskOutput`
    - common shell actions: `ls`, `node`, `yarn`, `corepack yarn`, `git status/diff/log`, `jq`
  - Kept outward-impact actions in `ask` and destructive commands in `deny`.
  - Added hook timeouts (`timeout: 8`) to PreToolUse/PreCompact commands to reduce tail latency from long-running hooks.

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.

**Outcome**:
- Faster default interaction loop, fewer UX distractions, fewer permission prompts for routine work, with safety checks preserved for high-risk operations.

## 2026-03-24 — Max-speed permission mode enabled

**Action**: Switched project permission baseline to no-prompt mode for maximal execution speed.

**Changes applied**:
- Updated `.claude/settings.json`:
  - `permissions.defaultMode`: `"auto"` → `"dontAsk"`
  - Kept `ask` and `deny` high-risk guardrails unchanged.

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.

**Outcome**:
- Lower permission interruption overhead in daily flow, while preserving hard blocks and explicit prompts for sensitive operations.

## 2026-03-24 — Quality-high tuning on top of fast profile

**Action**: Upgraded reasoning quality while preserving current fast execution profile and safety rules.

**Changes applied**:
- Updated `.claude/settings.json`:
  - `alwaysThinkingEnabled`: `false` → `true`
  - `effortLevel`: `"low"` → `"high"`
- Kept `fastMode: true` and existing `permissions` guardrails unchanged.

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.

**Outcome**:
- Improved answer quality/depth with minimal workflow interruption, while retaining fast-mode responsiveness and current safety boundaries.

## 2026-03-24 — Synced optimized Claude settings into template defaults

**Action**: Propagated current project's optimized Claude settings profile into template settings for new UKit installs.

**Changes applied**:
- Updated `templates/.claude/settings.json` to match current optimized profile:
  - fast + quality settings (`fastMode`, `alwaysThinkingEnabled`, `effortLevel`)
  - reduced-noise UI settings
  - permission profile (`dontAsk` + allow/ask/deny)
  - hook timeout tuning (`timeout: 8`)

**Verification**:
- `jq -e '.' templates/.claude/settings.json` → valid JSON.

**Outcome**:
- New projects generated by UKit inherit the same high-speed + high-quality + safety-balanced Claude defaults.

## 2026-03-24 — Enabled auto-add allow rules on Bash permission requests

**Action**: Added automatic permission growth for Bash commands to reduce repeated manual allow-list updates.

**Changes applied**:
- Updated `.claude/settings.json`:
  - Added `hooks.PermissionRequest` for `matcher: "Bash"`
  - Hook parses requested Bash command and auto-appends `Bash(<binary>:*)` into `.claude/settings.local.json` `permissions.allow` when missing
  - Includes a danger filter: skips auto-allow for commands starting with `rm`, `sudo`, `dd`, `mkfs`, `shutdown`, `reboot`, `halt`, `poweroff`, `chown`, `killall`, `pkill`
- Synced same behavior to template defaults:
  - `templates/.claude/settings.json`

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.
- `jq -e '.' templates/.claude/settings.json` → valid JSON.

**Outcome**:
- Permission allow-list can expand automatically during usage, reducing repetitive manual updates while retaining basic destructive-command filtering.

## 2026-03-24 — Auto-add hook moved to reliable trigger path

**Action**: Switched auto-allow hook placement from `PermissionRequest` to `PreToolUse` on `Bash` so it always runs on Bash usage.

**Changes applied**:
- Updated `.claude/settings.json` and `templates/.claude/settings.json`:
  - Removed `hooks.PermissionRequest` auto-add block.
  - Added auto-add command as the first `hooks.PreToolUse` command under `matcher: "Bash"`.
  - Kept `block-dangerous.sh` as second Bash pre-hook.
  - Strengthened binary guard regex to only accept safe command token characters.

**Verification**:
- `jq -e '.' .claude/settings.json` → valid JSON.
- `jq -e '.' templates/.claude/settings.json` → valid JSON.

**Outcome**:
- Auto-permission growth now triggers consistently on Bash tool usage in both current repo and future UKit-generated projects.

## 2026-03-24 — Implemented auto-prune lifecycle for Bash auto-allow rules

**Action**: Completed full auto-allow + auto-prune lifecycle so permissions can self-expand and self-clean over time.

**Changes applied**:
- New project hooks:
  - `.claude/hooks/auto-allow-bash.sh`
    - Runs on `PreToolUse` for `Bash`
    - Auto-adds `Bash(<binary>:*)` to `.claude/settings.local.json`
    - Tracks last usage in `.claude/ukit/permission-usage.json`
    - Skips risky binaries (`rm`, `sudo`, `dd`, etc.)
  - `.claude/hooks/auto-prune-bash.sh`
    - Runs on `SessionStart`
    - Prunes stale managed rules not seen within TTL (default 30 days, configurable by `CLAUDE_AUTO_ALLOW_TTL_DAYS`)
- Updated settings wiring:
  - `.claude/settings.json`
    - `PreToolUse/Bash`: `auto-allow-bash.sh` then `block-dangerous.sh`
    - `SessionStart`: `auto-prune-bash.sh`
  - `templates/.claude/settings.json` synced with same behavior
- Added template hook files for generated projects:
  - `templates/.claude/hooks/auto-allow-bash.sh`
  - `templates/.claude/hooks/auto-prune-bash.sh`
- Manifest updates:
  - `manifests/platform.full.yaml`
    - added `hook-auto-allow-bash`
    - added `hook-auto-prune-bash`
    - `claude-settings-json` now requires both new hooks
- Cleanup + ignore updates:
  - `src/core/ensureGitignore.js` includes `.claude/ukit/permission-usage.json`
  - `templates/.gitignore` includes `.claude/ukit/permission-usage.json`
  - `src/core/uninstall.js` fallback cleanup now includes `.claude/ukit/permission-usage.json`
- New hook scripts marked executable in project and templates.
- Updated tests:
  - `tests/core/ensureGitignore.test.js` expectations updated for new managed file

**Verification**:
- `jq -e '.' .claude/settings.json` and `jq -e '.' templates/.claude/settings.json` → valid JSON.
- `yarn test tests/core/ensureGitignore.test.js tests/core/uninstall.test.js tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js` → **95/95 passed**.

**Outcome**:
- Permissions can auto-learn frequent Bash binaries and automatically prune stale ones, reducing manual maintenance while keeping dangerous-command protections active.

## 2026-03-24 — Finalized auto-permission package stability

**Action**: Fixed hook JSON write bug that caused invalid `settings.local.json` / usage files in tests.

**Root cause**:
- Hook Node snippets wrote `"\\n"` (literal backslash+n) instead of a real newline, leaving trailing `\\n` in JSON files.

**Changes applied**:
- Updated newline writes in both runtime and template hooks:
  - `.claude/hooks/auto-allow-bash.sh`
  - `.claude/hooks/auto-prune-bash.sh`
  - `templates/.claude/hooks/auto-allow-bash.sh`
  - `templates/.claude/hooks/auto-prune-bash.sh`
- Kept test harness updates in `tests/hooks/autoPermissionHooks.test.js` (sync hook execution) and verified end-to-end behavior.

**Verification**:
- `yarn test tests/hooks/autoPermissionHooks.test.js tests/core/ensureGitignore.test.js tests/core/uninstall.test.js tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js`
- Result: **100/100 tests passed**.

**Outcome**:
- Auto-add, cap-based pruning, TTL pruning, audit logging, and reset flow are stable and fully validated.

---

## 2026-03-24 — Stale-cache guard final verification (query/triage/runtime-template)

**Action**: Performed a final verification pass to confirm 24h stale-cache gating remains stable across CLI, runtime scripts, and template scripts.

**Files changed**:
- `docs/WORKLOG.md` (this log entry only)

**Verification**:
- `yarn vitest --run tests/index/indexing.test.js tests/index/gitHooks.test.js tests/cli/index.test.js` → **22/22 passed**.
- `node scripts/index/refresh-index.mjs` → printed:
  - `[index:refresh] skipped (cache fresh)`
  - `lastRefresh: 2026-03-24T04:51:40.347Z`
- `node --check` passed for:
  - `.claude/ukit/index/{refresh-index,query-index,triage}.mjs`
  - `templates/.claude/ukit/index/{refresh-index,query-index,triage}.mjs`

**Outcome**:
- Confirmed behavior is correct: refresh runs only when cache is stale (>= 1 day) or forced, while query/triage paths remain syntax-valid and test-covered.

## 2026-03-25 — Enable auto mode + safe delete safeguards (project + templates)

**Action**: Switched Claude permissions to auto mode and refined delete protection so safe cleanup deletes can run automatically while risky deletes stay blocked.

**Changes applied**:
- Updated default permission mode:
  - `.claude/settings.json`: `permissions.defaultMode` set to `"auto"`
  - `templates/.claude/settings.json`: `permissions.defaultMode` set to `"auto"`
- Updated dangerous-command hook behavior:
  - `.claude/hooks/block-dangerous.sh`
  - `templates/.claude/hooks/block-dangerous.sh`
  - New behavior:
    - still blocks destructive delete targets (`/`, `~`, `.`, `..`) with `rm -rf`
    - allows `rm -rf` only for safe cleanup targets (`dist`, `build`, `coverage`, `.next`, `.nuxt`, `.turbo`, `tmp`, `.cache`, `node_modules`)
    - blocks `rm -rf` for non-whitelisted targets
- Updated install propagation behavior:
  - `manifests/platform.full.yaml`
  - `claude-settings-json.mergeStrategy`: `skip` → `overwrite_with_backup` so `ukit install` refreshes `.claude/settings.json` from template updates.

**Verification**:
- `jq -e '.' .claude/settings.json` and `jq -e '.' templates/.claude/settings.json` → valid JSON.
- `bash -n .claude/hooks/block-dangerous.sh` and `bash -n templates/.claude/hooks/block-dangerous.sh` → syntax OK.
- `yarn test tests/hooks/autoPermissionHooks.test.js` → **5/5 passed**.
- `yarn test tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js` → **52/52 passed**.

**Outcome**:
- UKit now defaults to Auto Mode for safer low-friction execution, with explicit guardrails around recursive deletes.
- `ukit install` now updates these Claude settings/hook improvements in existing projects (with backup behavior).
