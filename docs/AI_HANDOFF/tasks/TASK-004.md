# TASK-004 — Playbook architecture spec (15 work groups)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-004 (a)–(j), §6 Frontend/Security, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Write the playbook architecture spec binding adopted mechanisms + the 15-work-group catalog
together: stable IDs, task contract, module boundaries, state machine
(INCONCLUSIVE/BLOCKED/FAILED/VERIFIED/INTERRUPTED + resume), evidence schema, done criteria,
rigor by risk, honest 3-engine parity, safety boundary, anti-bloat — plus the ten mandated
sections (a)–(j): 15-group taxonomy + merge table, fast-path separation, review decision policy,
adaptive cross-check matrix, routing taxonomy, playbook data contracts with worked JSON records,
routing decision table with confusable pairs, runtime wiring path per engine, failure modes,
and the verification map.

## Target Files

- `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` (new) — the architecture deliverable.
- Read-only inputs: `docs/pstack/c82/GAP_ANALYSIS.md`, `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md`,
  `docs/pstack/c82/GROUND_TRUTH_AUDIT.md`, `template_user/playbooks/bug-fix.md`,
  `template_user/playbooks/issue-implementation.md`.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; all core + mandated sections present | `test -f` + `grep -q` for: `## Stable IDs`, `## Task Contract`, `## Module Boundaries`, `## State Machine`, `## Evidence Schema`, `## Done Criteria`, `## Engine Parity`, `## Safety Boundary`, `## Anti-Bloat`, `## Work-Group Taxonomy`, `## Data Contracts`, `## Routing Decision Table`, `## Runtime Wiring`, `## Failure Modes`, `## Verification Map`, fast-path section, `review decision policy`, `adaptive cross-check`, routing-taxonomy section | TASK-003/009 outputs on disk |
| 2 | doc-contract-edge | state machine + actions complete | `grep -cE 'INCONCLUSIVE\|BLOCKED\|FAILED\|VERIFIED\|INTERRUPTED'` ≥ 5 AND `grep -cE 'Finish\|Run targeted check\|Independent review\|Escalate\|Inconclusive'` ≥ 5 | doc written |
| 3 | doc-anti-pattern | no self-review, no self-confidence | `grep -inE 'self-declared confidence'` absent as allowed basis; `INCONCLUSIVE` fallback stated for missing hooks; scenario count `grep -c '^#### Scenario'` ≥ 10 | doc written |
| 4 | doc-contract-edge | cross-check matrix cases + 15-group coverage | `grep -cE 'trusted model\|needs oversight\|high-risk'` ≥ 3 inside cross-check section; every work group name (small-feature … release) appears in taxonomy + routing table | doc written |
| 5 | doc-contract-edge | data contracts concrete | ≥5 fenced JSON examples inside `## Data Contracts` (small-component pass, small-component review, bug-fix repro before/after, read-only investigation, interrupted+resumed run) | doc written |
| 6 | doc-anti-pattern | confusable pairs disambiguated | routing decision table lists ≥2 confusable pairs each with a distinct discriminator column value — no two rows with identical trigger text | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md && for s in 'Stable IDs' 'Task Contract' 'Module Boundaries' 'State Machine' 'Evidence Schema' 'Done Criteria' 'Engine Parity' 'Safety Boundary' 'Anti-Bloat' 'Work-Group Taxonomy' 'Data Contracts' 'Routing Decision Table' 'Runtime Wiring' 'Failure Modes' 'Verification Map'; do grep -q "$s" docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md || echo "MISSING: $s"; done
grep -qiE 'fast.?path' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md && grep -qiE 'review decision policy' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md && grep -qiE 'adaptive cross.?check' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md && grep -qiE 'handoff.{0,20}(not universal|pipeline trigger)' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md
grep -cE 'INCONCLUSIVE|BLOCKED|FAILED|VERIFIED|INTERRUPTED' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md   # >= 5
grep -cE 'Finish|Run targeted check|Independent review|Escalate|Inconclusive' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md  # >= 5
grep -c '^#### Scenario' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md                                      # >= 10
grep -c '```json' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md                                             # >= 5
for g in small-feature feature-implementation bug-fix investigation refactor performance runtime-forensics architecture-decision prototype migration verification skill-evaluation session-pickup autonomous-run release; do grep -q "$g" docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md || echo "MISSING GROUP: $g"; done
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] All 10 mandated sections present and complete per SPEC FR-004(a)–(j): taxonomy + merge
      table; fast-path separation; review policy (finite actions + signal catalogue + calibration
      plan + ≥10 scenarios); cross-check matrix (≥3 cases); routing taxonomy (direct-vs-handoff
      triggers + bug-fix root-cause/fix-proof floor); data contracts with ≥5 worked JSON records
      + minimal-vs-extended contrast; routing decision table with confusable pairs; runtime
      wiring path per engine; failure modes; verification map.
- [ ] Only gap rows decided `reuse|fix|wire` and census rows decided `adopt|merge` appear as
      adopted modules; `drop`/`replace`/`defer` rows noted.
- [ ] Safety boundary keeps authorization + evidence confirmation deterministic.
- [ ] Every wiring-path edge anchored to a TASK-001 audited path or marked `TO BUILD`.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-003
- TASK-009

## Interfaces

- Consumes: `docs/pstack/c82/GAP_ANALYSIS.md` `## Mechanism Rows` (13 `### M<nn>` blocks,
  `Decision:` lines); `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` (23 `### PB-U<nn>` blocks with
  decision + work-group mapping); `docs/pstack/c82/GROUND_TRUTH_AUDIT.md` `## Module Status`.
- Produces: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` — normative section headings
  listed in Verification Commands; consumed by TASK-005 (backlog derives entries from adopted
  modules + policy sections), TASK-006 (eval cases + fixtures bind to state machine, review
  actions, routing table), TASK-007 (roadmap maps modules to phases), TASK-010 (drafts reuse the
  taxonomy + step format), TASK-011 (integration matrix rows reuse wiring-path edges).

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
Scenarios must be concrete — each `#### Scenario N` needs observed signals, decision, named next
check, stop rationale. A scenario that cannot produce a different decision than its neighbor is
not a distinct scenario. The routing-taxonomy section must name the *trigger boundary*
(e.g. "multi-task cycle or gated change → handoff; everything else → direct") not just assert that
handoff isn't universal. Round-2: the data-contracts section is load-bearing for downstream tasks —
each JSON example must be *complete* (all required record fields), not illustrative fragments; the
verification map is the contract TASK-011's status column answers to. If this task exceeds the
budget validator, a documented dismissal is acceptable OR split drafts into TASK-010 — the spec
itself must stay one file.
