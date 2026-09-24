# TASK-013 — Audit: template payload + manifests + docs drift

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (e,f), FR-003, FR-004; §6 row TASK-013
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the non-hook template payload and docs surface —
`template_project/.claude/{skills,agents,commands,config}/**` (52 skills, 6 agents, 6
commands), `template_project/.claude/settings.json`,
`template_project/{docs,instructions,adapter-presets,ukit}/**`,
`template_project/{AGENTS,CLAUDE,PROJECT_IMPORTANT}.md`,
`template_project/{.gitignore,.npmignore}`, `template_user/**` (4 files: README,
playbooks, storage/config.json), root `.{gitignore,npmignore}`, `LICENSE`,
root `.omp/**`, `manifests/*.yaml`, root docs (`README.md`, `QUICK_START.md`,
`AGENTS.md`, `CLAUDE.md`, `PROJECT_IMPORTANT.md`, top-level `docs/*.md`, and
`docs/AI_HANDOFF/RULES.md`) — for broken references (paths/skill names/command names
that don't exist), manifest↔file drift, stale version prose, dead payload, and the
known `RULES.md` `§7` defect; fix real defects.

`docs/` subdirectories (`docs/pstack`, `docs/plans`, `docs/research`, `docs/archive`,
`docs/_baseline`, `docs/AI_REPORT` — 95 files) are audited for **reference drift
only** (links/paths pointing at renamed/deleted files), not prose review.
`docs/AI_HANDOFF/{INDEX,ACTIVE,RUN,SPEC,PLAN}.md`, `docs/{WORKLOG,STATUS}.md`, and
`docs/AI_HANDOFF/{tasks,archive}/**` are NOT in scope (orchestrator/Phase-F owned).

## Target Files

- `template_project/.claude/{skills,agents,commands,config}/**`, `template_project/.claude/settings.json`, `template_project/{docs,instructions,adapter-presets,ukit}/**`, `template_project/*.md`, `template_project/{.gitignore,.npmignore}`, `template_user/**`, `.{gitignore,npmignore}`, `LICENSE`, `.omp/**`, `manifests/*.yaml`, `README.md`, `QUICK_START.md`, `AGENTS.md`, `CLAUDE.md`, `PROJECT_IMPORTANT.md`, `docs/*.md`, `docs/AI_HANDOFF/RULES.md` — audit scope + fix surface; `RULES.md` §7 fix is in scope here
- `docs/{pstack,plans,research,archive,_baseline,AI_REPORT}/**` — reference-drift audit only; fix only broken links/paths, no prose rewrites

## Progress

(planner note: append milestone entries per template contract)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | every path/skill/agent referenced in `manifests/*.yaml` and skill `SKILL.md` cross-references resolves to an existing file | zero dangling references | reference-walk over manifests + skills |
| 2 | edge (drift) | `docs/AI_HANDOFF/RULES.md` contains no `PLAN.md §7` reference (§7 does not exist in the enforced 6-section plan format) | `grep -n 'PLAN.md §7' RULES.md` → empty | current RULES.md |
| 3 | edge (malformed input) | each `manifests/*.yaml` parses and every `sourceTemplates`/file entry points at an existing path | all manifests valid, zero missing paths | yaml parse + existence check |
| 4 | edge (stale state) | no shipped doc/skill/agent file references a version, command, or file that no longer exists (stale-prose sweep, e.g. `templates/` old path, removed commands) | zero stale references beyond allowlist | grep for known-dead tokens |
| 5 | edge (malformed input) | `template_project/.claude/settings.json`, `template_project/ukit/storage/config.json`, `template_user/storage/config.json`, `.omp/config.yml` parse cleanly and contain no absolute dev-machine paths (`/Users/`, `/Volumes/`, `C:\`) | all parse; zero host-specific paths | parse + path grep |
| 6 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/payloadDocs.test.js` — new file for cases 1–6.
- Existing coverage: `tests/consistency/{configDocsSync,contextDocsParity,docArchiveLinks,docRegistry,engineConformance,hostCapabilityMatrix,instructionRender,instructionRules,liveStateDocs,mappingFingerprint,rootReadme,staleVersionProse,templatePathStaleness,bugDocs}.test.js`, `tests/manifest/*.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/payloadDocs.test.js tests/consistency/configDocsSync.test.js tests/consistency/contextDocsParity.test.js tests/consistency/docArchiveLinks.test.js tests/consistency/docRegistry.test.js tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js tests/consistency/instructionRender.test.js tests/consistency/instructionRules.test.js tests/consistency/liveStateDocs.test.js tests/consistency/mappingFingerprint.test.js tests/consistency/rootReadme.test.js tests/consistency/staleVersionProse.test.js tests/consistency/templatePathStaleness.test.js tests/consistency/bugDocs.test.js tests/manifest/validateManifest.test.js tests/manifest/adapterSync.test.js tests/manifest/userManifest.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] `grep -n 'PLAN.md §7' docs/AI_HANDOFF/RULES.md` returns nothing.
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: manifest/skill/command names consumed by install pipeline (TASK-002 scope) and `routeCatalog` (TASK-007 scope) — name changes are out of bounds; only broken-reference *fixes* allowed. `template_project/.claude/settings.json` is the fix surface for any drift TASK-012 reports on installed `.claude/settings.json`.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
FR-004 known defect: `RULES.md` line ~161 "AI split `PLAN.md §7`" — §7 doesn't exist;
correct text should reference splitting the plan into `tasks/TASK-xxx.md` (the plan as
a whole / §2 scope). The `INDEX.md` header enum defect was already fixed by the planner
in the C53 rewrite — verify it stays correct. 52 skills is a lot — prioritize
reference integrity + trigger accuracy over prose review.

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Plan-review R1 expansion: scope now also covers `template_project/ukit/` seed dir,
`template_project/.claude/settings.json`, `template_project/{.gitignore,.npmignore}`,
root `.{gitignore,npmignore}`, and root docs. Goal/Target Files aligned (md-only at
template root — no `*.json` files exist there).

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Plan-review R2 expansion: `template_user/**` (shipped via package.json `files`) and
`LICENSE` added; `docs/` subdirs (95 files) scoped to reference-drift audit only —
full prose review of archive/pstack material is out of scope by design.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
