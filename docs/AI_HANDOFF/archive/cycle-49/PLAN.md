# PLAN — C49: v3 reshape close-out

## §1 Intent

The cycle goal restates the v3 core milestones (M01.2' riskFloor + reason codes,
M01.3' Fast Path, M01.4' monotonic escalation lite, M05.1' fixture corpus +
ceremony delta). Source audit shows C47 shipped all four and C48 rolled the
stage keys to `shadow`. What genuinely remains: (a) one M01.2' fragment —
contract limits are compiled into `ceremonyBudget.limits` but never reach the
route *text* the model reads (`routeSchema` ships `off`); (b) the M05.1'
program-gate verdict was measured but never recorded, leaving deferred items
and stage promotion without a recorded basis; (c) stale pstack tracking docs
("Next: implement the v3 specs") caused this goal to re-list shipped work.

Success = the `limits=` advisory segment ships behind `routing.rigor.stage`
with mirror parity, the program-gate verdict is recorded in STATUS.md from a
fresh harness run, and every doc that could re-generate this goal carries a
status/superseded banner.

Scope auto-resolved from `docs/pstack/V3_RESHAPE.md` next-candidates + C47/C48
archive audit — no user questions needed (unattended run; the P0 question
window closed before planning).

## §2 Scope

**In scope**
- `limits=` route-line segment: `deriveCeremonyLimits` + `formatLimitsSegment`
  in `src/index/taskRouting.js`, literal mirror in
  `template_project/.claude/ukit/index/route-task.mjs`, dev-mirror re-sync,
  parity + emission tests.
- Program-gate verdict: fresh `scripts/bench/v3-ceremony.mjs` run recorded in
  `docs/pstack/STATUS.md`; Program Board + Next Action corrected.
- Status/superseded banners: `V3_RESHAPE.md` §4, `ROADMAP.md`,
  `TASK_BREAKDOWN.md`, `IMPLEMENTATION_MAP.md`, `DEPENDENCY_GRAPH.md`.

**Out of scope** (recorded, not silently dropped)
- Stage promotion `shadow → canary/default`; `routeSchema` rollout (stays `off`).
- Re-implementing shipped C47/C48 behavior; cut items (R0–R4, C02/C03/C05,
  M07/C13–C17, decision table v2, mechanics #6/#7/#9/#10); deferred items
  (M04.1, M04.2, M06) — verdict keeps them deferred.
- Phase 0 sweep: INDEX empty, C48 archived, `git status` clean except RUN.md,
  no `docs/TASKS.md` — nothing else to fold in.

**Same-wave file disjointness**: TASK-001 owns code + test files; TASK-002 owns
docs/pstack files only. No shared target files; TASK-002 depends on TASK-001
anyway (it records its outcome).

## §3 Approach

- **Segment, not field**: the gap is advisory *text* — the model reads the
  route line, not `routeSummary` JSON. So the fix is a `limits=` segment in
  `summaryLine`, gated on `rigor.stage != off` (limits are the M01.2' rigor
  advisory; `routeSchema` stays `off`). No new persisted field — cheaper and
  keeps the stage-off byte-identity contract trivially.
- **Two tiny pure exports** (`deriveCeremonyLimits`, `formatLimitsSegment`)
  rather than inlining: the parity test compares source↔mirror exports
  directly, matching the established `executionContractSync.test.js` pattern.
  Rejected: emitting `ceremonyBudget.limits` JSON (verbose, wrong layer) and
  gating on `riskStageOn` union (limits belong to rigor, not fastPath).
- **Verdict = fresh measurement + record**, not re-analysis: re-run the
  existing harness, cite its numbers, write the keep-deferred verdict into
  STATUS.md per MIGRATION_ROLLBACK's "promotion evidence recorded compactly in
  STATUS.md" rule. Rejected: promoting to canary (delta is real but modest —
  `suppressed=12`/28 cases — and §8 requires the delta to justify re-decisions).
- **Banners, not rewrites**: one line per stale doc pointing to V3_RESHAPE +
  STATUS.md. Rewriting the 20-milestone docs is out of scope and would falsify
  history; the banner kills the re-planning loop at its source.
- **Dependency choice**: TASK-002 depends on TASK-001 because STATUS.md must
  record the *final* v3-core state including the limits fragment — recording
  "complete" before the fragment lands would be wrong. This is a real
  output-dependency, not ordering preference.

## §4 Test Plan

| Type | Test Name | Expected |
|------|-----------|----------|
| happy | `deriveCeremonyLimits` on tiny-fix contract | `{ maxReadPasses: 0, maxContextPulls: 0 }` — zeros kept |
| happy | `formatLimitsSegment` full map | `limits=reads:2,ctx:1,reassess:3` fixed order |
| happy | route line with `rigor.stage: 'shadow'`, local-fix | line contains `limits=reads:1,ctx:1` |
| edge (empty/absent) | null/`{}`/review-release contract | `null` → no segment on line |
| edge (boundary value) | non-number values filtered; zero vs absent | `maxReadPasses: '2'` dropped; `0` prints |
| edge (stage boundary) | `rigor.stage: 'off'` / malformed | no segment; route byte-identical to pre-change baseline |
| edge (partial map) | find-cause contract (reassess only) | `limits=reassess:3` |
| parity | mirror derive/format vs canonical, 6+ fixtures | deep-equal outputs |
| regression | stage-off route shape | byte-identical line + no new fields |
| measurement | `v3-ceremony.mjs` run | exit 0, summary delta emitted |
| docs guard | live-doc `templates/` token scan | `templatePathStaleness.test.js` stays green |

