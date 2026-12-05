# Code Map — UKit (`@ngockhoale/ukit`)

> Navigation aid for AI sessions. Source code is ground truth.
> If this conflicts with source → source wins. Update this file to match source.

## Module Map

- `src/manifest/`         — load + validate YAML manifest, select items by pack/stack flags
- `src/core/`             — file ops, path config, install pipeline, diff, metadata, uninstall
- `src/render/`           — Mustache-style `{{var}}` template rendering
- `src/stack/`            — detect stack flags from project files (package.json, pubspec, etc.)
- `src/context/`          — detect providers (UNIC, OpenAI-compatible, Anthropic-compatible)
- `src/index/`            — build/query local codebase index artifacts for fast bug triage
- `src/bug/`              — bug triage helper (lane suggestion + suspect files)
- `src/cli/`              — CLI entry + 21 command modules in `src/cli/commands/`; the authoritative command list is `ukit --help`
- `src/core/memory/`      — memory store, retrieval, and hygiene (conflict-supersede + session consolidation)
- `src/decision/`         — typed `unic-decision` client, protocol, preflight, runtime decide (OpenAI-compatible transport)
- `src/diagnostics/`      — diagnostic readers/support helpers
- `src/learning/`         — self-improve pass, tuned overlay (`.ukit/storage/learning/tuned.json`)
- `src/skill/`            — skill profile/routing helpers
- `src/core/observability/` — local flight recorder, analytics, evaluation (see `docs/OBSERVABILITY.md`)
- `src/core/agentRuntime/` — pure replay/diagnostic readers for decision runtime
- `src/core/compact/`     — compaction thresholds and resume handling
- `scripts/index/`        — executable entrypoints: index build/refresh/query
- `scripts/bug/`          — executable entrypoint: bug triage
- `scripts/skill/`        — maintainer-only: `audit-skill.mjs` scaffolds skill-quality pressure-test scenarios (`yarn skill:audit`), not a `ukit` command
- `template_project/.claude/ukit/index/` — index/triage scripts shipped into target projects by UKit
- UI/UX (`uiux`): skill `template_project/.claude/skills/uiux/` (SKILL.md + references), helper `template_project/.claude/ukit/uiux/` (`uiux.mjs` CLI: capabilities/inventory/debt/route/verify/review; `audit-script.mjs` in-page checks), command `template_project/.claude/commands/ukit/uiux.md`, route entry `src/index/routeCatalog.js` ≡ `index/route-catalog.mjs` (`firstSteps`), tests `tests/uiux/`; overview `docs/UIUX_DESIGN_INTELLIGENCE.md`
- `template_project/.claude/ukit/index/anchor-search.mjs`, `safe-patch.mjs`, `stale-spec-check.mjs`, `pre-edit-backup.mjs`, `post-edit-verify.mjs` — internal Safe Patch Protocol helpers for risky agent edits
- `template_project/.claude/ukit/runtime/text-profile.mjs`, `safe-patch-core.mjs` — byte-first text profile and shared Safe Patch utilities
- `template_project/docs/AI_HANDOFF/` — cross-AI handoff folder template: ACTIVE.md (snapshot), RULES.md (flow), PLAN.md (brainstorm), INDEX.md (task index), tasks/ (per-task files), ARCHIVE/ (completed cycles; legacy archive/ remains readable); installed with skip merge strategy
- `template_project/.claude/skills/advisor-plan/` — planning-only advisor/replan skill (SKILL.md + REFERENCE.md; manifest item `advisor-plan-skill`, route-catalog order 12.15); audits in `docs/skill-audits/advisor-plan/`
- `template_project/.claude/hooks/handoff-model-guard.sh` — model-tier guard + `createScopeVerdict` (C94 create-session write-scope guard; Codex advisory only, kill switch `handoff.createScopeGuard`)
- `template_project/`            — all asset templates installed into target projects
- `manifests/`            — `platform.full.yaml` + `platform.user.yaml` (project and user-scope install); `documentation.yaml` and `engineConformance.yaml` (read by `ukit doctor`); `hostCapabilities.yaml`, `instructionRules.yaml`
- `tests/`                — vitest unit + integration tests; one directory per area (`ls tests`)

## Key Files

