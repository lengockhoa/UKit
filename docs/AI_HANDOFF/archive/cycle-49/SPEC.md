# SPEC — C49: v3 reshape close-out — limits advisory fragment, program-gate verdict, tracking-doc sync

<!--
Cycle C49 spec. Executor implements against this file + the task file, not the raw prompt.
Basis: docs/pstack/V3_RESHAPE.md §4 (M01.2'/M01.3'/M01.4'/M05.1') + §8 (program gate),
C47 archive (docs/AI_HANDOFF/archive/cycle-47/SPEC.md — FR-001..FR-008, all shipped),
C48 archive (docs/AI_HANDOFF/archive/cycle-48/SPEC.md — shadow rollout + conformance).
-->

## 1. Problem and context

The C49 goal restates the v3 core milestones (M01.2' riskFloor + reason codes,
M01.3' Fast Path, M01.4' monotonic escalation lite, M05.1' fixture corpus +
ceremony delta). Audit against current source shows **C47 already shipped all
four** and C48 rolled the three stage keys to `shadow` in shipped config:

- M01.2': `deriveRiskFloor` + `ROUTE_RISK_REASON_CODES` + `risk=` segment in
  `src/index/taskRouting.js` (lines ~159-276), mirrored in
  `template_project/.claude/ukit/index/route-task.mjs`; `ceremonyBudget.limits`
  populated in the C01 group when `routeSchema.stage != off`.
- M01.3': `deriveFastPath` + `fastPath=on | suppress:` segment; eligibility
  excludes shared-impact targets (hidden-impact exit); completion receipt rides
  the existing fail-closed Stop gate.
- M01.4': `computeRiskEscalation` + `applyEscalationToRouteSummary` in
  `route-task.mjs` (lines ~3681-3768) — monotonic `none<elevated<high`,
  idempotent source union, per-source flags
  (`routing.escalation.sources.<source>: false`), merged with
  `debugLoopThreshold` tier escalation; `requiredEvidence` adds
  `verification-evidence` on persisted `riskEscalation.level === 'high'` with
  `stage !== 'shadow'` (C48 FR-004).
- M05.1': `tests/fixtures/v3RouteCorpus.js` (28 cases EN+VI),
  `tests/index/v3RouteCorpus.test.js`, `scripts/bench/v3-ceremony.mjs`,
  `tests/benchmarks/v3Ceremony.test.js`.

Three genuine leftovers remain:

1. **M01.2' fragment — limits as route text.** V3_RESHAPE §4: "Keep limits as
   config compiled into route text (advisory)." Today the contract budget
   fields (`maxReadPasses`, `maxContextPulls`, `maxReadPassesBeforeReassess`)
   are compiled into `ceremonyBudget.limits`, which is only emitted when
   `routeSchema.stage != off` — and `routeSchema` ships `off` and stays `off`.
   The model reading the route line therefore never sees its budget. The
   advisory text the reshape calls for does not exist.
2. **Program-gate verdict unrecorded.** V3_RESHAPE §8: "M05.1' measures the
   ceremony delta. Only if the delta is real do the deferred items (M04.1,
   M05.2 rescope, M06) get re-decided." C47 measured a modest delta
   (`suppressed=12` across the corpus, WORKLOG 2026-09-23) but no doc records
   the verdict, so the deferred items hang in limbo and stage promotion has no
   recorded basis.
3. **Stale tracking docs.** `docs/pstack/STATUS.md` still says "Next: implement
   the v3 specs in order" and its Program Board lists M01 "In progress" —
   directly causing this cycle's goal to re-list shipped work. `ROADMAP.md`,
   `TASK_BREAKDOWN.md`, `IMPLEMENTATION_MAP.md`, `DEPENDENCY_GRAPH.md` carry no
   superseded-by-V3_RESHAPE banner; `V3_RESHAPE.md` itself has no per-milestone
   status.

## 2. Goals

- With `routing.rigor.stage != off`, the route line carries a `limits=` segment
  compiled from the execution contract's numeric budget fields — the model sees
  its advisory budget without `routeSchema` being on. Stage `off` → byte-identical.
