# TASK-001 — Ground-truth audit: production call-path trace + module status

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, §6 Backend, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Trace UKit's real production call path — engine adapters → router → skill/agent selection → hooks →
execution ledger → verification/completion gate → telemetry → memory → self-improve — and classify
every module as `running-real | coded-not-wired | config-only | docs-only | unverified`, per engine
(Claude Code / Codex / omp), with a `path:symbol` or command+output anchor for every claim.

## Target Files

- `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` (new) — the audit deliverable; create the `docs/pstack/c82/` dir.
- Read-only audit targets (do NOT modify): `bin/ukit`, `src/cli/`, `src/core/` (incl.
  `observability/adapters/*`, `memory/*`, `reviewPanelAggregate.js`, `skillProfile.js`,
  `gatewayProbe.js`), `src/decision/`, `src/learning/`, `src/skill/`, `.claude/hooks/`,
  `template_project/.claude/`, `.ukit/storage/config.json` (config-only read).

## Progress

<!-- append milestone entries per RULES.md -->
- 2026-09-27 · milestone: audit-doc-written · last-green: doc-contract greps (sections + enum≥9 + anchors≥9 + per-engine) · files: docs/pstack/c82/GROUND_TRUTH_AUDIT.md · drift: none
## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Call-Path Trace` + `## Module Status` + `## Per-Engine` sections present | `test -f` + 3×`grep -q` all pass | repo at HEAD |
| 2 | doc-contract-edge | status-enum + anchor floor | `grep -cE 'running-real\|coded-not-wired\|config-only\|docs-only\|unverified'` ≥ 9 AND `grep -cE 'src/\|scripts/\|\.claude/\|\.ukit/storage/'` ≥ 9 — every status row carries an anchor | audit doc written |
| 3 | doc-anti-pattern | no unanchored or cross-engine-inferred claims | no status cell empty; every engine row names Claude Code / Codex / omp explicitly; no `presumably|likely` in status table | audit doc written |
| 4 | doc-contract-edge | per-engine separation | `grep -c 'Claude Code'` ≥ 1 AND `grep -c 'Codex'` ≥ 1 AND `grep -c 'omp'` ≥ 1 inside a `## Per-Engine` section | audit doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/GROUND_TRUTH_AUDIT.md
grep -q '## Call-Path Trace' docs/pstack/c82/GROUND_TRUTH_AUDIT.md
grep -q '## Module Status' docs/pstack/c82/GROUND_TRUTH_AUDIT.md
grep -qiE 'per.?engine' docs/pstack/c82/GROUND_TRUTH_AUDIT.md
grep -cE 'running-real|coded-not-wired|config-only|docs-only|unverified' docs/pstack/c82/GROUND_TRUTH_AUDIT.md   # >= 9
grep -cE 'src/|scripts/|\.claude/|\.ukit/storage/' docs/pstack/c82/GROUND_TRUTH_AUDIT.md                          # >= 9
grep -c 'Claude Code' docs/pstack/c82/GROUND_TRUTH_AUDIT.md && grep -c 'Codex' docs/pstack/c82/GROUND_TRUTH_AUDIT.md && grep -c 'omp' docs/pstack/c82/GROUND_TRUTH_AUDIT.md  # all >= 1
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Every module status row has a `path:symbol` or pasted command+output anchor.
- [ ] Status stated per engine; unverifiable segments marked `unverified` with reason.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — reads source tree directly.
- Produces: `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` with `## Module Status` table (columns:
  `Module | Path | Claude Code | Codex | omp | Evidence`) and `## Per-Engine Findings` section —
  consumed verbatim by TASK-003 gap analysis.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Coded-not-wired vs config-only distinction: `coded-not-wired` = implementation exists but no
