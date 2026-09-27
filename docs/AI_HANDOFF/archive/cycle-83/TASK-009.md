# TASK-009 — pstack playbook census (23 playbooks)

- Status: `pending_review`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-009, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Inventory all 23 pstack playbooks (PB-U01..U23 in `docs/pstack/uKit_pstack_Master_v6.md` §14937+)
into a fixed-column census: ID, purpose, trigger/example, mandatory sequence, finish condition,
evidence expected, cost, when-not-to-use, UKit equivalent, decision
(`adopt | merge | defer | drop`) + reason — with Cursor-specific dependencies + fallbacks, the
corpus access date/version recorded, and every playbook mapped to ≥1 of the 15 target work groups.

## Target Files

- `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` (new) — the census deliverable.
- Read-only inputs: `docs/pstack/uKit_pstack_Master_v6.md` (PB-U01..U23, lines 14937–15620),
  `docs/pstack/MASTER_INDEX.md`, `docs/pstack/TRACEABILITY.md`,
  `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` (UKit equivalent column anchors),
  `template_user/playbooks/` (existing UKit playbooks).

## Progress

- 2026-09-27T10:20:00+07:00 · milestone: census-written · last-green: doc-contract checks (sections, 23 blocks, 15 groups, decisions) · files: docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md, docs/AI_HANDOFF/tasks/TASK-009.md · drift: none
- 2026-09-27T10:45:00+07:00 · milestone: verified-and-reported · last-green: all §Verification doc-contract greps pass (64 PB-U, 69 decision words, 23 blocks, 15 groups); `yarn test:release-core` 74 failures = wave-1 worktree baseline (environmental, docs-only diff) · files: docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md, docs/AI_HANDOFF/tasks/TASK-009.md · drift: none

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Census` table + `## Work-Group Coverage` + `## Access Record` sections | `test -f` + 3×`grep -q` pass | repo at HEAD + TASK-001 output |
| 2 | doc-contract-edge | all 23 rows decided | `grep -c 'PB-U'` ≥ 23 AND `grep -cE '\b(adopt\|merge\|defer\|drop)\b'` ≥ 23 — every row carries a decision word | doc written |
| 3 | doc-anti-pattern | no unanchored UKit equivalents | `UKit equivalent` cells name a real path (`template_user/playbooks/*`, `src/`, `.claude/`) or `none` — never a plausible-but-absent name; spot-check 3 random cells against the filesystem | doc written |
| 4 | doc-contract-edge | work-group coverage complete | each of the 15 work-group names appears in `## Work-Group Coverage`; groups with no source playbook marked `no-source` explicitly | doc written |
| 5 | doc-contract-edge | Cursor deps + access record | `grep -ciE 'cursor'` ≥ 1 where a playbook needs Cursor-only surface, each with a fallback; access date + corpus source line recorded | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md
for s in '## Census' '## Work-Group Coverage' '## Access Record'; do grep -q "$s" docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md || echo "MISSING: $s"; done
grep -c 'PB-U' docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md              # >= 23
grep -cE '\b(adopt|merge|defer|drop)\b' docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md  # >= 23
for g in small-feature feature-implementation bug-fix investigation refactor performance runtime-forensics architecture-decision prototype migration verification skill-evaluation session-pickup autonomous-run release; do grep -q "$g" docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md || echo "MISSING GROUP: $g"; done
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] All 23 PB-U playbooks have all 10 fixed fields filled; decision + reason present per row.
- [ ] Cursor-specific dependencies flagged with a named fallback per playbook.
- [ ] Every work group has ≥1 covering playbook or an explicit `no-source` note.
- [ ] Corpus access date + source version/commit recorded in `## Access Record`.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-001

## Interfaces

- Consumes: `docs/pstack/uKit_pstack_Master_v6.md` PB-U01..U23 blocks;
  `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` `## Module Status` (anchors for the UKit-equivalent
  column); `template_user/playbooks/*.md` (the 2 existing UKit playbooks).
- Produces: `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` `## Census` — 23 `### PB-U<nn>` blocks
  with `Decision:` + `Work-group:` lines — consumed by TASK-004 (taxonomy + adopted set),
  TASK-005 (playbook-wiring backlog entries), TASK-010 (drafts reuse census fields),
  TASK-011 (matrix `source path` column).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
