# PLAN — C28: Documentation quality plane — P2 slice (DOC-201..206)

## §1 Intent

Execute queued group **DOC-201..206** from `INDEX.md` (P2 — progressive routing + enforcement), per `docs/DOCUMENTATION_IMPROVEMENT_ROADMAP.md` §9. User instruction (locked, do not re-ask): run all queued cycles autonomously; no new runtime deps; quality first. Carried C25/C26 follow-ups folded in where they fit (see §7 notes).

## §2 Scope

In scope (6 tasks, 3 waves):

- DOC-201 routing context-layer metadata → `context_layers` in `manifests/documentation.yaml` + `docs=` segment in route summary line (taskRouting.js + shipped mirror + live copy)
- DOC-202 host capability matrix → `manifests/hostCapabilities.yaml` + `docs/HOST_CAPABILITY_MATRIX.md` + evidence-state test
- DOC-203 doc contract validator → `src/core/docContracts.js` + `tests/consistency/docContracts.test.js` + `ruleCoverageReport` fail-closed + Executor-Report header contract in both `_TEMPLATE.md` copies
- DOC-204 doctor/release integration → `ukit doctor --docs` + `verify-release.mjs` doc-contract step + RELEASE_CHECKLIST note
- DOC-205 bug-doc consolidation → BUGFIX/BUG_TEMPLATE/BUG_METRICS folded into `docs/BUG_INDEX.md`, stubs in repo + templates; `docArchiveLinks` unreachable branch cleanup
- DOC-206 PROMPT_CACHING split → vendor evidence → `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md`; canonical file keeps ruleset + adoption matrix; registry-derived budget floor in instructionRender.test.js

Out of scope (stays queued): DOC-301..305 (incl. `core.md` 210-line overage — explicitly deferred to DOC-305), CI-301..305, C26 leftovers (records.json migration trigger, runProjectHygiene v2, `--budget 0`).

## §3 Approach

- Registry is the source of truth for both context-layers and the capability matrix; tests prove route/doc parity — no second hand-maintained truth.
- Validator is a shipped `src/core/` module (not a test helper) so `doctor --docs` can call it at runtime; advisory-only for warning severity.
- BUG consolidation moves content **into** `BUG_INDEX.md` (the parser-load-bearing path) and shrinks the other three files to stubs — zero `platform.full.yaml` churn, zero hotspot-parser risk.
- PROMPT_CACHING split moves vendor sections verbatim to `docs/research/` (already an `archive`-class registry dir — new file is covered by `docs-research` entry; a file-level entry is still added for ownership clarity).
- All `manifests/documentation.yaml` edits batch into TASK-207; all `semanticParity.js`/`_TEMPLATE.md`/`docRegistry.test.js` schema edits into TASK-209 — prevents same-wave conflicts.
- Mirror discipline: `src/index/taskRouting.js` ↔ `templates/.claude/ukit/index/route-task.mjs` ↔ `.claude/ukit/index/route-task.mjs` (live, gitignored) all edited in TASK-207.

## §4 Test Plan (TDD)

| Task | Test file | Coverage |
|---|---|---|
| TASK-207 | `tests/index/taskRouting.test.js` (+ `tests/consistency/docRegistry.test.js` schema) | docs segment per taskType, handoff intent, bounded list; context_layers schema validation |
| TASK-208 | `tests/consistency/hostCapabilityMatrix.test.js` (new) | manifest schema; tested→evidence file exists; doc table == manifest |
| TASK-209 | `tests/consistency/docContracts.test.js` (new) + `contextDocsParity.test.js` | all checks pass on repo; broken-link/stale-version/unresolved-var/missing-target failures; TEMPLATE header fields |
| TASK-210 | `tests/cli/doctorCommand.test.js` | `--docs` flag, repo report, downstream skip advisory |
| TASK-211 | `tests/consistency/docContracts.test.js` section-presence cases + existing `indexing.test.js` | BUG_INDEX sections present, stubs redirect, hotspot fixture unchanged |
| TASK-212 | `tests/core/releaseDocs.test.js` (existing) + `docContracts.test.js` | CTX rows + pointer survive; research file exists; budget floor registry-derived |

Wave boundaries: full `yarn test` per wave (regression net).

## §5 Verification Commands

- Per task: `./node_modules/.bin/vitest run <task test files>`
- Router smoke: `node .claude/ukit/index/route-task.mjs "refactor the parser"` → expect `docs=` segment
- Doctor smoke: `node bin/ukit doctor --docs` → doc-contract report block
- Wave boundary: `yarn test`

## §6 Acceptance Criteria

