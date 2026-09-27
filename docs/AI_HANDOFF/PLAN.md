# Handoff Plan — C83 pstack-mechanisms→UKit advisor study

## §1 Intent

Produce a fresh, evidence-anchored advisor study mapping 13 mechanisms (10 candidate pstack
mechanisms from the brief + owner-mandated small-feature fast path, review decision policy, and
adaptive cross-check) AND the full 23-playbook pstack catalog (PB-U01..U23) onto UKit's *current*
source — targeted at a 15-work-group UKit playbook catalog — including a routing-taxonomy check:
does UKit conflate the direct/fast path with the handoff pipeline? Success = an owner can read
`docs/pstack/c82/ADVISOR_REPORT.md` and know for each mechanism and each work group: what UKit
already has (proven, not assumed), the real gap, an adopt/drop decision with a falsifying
experiment, the phase it lands in, and a ready-to-execute backlog entry — all without a single
line of product code changing.

P0 question window: the run was invoked unattended; all open questions resolved in SPEC §14.
Owner mid-flight additions received and folded: fast path, review decision policy, adaptive
cross-check, routing taxonomy (handoff not universal; bug-fix floor = root cause + fix proof even
on fast path). Round 2 owner brief adds the playbook-catalog expansion (15 work groups, census of
23 pstack playbooks, file-ready drafts, fixtures, integration matrix) + the binding economics
mandate (speed + saved cost + good quality — every ceremony justifies its latency/token cost).

## §2 Scope

In scope:
- Read-only audit of UKit runtime source + `.ukit/storage/` measurement (TASK-001, TASK-002).
- Docs under `docs/pstack/c82/` (new dir): GROUND_TRUTH_AUDIT, TELEMETRY_MEASUREMENT,
  GAP_ANALYSIS, PSTACK_PLAYBOOK_CENSUS, UKIT_PLAYBOOK_ARCHITECTURE_SPEC, UKIT_PLAYBOOK_DRAFTS,
  INTEGRATION_MATRIX, UKIT_PLAYBOOK_TASKS, EVAL_MATRIX (with `## Fixture Corpus`), UKIT_PLAYBOOK_ROADMAP,
  ADVISOR_REPORT (with `## Risks and Open Questions`) — 11 files.
- One dated pointer block appended to `docs/pstack/STATUS.md` (TASK-008 only).
- Handoff state files under `docs/AI_HANDOFF/`.

Out of scope:
- Any file under `src/`, `scripts/`, `bin/`, `.claude/`, `template_project/`, `template_user/` —
  audited, never edited (playbook drafts are *specifications* of future `template_user/` files,
  written as docs only).
- `.ukit/storage/config.json` or any runtime config/default/flag.
- Implementing any mechanism or playbook; publishing, releasing, pushing product code.
- Legacy sweep result: INDEX empty, tasks/ holds only `_TEMPLATE.md`, `docs/TASKS.md` absent,
  `git status` clean except the RUN.md cursor — no legacy items to fold in.

Same-wave file safety: wave 1 (TASK-001 ‖ TASK-002) writes disjoint files. Wave 2 (TASK-003 ‖
TASK-009) writes `GAP_ANALYSIS.md` vs `PSTACK_PLAYBOOK_CENSUS.md`. Wave 4 (TASK-005 ‖ TASK-010)
writes `UKIT_PLAYBOOK_TASKS.md` vs `UKIT_PLAYBOOK_DRAFTS.md`. Wave 5 (TASK-006 ‖ TASK-011) writes
`EVAL_MATRIX.md` vs `INTEGRATION_MATRIX.md`. All other waves are single-task. Only TASK-008
touches `STATUS.md`.

## §3 Approach

Sequential research pipeline with parallel leaf pairs — dependency-driven docs work, so waves are
narrow by design (each doc cannot be written correctly without its inputs):

