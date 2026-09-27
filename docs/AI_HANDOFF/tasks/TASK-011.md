# TASK-011 — Integration matrix (playbook × engine × runtime edge)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-012, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Produce the playbook × engine × runtime-edge integration matrix with fixed columns and the
honest status enum (`PROVEN LIVE | SOURCE ONLY | CONFIG ONLY | SHADOW | UNSUPPORTED |
INCONCLUSIVE`), where every `TO BUILD` cell carries a `BL-` task ID — plus a file-level change
map (existing files to modify / new files / deletable files) with real verified paths.

## Target Files

- `docs/pstack/c82/INTEGRATION_MATRIX.md` (new) — the matrix deliverable.
- Read-only inputs: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` (runtime wiring path,
  verification map), `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` (playbook IDs + source paths),
  `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` (draft `id:`/`lanes:` values),
  `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` (`BL-` IDs for TO BUILD cells),
  `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` (audited real paths).

## Progress

- 2026-09-27T12:13:30+0700 · milestone: matrix-written · last-green: doc-contract greps (exists, sections, cols, enum≥15, BL-≥1) + BL-ID resolution ⊆ UKIT_PLAYBOOK_TASKS + 31-path `[ -e ]` spot check all OK · files: docs/pstack/c82/INTEGRATION_MATRIX.md, docs/AI_HANDOFF/tasks/TASK-011.md · drift: none

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Matrix` + `## File Change Map` sections; fixed column header present | `test -f` + `grep -q` for both sections + header containing `playbook_id` and `installed path` and `status` | TASK-004/005/009/010 outputs on disk |
| 2 | doc-contract-edge | status enum used exactly | `grep -cE 'PROVEN LIVE\|SOURCE ONLY\|CONFIG ONLY\|SHADOW\|UNSUPPORTED\|INCONCLUSIVE'` ≥ 15 AND no row uses a status outside the enum | doc written |
| 3 | doc-anti-pattern | TO BUILD cells resolvable | every `TO BUILD` cell cites a `BL-` ID defined in UKIT_PLAYBOOK_TASKS.md — `grep -o 'BL-[0-9]*'` in matrix ⊆ IDs in backlog | doc written |
| 4 | doc-contract-edge | file change map real | every path in `## File Change Map` exists on disk OR is marked `(new)` — spot-check ≥5 paths with `test -e`/`test -d` | doc written |
| 5 | doc-contract-edge | honest engine coverage | each playbook row has ≥1 cell per engine or an `UNSUPPORTED`/`INCONCLUSIVE` status — no engine column left blank | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/INTEGRATION_MATRIX.md
grep -q '## Matrix' docs/pstack/c82/INTEGRATION_MATRIX.md && grep -q '## File Change Map' docs/pstack/c82/INTEGRATION_MATRIX.md
grep -q 'playbook_id' docs/pstack/c82/INTEGRATION_MATRIX.md && grep -q 'installed path' docs/pstack/c82/INTEGRATION_MATRIX.md
grep -cE 'PROVEN LIVE|SOURCE ONLY|CONFIG ONLY|SHADOW|UNSUPPORTED|INCONCLUSIVE' docs/pstack/c82/INTEGRATION_MATRIX.md   # >= 15
grep -c 'BL-' docs/pstack/c82/INTEGRATION_MATRIX.md                                                                 # >= 1
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Matrix uses the fixed 12-column list verbatim; every row carries a status from the 6-value
      enum; every `TO BUILD` cell cites a resolvable `BL-` ID.
- [ ] `## File Change Map` separates existing-to-modify / new / deletable files; all paths real or
      marked `(new)`.
- [ ] No engine capability claimed `PROVEN LIVE` without a runtime trace/evidence cell filled —
      honest parity, never implied.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-004
- TASK-005
- TASK-009
- TASK-010

## Interfaces

- Consumes: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` `## Runtime Wiring` + `##
  Verification Map`; census playbook IDs + source paths; drafts `id:`/`lanes:`; backlog `BL-` IDs;
  audit `## Module Status` real paths.
- Produces: `docs/pstack/c82/INTEGRATION_MATRIX.md` — status cells consumed by TASK-007 (phase
  GO/NO-GO targets move cells toward `PROVEN LIVE`) and TASK-008 (report summary).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
This matrix is the brief's "is it actually used?" proof surface: a playbook counts as supported on
an engine only when the row shows a real route key + caller + trace, not when a file merely
exists. `SHADOW` = wired but not executed in production; `CONFIG ONLY` = a flag/manifest entry
with no code path; `INCONCLUSIVE` is a valid, honest cell value — use it rather than guessing.

## Executor Report

STATUS: PARTIAL — deliverable complete and every §Test Cases doc-contract check passes;
`yarn test:release-core` floor is red at baseline (main repo, same commit, docs-only
diff on my side): 8 failed / 5908 passed — not caused by this task, but per the iron
law `DONE` requires fresh PASS output, so PARTIAL is reported honestly.
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:task Exec011-3
SUMMARY: Wrote `docs/pstack/c82/INTEGRATION_MATRIX.md` — a 45-row playbook × engine
matrix (15 work groups × CC/omp/Codex) on the fixed 12-column FR-012 header, a
cross-cutting runtime-edge table (13 edges × 3 engines) that exercises all six enum
values, a `## File Change Map` (26 existing files to modify, 19 new, 1 conditional
deletion) with every path `[ -e ]`-verified against the worktree, and honest
`TO BUILD → BL-` wiring cells (all 32 BL- IDs resolvable in UKIT_PLAYBOOK_TASKS).
TEST_PLAN_FOLLOWED: task §Test Cases — doc-contract checks only; no code-under-test.
FILES_CHANGED:
  - docs/pstack/c82/INTEGRATION_MATRIX.md: new deliverable (matrix + edge table + file change map + status enum)
  - docs/AI_HANDOFF/tasks/TASK-011.md: status flip + milestone + this report
  - docs/AI_HANDOFF/INDEX.md: TASK-011 → pending_review