- 6 tasks `done` with Executor Report + Reviewer Verdict.
- `docs=` segment visible in route line; `context_layers` declared + schema-tested.
- Capability matrix manifest + doc agree; every `tested` cell cites an existing test file.
- `runDocContractChecks` covers links/versions/vars/commands/budgets/registry/template-header; wired into `doctor --docs` + `release:verify`.
- `docs/BUG_INDEX.md` consolidated; three stubs ≤6 lines each (repo + templates); `docArchiveLinks` dead branch gone.
- `docs/PROMPT_CACHING.md` ≤230 lines; vendor evidence under `docs/research/`; shipped template untouched.
- No new deps; INDEX updated; C28 archived at close.

## §7 Task split

| Wave | Task | DOC | Target-file ownership |
|---|---|---|---|
| 0 | TASK-209 | DOC-203 | `src/core/docContracts.js` (new), `tests/consistency/docContracts.test.js` (new), `tests/consistency/helpers/semanticParity.js`, `tests/consistency/contextDocsParity.test.js`, `tests/consistency/docRegistry.test.js` (schema+count), both `tasks/_TEMPLATE.md` |
| 0 | TASK-211 | DOC-205 | `docs/BUG_INDEX.md`, `docs/BUGFIX.md`, `docs/BUG_TEMPLATE.md`, `docs/BUG_METRICS.md`, `templates/docs/BUG*.md`, `tests/consistency/docArchiveLinks.test.js` |
| 1 | TASK-207 | DOC-201 | `manifests/documentation.yaml` (context_layers + ALL new-file entries incl. 208/212's), `src/index/taskRouting.js`, `templates/.claude/ukit/index/route-task.mjs`, `.claude/ukit/index/route-task.mjs`, `tests/index/taskRouting.test.js`, `templates/docs/UKIT_INTERNALS.md` |
| 1 | TASK-208 | DOC-202 | `manifests/hostCapabilities.yaml` (new), `docs/HOST_CAPABILITY_MATRIX.md` (new), `tests/consistency/hostCapabilityMatrix.test.js` (new) |
| 1 | TASK-212 | DOC-206 | `docs/PROMPT_CACHING.md`, `docs/research/PROMPT_CACHING_VENDOR_EVIDENCE.md` (new), `tests/consistency/instructionRender.test.js` |
| 2 | TASK-210 | DOC-204 | `src/cli/commands/doctor.js`, `tests/cli/doctorCommand.test.js`, `scripts/release/verify-release.mjs`, `docs/RELEASE_CHECKLIST.md` |

Deps: TASK-210 requires TASK-209 (`runDocContractChecks` signature). TASK-207/208/212 wave-1 share no files. `instructionRender.test.js` assigned to 212 (only 209 could collide — it's on docContracts/contextDocsParity instead). Carried follow-ups mapping: ruleCoverageReport → TASK-209; docArchiveLinks branch → TASK-211; Executor Report header → TASK-209; core.md overage → deferred (§2).

## Plan Review Log

- 2026-09-19 planner self-audit: same-wave conflict check clean. `documentation.yaml` single-owner (207). `semanticParity.js`/`_TEMPLATE.md` single-owner (209). `docRegistry.test.js` schema edit moved from 207→209 so 207 stays pure routing. Wave-0 task 209 adds registry `notes` entries? No — registry edits consolidated in 207 per C25 pattern; 209 only extends the test schema (permissive of the `context_layers` block before 207 lands? — `context_layers` validation lives in docRegistry.test.js which 209 writes tolerant: validate only when block present).
- Ordering note: TASK-209 (wave 0) writes the `context_layers` schema validator tolerant to its absence; TASK-207 (wave 1) adds the block → both waves green independently.
- TASK-210 wave 2 sole task: consumes TASK-209 interface; also last to touch RELEASE_CHECKLIST.

---

## Planner Report

- PLANNER_MODEL: claude-opus-4-6 (unic-smart)
- Date: 2026-09-19 · Cycle: C28 · Base: main
- Tasks created: TASK-207..TASK-212 (waves W0/W1/W2 above)
- Spec: `docs/AI_HANDOFF/SPEC.md` (15 sections, verified against current sources: taskRouting.js:201-340, route-task.mjs mirror, documentation.yaml, doctor.js, docRegistry/docArchiveLinks/contextDocsParity/instructionRender/releaseDocs tests, index-core BUG_INDEX parser, verify-release.mjs)
- Queued future groups kept in `INDEX.md`: CI-301..305, DOC-301..305 + carried follow-ups
- Deviations: core.md 210-line overage deferred to DOC-305 (explicit, not folded); `docs/TASKS.md` doesn't exist → `queued-task` context layer dropped from v1 (SPEC §14); BUG consolidation targets `BUG_INDEX.md` as the consolidated file (parser-safe).
- PLAN_REVIEW: Approved by claude-opus-4-6