```
wave 1: TASK-001 source audit        ‖ TASK-002 storage measurement          (running, unchanged)
wave 2: TASK-003 gap analysis        ‖ TASK-009 pstack playbook census       (003 needs 001+002; 009 needs 001)
wave 3: TASK-004 playbook arch spec  (needs 003 decisions + 009 census mappings)
wave 4: TASK-005 playbook tasks      ‖ TASK-010 playbook drafts             (both need 004+009; disjoint files)
wave 5: TASK-006 eval matrix+fixtures‖ TASK-011 integration matrix          (need 004+005+009+010; disjoint files)
wave 6: TASK-007 roadmap             (needs 005 entries + 006 metrics to size gates)
wave 7: TASK-008 advisor report + STATUS.md + RISKS (needs all)
```

Alternatives rejected: (a) one mega audit task — fails the task-budget validator and loses the
parallel wave-1 split; (b) roadmap before backlog — gates need concrete entries to size;
(c) folding the 3 owner mechanisms into existing pstack mechanism rows — owner requires distinct
treatment because done-criteria and trigger logic differ; (d) deliverables flat in `docs/pstack/` —
arch-spec section, not a standalone mechanism; (f) fixtures + risks as standalone tasks/files —
folded: `## Fixture Corpus` lives inside EVAL_MATRIX.md and `## Risks and Open Questions` inside
ADVISOR_REPORT.md, which keeps TASK-006/008 inside the validator's target-file and
verification-minute budgets while preserving every content requirement.

## §4 Test Plan

These are doc/research deliverables — no code-under-test exists, so "tests" are doc-contract
checks executed via the §5 commands, plus the mandatory `yarn test:release-core` regression floor.
Each task's Test Cases table uses kinds `doc-contract` (happy), `doc-contract-edge` (edge), and
`doc-anti-pattern` (forbidden-pattern edge) — different kinds because they can fail independently.

| # | Type | Test Name | Expected |
|---|------|-----------|----------|
| 1 | doc-contract | deliverable file exists with required section markers | `test -f` passes; each marker `grep -q` hits |
| 2 | doc-contract-edge | evidence-anchor floor | `grep -cE 'src/\|scripts/\|.claude/\|.ukit/storage/'` ≥ floor — catches claims without anchors |
| 3 | doc-anti-pattern | no unanchored status / no arbitrary thresholds | audit rows never end blank; roadmap thresholds all marked `proposed` |
| 4 | doc-contract-edge | enum/decision coverage | gap analysis decision column covers all 13 rows; census covers all 23 PB-U playbooks; drafts cover all 15 work groups; roadmap has 6 `### Phase` blocks with `GO/NO-GO`; eval matrix lists ≥15 cases + required failure modes; integration matrix uses the fixed status enum |
| 5 | regression (boundary) | docs-only constraint | `git status --porcelain` shows no `src/ scripts/ bin/ .claude/ template_project/ template_user/` diffs; `yarn test:release-core` green at wave boundaries |

## §5 Verification

Repo has **no lint/typecheck script** (package.json scripts: start, doctor, diff, index:*,
bug:triage, skill:audit, docs:render, docs:render:check, test:artifact, test:release-core,
release:verify, test, test:liveness, test:handoff, test:watch) — no lint/typecheck exists to list;
stated explicitly per RULES §Verification.

Cycle-level verification (per-task commands in each TASK file):