- `src/core/paths.js`              — all path definitions; add new paths here only
- `src/core/runInstallPipeline.js` — orchestrates the full install flow
- `src/core/buildPlan.js`          — diffs current state vs desired state
- `src/core/applyPlan.js`          — writes/links files to disk (dangerous: modifies FS)
- `src/manifest/loadManifest.js`   — parses the project (`platform.full.yaml`) and user-scope (`platform.user.yaml`) manifests
- `src/manifest/selectItems.js`    — filters items by pack + enabledByDefault
- `src/render/renderTemplate.js`   — variable substitution
- `src/core/ompConfigMerge.js`     — migrates `.omp/config.yml` to template approval surface (yolo + allow map), preserves user modelRoles/keys/deny patterns, strips legacy `prompt`, idempotent + `.bak` backup
- `src/core/unattendedDoctor.js`   — unattended-mode doctor checks (permissionMode, approval map, prompt residuals, bash deny set)
- `src/core/permissionPolicy.js`   — pure semantic permission compiler (`compilePermissionPolicy`): canonical deny set + precedence tiers (hard-deny > protected-guard > host-deny > explicit-allow > mode-fallback) across interactive/safe-auto/unattended × claude/omp/codex; `UKIT_EPOLICY` on unknown mode; single source of truth for render/doctor/matrix (C38)
- `src/core/permissionDoctor.js`   — unified `ukit doctor --permissions [--json]` report: compiles policy vs live surfaces; FAIL classes unattended-prompt / deny-loss / unsafe-eval-mismatch / unrendered-token → exit 1; INFO prompts under interactive/safe-auto, SKIP absent hosts (C38)
- `src/index/buildIndex.js`        — scans repo + writes index artifacts under `.cache/index`
- `src/index/languageTools.js`     — shared Unicode-aware normalization + Vietnamese alias expansion for query/routing
- `src/index/queryIndex.js`        — ranks candidate files by query/symbol/hotspot/import signals
- `src/index/taskRouting.js`       — derives active skill, intent mode, indexed context, verification, and next action from prompts/tool evidence
- `src/core/executionContracts.js` — single source for execution-contract tables (modes, contracts, model tiers, risk profiles) consumed by taskRouting + runtimeConfig; `route-task.mjs` keeps a literal copy locked by `tests/consistency/executionContractSync.test.js`
- `src/index/taskRouting.js` also exports `classifyAdvisorRequest` (C94): stamps `advisorIntent` on the route summary; mirrored in `template_project/.claude/ukit/index/route-task.mjs` + `hooks/skill-router.sh`
- `src/index/routeCatalog.js`      — source route catalog for auto-activated skills such as debug/docs/status/implementation lanes
- `src/index/verificationPlan.js`  — derives scoped verification plans + execution policy from indexed context
- `src/index/impactCatalog.js`      — classifies shared/runtime/template impact risk and source↔installed mirror counterparts
- `src/index/impactContext.js`      — resolves call/import/test/mirror impact context for changed files
- `src/bug/triageBug.js`           — maps bug signature to fast/deep lane + suspects + test hint
- `src/core/skillProfile.js`       — word-count budget check for `template_project/.claude/skills/*/SKILL.md` (backs `ukit doctor --skills`)
- `src/core/projectImportant.js`   — PROJECT_IMPORTANT.md inspector + deterministic envelope renderer (6,000-code-point limit, strict UTF-8 decode, O_NOFOLLOW/O_NONBLOCK open); installed mirror `template_project/.claude/ukit/runtime/project-important.mjs` is parity-locked by tests/consistency/
- `src/core/opencodeSteer.js`      — legacy `opencode.json` detection + steer-to-delete message (warn-only, never writes/reinstalls); consumed by status, doctor, install pipeline, projectImportant (C37)
- `src/core/sensitiveValueScanner.js` — high-confidence secret scan (returns labels only, never values) gating mandate injection; installed mirror `sensitive-value-scanner.mjs`
- `src/core/gatewayProbe.js` + `src/core/gatewayResilienceEnv.js` — gateway health probe + managed env posture (fail-fast stream + non-streaming fallback)
- `src/diagnostics/classifyHang.js` — evidence-only hang classifier backing `tests/liveness/`
- `src/diagnostics/ompStallSnapshot.js` — development-only bounded OMP incident snapshot: sanitized transcript summary, owner-lock/process/log association, and explicit `NOT_OBSERVABLE` evidence states; CLI `scripts/dev/capture-omp-stall.mjs`, tests `tests/liveness/ompStallSnapshot.test.js`
- `src/core/memory/store.js`       — pattern-candidate propose/approve/reject + memory item storage
- `src/core/memory/hygiene.js`     — `detectConflict`/`runHygiene`: supersede stale decisions, consolidate session notes; wired into the live memory flow
- `src/core/memory/retrieval.js`   — `search`/`getContextInjection` for recall
- `manifests/platform.full.yaml`   — manifest: every installable item defined here
- `bin/ukit`                       — CLI entry point

## Data Flow

```
ukit install
  → loadManifest(platform.full.yaml)
  → detectStack(projectRoot) + detectProviders(projectRoot)
  → buildVariables({ project, stack, runtime, providers })
  → selectItems(manifest, detectedPacks)
  → renderTemplate(template, variables) for each item
  → buildPlan(currentState, renderedItems)
  → applyPlan(plan) → write / skip / append / symlink files
```

## External Integrations

No DB. Network I/O is limited to the decision client (`src/decision/client.js`), the gateway probe (`src/core/gatewayProbe.js`) and `ukit update` (npm); everything else is local.

## Test Coverage

- `tests/` has one directory per area (manifest, render, core, context, integration, cli, hooks, consistency, handoff, …); run `ls tests` and see `.claude/skills/testing-quality/SKILL.md`.

## Dangerous Areas

- `src/core/applyPlan.js` — writes/links to FS; always run tests before modifying
- `src/core/migrateLegacy.js` — handles older install formats; fragile, minimal test coverage
- Template variable resolution: missing vars render silently as `""` — no runtime error
- Index ranking and impact confidence are heuristic (not semantic) — always validate with targeted tests and source evidence before patching
- Safe Patch hooks must stay bounded and end-user invisible: they improve output quality by blocking stale/ambiguous/risky edits and unexpected broad post-edit deltas, but normal teammates should still only need `ukit install`.
- Safe Patch backup retention prunes only dated `.ukit/storage/backups/YYYY-MM-DD` folders, and post-edit delta verification falls back to bounded linear stats when an LCS matrix would be too large.
