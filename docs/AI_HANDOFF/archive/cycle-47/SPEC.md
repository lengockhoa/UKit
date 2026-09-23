# SPEC — v3 Reshape Core (C47): riskFloor, Fast Path, escalation lite, fixture corpus

> Cycle C47. Authoritative scope: `docs/pstack/V3_RESHAPE.md` §4 (six-milestone core).
> Stage keys: `docs/pstack/MIGRATION_ROLLBACK.md` named-keys table — all ship `off`-default
> under `.ukit/storage/config.json` → `routing.*`, deep-merged over `runtimeConfig.js` defaults.
> Already implemented and OUT of this spec's build scope (verify-only): M01.1 route schema,
> M02' playbook policies (SPEC-playbook-todo), M03.1' typed verdicts (SPEC-typed-verdicts),
> principle index (SPEC-principle-index), modelRoles (SPEC-model-roles), decision log
> (SPEC-decision-log).

## 1. Problem and context

V3_RESHAPE cut the 20-milestone pstack program to a 6-milestone core. C46 landed the
advisory/route-side pieces (M01.1 additive route schema, workflow policies, principle index,
model roles, decision log, typed verdicts). What remains unimplemented:

- **M01.2'** — `riskFloor: none | high-risk` + reason codes on the route, driven by hard
  signals; `ceremonyBudget.limits` compiled from the contract (advisory). The R0–R4 ladder,
  C02 `consumed` counters, and `maxDecisionBatches`/`maxDecisionQuestions` are CUT — they
  must not be built.
- **M01.3'** — Fast Path enforcement: eligibility predicate over `tiny-fix`/`local-fix` and
  a `suppress:` route-line segment.
- **M01.4'** — Monotonic escalation lite: a second escalation source (risk evidence) merged
  with the existing repeat-count tier escalation; monotonic within a run, idempotent,
  per-source flags; re-check at the Stop gate.
- **M05.1'** — Fixture corpus (EN+VI) + ceremony-delta measurement harness. This is the
  evidence gate for everything deferred.

Current state: `src/index/taskRouting.js` is the canonical router; the shipped standalone
CLI `templates/.claude/ukit/index/route-task.mjs` carries a literal mirror of its routing
logic plus mirror-only runtime pieces (escalation, hot cache, route-state persistence).
`templates/.claude/ukit/runtime/execution-ledger.mjs` owns the fail-closed Stop gate and
reads persisted route state from `.claude/ukit/skill-router-state.json`.

## 2. Goals

- `routing.rigor.stage`, `routing.fastPath.stage`, `routing.escalation.stage` exist as
  config keys (default `off`), validate cleanly, and resolve absent/malformed → `off`.
- With `rigor.stage != off`, every route carries `routeSummary.riskFloor` and a `risk=`
  line segment with reason codes; C01 `evidence.riskSignals` is populated when the route
  schema stage is also on.
- With `fastPath.stage != off`, eligible `tiny-fix`/`local-fix` routes carry
  `routeSummary.fastPath` and a `suppress:` line segment; ineligible routes stay silent.
- With `escalation.stage != off`, risk evidence escalates monotonically within a run
  (never de-escalates, replay is a no-op), raises the effective tier cap to `smart`, and
  the Stop gate requires `verification-evidence` on `level: 'high'` routes.
- A fixture corpus covers all lanes + risk-floor + escalation + EN/VI cases, and a harness
  measures the planned-ceremony delta of Fast Path on vs off.
- Stage `off` keeps every emitted byte identical to today (additive-only contract).

## 3. Non-goals

- R0–R4 rigor ladder, C02 `consumed` counters, C03 capability object graph, C05 plan
  invalidation / persisted escalation history, C13–C17 / M07 Decision Agent — all CUT.
- M02' / M03.1' / principle-index / modelRoles / decision-log — already implemented;
  verify-only this cycle (PLAN §6 criterion, no task).
- Decision table v2 (`MODEL_TIER_BY_CONTRACT` + riskFloor columns) — deferred; not in the
  enumerated C47 scope.
- Cross-cutting mechanics #6 (diversity review), #7 (exit-predicate loop), #9 (arena),
  #10 (mechanical validators) — not in the enumerated C47 scope.
