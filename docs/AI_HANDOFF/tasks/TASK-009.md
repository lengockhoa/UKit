# TASK-009 — pstack playbook census (23 playbooks)

- Status: `ready`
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

<!-- append milestone entries per RULES.md -->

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