## §5 Verification

```bash
# TASK-001 (code)
yarn test tests/index/routeTaskLimits.test.js
yarn test tests/consistency/executionContractSync.test.js
yarn test tests/index/routeTaskRiskEscalation.test.js tests/index/v3RouteCorpus.test.js tests/benchmarks/v3Ceremony.test.js
node scripts/install/sync-installed-mirror.mjs --check
yarn test:release-core   # mandatory non-empty floor (tests-map.json has no src coverage)

# TASK-002 (docs + verdict)
node scripts/bench/v3-ceremony.mjs
yarn test tests/benchmarks/v3Ceremony.test.js tests/consistency/templatePathStaleness.test.js
yarn test:release-core   # mandatory non-empty floor

# Wave/cycle boundary (executor/orchestrator)
yarn test
```


## §6 Acceptance

- [ ] `limits=` segment emits under `rigor.stage != off`, absent under `off`;
      stage-off route byte-identical (TASK-001).
- [ ] Source↔mirror parity for both new exports; dev mirror re-synced,
      `--check` clean (TASK-001).
- [ ] Fresh ceremony-delta numbers recorded in STATUS.md with keep-deferred
      verdict; Program Board + Next Action corrected (TASK-002).
- [ ] Banners on V3_RESHAPE §4, ROADMAP, TASK_BREAKDOWN, IMPLEMENTATION_MAP,
      DEPENDENCY_GRAPH; staleness guard green (TASK-002).
- [ ] All §5 commands pass fresh in-turn; wave-boundary `yarn test` green.

## §7 Global Constraints

- Node ESM (`import`), no new dependencies, no new I/O on hook hot paths.
- Mirror rule: `route-task.mjs` cannot import `src/` — literal copies only,
  parity-locked by `executionContractSync.test.js`.
- Stage keys: absence/malformed → `off`; `off` = byte-identical legacy route.
- Telemetry: route-line segments carry enum names + integers only — never
  prompt text, paths, or secrets.
- Live docs must spell `template_project/` (never `templates/`) —
  `templatePathStaleness.test.js` enforces.
- No mode-selection changes; advisory text must not alter `deriveExecutionMode`.

## Planner Report
PLANNER_MODEL: devin/swe-2
PLAN_REVIEW: Approved by devin/swe-2

## Model-Tier Guard Override
OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: scope re-based after source audit showed C47/C48 already
shipped the four milestones — plan narrowed to the three real leftovers
(limits→route-text fragment, unrecorded program-gate verdict, stale tracking
docs) instead of re-planning shipped work; TASK-002→TASK-001 dependency added
because the verdict records the fragment's landing.
Known gaps: (1) "limits as route text" is an interpretation of V3_RESHAPE §4 —
chosen reading recorded in SPEC §14; the alternative (ceremonyBudget.limits
satisfies it) would make TASK-001 unnecessary, but routeSchema ships `off` so
the structured field is invisible. (2) The ceremony harness measures *planned*
ceremony (suppression counts), not live tool-call telemetry — per C47 spec
FR-008 scope; richer measurement needs engine instrumentation that does not
exist. (3) Stage promotion decision deferred to a future evidence-backed cycle
by design.

## Plan Review Log

### Round 1 — 2026-09-23 · devin/swe-2
Status: Approved
REVIEWER_MODEL: devin/swe-2

COMPLETENESS:
  - none — SPEC carries problem/goals/non-goals/journeys/FR-001..006/fullstack layers (N/A'd with reasons)/edge cases/test matrix/acceptance; PLAN carries intent/scope/approach/test plan/verification/acceptance/constraints. No TODO/TBD/placeholders.
CONSISTENCY:
  - none blocking — rigor-stage gating, `limits=` format (fixed key order, zeros print), stage-off byte-identity, and the TASK-002→TASK-001 output-dependency read identically in SPEC §5/§10/§14 and PLAN §3/§4.
CLARITY:
  - none — FR signatures, insertion point (after `riskSegment` in `buildRouteSummary`), verbatim banner text, and verbatim verdict wording are directly actionable; every edge case has an expected output.
SCOPE:
  - none — two file-disjoint tasks; out-of-scope items (stage promotion, routeSchema rollout, cut/deferred milestones) recorded with reasons, not silently dropped.
YAGNI:
  - none — the two pure exports exist to satisfy the established source↔mirror parity-test pattern; banners are one line each; no speculative abstraction or unrequested feature.

NOTES: PLAN §5 gives TASK-001 a `yarn test:release-core` floor with comment "tests-map.json has no src coverage", whereas SPEC §14 justifies that floor only for the docs task (no docs coverage) — harmless superset either way, rationale wording could be aligned. Model-Tier Guard Override acknowledged per C46 precedent: planner and reviewer both bind to devin/swe-2 on this gateway; not failed on tier grounds.
