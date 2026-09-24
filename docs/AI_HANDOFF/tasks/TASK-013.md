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

- 2026-09-24T12:16+07:00 · milestone: audit+fixes green · last-green: tests/audit/payloadDocs.test.js 16/16 + full §Verification suite 295/295 · files: docs/AI_HANDOFF/RULES.md, template_project/docs/AI_HANDOFF/RULES.md, QUICK_START.md, template_project/.claude/skills/pdf-processing-pro/SKILL.md, docs/archive/status/STATUS-2026-09-19.md, template_project/docs/AI_HANDOFF/PLAN.md, template_project/.claude/agents/handoff-planner.md, tests/audit/payloadDocs.test.js · drift: none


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


### 2026-09-24 · executor · omp/devin-swe-2 (Exec013)
→ @planner — out-of-scope observations (not fixed, per FR-003 boundary rule):
1. `template_project/.claude/skills/pdf-processing-pro/` docs reference 8 helper
   scripts (`scripts/fill_form.py`, `extract_text.py`, `merge_pdfs.py`, `split_pdf.py`,
   `validate_pdf.py`, `flatten_form.py`, `validate_form.py`, `extract_tables.py`) that
   were never shipped — only `analyze_form.py` exists (verified: absent since the
   original skill commit 909e4bdb). Already allowlisted in
   tests/integration/artifactReferenceIntegrity.test.js:82-87 as "pre-existing gap".
   Writing the scripts = new feature; removing the doc references = gutting the skill.
   Needs a planner decision (ship scripts vs. trim docs).
2. `template_project/.claude/config/providers.md` lists `unic-fast` and `unic-ask`
   models that appear nowhere else in the repo (canonical set is
   unic-lite/code/smart/vision). Possibly stale names for what became unic-lite, or
   real gateway models UKit doesn't use — unverifiable repo-side; needs a gateway
   `/models` check or maintainer confirmation.
3. `docs/plans/` + `docs/research/` carry ~20 references to files that were planned
   but never created (e.g. `src/index/routePolicy.js`, `docs/guide/`,
   `docs/plans/ponytail-pilot-results.md`, `tests/benchmarks/solutionDisciplineScorers.test.js`)
   — forward references in historical plan docs, not rename drift; left verbatim per
   the reference-drift-only scope (no prose rewrites).
---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (Exec013)
RED_OUTPUT: |
  FAIL  tests/audit/payloadDocs.test.js > RULES.md §7 defect (FR-004) > neither RULES.md copy references PLAN.md §7
  FAIL  tests/audit/payloadDocs.test.js > stale-prose sweep > no shipped doc points users at the non-existent @ukit/cli package
  FAIL  tests/audit/payloadDocs.test.js > stale-prose sweep > every SKILL.md frontmatter name matches its directory name
  FAIL  tests/audit/payloadDocs.test.js > stale-prose sweep > markdown links in docs/archive/status resolve
  FAIL  tests/audit/payloadDocs.test.js > handoff plan-format drift > template PLAN.md seed uses the enforced ## §1..## §6 headings
  FAIL  tests/audit/payloadDocs.test.js > handoff plan-format drift > handoff-planner agent does not instruct a §7 section
  Tests  6 failed | 10 passed (16)

SUMMARY: Audited the full non-hook template payload, manifests, and docs surface. Found and fixed 6 real defects (below); all other in-scope files verified clean (manifest reference-walk, SKILL.md link/frontmatter walk, settings/hook path resolution, JSON/YAML parse, host-path sweep, docs link walk over 95 subdir files).

TEST_PLAN_FOLLOWED: task §Test Cases — cases 1-5 implemented as standing checks in tests/audit/payloadDocs.test.js; case 6 = one regression test per fixed defect (6 defects → 6 RED→GREEN tests).