```bash
# Doc contract — all 11 deliverable files exist
for f in GROUND_TRUTH_AUDIT TELEMETRY_MEASUREMENT GAP_ANALYSIS PSTACK_PLAYBOOK_CENSUS UKIT_PLAYBOOK_ARCHITECTURE_SPEC UKIT_PLAYBOOK_DRAFTS INTEGRATION_MATRIX UKIT_PLAYBOOK_TASKS EVAL_MATRIX UKIT_PLAYBOOK_ROADMAP ADVISOR_REPORT; do test -f docs/pstack/c82/$f.md || echo "MISSING $f"; done
# Status enum coverage in audit
grep -cE 'running-real|coded-not-wired|config-only|docs-only|unverified' docs/pstack/c82/GROUND_TRUTH_AUDIT.md   # expect >=9
# 13 mechanism rows decided
grep -cE '\b(reuse|fix|wire|replace|drop)\b' docs/pstack/c82/GAP_ANALYSIS.md                                     # expect >=13
# 23 census rows decided
grep -cE '\b(adopt|merge|defer|drop)\b' docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md                                # expect >=23
grep -c 'PB-U' docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md                                                         # expect >=23
# Arch spec owner sections + round-2 sections
grep -qiE 'fast.?path' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md && grep -qiE 'review decision policy' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md && grep -qiE 'adaptive cross.?check' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md && grep -qiE 'handoff.{0,20}(not universal|pipeline trigger)' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md
grep -qiE 'data contract|routing decision|wiring|failure mode|verification map' docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md
# 15 playbook drafts
grep -c 'id:' docs/pstack/c82/UKIT_PLAYBOOK_DRAFTS.md                                                             # expect >=15
# Roadmap gates + proposed thresholds
grep -c '^### Phase' docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md                                                     # expect 6
grep -c 'GO/NO-GO' docs/pstack/c82/UKIT_PLAYBOOK_ROADMAP.md                                                       # expect >=6
# Eval matrix failure modes
grep -qiE 'unnecessary escalation' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'escaped.defect' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'unnecessary.review' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'unnecessary.ceremony|handoff overhead' docs/pstack/c82/EVAL_MATRIX.md && grep -q '## Fixture Corpus' docs/pstack/c82/EVAL_MATRIX.md
# Integration matrix status enum
grep -cE 'PROVEN LIVE|SOURCE ONLY|CONFIG ONLY|SHADOW|UNSUPPORTED|INCONCLUSIVE' docs/pstack/c82/INTEGRATION_MATRIX.md  # expect >=15
# Docs-only constraint
git status --porcelain -- src scripts bin .claude template_project template_user | wc -l                          # expect 0
# Regression floor (test-selection step 3)
yarn test:release-core
```

## §6 Acceptance

- [ ] All 11 `docs/pstack/c82/*.md` deliverable files exist; `STATUS.md` carries a dated C83 block.
- [ ] Every audit status row classified into the 5-value enum with a `path:symbol` or command anchor; status per engine.
- [ ] Gap analysis: 13 rows, each with decision + falsifying experiment; routing-relevant rows answer the direct-path-vs-handoff conflation check.
- [ ] Census: all 23 PB-U playbooks with adopt/merge/defer/drop + reason + Cursor-dep fallbacks; corpus access date recorded; every work group has ≥1 covering playbook or `no-source` note.
- [ ] Arch spec: 15-group taxonomy + merge table, 5-state+resume machine, evidence schema, data contracts (≥5 worked JSON records), routing decision table w/ confusable pairs, runtime wiring path, failure modes, verification map, 3-engine parity fallbacks, safety boundary, fast-path separation, review policy (5 actions, signal catalogue, ≥10 scenarios), cross-check matrix (≥3 cases), routing taxonomy (direct/fast vs handoff triggers + bug-fix root-cause/fix-proof floor), anti-bloat.
- [ ] Drafts: ≥1 file-ready draft per work group (15) in `template_user/playbooks` frontmatter format; merges only with same trigger/sequence/finish-predicate evidence.
- [ ] Eval matrix `## Fixture Corpus`: prompt→route→steps→evidence→outcome matrix for all 15 groups + confusable pairs + 2 worked sequences (real engine events or `new adapter` markers).
- [ ] Integration matrix: fixed column list, 6-value status enum, every `TO BUILD` cell cites a `BL-` ID, file-level change map with real paths.
- [ ] Roadmap: 6 phases in brief order, each with hypothesis/baseline/smallest-slice/GO-NO-GO/metrics/cost/per-engine/rollback/removal-if-no-value; per-batch release gate; all thresholds `proposed` + baseline method.
- [ ] Tasks: 10-field format, confirmed-bug vs new-capability sections, investigation-before-fix ordering, ≥1 fast-path (+routing-taxonomy) entry, ≥1 review-policy entry, ≥1 cross-check entry, ≥1 entry per adopted playbook group.
- [ ] Eval matrix: ≥15 cases + baseline-vs-proposed on same fixture + metrics + failure modes + anti-test-soi + blind arms + no-implementation-mirroring rule + simple-ops-no-handoff-overhead metric.
- [ ] Every ceremony proposed in roadmap/tasks states its latency/token/cost justification (owner economics mandate).
- [ ] No product-code diff (`git status --porcelain` scoped check = 0).
- [ ] `yarn test:release-core` green at final wave boundary.