- No new hooks, no new stores, no engine-specific code paths, no network calls.
- No changes to mode selection: riskFloor/fastPath/escalation are additive fields and
  advisory text; `deriveExecutionMode` output is unchanged.

## 4. User journeys

- **User runs a risky task** (e.g. "drop the sessions table", target `src/api/auth/login.js`):
  with `rigor.stage: shadow` the route line shows `risk=high-risk(destructive-action)`;
  with `escalation.stage` on, the route escalates one tier rung immediately and the Stop
  gate demands verification evidence before release.
- **User runs a tiny local edit** ("Change 0 to - in this helper", target `src/x.js`):
  with `fastPath.stage` on, the route line shows
  `fastPath=on | suppress: design,smart,subagents,broad-verify (established-precedent)`;
  the model is told to skip ceremony. With all stages `off` the output is byte-identical
  to today.
- **Unhappy path — malformed config**: `routing.rigor.stage: "loud"` resolves to `off`
  (never throws, never blocks the route); `validateRuntimeConfig` reports the invalid
  value as a config error but routing still works.
- **Unhappy path — mid-run risk discovery**: a `local-fix` route that later re-routes onto
  a shared-impact file escalates `riskEscalation.level` to `high`; a subsequent route back
  to a local file does NOT de-escalate (monotonic).
- **Measurement**: maintainer runs `node scripts/bench/v3-ceremony.mjs` → TSV/JSON report
  of planned-ceremony metrics per corpus case, fastPath off vs on.

## 5. Functional requirements

### FR-001 — Stage keys (config)

- `buildDefaultRuntimeConfig()` gains `routing.rigor: { stage: 'off' }`,
  `routing.fastPath: { stage: 'off' }`, `routing.escalation: { stage: 'off' }`.
- `templates/ukit/storage/config.json` `routing` block gains the same three keys.
- `validateRuntimeConfig` validates each new `routing.<key>.stage` against
  `VALID_ROUTE_STAGES` (`off|shadow|canary|default`) using the existing
  `routeSchema` pattern (object check + stage check); unknown siblings under `routing.*`
  remain valid.
- Given: config absent / key absent / stage malformed → resolves `off` (no throw).

### FR-002 — `resolveRouteStage(config, key)` (router helper)

- New export in `src/index/taskRouting.js`, mirrored in `route-task.mjs`:
  `resolveRouteStage(config = null, key)` → `config?.routing?.[key]?.stage` if it is in
  `ROUTE_SCHEMA_STAGES`, else `'off'`. Absent/malformed → `'off'`. `resolveRouteSchemaStage`
  stays as-is (equivalent to `resolveRouteStage(config, 'routeSchema')`).

### FR-003 — `deriveRiskFloor` (M01.2')

New export in `src/index/taskRouting.js`, mirrored in `route-task.mjs`:

```js
deriveRiskFloor({
  promptText = '', commandText = '', targetFile = null,
  executionMode = null, activeSkillIds = [], contextPreview = null,
} = {}) → { floor: 'none' | 'high-risk', codes: string[] }
```

Reason codes (frozen export `ROUTE_RISK_REASON_CODES`):

| Code | Detector (first match wins per code; codes sorted in fixed table order) |
|---|---|
| `security-sensitive` | prompt/command matches `/\b(auth|security|token|permission|secret|credential|password|vulnerab|exploit|xss|injection)\b/i`, OR `activeSkillIds` includes `discover-security` |
| `shared-impact` | `isSharedImpactFile(targetFile)` OR `executionMode` ∈ {`shared-edit`,`map-impact`} |
| `public-contract` | `targetFile` matches `/(^|\/)(package\.json|manifests\/|.*\.d\.ts$|(^|\/)api\/|openapi|swagger)/i` OR prompt matches `/\b(public api|breaking change|api contract|semver)\b/i` |
| `schema-change` | `targetFile` matches `/(^|\/)(migrations?|db|database|prisma|schema)/i` OR prompt matches `/\b(migration|migrate|schema|alter table|add column|drop column)\b/i` |
| `destructive-action` | prompt/command matches `/\b(delete|drop|truncate|destroy|wipe|uninstall|rm -rf|purge)\b/i` |
| `cross-engine` | prompt matches `/\b(cross[- ]engine|all engines|claude code|codex|omp)\b/i` with ≥2 distinct engine names OR `cross-engine`/`all engines`, OR `targetFile` under `templates/.claude/`, `templates/.codex/`, `templates/.omp/` |
| `established-precedent` | `contextPreview?.analogFiles?.length > 0` OR `contextPreview?.styleFiles?.length > 0` (informational only) |
| `explicit-local-target` | `targetFile` present AND NOT `isSharedImpactFile(targetFile)` (informational only) |