DEFECTS_FIXED:
  1. docs/AI_HANDOFF/RULES.md + template_project/docs/AI_HANDOFF/RULES.md line 161: "AI split `PLAN.md §7`" — §7 does not exist in the enforced 6-section plan format (src/core/handoffDocValidator.js PLAN_SECTIONS = §1..§6). Fixed to `PLAN.md` per FR-004. Both copies kept byte-identical (required by tests/handoff/cycle7/test-selection-policy.test.mjs case 8).
  2. QUICK_START.md lines 32 + 119: install instructions pointed at `@ukit/cli` — package 404s on npm (verified: `npm view @ukit/cli` → E404). Fixed to `@ngockhoale/ukit`. Same drift already flagged in docs/PROJECT_DESCRIPTION.md:431.
  3. template_project/.claude/skills/pdf-processing-pro/SKILL.md frontmatter `name: PDF Processing Pro` — violates the name==dir lowercase-hyphen convention every other skill follows. Fixed to `pdf-processing-pro`.
  4. docs/archive/status/STATUS-2026-09-19.md lines 904/908/997: markdown links to `.omp/hooks/pre/ukit-bridge.js` and `.omp/config.yml` resolved nowhere from docs/archive/status/. Retargeted to `../../../template_project/.omp/...` (the tracked sources the prose describes).
  5. template_project/docs/AI_HANDOFF/PLAN.md seed used `## 1.`–`## 7.` headings while the enforced format is `## §1`–`## §6` (handoff-create.md and handoff-fullstack.md both say "all 6 sections mandatory"; validator requires `## §<n>` + `## Planner Report`). Seed headings renamed to `## §1`–`## §6`; `## 7. Task Split` renamed to `## Task Split (Phase 2 — TDD-embedded, MANDATORY)` (extra trailing sections are allowed by the validator). No `## Planner Report` added — a seed carrying PLANNER_MODEL would satisfy the hook check for an unwritten plan.
  6. template_project/.claude/agents/handoff-planner.md instructed "Write all 7 sections" including a `§7 Global Constraints` that no other contract names (commands say 6 sections; validator enforces §1-§6; RULES.md §7 reference was the same drift). Removed the §7 row; "all 7" → "all 6"; "§1-§7" → "§1-§6".

FILES_CHANGED:
  - docs/AI_HANDOFF/RULES.md: §7 reference → PLAN.md (defect 1)
  - template_project/docs/AI_HANDOFF/RULES.md: same fix, byte-identical (defect 1)
  - QUICK_START.md: @ukit/cli → @ngockhoale/ukit ×2 (defect 2)
  - template_project/.claude/skills/pdf-processing-pro/SKILL.md: name → pdf-processing-pro (defect 3)
  - docs/archive/status/STATUS-2026-09-19.md: 3 links retargeted to template_project/.omp/ (defect 4)
  - template_project/docs/AI_HANDOFF/PLAN.md: headings → ## §1..## §6 + unnumbered Task Split (defect 5)
  - template_project/.claude/agents/handoff-planner.md: §7 Global Constraints removed (defect 6)
  - tests/audit/payloadDocs.test.js: new — 16 tests covering Test Cases 1-6

TESTS_ADDED:
  - tests/audit/payloadDocs.test.js: manifest parse + sourceTemplate/requires/entry-path/marker_in/evidence resolution; RULES.md §7 absence + twin parity; @ukit/cli install-instruction sweep; SKILL.md name==dir + link resolution; archive/status link resolution; PLAN seed § headings; planner §7 absence; shipped JSON/YAML parse + host-path sweep

VERIFICATION:
  command: yarn vitest run tests/audit/payloadDocs.test.js tests/consistency/configDocsSync.test.js tests/consistency/contextDocsParity.test.js tests/consistency/docArchiveLinks.test.js tests/consistency/docRegistry.test.js tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js tests/consistency/instructionRender.test.js tests/consistency/instructionRules.test.js tests/consistency/liveStateDocs.test.js tests/consistency/mappingFingerprint.test.js tests/consistency/rootReadme.test.js tests/consistency/staleVersionProse.test.js tests/consistency/templatePathStaleness.test.js tests/consistency/bugDocs.test.js tests/manifest/validateManifest.test.js tests/manifest/adapterSync.test.js tests/manifest/userManifest.test.js
  result: 18 files / 295 tests, all pass
  output_excerpt: |
    ✓ tests/audit/payloadDocs.test.js (16 tests) 202ms
    ✓ tests/consistency/configDocsSync.test.js (93 tests) 26ms
    ✓ tests/consistency/instructionRender.test.js (19 tests) 179ms
    ✓ tests/consistency/docRegistry.test.js (14 tests) 183ms
    ✓ tests/manifest/validateManifest.test.js (38 tests) 107ms
    Test Files 18 passed (18)
    Tests 295 passed (295)
  note: fresh worktree lacked gitignored install artifacts (CLAUDE.md, .ukit/, .codex/, .omp/, docs/WORKLOG_ARCHIVE.md); materialized via `yarn docs:render` + `node bin/ukit install` + re-render + WORKLOG_ARCHIVE copy from main tree before the green run. All artifacts are gitignored — no tracked-file impact.