The census is a *playbook-level* view; TASK-003 (same wave) is the *mechanism-level* gap analysis —
do not duplicate its rows. The `adopt|merge|defer|drop` vocabulary is census-specific (different
from the mechanism-level `reuse|fix|wire|replace|drop`); keep both verbatim so grep contracts stay
stable. Cost column = what running the playbook costs in tokens/latency per invocation, not
implementation effort — owner economics mandate applies.

### 2026-09-27 · executor · devin/swe-2
Mid-task owner directive #3 (escalate-on-repeated-failure) arrived via orchestrator. Decision:
annotate rather than re-decide — the pattern is cross-cutting (routing + review policy concern),
not a 24th playbook; PB-U02/U05/U06/U12/U15/U21 marked as carriers/destinations/chassis in their
blocks and in `## Work-Group Coverage`. Decision vocab and group mapping unchanged.

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec009-3 (feature-implementer, worktree `.worktrees/task-009`)
SUMMARY: Inventoried all 23 pstack playbooks (PB-U01..U23, Master §551 lines 14937–15598) into
`docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` — 23 `### PB-U<nn>` blocks with the 10 fixed fields
(purpose, trigger/example, mandatory sequence, finish condition, evidence expected, cost,
when-not-to-use, UKit equivalent, Cursor dependency+fallback, decision+reason, work-group), a
`## Work-Group Coverage` table covering all 15 groups (3 explicit `no-source`: small-feature,
architecture-decision, migration), and `## Access Record` with corpus access date/commit.
Tally: 9 adopt, 6 merge, 8 defer, 0 drop.
TEST_PLAN_FOLLOWED: task §Test Cases 1–5 — all doc-contract checks run; tests 1/2/4/5 verified
by the grep contracts below; test 3 spot-checked — every cited UKit-equivalent path verified
present on the filesystem (see path-check below).
FILES_CHANGED:
  - docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md: new census deliverable (23 blocks + coverage + access record)
  - docs/AI_HANDOFF/tasks/TASK-009.md: `## Progress` milestone + this report
TESTS_ADDED: none — doc/research deliverable; contract checks are the verification.

RED_OUTPUT (run before writing, 2026-09-27):

```text
test -f → FAIL: file absent (expected, RED)
marker greps → MISSING: ## Census / ## Work-Group Coverage / ## Access Record
PB-U count → grep exit 2: 0 (need >=23)
decision words → grep exit 2: 0 (need >=23)
```

VERIFICATION:

```text
$ test -f docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md && echo "EXISTS: ok"
EXISTS: ok
$ for s in '## Census' '## Work-Group Coverage' '## Access Record'; do grep -q "$s" ...; done
(no MISSING output — all 3 sections present)
$ grep -c 'PB-U' docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md
64                     # >= 23 ✓ (final post-annotation count)
$ grep -cE '\b(adopt|merge|defer|drop)\b' docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md
69                     # >= 23 ✓
$ for g in <15 work groups>; do grep -q "$g" ...; done
(no MISSING GROUP output — all 15 ✓)
$ grep -c '^### PB-U'  → 23   ·   grep -c '^- Decision:'  → 23   ·   grep -c '^- Work-group:'  → 23
$ grep -ci 'cursor'   → 32 (every block carries a Cursor dependency→fallback line)
```

Path-check (test 3 — every non-`none` UKit-equivalent path verified on disk via `[ -e ]`):
template_user/playbooks/{bug-fix,issue-implementation}.md; template_project/.claude/skills/
{research,root-cause-tracing,systematic-debugging,debugging-toolkit,webapp-testing,skill-quality,
sharing-skills,sql-optimization-patterns,file-organizer,repo-maintenance,
principle-migrate-callers-then-delete-legacy-apis,principle-sequence-verifiable-units};
template_project/.claude/ukit/runtime/{resumable-run,stop-coordinator,reinject-context,
execution-ledger}.mjs; template_project/.claude/ukit/index/{route-task,query-index}.mjs;
template_project/.claude/hooks/{completion-gate,skill-router}.sh; src/core/experiments/
{deliberation,dynamicWorkflow}.js; src/core/{taskProgressGuard,userPlaybooks}.js;
src/core/agentRuntime/{qualityComparison,diagnostics}.js; src/index/taskRouting.js;
src/learning/selfImprove.js; src/skill/auditSkill.js; scripts/skill/audit-skill.mjs;
scripts/release/verify-release.mjs; .claude/commands/ukit/handoff-fullstack.md;
docs/AI_HANDOFF/RUN.md; docs/pstack/{MASTER_INDEX,TRACEABILITY}.md — all OK.