`contextPreview` is the `contextRecommendation.preview` shape —
`{ primaryTargets, analogFiles, sharedAbstractions, relatedTests, styleFiles }`
(`buildContextRecommendation` in `taskRouting.js`; `summarizeContext` in the mirror).
There is no `relatedFiles` field — detectors must name the real fields above.

- `floor = 'high-risk'` iff any of the first six codes present; informational codes never
  raise the floor.
- Emission: `routeSummary.riskFloor = { floor, codes }` (top-level additive field) whenever
  ANY of `rigor`/`fastPath`/`escalation` stages ≠ `off` (it feeds all three consumers);
  absent entirely when all three are `off`.
- When `routeSchema.stage ≠ off` too: `evidence.riskSignals = codes`,
  `execution.riskFloor = floor`, `ceremonyBudget.limits` = numeric contract fields
  (`maxReadPasses`, `maxContextPulls`, `maxReadPassesBeforeReassess` — only keys present
  on the contract). `ceremonyBudget.rigor` stays `null` (riskFloor replaces rigor).
- Route line gains `risk=<floor>(<codes>)` — codes comma-joined in fixed table order —
  whenever the parens list is non-empty; no segment otherwise. Floor-raising codes only
  on `high-risk` (informational codes stay in `routeSummary.riskFloor.codes` for
  telemetry but are not printed); on `none` the list is the informational codes.
  Examples: `risk=high-risk(destructive-action)`, `risk=none(explicit-local-target)`.
- `validateResolvedRoute`: `execution.riskFloor` ∈ {`none`,`high-risk`,null};
  `evidence.riskSignals` entries must be strings in `ROUTE_RISK_REASON_CODES`.
- `compactResolvedRoute` passes `execution` through unchanged (already does) — no change
  needed beyond the field existing.

### FR-004 — Fast Path (M01.3')

New export `deriveFastPath` in `src/index/taskRouting.js`, mirrored in `route-task.mjs`:

```js
deriveFastPath({
  executionMode, targetFile, riskFloor, verificationRecommendation, contextPreview,
} = {}) → { eligible: bool, suppressed: string[], reasons: string[] } | null
```

- Eligible iff ALL of: `executionMode` ∈ {`tiny-fix`,`local-fix`};
  `targetFile` present OR `contextPreview?.primaryTargets?.length === 1`;
  `riskFloor.floor === 'none'`; `verificationRecommendation?.commands?.length > 0` OR
  contract `verificationPolicy === 'minimal-or-targeted'`; NOT `isSharedImpactFile(targetFile)`.
- `suppressed` = `['design','smart','subagents','broad-verify']`; `reasons` = the
  informational codes present (`established-precedent`, `explicit-local-target`).
- Emission when `fastPath.stage ≠ off`: `routeSummary.fastPath = { eligible, suppressed,
  reasons, stage }`. Route line gains `fastPath=on | suppress: design,smart,subagents,
  broad-verify (<reasons>)` ONLY when eligible; ineligible emits no segment (field still set).
- Stage `off` → no `fastPath` field, no segment, byte-identical route.

### FR-005 — Monotonic escalation lite (M01.4', mirror-owned)

In `templates/.claude/ukit/index/route-task.mjs` only (escalation is already mirror-only):

