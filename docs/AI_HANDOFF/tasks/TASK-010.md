# TASK-010 — Playbook drafts (15 work groups, file-ready)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-010, §6, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Write file-ready drafts for all 15 work-group playbooks in the `template_user/playbooks/*.md`
format — frontmatter `id:` + `lanes:`, ownership line, numbered steps, `Reply:` contract —
covering purpose, triggers + exclusions, ordered steps, skippable steps with reason annotation,
redirect conditions, stop/pause conditions, and evidence required. Merged files only where the
census/arch-spec proves same trigger/sequence/finish-predicate; merged files keep per-group
coverage + fixture notes.

## Target Files

- `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` (new) — the drafts deliverable.
- Read-only inputs: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` (taxonomy, routing
  decision table, review policy, cross-check matrix),
  `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` (adopt/merge decisions, source sequences),
  `template_user/playbooks/bug-fix.md`, `template_user/playbooks/issue-implementation.md`
  (format reference).

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Playbook Drafts` section; 15 `### <group>` blocks | `test -f` + `grep -c '^### '` ≥ 15 with all 15 group names present | TASK-004/009 outputs on disk |
| 2 | doc-contract-edge | each draft has required fields | `grep -c 'id:'` ≥ 15 AND `grep -c 'lanes:'` ≥ 15 AND `grep -c 'Reply:'` ≥ 15 — frontmatter + reply contract per draft | doc written |
| 3 | doc-anti-pattern | no unwarranted merges | every merged draft (one `###` block covering >1 group) cites the same-trigger/sequence/finish-predicate evidence inline; `grep -c 'merge evidence'` ≥ number of merged drafts | doc written |
| 4 | doc-contract-edge | skippable/redirect/stop conditions present | `grep -ciE 'skip'` ≥ 5 AND `grep -ciE 'redirect'` ≥ 3 AND `grep -ciE 'stop\|pause'` ≥ 3 across drafts | doc written |
| 5 | doc-contract-edge | fast-path economics | small-feature + bug-fix drafts state what is deliberately omitted (no spec ceremony, no architect/arena) — `grep -ciE 'fast path\|no spec\|skips'` ≥ 2 in those drafts | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md
grep -q '## Playbook Drafts' docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md
for g in small-feature feature-implementation bug-fix investigation refactor performance runtime-forensics architecture-decision prototype migration verification skill-evaluation session-pickup autonomous-run release; do grep -q "$g" docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md || echo "MISSING GROUP: $g"; done
grep -c 'id:' docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md       # >= 15
grep -c 'lanes:' docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md    # >= 15
grep -c 'Reply:' docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md    # >= 15
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] ≥1 draft per work group (15), each in the `template_user/playbooks` frontmatter format with
      all FR-010 fields: purpose+ownership, triggers+exclusions, ordered steps, skippable steps w/
      reason, redirect conditions, stop/pause, evidence, `Reply:` contract.
- [ ] Merged drafts only where trigger/sequence/finish-predicate evidence is quoted; per-group
      coverage + fixture notes preserved in merged files.
- [ ] Drafts reuse the 2 existing playbooks' voice/format — verbatim step lists, not prose
      descriptions of steps.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-004
- TASK-009

## Interfaces

- Consumes: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` `## Work-Group Taxonomy` +
  `## Routing Decision Table` (draft `lanes:` + triggers must match); census `Decision:` +
  sequence fields.
- Produces: `docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md` — 15+ `### <group>` blocks whose step lists
  TASK-006 fixtures reference verbatim (`expected-steps` column) and TASK-011 maps to install
  paths.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Drafts are *specifications of future `template_user/` files* — do not write into
`template_user/` itself (docs-only constraint). Match the existing playbooks' byte-level format:
YAML frontmatter block, bold ownership line, numbered imperative steps, `Reply:` contract,
narrowed ask-the-human rule. Owner decision #3 (fast small-feature path) means the small-feature
draft deliberately omits spec/architecture ceremony — say so in the draft's exclusion notes.