- `docs/pstack/STATUS.md` records the M05.1' program-gate verdict (fresh
  harness numbers + keep-deferred decision) and marks the v3 core complete.
- Every pstack planning doc that could re-generate this goal carries a
  status/superseded banner pointing at V3_RESHAPE + STATUS.md.

## 3. Non-goals

- Stage promotion `shadow → canary/default` — requires the measured-evidence
  gate; the recorded verdict is the input to that future decision, not a
  promotion itself.
- `routing.routeSchema.stage` rollout — stays `off` (unchanged C48 decision).
- Re-implementing or re-verifying shipped C47/C48 behavior beyond the targeted
  acceptance commands — no duplicate work.
- Cut items: R0–R4 ladder, C02 `consumed` counters, C03 capability graph, C05
  plan invalidation / persisted escalation history, M07 / C13–C17, decision
  table v2 (`MODEL_TIER_BY_CONTRACT` + riskFloor columns), cross-cutting
  mechanics #6/#7/#9/#10 — none are built this cycle.
- Deferred items: M04.1, M04.2, M06 — the verdict keeps them deferred.
- No new hooks, stores, network calls, dependencies, or mode-selection changes.

## 4. User journeys

- **Maintainer routes a tiny fix** (`rigor.stage: shadow`): route line shows
  `risk=none(explicit-local-target) | limits=reads:0,ctx:0` — the budget is
  visible advisory text. With all stages `off` the line is byte-identical to
  today.
- **Maintainer routes a review-release task**: contract has no numeric budget
  keys → no `limits=` segment (empty map emits nothing).
- **Maintainer checks program state**: `docs/pstack/STATUS.md` Program Board
  shows the v3 core milestones complete, cites the fresh ceremony-delta
  numbers, and states the keep-deferred verdict; `V3_RESHAPE.md` §4 shows
  per-milestone status so no future cycle re-plans shipped work.
- **Unhappy path — malformed stage**: `routing.rigor.stage: "loud"` resolves
  `off` → no `limits=` segment, no throw (existing `resolveRouteStage`
  contract).
- **Unhappy path — contract without budget keys**: `deriveCeremonyLimits`
  returns `{}` → `formatLimitsSegment` returns `null` → segment absent.

## 5. Functional requirements

### FR-001 — `deriveCeremonyLimits` (canonical, mirrored)

New export in `src/index/taskRouting.js`, literal mirror in
`template_project/.claude/ukit/index/route-task.mjs`:

```js
deriveCeremonyLimits(executionContract = null) → Object
```

Returns `{ maxReadPasses, maxContextPulls, maxReadPassesBeforeReassess }`
containing only keys whose contract value is a finite number — same key set and
filter as the existing `ceremonyBudget.limits` builder in
`buildResolvedRouteFields` (taskRouting.js ~line 422). Non-object/null input →
`{}`. Pure function, no I/O.

### FR-002 — `formatLimitsSegment` (canonical, mirrored)

New export in both files:

```js
formatLimitsSegment(limits = null) → string | null
```

- `null`/non-object/empty → `null`.
- Fixed key order `reads` ← `maxReadPasses`, `ctx` ← `maxContextPulls`,
  `reassess` ← `maxReadPassesBeforeReassess`; only present keys print.
- Output: `limits=reads:0,ctx:0` (comma-joined, no spaces). Zero values print —
  `reads:0` is meaningful advisory text ("no read passes budgeted").

### FR-003 — Route-line emission (canonical + mirror)

In `buildRouteSummary` (`src/index/taskRouting.js` ~line 851, next to
`riskSegment`): when `resolveRouteStage(runtimeConfig, 'rigor') !== 'off'`,
compute `limitsSegment = formatLimitsSegment(deriveCeremonyLimits(executionContract))`
and insert it into `summaryLine` immediately after `riskSegment`. Mirror the
same wiring in `route-task.mjs`'s summary-line assembly. Stage `off` → no
segment, byte-identical route. No new `routeSummary` field — the segment is
advisory text only; `ceremonyBudget.limits` remains the structured carrier.