production caller reaches it; `config-only` = only a config key/flag exists with no code path.
When in doubt after reasonable tracing effort, mark `unverified` — that's the honest answer and
feeds the gap analysis correctly.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:feature-implementer (Exec001-4)
SUMMARY: Traced UKit's production call path end-to-end across the three engines (Claude Code via `.claude/settings.json` hook chains, omp via `.omp/hooks/pre/ukit-bridge.js`, Codex instruction-only) and wrote `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` with a 25-row per-engine Module Status table (5-value enum), call-path trace with `path:symbol` anchors, per-engine findings, engine-neutral gaps, and a redacted config snapshot. Key ground-truth findings: (1) router split-brain — `skill-router.sh` (auto hook path) never invokes `route-task.mjs` (helper path), so rigor/fastPath/resumable/decision-shadow emissions exist only on the instruction-mediated path; (2) `startLifecycle` (src/core/observability/emit/lifecycle.js:199) has zero production callers — live telemetry flush never arms; (3) `src/core/agentRuntime/*` live lane and `src/decision/{runtimeDecide,runtimeScheduler,runtimeFilter,lease}.js` are coded-not-wired (shadow/fixture consumers only); (4) Codex has no hook/stop surface — ledger, gate, guards all coded-not-wired there (`engineConformance.yaml` degraded cells). Also appended an "Owner directives" addendum section covering the two mid-flight owner directives (everything-ON-by-default promotion map; UKit-as-decision-maker gap list with the deterministic safety-boundary anchors).
TEST_PLAN_FOLLOWED: task §Test Cases — doc-contract checks executed via Verification Commands (doc deliverable; RED step per below)
RED_OUTPUT: N/A — new doc. Pre-check evidence the deliverable did not exist: `git show HEAD^:docs/pstack/c82/GROUND_TRUTH_AUDIT.md` → `fatal: path ... exists on disk, but not in 'HEAD^'`; base commit f158c829 has no `docs/pstack/c82/` dir.
FILES_CHANGED:
  - docs/pstack/c82/GROUND_TRUTH_AUDIT.md: new deliverable (Call-Path Trace / Module Status / Per-Engine Findings / engine-neutral gaps / config snapshot / owner-directives addendum)
  - docs/AI_HANDOFF/tasks/TASK-001.md: Progress milestone entry + this report