## §7 Global Constraints

- DOCS ONLY — any task editing outside `docs/pstack/` + `docs/AI_HANDOFF/` is an automatic defect.
- Owner economics mandate: speed + saved cost + good quality — every ceremony/step proposed in a
  deliverable must state what it buys per unit of latency/token cost.
- Playbook merge rule: two work groups share one physical file only with evidence of same
  trigger/sequence/finish-predicate; merged files keep per-group coverage + fixtures.
- Engine parity honest: "supported" on an engine only with real execution path + live test;
  fallbacks documented, never implied.
- Handoff is NOT the universal path — deliverables must not prescribe handoff ceremony for simple ops; bug-fix root-cause + fix-proof floor applies on the fast path too.
- Reviewer-model ≠ executor-model contract unchanged; cross-check design must honor the "no self-review" rule.
- Vietnamese/English mix in handoff files follows existing convention; deliverable docs in English.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-27
REASON: Host offers a single model (devin/swe-2) — planner/executor/reviewer tier separation is structurally unavailable; standing human-approved override on record since C52 (see archive/cycle-78/PLAN.md, cycle-79/PLAN.md, cycle-81/PLAN.md). Executor==reviewer model is expected on this host; separation is preserved via independent subagent + fresh verification rerun — reviewer must re-run Verification Commands and refuse rubber-stamping; reviewer≠executor identity holds by subagent, not model.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit (round 2): expanded FR-004 into 10-section playbook architecture spec; added
FR-009..FR-013 (census, drafts, fixtures, integration matrix, risks); renamed deliverables to
UKIT_PLAYBOOK_* per owner naming; 5→6 roadmap phases per brief §9; added TASK-009/010/011 for
census/drafts/integration-matrix; folded ROUTING_AND_BEHAVIOR_FIXTURES into TASK-006 and
RISKS_AND_OPEN_QUESTIONS into TASK-008 to stay ≤11 tasks; verified all 23 PB-U IDs +
2 shipped playbooks + `template_user/playbooks` format exist in-tree; folded the owner economics
mandate into §7 + every deliverable's acceptance; confirmed no same-wave file collisions in the
new 7-wave graph.
Known gaps: wave graph still chain-heavy (7 waves) — docs dependency chain is real, not ordering
preference; `needs_breakdown` risk concentrated in TASK-004 (arch spec is the widest doc — a
documented dismissal or a 004a/004b split is acceptable if the validator flags it).

## Plan Review Log

### Round 1 — 2026-09-27 · devin/swe-2 (independent plan reviewer, REVIEW_TARGET_TYPE=plan)
Status: Approved

COMPLETENESS:
  - none — all 8 FRs decompose into TASK-001..008; every task carries Goal / Test Cases /
    Verification Commands / Acceptance Criteria / Dependencies / Interfaces; 4 owner-mandated
    additions traced into FR-003/004/006/007 and task-level checks.
CONSISTENCY:
  - minor — PLAN §5 routing-taxonomy grep `handoff.{0,20}(not universal|pipeline trigger)` is
    stricter than TASK-004's `handoff.{0,40}(not universal|pipeline|trigger)`; a doc can pass the
    task gate and fail the cycle gate. TASK-004 executor should satisfy the PLAN §5 form.
  - minor — several Test Cases rows have no matching Verification Command (TASK-001 #3
    `presumably|likely` ban; TASK-002 #2 fenced-block count + #4 `as before` ban; TASK-004 #3
    self-declared-confidence ban; TASK-005 #3/#4 ordering + forward-ref checks; TASK-008 #3
    unverified-count bound). Wave reviewers must run these ad hoc or they are honor-system.
  - minor — enum-count greps count matching lines, not distinct values (`INCONCLUSIVE|BLOCKED|...`
    ≥5 could be 5× one state; `reuse|fix|wire|replace|drop` ≥13 could hit prose). Acceptance text
    carries the real intent; reviewers should spot-check distinctness rather than trusting counts.