- `computeRiskEscalation({ routeSummary, previousRouteSummary, config })`:
  - stage = `resolveRouteStage(config, 'escalation')`; `off` → return `null`
    unconditionally — including when `previousRouteSummary.riskEscalation` exists.
    A stage flipped off mid-run drops the field from the new routeSummary, so the
    Stop gate (FR-006) sees nothing and the stage-off byte-identity contract holds.
  - Sources: `risk-floor` when `routeSummary.riskFloor?.floor === 'high-risk'`;
    `stuck-risk` when `routeSummary.continuationState?.stuckRisk === 'high'`
    (read off the current routeSummary — `finalizeTaskRoute` runs this AFTER
    `advanceContinuationState`, so `continuationState` is already advanced; no
    separate `continuationState` param).
  - `sources` = sorted union of current + `previousRouteSummary.riskEscalation.sources`
    (idempotent — same evidence twice yields the same set).
  - `level`: `high` if `risk-floor` or `stuck-risk` in sources; `elevated` if sources
    non-empty otherwise; `none` if empty. Level never decreases vs previous
    (`none < elevated < high`) — monotonic within the run.
  - Returns `{ level, sources }` whenever stage ≠ `off` (level `none` + empty sources
    when nothing fires — the field is always set when the stage is on, like
    `fastPath`); `null` only when stage resolves `off`.
- `applyEscalationToRouteSummary` extended: when `riskEscalation.level === 'high'`,
  effective cap = `smart` (overrides configured cap) AND the repeat-count threshold is
  treated as satisfied → immediate one-rung escalation with
  `escalationReason` prefixed `risk-floor:`.
- `routeSummary.riskEscalation` persisted: add to `compactRouteSummary` whitelist so it
  survives `skill-router-state.json` compaction; `finalizeTaskRoute` merges
  `previousRouteSummary.riskEscalation` through `computeRiskEscalation`.
- Route line gains `escalate=<level>(<sources comma-joined>)` when level ≠ `none`.
  `buildRouteSummary` runs before `riskEscalation` exists, so the segment is appended
  to `routeSummary.line` where the merge happens — in `finalizeTaskRoute` and in the
  cached-route rescue path (`rescuedRouteSummary`, previous = `cachedRouteState.routeSummary`).
- Per-source flags: `routing.escalation.sources.<source>: false` disables that source
  (config, optional; absent = all sources on).

### FR-006 — Stop re-check (ledger)

In `templates/.claude/ukit/runtime/execution-ledger.mjs` `requiredEvidence(state)`:
when `state.routeSummary.riskEscalation?.level === 'high'`, the returned evidence set
additionally includes `'verification-evidence'` (deduped). No config read — the persisted
route state is the carrier (stage was resolved by the router). Recovery instruction for
the added requirement reuses the existing `verification-evidence` wording.

### FR-007 — Fixture corpus (M05.1')

New `tests/fixtures/v3RouteCorpus.js` exporting `V3_ROUTE_CORPUS`: array of
`{ name, lang: 'en'|'vi', prompt, targetFile, commandText?, expectedMode,
expectedRiskFloor, expectedFastPathEligible, notes? }`.

Coverage minimums: ≥2 cases per execution mode (7 lanes) + ≥2 informational; ≥1 case per
floor-raising reason code (6); ≥2 hidden-impact escalation cases (local-looking prompt,
shared target); ≥4 Vietnamese prompts (≥1 per floor band); ≥3 Fast-Path-eligible cases.
~28 cases total.

### FR-008 — Ceremony harness (M05.1')

New `scripts/bench/v3-ceremony.mjs`: seeds a fixture project (same shape as
`seedOrchestrationLadderFixtureProject`), runs `deriveTaskRoute` per corpus case twice —
`runtimeConfig` with `routing.fastPath.stage: 'off'` vs `'shadow'` — and emits a report
(JSON to stdout, `--tsv` flag for TSV) with per-case planned-ceremony metrics:
`{ skills, helperCommands, advisoryBlocks, suppressed, elapsedMs }` and a summary delta
(`fastPathOn` vs `fastPathOff` totals). Exit 0 always (measurement tool, not a gate).

## 6. Fullstack scope