### FR-004 — Mirror parity + dev-mirror sync

- `tests/consistency/executionContractSync.test.js`: extend the v3 parity
  describe — for a fixture list of contracts (null, `{}`, tiny-fix, local-fix,
  find-cause, review-release, a contract with all three keys), assert
  `mirror.deriveCeremonyLimits(c)` deep-equals `deriveCeremonyLimits(c)` and
  `mirror.formatLimitsSegment(l)` equals `formatLimitsSegment(l)` for
  `{ maxReadPasses: 0, maxContextPulls: 0 }`, `{}`, `null`, and a full map.
- After editing `template_project/.claude/ukit/index/route-task.mjs`, run
  `node scripts/install/sync-installed-mirror.mjs` to re-sync the dev mirror
  `.claude/ukit/index/route-task.mjs` (C47 precedent — the dev mirror drifts
  otherwise).

### FR-005 — Program-gate verdict record (M05.1' close-out)

- Re-run `node scripts/bench/v3-ceremony.mjs` fresh; capture the summary delta.
- `docs/pstack/STATUS.md`: update Program Board (v3 core milestones →
  `Implemented`/`Evaluated` per the board's own status vocabulary — M01 stream
  `Implemented`, M05.1' `Evaluated` with the measured delta cited), replace the
  stale "Next Action" with the verdict: **ceremony delta is real but modest;
  M04.1/M04.2/M05.2-rescope-remainder/M06 stay deferred; stage promotion to
  canary is not justified by this delta — re-decide only on new evidence.**
  Cite the fresh numbers, not the C47 WORKLOG line.
- `docs/pstack/V3_RESHAPE.md` §4: add per-milestone status (shipped C47,
  shadow-rolled C48, limits fragment + verdict C49) so the milestone list stops
  reading as a queue.

### FR-006 — Superseded banners on stale planning docs

One banner line at the top of each of `docs/pstack/ROADMAP.md`,
`docs/pstack/TASK_BREAKDOWN.md`, `docs/pstack/IMPLEMENTATION_MAP.md`,
`docs/pstack/DEPENDENCY_GRAPH.md`: "Superseded by V3_RESHAPE.md (2026-09-23);
kept as design reference — milestone status lives in STATUS.md." All path
spelling in edited docs must use `template_project/` (never `templates/`) —
`tests/consistency/templatePathStaleness.test.js` guards this.

## 6. Fullstack scope

### Backend
- `src/index/taskRouting.js` — `deriveCeremonyLimits`, `formatLimitsSegment`,
  `buildRouteSummary` wiring (FR-001..003).
- `template_project/.claude/ukit/index/route-task.mjs` — literal mirror of the
  same (FR-001..003); `.claude/ukit/index/route-task.mjs` re-synced via script
  (FR-004).

### Database / schema / migrations
N/A — no DB. Persisted route state unchanged (segment is line text, not a field).

### API contract
N/A — no endpoints. New module exports are the contract (FR-001/002 signatures).

### Frontend UI and state
N/A — CLI/stdout text only.

### Integration
- `buildRouteSummary` already receives `executionContract` and `runtimeConfig` —
  no signature changes, no new I/O on the hook path.
- Mirror parity locked by `tests/consistency/executionContractSync.test.js`.

### Security and permissions
- Segment contains only enum key names + integers — no prompt text, paths, or
  secrets (MIGRATION_ROLLBACK telemetry rule). No permission changes.

### Performance
- One object filter + one string join per route — O(1), no new I/O.

### Observability / logging
- The `limits=` segment is itself the advisory/telemetry surface; route audit
  entries pick it up via the existing line.

### Deployment and rollback
- Behind `routing.rigor.stage` (shipped `shadow`, code default `off`);
  rollback = stage `off` or key removal. No migration.

## 7. Data model

```js
// No new persisted fields. Route-line segment only:
line: "... | risk=none(explicit-local-target) | limits=reads:0,ctx:0 | ..."
// deriveCeremonyLimits output shape (subset of contract keys):
{ maxReadPasses?: number, maxContextPulls?: number, maxReadPassesBeforeReassess?: number }
```

## 8. API contract

N/A — no HTTP/RPC surface. Module exports per §5 FR-001/FR-002.

## 9. UI behavior

N/A — no UI. Route-line format pinned in FR-002/FR-003.

## 10. Edge cases

- `executionContract` null/non-object → `{}` → no segment.
- Contract with zero-valued limits (tiny-fix `maxReadPasses: 0`) → values print
  (`0` is a real budget, not absence).
- Contract with only `maxReadPassesBeforeReassess` (find-cause) →
  `limits=reassess:3`.
- `rigor.stage` malformed/absent → `off` → no segment (fail-quiet, unchanged).
- `rigor.stage` on but `fastPath`/`escalation` off → `limits=` still prints
  (it is the rigor advisory, independent of the other stages).
- Docs edits: banner insertion must not reintroduce `templates/` path tokens
  (staleness guard).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| limits derive/format unit | happy (tiny-fix zeros, local-fix), edge (null/empty contract, reassess-only, non-number values filtered) | `tests/index/routeTaskLimits.test.js` (new) |
| route-line emission | rigor shadow → segment present; rigor off → absent + byte-identical; review-release → absent | `tests/index/routeTaskLimits.test.js` (new) |
| mirror parity | derive/format identical across 6+ fixtures | `tests/consistency/executionContractSync.test.js` (extend) |
| docs guard | edited live docs contain no `templates/` token | `tests/consistency/templatePathStaleness.test.js` (existing) |
| measurement | harness exits 0, emits summary delta | `tests/benchmarks/v3Ceremony.test.js` (existing) + manual run |

## 12. Acceptance criteria

- [ ] `yarn test tests/index/routeTaskLimits.test.js` green (new file).
- [ ] `yarn test tests/consistency/executionContractSync.test.js` green with new parity rows.
- [ ] `node scripts/install/sync-installed-mirror.mjs --check` reports no drift after sync.
- [ ] `node scripts/bench/v3-ceremony.mjs` exits 0; summary delta captured into STATUS.md.
- [ ] `docs/pstack/STATUS.md` Program Board + Next Action reflect v3-core-complete verdict.
- [ ] Banners present in ROADMAP/TASK_BREAKDOWN/IMPLEMENTATION_MAP/DEPENDENCY_GRAPH + V3_RESHAPE §4 status.
- [ ] `yarn test tests/consistency/templatePathStaleness.test.js` green.
- [ ] Stage-off route byte-identical (asserted by new test).

## 13. Migration / upgrade steps

N/A — additive advisory segment behind an existing stage key; no persisted
schema change, no install-step change.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Is the missing `limits=` segment a real gap or satisfied by `ceremonyBudget.limits`? | Real gap — implement FR-001..003 | V3_RESHAPE says "compiled into route text"; `routeSchema` ships `off`, so the structured field is invisible to the model. The segment is the only surface the model reads. |
| Which stage gates the segment? | `routing.rigor.stage` | Limits are the M01.2' rigor/budget advisory; `risk=` already keys off the any-risk-stage union, but limits belong to rigor specifically. |
| Does the modest delta justify canary promotion? | No — record keep-deferred verdict | `suppressed=12` across 28 cases is real but small; V3_RESHAPE §8 requires the delta to justify re-deciding deferred items, and it does not reach that bar. |
| Docs task test selection | `yarn test:release-core` floor | tests-map.json has no coverage of docs targets; RULES.md mandates the non-empty floor. |
| Banner on DEPENDENCY_GRAPH.md too? | Yes | Same staleness class as the other three planning docs; one line, zero risk. |

## 15. Review checklist

- [x] Mọi FR testable (có Given/When/Then hoặc command).
- [x] Mọi layer fullstack được cover hoặc ghi N/A có lý do.
- [x] Không còn instruction mơ hồ.
- [x] Dependencies giữa các phần đã ghi rõ (TASK-002 records TASK-001's outcome → depends on it).
- [x] Legacy/unfinished work từ Phase 0 sweep đã được tính vào (INDEX empty, C48 archived, git clean except RUN.md, no docs/TASKS.md — nothing else to fold in).