TESTS_ADDED: none (doc deliverable; contract checks are the greps below)
VERIFICATION:
  command: test -f docs/pstack/c82/INTEGRATION_MATRIX.md && grep -q '## Matrix' … && grep -q 'installed path' … && grep -cE 'PROVEN LIVE|SOURCE ONLY|CONFIG ONLY|SHADOW|UNSUPPORTED|INCONCLUSIVE' … && grep -c 'BL-' …
  result: exists=ok, sections=ok, cols=ok, enum=105 (≥15), BL-=114 (≥1)
  output_excerpt: |
    exists OK / sections OK / cols OK
    enum count: 105; BL- count: 114
    BL resolution: all 32 IDs found in UKIT_PLAYBOOK_TASKS.md (0 unresolved)
    row widths: all 45 data rows = 12 columns exactly
    path spot-check: 31/31 map paths exist (all `(new)` rows are template_user/ additions)
  command: ../../node_modules/.bin/vitest run --exclude tests/integration/packageArtifact.test.js  (worktree has no node_modules — invoked main-repo binary)
  result: 76 failed | 5684 passed — INFLATED by fresh-worktree environment (no
    .ukit install surfaces, no local node_modules); compare baseline below.
  command: yarn test:release-core (main repo @ 456b037b — same product code, docs-only delta)
  result: 8 failed | 5908 passed — baseline floor is ALREADY red (5 files, e.g.
    tests/core/observability/rollout.test.js doc-command exit-status assertions);
    pre-existing, unrelated to a docs-only diff.
ISSUES: (a) test floor red at baseline — recorded, not caused here; (b) discovered
  backlog gap: `prototype` group has no dedicated BL file-wire entry (cited BL-009,
  flagged in matrix Notes); (c) `feature-implementation` row is SHADOW via the shipped
  predecessor `issue-implementation.md` — rename path documented in change map.
HANDOFF_TO_REVIEWER: yes — file-based handoff; INDEX row flipped to pending_review.
NEXT: reviewer to confirm enum semantics (esp. CX SOURCE ONLY vs UNSUPPORTED split);
then ready for review.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (Model-Tier Guard Override: single-model host, subagent separation; reviewer != executor not enforceable here)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: §Verification Commands doc-contract block + `yarn test:release-core` (main tree)
  result: all greps PASS (exists/sections/cols OK; enum 105 ≥15; BL- 114 ≥1); release-core 8 failed / 5908 passed — IDENTICAL to executor-documented baseline at 456b037b, docs-only diff, pre-existing floor red
TEST_PLAN_COVERAGE: all-followed — doc deliverable; matrix = exactly 45 rows × 12 cols (verified programmatically); all 45 statuses ∈ 6-value enum (SOURCE ONLY 39 / SHADOW 6); 0 PROVEN LIVE playbook rows (honest); edge table 43 rows covers all 6 enum values incl. CONFIG ONLY + INCONCLUSIVE; every PROVEN LIVE edge cell carries evidence; all 32 BL-IDs resolve in UKIT_PLAYBOOK_TASKS; every TO BUILD line carries a BL-; 26/26 existing-to-modify paths exist on disk
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/pstack/c82/INTEGRATION_MATRIX.md (fix-loop escalation edge row) — cite `route-task.mjs:1614-1643` is a cache-rescue escalation-consumer block; `debugLoopThreshold` itself resolves at :4213/:4395. Claim is true (those lines do consume escalation settings), cite is imprecise.
    - file: docs/pstack/c82/INTEGRATION_MATRIX.md (`prototype` rows) — TO BUILD cells cite shared BL-009 because no dedicated file-wire BL exists; the doc flags this gap itself in Notes. Acceptable, but backlog should get a dedicated prototype entry (BL-033 now exists — matrix predates it; consider re-citing BL-033).
  spot-check-verified: taskRouting.js:59-64 WORKFLOW_POLICY_BY_MODE (:61-63 issue-implementation ✓); :774-776 resolvePlaybook ✓; route-task.mjs:163 map ✓, :2257 recordLedgerEvent ✓, :2019 runRouteDecisionShadow ✓, :5584 resolveWorkflowPolicy ✓; ukit-bridge.js:39-72 HOOK_EVENT_MAP ✓, :37 UKIT_HARNESS ✓; .codex/README.md:59 ✓; platform.user.yaml:33-36/55-58 ✓; hostCapabilities.yaml:12/22-23/32 ✓; engineConformance.yaml:11 shared-mirror stale claim correctly flagged ✓; lifecycle.js:199 startLifecycle ✓; runtimeConfig.js:377-382 debugLoopThreshold:2 ✓; skill-router.sh:2810 route-audit + grep route-task → 0 ✓; settings.json:77/130/87 hook wiring ✓; doctor.js:12 skillProfile ✓.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Docs-only boundary confirmed (git diff f158c829..HEAD touches only docs/). Enum semantics are disciplined — SHADOW used for instruction-mediated reachability, INCONCLUSIVE for unprobed CX surfaces, no PROVEN LIVE claimed without trace evidence. Executor == reviewer model is a host constraint — flagged for human awareness.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C83); reviewer!=executor holds by independent subagent + fresh verification rerun.
