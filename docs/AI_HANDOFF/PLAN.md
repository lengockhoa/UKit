# Handoff Plan — C83 pstack-mechanisms→UKit advisor study

## §1 Intent

Produce a fresh, evidence-anchored advisor study mapping 13 mechanisms (10 candidate pstack
mechanisms from the brief + owner-mandated small-feature fast path, review decision policy, and
adaptive cross-check) onto UKit's *current* source, including a routing-taxonomy check: does UKit
conflate the direct/fast path with the handoff pipeline? Success = an owner can read
`docs/pstack/c82/ADVISOR_REPORT.md` and know for each mechanism: what UKit already has (proven, not
assumed), the real gap, an adopt/drop decision with a falsifying experiment, the phase it lands in,
and a ready-to-execute backlog entry — all without a single line of product code changing.

P0 question window: the run was invoked unattended; all open questions resolved in SPEC §14.
Owner mid-flight additions received and folded: fast path, review decision policy, adaptive
cross-check, routing taxonomy (handoff not universal; bug-fix floor = root cause + fix proof even
on fast path).

## §2 Scope

In scope:
- Read-only audit of UKit runtime source + `.ukit/storage/` measurement (TASK-001, TASK-002).
- Docs under `docs/pstack/c82/` (new dir): GROUND_TRUTH_AUDIT, TELEMETRY_MEASUREMENT,
  GAP_ANALYSIS, UNIFIED_ARCH_SPEC, TASK_BACKLOG, EVAL_MATRIX, PHASED_ROADMAP, ADVISOR_REPORT.
- One dated pointer block appended to `docs/pstack/STATUS.md` (TASK-008 only).
- Handoff state files under `docs/AI_HANDOFF/`.

Out of scope:
- Any file under `src/`, `scripts/`, `bin/`, `.claude/`, `template_project/` — audited, never edited.
- `.ukit/storage/config.json` or any runtime config/default/flag.
- Implementing any mechanism; publishing, releasing, pushing product code.
- Legacy sweep result: INDEX empty, tasks/ holds only `_TEMPLATE.md`, `docs/TASKS.md` absent,
  `git status` clean except the RUN.md cursor — no legacy items to fold in.

Same-wave file safety: wave 1 (TASK-001, TASK-002) write disjoint files
(`GROUND_TRUTH_AUDIT.md` vs `TELEMETRY_MEASUREMENT.md`). Wave 4 (TASK-005, TASK-006) write
disjoint files (`TASK_BACKLOG.md` vs `EVAL_MATRIX.md`). All other waves are single-task.
Only TASK-008 touches `STATUS.md`; no other task touches it.

## §3 Approach

Sequential research chain with two parallel leaf pairs — this is a dependency-driven pipeline, not
implementation work, so waves are narrow by design (each doc literally cannot be written correctly
without its inputs):

```
wave 1: TASK-001 source audit      ‖ TASK-002 storage measurement
wave 2: TASK-003 gap analysis      (needs 001+002 findings)
wave 3: TASK-004 architecture spec (needs 003 decisions)  — includes 4 owner-mandated sections
wave 4: TASK-005 task backlog      ‖ TASK-006 eval matrix (both need 004; disjoint files)
wave 5: TASK-007 phased roadmap    (needs 005 entries + 006 metrics to size gates)
wave 6: TASK-008 advisor report + STATUS.md (needs all)
```

Alternatives rejected: (a) one mega audit task — fails the task-budget validator and loses the
parallel wave-1 split; (b) roadmap before backlog — gates need concrete entries to size;
(c) folding the 3 owner mechanisms into existing pstack mechanism rows — owner requires distinct
treatment because done-criteria and trigger logic differ; (d) deliverables flat in `docs/pstack/` —
a `c82/` subdir groups the 8 docs and keeps the flat corpus navigable (SPEC §14); (e) routing
taxonomy as a 14th gap row — it's a cross-cutting check inside the affected rows plus a normative
arch-spec section, not a standalone mechanism.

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
| 4 | doc-contract-edge | enum/decision coverage | gap analysis decision column covers all 13 rows; roadmap has 5 `### Phase` blocks with `GO/NO-GO`; eval matrix lists all 9 case classes + required failure modes |
| 5 | regression (boundary) | docs-only constraint | `git status --porcelain` shows no `src/ scripts/ bin/ .claude/ template_project/` diffs; `yarn test:release-core` green at wave boundaries |

## §5 Verification

Repo has **no lint/typecheck script** (package.json scripts: start, doctor, diff, index:*,
bug:triage, skill:audit, docs:render, docs:render:check, test:artifact, test:release-core,
release:verify, test, test:liveness, test:handoff, test:watch) — no lint/typecheck exists to list;
stated explicitly per RULES §Verification.