PER-FILE FINDINGS (audit coverage, FR-001):
  - manifests/*.yaml (6 files): all parse; every sourceTemplate resolves under its template root; every requires id exists; documentation.yaml entry paths resolve except generated/install surfaces (CLAUDE.md, AGENTS.md, docs/WORKLOG_ARCHIVE.md, .claude/, .codex/README.md, .omp/, .ukit/README.md — all gitignored install artifacts, correct by design); instructionRules marker_in files exist modulo the two generated root contracts; hostCapabilities + engineConformance evidence paths all exist. CLEAN.
  - template_project/.claude/skills/ (52 SKILL.md + 207 support files): all frontmatter name==dir except pdf-processing-pro (fixed); all relative markdown links in SKILL.md resolve; no dangling skill:// refs. 1 defect fixed.
  - template_project/.claude/agents/ (6): frontmatter name==file, model tiers consistent; handoff-planner §7 drift fixed. 1 defect fixed.
  - template_project/.claude/commands/ukit/ (6): all referenced agents/scripts/paths exist (review-panel-aggregate.mjs verified). CLEAN.
  - template_project/.claude/config/providers.md: parses; lists unic-fast/unic-ask which appear nowhere else in repo — unverifiable whether stale or real gateway models; recorded in Discussion → @planner.
  - template_project/.claude/settings.json: parses; every hook path in the chain resolves to a shipped file; no host-specific paths. CLEAN.
  - template_project/{docs,instructions,adapter-presets,ukit}/** (37 files): PLAN.md seed format drift fixed; instructions/layout.yaml + repo-vars.yaml consistent (repo-vars project.root is the maintainer machine path by design — resolve_vars only targets gitignored root contracts); all JSON/YAML parse; no host paths in shipped configs. 1 defect fixed.
  - template_project/{AGENTS,CLAUDE,PROJECT_IMPORTANT}.md + .gitignore/.npmignore: render-verified (yarn docs:render byte-stable); gitignore entries mirror ensureGitignore.js UKIT_ENTRIES. CLEAN.
  - template_user/** (4 files): parse clean, no host paths, playbook frontmatter valid. CLEAN.
  - Root .gitignore/.npmignore, LICENSE: consistent with ensureGitignore.js + package.json files list. CLEAN.
  - Root .omp/**: does not exist in repo (gitignored install artifact) — nothing to audit; template twin covered above.
  - Root docs (README.md, QUICK_START.md, PROJECT_IMPORTANT.md, docs/*.md ×22): QUICK_START @ukit/cli fixed; all other links/repo-path refs resolve (remaining hits are illustrative consumer-project examples, matching artifactReferenceIntegrity allowlist semantics). AGENTS.md/CLAUDE.md absent (gitignored generated). 1 defect fixed.
  - docs/AI_HANDOFF/RULES.md: §7 defect fixed (both copies).
  - docs/{pstack,plans,research,archive,_baseline,AI_REPORT}/** (95 files, reference-drift only): 3 broken markdown links in docs/archive/status/STATUS-2026-09-19.md fixed; all other flagged paths are forward references to planned-but-never-created files or illustrative examples in historical plan/research docs — not rename drift, left verbatim per scope (no prose rewrites).

ISSUES: none blocking. Out-of-scope observations recorded in ## Discussion for @planner.

HANDOFF_TO_REVIEWER: yes — handoff.reviewer.enabled=true in template config; task status → pending_review

NEXT: ready for review

Status: PASS

## Reviewer Verdict

VERDICT: CRITICAL
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/payloadDocs.test.js tests/consistency/configDocsSync.test.js tests/consistency/contextDocsParity.test.js tests/consistency/docArchiveLinks.test.js tests/consistency/docRegistry.test.js tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js tests/consistency/instructionRender.test.js tests/consistency/instructionRules.test.js tests/consistency/liveStateDocs.test.js tests/consistency/mappingFingerprint.test.js tests/consistency/rootReadme.test.js tests/consistency/staleVersionProse.test.js tests/consistency/templatePathStaleness.test.js tests/consistency/bugDocs.test.js tests/manifest/validateManifest.test.js tests/manifest/adapterSync.test.js tests/manifest/userManifest.test.js
  result: 330 pass / 1 fail — payloadDocs.test.js "no shipped doc instructs installing the non-existent @ukit/cli package" fails on docs/AI_HANDOFF/tasks/TASK-015.md (render-drift failures in instructionRender/contextDocsParity/configDocsSync were stale gitignored CLAUDE.md/AGENTS.md; re-rendered via `yarn docs:render`, now green — not caused by this diff)
TEST_PLAN_COVERAGE: all-followed — cases 1-5 standing checks + 6 per-defect RED→GREEN tests; RED_OUTPUT contains real failing-test output
FINDINGS:
  critical:
    - file: tests/audit/payloadDocs.test.js:150-165 — the stale-prose sweep walks the entire repo including `docs/AI_HANDOFF/**`, which this task's own scope declares out-of-bounds (orchestrator/Phase-F owned). It now fails on `docs/AI_HANDOFF/tasks/TASK-015.md:137`, a report line quoting the literal `npm install -g @ukit/cli` to describe the fix — a false positive that will recur every time a report quotes the dead package name. Fix: restrict the walk to shipped surfaces (root docs, template_project/**, template_user/**, manifests/**, docs top-level) or exclude `docs/AI_HANDOFF/**` + `docs/{archive,plans,research,pstack,_baseline,AI_REPORT}/**` (reference-drift-only scope), then re-run the task's Verification Commands to green.
  important: []
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-013.md — executor model unverified: reviewer runs the same devin/swe-2 (host limitation, only this model available); human please confirm before merge.
NEXT_STATUS_FOR_INDEX: critical_block
NOTES: All 6 doc fixes verified correct on disk (§7 gone from both RULES copies + planner agent, byte-identical twins, PLAN seed matches handoffDocValidator §1-§6 contract, @ukit/cli gone from QUICK_START, archive links resolve, skill name==dir). The block is solely the new test's scope bug — one-line-scope fix, then re-verify.

## Executor Report (fix round 1)

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (Fix013)
RED_OUTPUT: |
  FAIL  tests/audit/payloadDocs.test.js > stale-prose sweep > no shipped doc instructs installing the non-existent @ukit/cli package
  AssertionError: expected [ 'docs/AI_HANDOFF/tasks/TASK-013.md', 'docs/AI_HANDOFF/tasks/TASK-015.md' ] toEqual []
  (reviewer rerun: 330 pass / 1 fail — false positive on task files quoting the dead package name)

SUMMARY: Fixed the critical finding — the stale-prose sweep walked the entire repo, including out-of-scope docs/AI_HANDOFF/** (orchestrator/Phase-F owned) and gitignored install mirrors, so it failed on task files that legitimately quote `npm install -g @ukit/cli` while describing the defect fix. The sweep is now restricted to shipped surfaces (bin/, src/, scripts/, template_project/, template_user/, manifests/, package.json, README/QUICK_START/CHANGELOG/PROJECT_IMPORTANT) plus in-scope top-level docs/*.md, excluding docs/{STATUS,WORKLOG}.md (orchestrator-owned). docs/AI_HANDOFF/** and docs/{archive,plans,research,pstack,_baseline,AI_REPORT}/** are no longer walked (the former is out of scope; the latter is reference-drift-only scope). QUICK_START.md remains in the sweep, so the original defect is still guarded.

TEST_PLAN_FOLLOWED: reviewer verdict — critical finding only; no new test needed (the fix IS the test's scope correction; the swept surface still covers the original defect site).

FILES_CHANGED:
  - tests/audit/payloadDocs.test.js: stale-prose sweep file enumeration restricted to shipped surfaces + in-scope docs (was: whole-repo walk minus node_modules/.git/.worktrees/self)

TESTS_ADDED: none — scope fix to existing test; the defect-guarding assertion is unchanged.

VERIFICATION:
  command: yarn vitest run tests/audit/payloadDocs.test.js tests/consistency/configDocsSync.test.js tests/consistency/contextDocsParity.test.js tests/consistency/docArchiveLinks.test.js tests/consistency/docRegistry.test.js tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js tests/consistency/instructionRender.test.js tests/consistency/instructionRules.test.js tests/consistency/liveStateDocs.test.js tests/consistency/mappingFingerprint.test.js tests/consistency/rootReadme.test.js tests/consistency/staleVersionProse.test.js tests/consistency/templatePathStaleness.test.js tests/consistency/bugDocs.test.js tests/manifest/validateManifest.test.js tests/manifest/adapterSync.test.js tests/manifest/userManifest.test.js
  result: 18 files / 295 tests, all pass
  output_excerpt: |
    ✓ tests/audit/payloadDocs.test.js (16 tests) 89ms
    ✓ tests/consistency/configDocsSync.test.js (93 tests) 42ms
    ✓ tests/consistency/docRegistry.test.js (14 tests) 944ms
    ✓ tests/manifest/validateManifest.test.js (38 tests) 132ms
    Test Files 18 passed (18)
    Tests 295 passed (295)
  note: worktree again lacked gitignored install artifacts; re-materialized via `yarn docs:render` + `node bin/ukit install` + re-render + WORKLOG_ARCHIVE.md copy from main tree (all gitignored — no tracked-file impact). node_modules symlinked to main tree for vitest.

ISSUES: none. Minor finding (executor model unverified — same devin/swe-2 host limitation) left for human confirmation per reviewer note.

HANDOFF_TO_REVIEWER: yes — critical finding fixed, verification green; task ready for re-review.

NEXT: ready for re-review

Status: PASS

## Reviewer Verdict (fix round 1 re-review)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/payloadDocs.test.js tests/consistency/configDocsSync.test.js tests/consistency/contextDocsParity.test.js tests/consistency/docArchiveLinks.test.js tests/consistency/docRegistry.test.js tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js tests/consistency/instructionRender.test.js tests/consistency/instructionRules.test.js tests/consistency/liveStateDocs.test.js tests/consistency/mappingFingerprint.test.js tests/consistency/rootReadme.test.js tests/consistency/staleVersionProse.test.js tests/consistency/templatePathStaleness.test.js tests/consistency/bugDocs.test.js tests/manifest/validateManifest.test.js tests/manifest/adapterSync.test.js tests/manifest/userManifest.test.js
  result: 331 pass / 0 fail (18 files; first rerun hit the same stale gitignored CLAUDE.md/AGENTS.md render drift as round 0 — re-rendered via `yarn docs:render`, then green; not caused by this diff)
TEST_PLAN_COVERAGE: all-followed — prior critical finding fixed; sweep scope corrected, defect-guarding assertion unchanged
FINDINGS:
  critical: []
  important: []
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-013.md — executor model unverified: reviewer runs the same devin/swe-2 (host limitation, only this model available); human please confirm before merge.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Verified the fix directly: sweep now enumerates bin/src/scripts/template_project/template_user/manifests + root docs + top-level docs/*.md only (583 files); repo docs/AI_HANDOFF/** and docs/{archive,plans,research,pstack,_baseline,AI_REPORT}/** contribute 0 files; docs/{STATUS,WORKLOG}.md skipped; tests/ and gitignored install mirrors not walked. The only AI_HANDOFF paths swept are template_project/docs/AI_HANDOFF/ seeds — shipped surfaces, correctly in scope. Not a no-op: QUICK_START.md remains swept and the regex still fires on `npm install -g @ukit/cli` while ignoring prose mentions.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