TESTS_ADDED: none — doc/research deliverable per §Test Files N/A
VERIFICATION:
  command: |
    test -f docs/pstack/c82/GROUND_TRUTH_AUDIT.md
    grep -q '## Call-Path Trace' / '## Module Status' / -iE 'per.?engine' docs/pstack/c82/GROUND_TRUTH_AUDIT.md
    grep -cE 'running-real|coded-not-wired|config-only|docs-only|unverified' → 42 (>=9)
    grep -cE 'src/|scripts/|\.claude/|\.ukit/storage/' → 58 (>=9)
    grep -c 'Claude Code' → 11; 'Codex' → 26; 'omp' → 41 (all >=1)
    grep -niE 'presumably|likely' → 0 hits; empty status cells → 0 (`\|\s*\|` count 0)
    enum distinctness: running-real 29, coded-not-wired 16, config-only 3, docs-only 5, unverified 6 (all 5 values used)
    git status --porcelain -- src scripts bin .claude template_project → 0
    yarn test:release-core  → vitest not found in worktree (no node_modules; worktrees don't carry them)
    equivalent: ../../node_modules/.bin/vitest run --exclude tests/integration/packageArtifact.test.js
  result: all doc-contract greps PASS; suite run (post `node bin/ukit install` in worktree): 5867 pass / 13 fail / 5 skipped (412 files)
  output_excerpt: |
    Test Files  8 failed | 404 passed (412)
    Tests  13 failed | 5867 passed | 5 skipped (5880)
    Failure attribution (verified): 7 identical failures reproduce on the main working tree at the same
    commit f158c829 (configDocsSync ×2, contextDocsParity, instructionRender ×3, ownersInventory,
    rollout npm-parity lane ×1 — observed by running the same files under /Volumes/.../UKit with its
    own node_modules); remaining 5 are worktree-environmental — untracked generated file
    docs/WORKLOG_ARCHIVE.md absent in fresh worktree (liveStateDocs ×2, docContracts, docRegistry ×1)
    plus rollout.test.js 'hook suite unaffected' spawn case (worktree git-file layout, no .git/hooks).
    Zero failures attributable to this change: the diff touches only docs/.
ISSUES: release-core floor cannot run green inside a fresh worktree (missing node_modules + untracked docs/WORKLOG_ARCHIVE.md + git-file layout); failures are environmental/pre-existing on main, none caused by this task. NOTE: `node bin/ukit install` was run inside the worktree to populate the installed `.claude/` mirror for test parity — it wrote only gitignored artifacts (.claude/, .codex/, .omp/, .ukit/, .cache/); scoped `git status --porcelain` for src/scripts/bin/.claude/template_project = 0.
HANDOFF_TO_REVIEWER: yes — per Handoff mode contract (handoff.reviewer.enabled per plan §Model-Tier Override; same-model reviewer expected on this host).
NEXT: ready for review; downstream TASK-003 gap analysis consumes the Module Status table verbatim — flag the routeParity contradiction (engineConformance.yaml:12 vs skill-router.sh) and the two owner-directive addenda as first-class inputs.

## Executor Report (fix round 1)
EXECUTOR_TOOL: omp (orchestrator inline — fix-agent worktree edits lost, reapplied directly with verified source citations)
EXECUTOR_MODEL: devin/swe-2
RED_OUTPUT: N/A — correction pass; misclaim re-verified false: resolveWorkflowPolicy at route-task.mjs:5584 resolves project > user > builtin playbook files; emitted at :3494
Verification Output: "no router integration" occurrences now 0 across c82 docs; corrected claims cite route-task.mjs:163/5584/3494
Status: PASS
Note: propagation sites fixed in GROUND_TRUTH_AUDIT.md (3 sites), GAP_ANALYSIS.md, PSTACK_PLAYBOOK_CENSUS.md.

## Reviewer Verdict (fix round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (Model-Tier Guard Override: single-model host, subagent separation noted; reviewer != executor not enforceable here)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: §Verification Commands doc-contract block (test -f, 3x section greps, enum/anchor floors, per-engine names) — run in main tree
  result: all PASS — enum count 42 (>=9), anchor count 57 (>=9), Claude Code 12 / Codex 27 / omp 45 (all >=1); yarn test:release-core deferred to wave-boundary (executor documented worktree-environmental failures, none from this docs-only diff)
TEST_PLAN_COVERAGE: all-followed — doc deliverable; RED_OUTPUT waived legitimately (new file; executor pasted git-show evidence the path did not exist at base)
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/pstack/c82/GROUND_TRUTH_AUDIT.md:104 — "emitted as advisory blocks at route-task.mjs:3494" cites the advisory-block assembly start; the actual stdout emission is :2482-2486 and routeSummary fields :3518-3556. Cite :2482 (or :3518-3556) for emission; :3494 is where the policy content is selected. Cosmetic, does not change the claim's truth.
  fix-round-verification:
    - GROUND_TRUTH_AUDIT.md:104 "CLI resolvePlaybook has no router caller, BUT the router resolves the same .ukit/playbooks/*.md files itself via resolveWorkflowPolicy" — VERIFIED: resolveWorkflowPolicy defined route-task.mjs:5584, iterates {projectRoot}/.ukit/playbooks (:5589) then ~/.ukit/playbooks (:5590), falls back to builtin WORKFLOW_POLICIES (:5600); called at :2350. Original "no router integration" misclaim correctly corrected.
    - :163 cite — VERIFIED: `export const WORKFLOW_POLICY_BY_MODE` at route-task.mjs:163, maps only {bug-fix, issue-implementation}; "coverage is only the 2 builtin policies" accurate; template_user/playbooks/ contains exactly bug-fix.md + issue-implementation.md.
    - :3494 — VERIFIED as advisory-block site (workflowPolicyName/workflowPolicy computed :3494-3496, consumed into emitted output :3518-3556 / stdout :2482-2486).
    - Propagation sites: GAP_ANALYSIS.md, PSTACK_PLAYBOOK_CENSUS.md, INTEGRATION_MATRIX.md:112, UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md:69 now consistent — "no router caller" phrasing refers to userPlaybooks.js CLI, with resolveWorkflowPolicy router path acknowledged. Residual "no router integration" occurrences: 0.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Docs-only diff boundary confirmed (git diff f158c829..HEAD touches only docs/). Correction is accurate against source; remaining nit is line-precision only. Executor == reviewer model is a host constraint, not a process violation — flagged for human awareness.

### Second reviewer confirmation (same fix round) — devin/swe-2

Independently re-verified the fix-round correction against source: `resolveWorkflowPolicy`
defined at route-task.mjs:5584 (project `.ukit/playbooks` > `~/.ukit/playbooks` > builtin
`WORKFLOW_POLICIES` resolve order at :5589-5605), called at :2350; `WORKFLOW_POLICY_BY_MODE` at
:163 maps {find-cause,local-build,shared-edit,map-impact}→{bug-fix,issue-implementation};
advisory emission via routeSummary workflowPolicy at :2482-2486 / :3494-3496.
`grep -rn 'no router integration' docs/pstack/c82/` → 0. `template_user/playbooks/` contains
exactly bug-fix.md + issue-implementation.md. Concur with APPROVED-WITH-MINOR verdict above;
no additional findings.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C83); reviewer!=executor holds by independent subagent + fresh verification rerun.