Cycle-level verification (per-task commands in each TASK file):

```bash
# Doc contract — all 8 deliverables exist
for f in GROUND_TRUTH_AUDIT TELEMETRY_MEASUREMENT GAP_ANALYSIS UNIFIED_ARCH_SPEC TASK_BACKLOG EVAL_MATRIX PHASED_ROADMAP ADVISOR_REPORT; do test -f docs/pstack/c82/$f.md || echo "MISSING $f"; done
# Status enum coverage in audit
grep -cE 'running-real|coded-not-wired|config-only|docs-only|unverified' docs/pstack/c82/GROUND_TRUTH_AUDIT.md   # expect >=9
# 13 mechanism rows decided
grep -cE '\b(reuse|fix|wire|replace|drop)\b' docs/pstack/c82/GAP_ANALYSIS.md                                     # expect >=13
# Arch spec owner sections
grep -qiE 'fast.?path' docs/pstack/c82/UNIFIED_ARCH_SPEC.md && grep -qiE 'review decision policy' docs/pstack/c82/UNIFIED_ARCH_SPEC.md && grep -qiE 'adaptive cross.?check' docs/pstack/c82/UNIFIED_ARCH_SPEC.md && grep -qiE 'handoff.{0,20}(not universal|pipeline trigger)' docs/pstack/c82/UNIFIED_ARCH_SPEC.md
# Roadmap gates + proposed thresholds
grep -c '^### Phase' docs/pstack/c82/PHASED_ROADMAP.md                                                           # expect 5
grep -c 'GO/NO-GO' docs/pstack/c82/PHASED_ROADMAP.md                                                             # expect >=5
# Eval matrix failure modes
grep -qiE 'unnecessary escalation' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'escaped.defect' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'unnecessary.review' docs/pstack/c82/EVAL_MATRIX.md && grep -qiE 'unnecessary.ceremony|handoff overhead' docs/pstack/c82/EVAL_MATRIX.md
# Docs-only constraint
git status --porcelain -- src scripts bin .claude template_project | wc -l                                        # expect 0
# Regression floor (test-selection step 3)
yarn test:release-core
```

## §6 Acceptance

- [ ] All 8 `docs/pstack/c82/*.md` deliverables exist; `STATUS.md` carries a dated C83 block.
- [ ] Every audit status row classified into the 5-value enum with a `path:symbol` or command anchor; status per engine.
- [ ] Gap analysis: 13 rows, each with decision + falsifying experiment; routing-relevant rows answer the direct-path-vs-handoff conflation check.
- [ ] Arch spec: 5-state+resume machine, evidence schema, 3-engine parity fallbacks, safety boundary, fast-path separation, review policy (5 actions, signal catalogue, ≥10 scenarios), cross-check matrix (≥3 cases), routing taxonomy (direct/fast vs handoff triggers + bug-fix root-cause/fix-proof floor), anti-bloat.
- [ ] Roadmap: 5 phases, each with hypothesis/scope/smallest-experiment/acceptance/GO-NO-GO/rollback/per-engine/cost; all thresholds `proposed` + baseline method.
- [ ] Backlog: fixed-format entries, confirmed-bug vs new-capability sections, investigation-before-fix ordering, ≥1 fast-path (+routing-taxonomy) entry, ≥1 review-policy entry, ≥1 cross-check entry.
- [ ] Eval matrix: 9 required case classes + baseline-vs-proposed + metrics list + failure modes + anti-test-soi + blind arms + simple-ops-no-handoff-overhead metric.
- [ ] No product-code diff (`git status --porcelain` scoped check = 0).
- [ ] `yarn test:release-core` green at final wave boundary.

## §7 Global Constraints

- DOCS ONLY — any task editing outside `docs/pstack/` + `docs/AI_HANDOFF/` is an automatic defect.
- Every UKit-status claim needs `path:symbol` or pasted command+output; `unverified` beats inference.
- Per-engine statements (Claude Code / Codex / omp) — never generalize across engines.
- `proposed` + baseline method for every numeric threshold; never bare numbers.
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
Fixed during audit: folded 4 owner requirements (fast path, review decision policy, adaptive
cross-check, routing taxonomy) into FR-003/004/006/007 + gap rows 11-13 + conflation check;
moved TASK_BACKLOG before PHASED_ROADMAP so gates size against concrete entries; gave each doc
task a distinct deliverable file so no same-wave task shares a Target File; confirmed repo has no
lint/typecheck script and stated it in §5 rather than omitting; doc targets resolve to no mapped
test files → `yarn test:release-core` floor applies per RULES step 3.
Known gaps: wave graph is a chain by necessity (docs depend on prior findings) — only waves 1 and 4
parallelize; TASK-008 consolidates rather than adds analysis, so it is thin by design.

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
