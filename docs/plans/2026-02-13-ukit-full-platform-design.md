# UKit Full Platform Design

Date: 2026-02-13
Status: Approved (brainstorming)

## 1) Goal
Build UKit as a global CLI package that provides a command (`install_ukit`) to install and manage a full `.claude/` platform in software development projects. The installer must be safe to rerun, preserve user work through backups, and produce deterministic output from templates.

Primary usage focus:
- Implementing already-defined engineering work
- Building MVP features
- Fixing bugs
- Serving software development workflows with emphasis on frontend, backend API, and PostgreSQL projects

## 2) Confirmed Decisions
- Scope: **Full platform** (commands, skills, agents, hooks, shared config, metadata).
- Distribution: **Global package** (installed once on machine, usable in any project).
- Architecture: **Manifest-driven core**.
- Existing-file behavior: **Backup then overwrite**.
- Content generation: **Template rendering** with project-aware variables.
- Behavior profile: **Balanced execution-first** for software development (default to defined MVP/bugfix implementation, allow limited proactive suggestions).

## 3) Architecture
UKit consists of:
- **CLI entrypoint**: receives commands/flags.
- **Installer orchestrator**: executes install lifecycle.
- **Manifest system**: defines install units, dependencies, and write rules.
- **Template renderer**: resolves project variables and renders output files.
- **Filesystem safety layer**: diff, backup, atomic write, restore.
- **State manager**: records UKit metadata and install history inside target project.

### Proposed repository structure
- `bin/install_ukit`
- `src/cli/`
- `src/core/`
- `src/manifest/`
- `src/render/`
- `src/io/`
- `templates/.claude/`
- `manifests/platform.full.yaml`
- `docs/`

### Installed project structure (managed output)
- `.claude/commands/`
- `.claude/skills/`
- `.claude/agents/`
- `.claude/hooks/`
- `.claude/ukit/install.json`
- `.claude/ukit/backups/<timestamp>/`
- `.claude/ukit/history/*.json`

## 4) Manifest & Template Model
Each manifest item should include:
- `id`: unique unit id.
- `type`: command | skill | agent | hook | config.
- `sourceTemplate`: path in UKit templates.
- `targetPath`: destination in project.
- `requires`: install dependencies.
- `mergeStrategy`: overwrite_with_backup | skip | append.
- `variables`: required template variables.
- `enabledByDefault`: true/false.

Template variables should be grouped by namespace:
- `project.*`: name, root path, detected stack.
- `stack.*`: detected frontend/backend/sql capabilities and framework signals.
- `runtime.*`: package manager, OS, shell.
- `user.*`: optional preferences.
- `ukit.*`: version, install timestamp.

## 5) Install Data Flow
1. Detect project root and gather context.
2. Validate environment + manifest schema.
3. Resolve manifest graph and install order.
4. Render templates into staged output.
5. Compute diff vs existing files.
6. Backup conflicting targets.
7. Write files atomically.
8. Save metadata/history and report result.
9. Run post-install validation checks.

## 6) Lifecycle Commands
- `install_ukit` → install or update platform.
- `install_ukit diff` → dry-run showing planned changes.
- `install_ukit doctor` → environment + project health checks.
- `install_ukit restore <backup-id>` → restore from snapshot.
- `install_ukit uninstall` → remove UKit-managed artifacts safely.

Stack behavior:
- Auto-detect project stack and activate matching packs by default (frontend/backend API/PostgreSQL focus).

## 7) Begin-to-Finish Delivery Plan

### Phase 1: Foundation
- Initialize package and CLI entrypoint.
- Add command router and manifest schema validator.
- Create baseline `platform.full.yaml`.

**Exit criteria:** CLI runs and validates manifest without writing files.

### Phase 2: Core Engine
- Build context discovery, render pipeline, and diff planner.
- Implement backup engine and atomic writer.
- Add install metadata/history persistence.

**Exit criteria:** install flow executes end-to-end on empty project.

### Phase 3: Full Platform Content
- Populate full templates for commands, skills, agents, hooks, config.
- Ensure template variables are complete and validated.

**Exit criteria:** full `.claude/` tree generated successfully from manifest.

### Phase 4: Lifecycle Operations
- Implement `diff`, `doctor`, `restore`, `uninstall`.
- Ensure uninstall only removes UKit-managed files.

**Exit criteria:** all lifecycle commands functional in local tests.

### Phase 5: Hardening & Verification
- Test cases:
  - Empty project install
  - Existing `.claude` conflict install
  - Reinstall (idempotency)
  - Restore after install
  - Uninstall correctness
  - Invalid manifest handling
  - Permission/write failure handling

**Exit criteria:** verification checklist passes and failure modes are actionable.

### Phase 6: Release
- Publish global package.
- Finalize README usage, upgrade, restore, uninstall docs.
- Tag version and publish changelog.

**Exit criteria:** clean install flow works on fresh machine and at least one real project.

## 8) Risks and Mitigation
- **User custom files overwritten unexpectedly** → backup index + clear diff preview.
- **Template drift across versions** → manifest versioning + install metadata snapshot.
- **Partial writes on interruption** → staged rendering + atomic writes.
- **Complexity growth in full platform** → manifest modularization and unit-level tests.

## 9) Definition of Done
UKit is complete for v1 when:
- Global install exposes `install_ukit` in shell.
- Full platform installs into `.claude/` successfully.
- Backup-then-overwrite policy works with reliable restore.
- Re-running install is stable and idempotent.
- `diff`, `doctor`, `restore`, and `uninstall` are functional.
- Docs are sufficient for first-time user success.
- Default installed workflow demonstrably supports software development tasks (defined MVP work and bugfix execution).