### Backend
- `src/index/taskRouting.js` — `resolveRouteStage`, `ROUTE_RISK_REASON_CODES`,
  `deriveRiskFloor`, `deriveFastPath`, `buildResolvedRouteFields`/`buildRouteSummary`/
  `validateResolvedRoute` updates.
- `templates/.claude/ukit/index/route-task.mjs` — literal mirror of the above +
  `computeRiskEscalation`, `applyEscalationToRouteSummary` extension,
  `compactRouteSummary` whitelist, `finalizeTaskRoute` merge, `escalate=` segment.
- `src/core/runtimeConfig.js` — defaults + validation for 3 stage keys.
- `templates/ukit/storage/config.json` — mirror of defaults.
- `templates/.claude/ukit/runtime/execution-ledger.mjs` — `requiredEvidence` extension.

### Database / schema / migrations
N/A — no DB. Persisted state: `skill-router-state.json` gains additive `riskEscalation`
field; old readers ignore unknown fields (contract convention).

### API contract
N/A — internal modules. New exports listed in §5 are the contract.

### Frontend UI and state
N/A — CLI/stdout text only.

### Integration
- Router → route state → ledger: `riskEscalation` must survive `compactRouteSummary`
  (the whitelist is the integration point — missing it silently disables FR-006).
- `route-task.mjs` cannot import `src/` — every new helper is a literal mirror, locked by
  `tests/consistency/executionContractSync.test.js` conventions.

### Security and permissions
- Reason codes are fixed enum strings — no prompt text, paths, or secrets in emitted
  codes (MIGRATION_ROLLBACK telemetry rule). `risk=`/`suppress:`/`escalate=` segments
  contain only enum values.
- No new permissions; hooks unchanged.

### Performance
- All detectors are regex/substring checks on already-computed strings — O(1) per route,
  no new I/O on the hook hot path. `computeRiskEscalation` is pure.

### Observability / logging
- Route line segments are the telemetry surface (`risk=`, `fastPath=`, `suppress:`,
  `escalate=`). Route audit entries pick them up via existing `buildRouteAuditEntry`.

### Deployment and rollback
- All behavior behind stage keys defaulting `off`; rollback = set stage `off` or remove
  the key. No destructive migration. `off` = byte-identical legacy route.

## 7. Data model

```js
routeSummary.riskFloor = { floor: 'none'|'high-risk', codes: string[] }   // additive, stage-gated
routeSummary.fastPath  = { eligible: bool, suppressed: string[], reasons: string[], stage: string }
routeSummary.riskEscalation = { level: 'none'|'elevated'|'high', sources: string[] } // persisted via compactRouteSummary
// C01 groups (routeSchema.stage != off):
execution.riskFloor: 'none'|'high-risk'|null
evidence.riskSignals: string[]  // subset of ROUTE_RISK_REASON_CODES
ceremonyBudget.limits: { maxReadPasses?, maxContextPulls?, maxReadPassesBeforeReassess? }
```

## 8. API contract

N/A — no HTTP/RPC surface. Module exports are the contract (§5 signatures).

## 9. UI behavior

N/A — stdout advisory text only; exact segment formats in §5.

## 10. Edge cases

- All stages `off` → byte-identical route (regression-critical; locked by tests).
- Malformed stage value (`"loud"`, `42`, `{}`) → resolves `off`, no throw.
- `riskFloor` computed but `routeSchema` off → top-level field present (feeds
  fastPath/escalation), C01 groups absent.
- Escalation replay: same `riskEscalation` input twice → identical output (idempotent).
- De-escalation attempt: previous `high`, current signals empty → stays `high`.
- `riskEscalation` absent from persisted state (pre-C47 route) → treated as `none`,
  no crash.
- Stage flipped `off` mid-run with a persisted `riskEscalation` → field dropped from
  the new routeSummary (stage-off byte-identity); Stop gate re-check goes silent.
- `targetFile` null + no context targets → `explicit-local-target` absent; Fast Path
  ineligible.
- Vietnamese prompts must trigger the same detectors — detector regexes are
  English-keyword-based, so VI cases carry English technical terms (matches real usage:
  "xóa bảng sessions" still has `drop table`/`migration` in corpus via mixed phrasing;
  corpus includes VI prompts whose signal comes from targetFile, not prompt).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| Stage keys | defaults off; valid stages accepted; invalid rejected; absent valid | `tests/core/runtimeConfig.test.js` |