CLARITY:
  - none — deliverable dir `c82/` under cycle C83 is a deliberate SPEC §14 choice (study audits the
    post-C82 state); named anchors and section markers are unambiguous.
SCOPE:
  - none — docs-only boundary stated in SPEC §3, PLAN §2/§7, enforced by scoped
    `git status --porcelain` checks in §5 and TASK-008.
YAGNI:
  - none — every deliverable and section traces to an FR or a named owner mandate.

NOTES: Four late owner requirements verified covered and testable: (a) fast-path separation with
distinct done-criteria — FR-004(a) + §6 Frontend steps + TASK-004 acceptance; (b) review decision
policy — finite actions `Finish|Run targeted check|Independent review|Escalate|Inconclusive` +
≥10 `#### Scenario` blocks checked by grep in TASK-004; (c) adaptive cross-check — risk ×
implementer-reliability × evidence matrix, ≥3 named cases, per-role/model×project config —
FR-004(c) + TASK-004 case grep; (d) routing taxonomy — handoff-not-universal triggers + bug-fix
root-cause/fix-proof floor on fast path — FR-004(d), TASK-004 regex, TASK-006 bug-fix case checks.
Reviewer model = planner model (devin/swe-2): expected on this single-model host per the approved
Model-Tier Guard Override; independence preserved via fresh-document read, no executor report
involved (plan review).

PLAN_REVIEW: Approved by devin/swe-2 (P2.5 round 1 — independent code-reviewer subagent)

### Round 2 — 2026-09-27 · devin/swe-2 (planner revision — scope expansion from owner brief)
Status: Revised (pre-review)

What changed vs round 1:
- SPEC: FR-004 expanded from 4 mandated sections to 10 (taxonomy, fast-path, review policy,
  cross-check, routing taxonomy, data contracts, routing decision table, runtime wiring path,
  failure modes, verification map); new FR-009 (23-playbook census), FR-010 (15 playbook drafts),
  FR-011 (fixtures + 2 worked sequences), FR-012 (integration matrix, fixed columns + status
  enum), FR-013 (risks register); FR-005 roadmap 5→6 phases per brief §9 + release gate;
  FR-006 backlog 7→10-field format; FR-007 eval matrix 9→≥15 cases + no-implementation-mirroring;
  owner economics mandate added as binding acceptance concern.
- PLAN: §1/§2/§3/§4/§5/§6/§7 updated; wave graph 6→7 waves; deliverables 8→13 files.
- Tasks: TASK-001/002 untouched (executors running in worktrees). TASK-003 deps + target file
  name updated (GAP_ANALYSIS keeps 13-row mechanism scope). TASK-004 deliverable renamed
  UNIFIED_ARCH_SPEC→UKIT_PLAYBOOK_ARCHITECTURE_SPEC + sections (a)–(j). TASK-005 deliverable
  renamed TASK_BACKLOG→UKIT_PLAYBOOK_TASKS + 10-field format. TASK-006 gains
  ROUTING_AND_BEHAVIOR_FIXTURES. TASK-007 renamed PHASED_ROADMAP→UKIT_PLAYBOOK_ROADMAP, 6 phases.
  TASK-008 gains RISKS_AND_OPEN_QUESTIONS. New TASK-009 (census), TASK-010 (drafts),
  TASK-011 (integration matrix).
- New binding constraints: merge-only-with-evidence rule; honest engine parity (supported =
  execution path + live test); playbooks must be actually used (route→install→read→outcome);
  every ceremony carries latency/token/cost justification.