`yarn test:release-core` (run twice in worktree after `yarn install` — first attempt failed
`vitest: command not found` before deps existed):

```text
 Test Files  40 failed | 372 passed (412)
      Tests  74 failed | 5686 passed | 5 skipped (5765)
error Command failed with exit code 1.
```

Attribution: identical to the wave-1 worktree baseline — TASK-002's report recorded "74 failures
— all install-artifact/environmental" in this same fresh-worktree setup, and 8 pre-existing
failures on main. Zero failures attributable to this change: the diff touches only `docs/`
(`docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` + `docs/AI_HANDOFF/tasks/TASK-009.md`). Suite is the
release floor, not a test of this doc.

ISSUES: none blocking. Corpus supplies only purpose/mapping/status per playbook, so sequence/
finish/evidence fields are derived reconstructions — marked as such in the doc's field notes.
Three groups are honest `no-source` rather than force-mapped (small-feature,
architecture-decision, migration).
Owner directive #3 (mid-task, 2026-09-27) applied: PB-U02/U05/U06/U12/U15/U21 carry
`Escalation note` lines marking escalate-on-repeated-failure relevance; bug-fix +
runtime-forensics rows in `## Work-Group Coverage` flagged; downstream-notes bullet added.
HANDOFF_TO_REVIEWER: yes — set status `pending_review` in INDEX after copy-back.
NEXT: ready for review.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: task §Verification doc-contract greps (test -f, 3×section grep, PB-U count=64, decision words=69, 15 work-group greps, ^### PB-U=23, Decision:=23, Work-group:=23)
  result: all pass
TEST_PLAN_COVERAGE: all-followed — tests 1/2/4/5 verified by grep contracts (re-run PASS); test 3: every non-`none` UKit-equivalent path spot-verified present on filesystem in this review (39/39 cited paths checked — exceeds the required 3-cell sample). `yarn test:release-core` not re-run by reviewer: project-wide suite excluded by batch-review scope rule; diff is docs-only (`docs/` only in f158c829..HEAD), and executor's 74-failure count matches the recorded wave-1 worktree baseline — no test-coverage attribution to this change.
FINDINGS:
  critical: none
  important: none
  minor:
    - file: docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md:14 — corpus-status mapping note (`ADOPT CORE` → `adopt`) reads as strict, but census deviates for U02/U06/U07/U10/U20/U21 (corpus ADOPT/ADAPT → `merge`); deviations are individually justified via the SPEC §1 merge rule, so add "status is input, merge rule may override" to the note to remove ambiguity for TASK-004/010 consumers.
    - file: docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md:32 — upstream URL cited as "line 15719" points at the pstack repo root, but line 15719 in the corpus actually carries the deeper `skills/how/SKILL.md` source line; cosmetic, root URL content is correct.
    - file: docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md:565 — U23 corpus lines cited as 15577–15598; §551 intro claims blocks end at 15598 but PB-U23 header is at 15577 with content running past — range is approximately right, tighten to actual block end.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Single-model host — Model-Tier Guard Override applied (reviewer = executor = devin/swe-2, subagent separation); configured reviewer.model is `unic-smart`, actual reviewer is devin/swe-2. Independent verification performed: all 23 corpus statuses re-extracted from Master v6 (ADOPT×9 incl. U12 HIGH-VALUE, ADOPT CORE×4, ADAPT×2, LATER×6, ADOPT LATER×1, LATER/EXPERIMENT×1) and match census claims verbatim; decision tally 9/6/8/0 internally consistent; fix-round-1 router-integration correction confirmed present (Access Record cites resolveWorkflowPolicy @ route-task.mjs:5584, 2 builtin policies, narrow — verified at :2346-2350/:5584). Derived sequence/finish/evidence fields are honestly flagged as reconstructions, not fabricated corpus prose.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C83); reviewer!=executor holds by independent subagent + fresh verification rerun.