| riskFloor | each reason code fires; floor none vs high-risk; stage-off byte-identical; validator accepts/rejects | `tests/index/taskRouting.test.js` |
| Fast Path | eligible emits suppress segment; risk-floor blocks; no-target blocks; stage-off silent | `tests/index/taskRouting.test.js` |
| Escalation lite | risk-floor → immediate rung + cap smart; monotonic no-de-escalate; replay idempotent; stage-off null | `tests/index/routeTaskRiskEscalation.test.js` (new) |
| Stop re-check | high level adds verification-evidence; absent field unchanged | `tests/hooks/executionLedgerRiskGate.test.js` (new) |
| Corpus | shape/coverage invariants; expectedMode classification green | `tests/index/v3RouteCorpus.test.js` (new) |
| Harness | runs, emits report, delta computed, exit 0 | `tests/benchmarks/v3Ceremony.test.js` (new) |
| Parity | mirror literals stay locked | `tests/consistency/executionContractSync.test.js` (existing, may extend) |

## 12. Acceptance criteria

- [ ] `yarn vitest run tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js` green.
- [ ] `yarn vitest run tests/index/taskRouting.test.js tests/index/resolvedRouteContract.test.js tests/consistency/executionContractSync.test.js` green.
- [ ] `yarn vitest run tests/index/routeTaskRiskEscalation.test.js tests/hooks/executionLedgerRiskGate.test.js` green.
- [ ] `yarn vitest run tests/index/v3RouteCorpus.test.js tests/benchmarks/v3Ceremony.test.js` green.
- [ ] `node scripts/bench/v3-ceremony.mjs` exits 0 and prints a delta report.
- [ ] With all stages `off`, route output is byte-identical to pre-change (test-locked).
- [ ] M02'/M03.1' verify-only: `yarn vitest run tests/hooks/executionLedgerCli.test.js tests/index/verificationPlan.test.js` stays green (no code change).

## 13. Migration / upgrade steps

None required — all keys default `off`; existing installs see zero behavior change.
Rollback per key: set `routing.<key>.stage = "off"` or delete the key.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Where does `riskFloor` live in the route? | Top-level `routeSummary.riskFloor` + mirrored into C01 `evidence.riskSignals`/`execution.riskFloor` | fastPath/escalation stages must read it when `routeSchema` is off |
| Does `execution.rigor` get repurposed? | No — stays `null`; new `execution.riskFloor` field | R0–R4 is cut; additive field keeps validator backward-compatible |
| Escalation reads ledger for verification-failure source? | No — sources are `risk-floor` + `stuck-risk` only | Ledger read on route hot path adds I/O under a deadline; verification-failure already escalates via repeat-count |
| Stop gate reads config for escalation stage? | No — trusts persisted `routeSummary.riskEscalation` | Ledger has no config layer today; route state is the carrier |
| Ineligible Fast Path emits a line segment? | No — field set, line silent | Keeps route line clean; telemetry still available in state |
| `risk=none` emitted with empty codes? | No segment | Empty `risk=none()` is noise |
| Harness measures real model ceremony? | No — planned-ceremony proxy (emitted directives/skills/helpers) | Hooks cannot count model tool calls; proxy is the measurable surface |
| VI detector keywords | English technical terms + targetFile signals | Real VI prompts mix English terms; corpus encodes this |
| Stage `off` + persisted `riskEscalation` | Field dropped, not carried forward | Stage-off = byte-identical legacy route; a lingering `high` would keep the Stop gate demanding evidence after the operator disabled the stage |

## 15. Review checklist

- [x] Every FR testable (Given/When/Then or command).
- [x] Every layer covered or N/A with reason.
- [x] No vague instruction — detectors, fields, segments specified literally.
- [x] Dependencies explicit (§5 + task files).
- [x] Phase 0 sweep: INDEX empty (C46 archived), no stale tasks, no `docs/TASKS.md`,
  git status clean except RUN.md cursor — nothing to fold in.
