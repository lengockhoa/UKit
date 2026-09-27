# SPEC — C85: playbook backlog phase 3 (BL-013..BL-018)

Cycle: C85 · Base: `main` · Date: 2026-09-27 · Written by handoff-planner (devin/swe-2).
Backlog source: `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` rows BL-013..BL-018 (full row text is
normative). Architecture contract: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md`
("ARCH" below). Predecessor shipped product: cycle-84 (BL-001..BL-012) — shared route resolver,
playbook registry + `playbookId`, outcome emitters, verification-guard/stop-coordinator playbook
wiring. C85 spec refs in the backlog (`SPEC FR-004c/d/j`) resolve to C83 SPEC sub-letters,
realized as ARCH sections `## Review Decision Policy`, `## Adaptive Cross-Check`,
`## Verification Map`.

## 1. Problem and context

C84 gave every route a `playbookId`, a `workGroup`, rigor/fastPath/riskFloor on both router
surfaces, and terminal `outcome.observed` records. What is still missing — and what BL-013..018
build — is the *policy layer above routing*: the router cannot see that "fix the button" is a
fourth re-ask of a failed fix (GAP note 6, owner directive #4); verification effort is uniform
per artifact type because no per-playbook recipe table exists (GAP M04); "is another
verification round needed" is fixed ceremony, not a signal decision (GAP M12, ARCH §Review
Decision Policy); cross-check depth does not scale with risk×reliability×evidence (GAP M13);
the decision plane only sees helper-path routes, not the automatic hook path (GAP M10); and
two failed fixes on the same fingerprint retry the same shallow lane instead of escalating
(owner directive #3, ARCH Scenario 5).

## 2. Goals

- Session-history-aware routing: bounded counters/enums (never raw transcript) on every route.
- Per-playbook verification recipes consulted by the guard + stop gate; docs-only changes are
  not blocked for missing tests, unverified UI changes are.
- Deterministic review-policy evaluator emitting exactly five actions; review rounds fire only
  on suspicion signals.
- Cross-check depth matrix consumed by the evaluator + maintainer-level `crossCheck` overrides.
- Hook-path decision-shadow coverage ≥90% of routes at <100ms median added latency; new
  question families registered with deterministic candidate sets.
- Fix-loop escalation: same-`routeFingerprint` repeat failures → `escalate` → `unic-decision`
  lane-deepening question → deeper debug/verify lane, with deterministic tier-bump fallback.
- All of it on Claude Code, Codex, and omp, mirrors in sync.

## 3. Non-goals

- BL-019..BL-033 (measured tier selection, remaining playbooks, VM promotion, release cluster)
  — queued for later cycles.
- `runtime-forensics.md` playbook file (BL-023): C85 wires the escalation *destination row*
  only; the file itself stays absent and degrades via the existing `playbookLoad: missing`
  path.
- Decision-plane promotion (shadow stays advisory; deterministic policy authoritative).
- New user-facing settings; `/playbook` UI; npm release chain; second Stop authority.
- Rewriting `review-verdict.mjs`/`review-panel-aggregate.mjs` — the review lane is reused, not
  rebuilt (GAP M05 `reuse`).

## 4. User journeys

1. A user re-asks "fix the Save button" after two failed fix rounds → route carries
   `historySignals.fixLoopCount ≥ 2` on the same `routeFingerprint` → review policy emits
   `escalate` → `unic-decision` `laneDeepening` question picks a deeper lane → the answer
   differs from the third shallow retry; endpoint down → deterministic tier-bump.
2. A docs-only edit hits the stop gate → verification-map recipe for `docs` class does not
   demand a test run → not blocked; an unverified UI component edit → `ui` recipe demands a
   render/IO receipt → blocked with named check.
3. A clean small-feature lands → evaluator sees wired component + surface receipts →
   `finish`, zero review rounds; a seeded unwired component → `run-targeted-check` naming the
   reachability check.
4. 100 prompts arrive via the hook path → ≥90 produce `decisions.tsv` shadow receipts; median
   added latency <100ms; no route field is rewritten.
5. Endpoint unavailable on every call → typed failure → deterministic fallback everywhere;
   nothing fabricates a pass.

## 5. Functional requirements

- **FR-001 (BL-013): bounded session-history extractor.** New parity-locked pair
  `src/index/sessionHistoryExtractor.js` + `template_project/.claude/ukit/index/session-history-extractor.mjs`.
  Input: the `transcriptPath` carried on hook/bridge payloads (`ukit-bridge.js:217,228`) plus
  `routeFingerprint`/`requestKey`. Output: `historySignals =
  {priorAttemptCount:int≥0, sameSymptomReask:bool, correctionEvents:int≥0, fixLoopCount:int≥0}`
  merged into the route record on both surfaces and emitted as bounded fields on the
  `decisions.tsv` feature packet. Bounded tail read (≤16KiB, tail-only); **no raw transcript
  text** may reach route state, `decisions.tsv`, or any receipt. Missing/unreadable transcript
  → zeroed struct, never a throw; extractor wall budget ≤50ms inside `HOOK_DEADLINE_MS`,
  failure → zeroed struct + logged reason.
- **FR-002 (BL-014): verification-map table + consumers.** New map data
  `template_user/playbooks/verification-map.json` (one row per work group:
  `launch/doctor/drive/expected/evidence/cleanup` verbatim from ARCH §Verification Map, plus
  per-artifact-class recipes `ui | cli | docs | config`) and a parity-locked reader pair
  `src/index/verificationMap.js` + `template_project/.claude/ukit/index/verification-map.mjs`.
  Consumers: `verification-guard.sh` (recipe-driven check list), `stop-coordinator.mjs`
  `evaluateCompletionPolicy` (recipe evidence classes feed done predicates), `ukit doctor`
  (recipe-vs-`package.json` scripts check → capability-negotiated fallback receipt, never a
  fabricated command). Artifact-class miss → `unknown` class → existing behavior unchanged.
- **FR-003 (BL-015): review decision policy evaluator.** New parity-locked pair
  `src/index/reviewPolicy.js` + `template_project/.claude/ukit/index/review-policy.mjs`
  implementing ARCH §Review Decision Policy: deterministic rule evaluator over the
  suspicion-signal catalogue (8 signals) emitting exactly `finish | run-targeted-check |
  independent-review | escalate | inconclusive`; every non-finish action names the exact
  check/predicate. Consumed at the pre-Stop gate (`stop-coordinator.mjs` evaluator, advisory
  verdict recorded on the outcome — does not become a second block authority) and available to
  playbook step boundaries via exported function. Call-out path to `review-verdict.mjs` +
  `review-panel-aggregate.mjs` when action=`independent-review`. Every decision + its outcome
  logged via `appendDecisionReceipt` (consumed, not modified) for calibration. No
  self-declared-confidence input; round cap + timeout → `inconclusive`, never infinite block.
- **FR-004 (BL-016): adaptive cross-check depth matrix + config schema.** New parity-locked
  pair `src/index/crossCheckMatrix.js` + `template_project/.claude/ukit/index/cross-check-matrix.mjs`
  implementing the ARCH matrix `change-risk × implementer-reliability × evidence-quality →
  none | runnable | review-round | escalate` verbatim. `crossCheck.{role,model}×{project}`
  bounded overrides in `src/core/runtimeConfig.js` (+parity mirror per
  `tests/consistency/runtimeConfigParity.test.js`) — enum-only, shipped ON. Reliability
  default = project-baseline neutral (no model-name verdicts). Outcome receipts gain
  `implementer`, `reviewer`, `reviewVerdict` fields for per-pair tracking. Same-model-family
  reviewer is not independent review; no reviewer → `runnable` + stated limit.
- **FR-005 (BL-017): hook-path decision shadow + new question families.** Extend
  `ROUTE_SHADOW_QUESTIONS` in `route-resolver.mjs`/`routeResolver.js` with
  `playbook-select`, `review-trigger`, `cross-check-depth`, `laneDeepening`,
  `verificationDepth` — each registered with a deterministic candidate set; add batched
  shadow emission on the hook path (`skill-router.sh` → resolver →
  `runRouteDecisionShadow`-family path in `route-task.mjs` semantics, async, `.unref()`'d,
  3s cap, typed failure → deterministic fallback). Stage-gated per family via existing
  `resolveDecisionFamilyStage` — no `runtimeConfig.js` schema change required; families ship
  at the same stage as the existing shadow mechanism (`shadow`, not `default`). Coverage:
  ≥90% of hook-path routes produce a `decisions.tsv` receipt; median added latency <100ms;
  zero route-field rewrites. History features emitted to question families only as bounded
  enums/counters (consumes FR-001).
- **FR-006 (BL-018): fix-loop escalation.** In `route-task.mjs`'s `debugLoopThreshold`
  consumer region + `src/diagnostics/feedbackEvents.js` + `src/core/runtimeConfig.js`:
  same-symptom detection keys on `routeFingerprint`/`requestKey` (never session-wide
  counters); at threshold (default 2) the policy path emits `escalate` → `unic-decision`
  `laneDeepening`/`verificationDepth` question (FR-005 family) → deeper debug + verification
  lane; live-symptom shapes route the `runtime-forensics` playbookId row (file absent →
  `playbookLoad: missing` degrade, lane still deepens). Endpoint down → existing deterministic
  tier-bump stays the fallback.
- **FR-007: parity + mirrors.** Every `template_project/` change syncs its installed
  `.claude/` copy via `scripts/install/sync-installed-mirror.mjs`; every canonical↔mirror pair
  gets/extends a `tests/consistency/*Parity*` test. Mirrors never import `src/`.

## 6. Fullstack scope

- Runtime index layer: `.claude/ukit/index/` + `src/index/` twins (extractor, map reader,
  policy evaluator, depth matrix, shadow emission, loop escalation).
- Hooks: `skill-router.sh`, `verification-guard.sh` (+installed mirrors).
- Stop authority: `.claude/ukit/runtime/stop-coordinator.mjs` evaluator consumption (advisory;
  single authority preserved).
- Ledger: `execution-ledger.mjs` `appendDecisionReceipt` + outcome-record fields — consumed
  by signature; edits only where receipt fields are added (FR-004).
- Config: `src/core/runtimeConfig.js` crossCheck schema + escalation consumers (+mirror).
- CLI: `src/cli/commands/doctor.js` recipe check.
- Data: `template_user/playbooks/verification-map.json` (new, data-only).
- Diagnostics: `src/diagnostics/feedbackEvents.js` same-fingerprint counting.

## 7. Data model

- `historySignals`: `{priorAttemptCount:int, sameSymptomReask:bool, correctionEvents:int,
  fixLoopCount:int}` — additive field on RouteRecord; `null`-tolerant readers.
- `verification-map.json`: `{version:1, playbooks:{<id>:{launch,doctor,drive,expected,
  evidence[],cleanup}}, artifactClasses:{ui|cli|docs|config:{recipe refs}}}`.
- `reviewPolicy` decision receipt fields: `action`, `namedCheck`, `signalsHit[]`,
  `round`, `outcome` — appended via `appendDecisionReceipt` `kind:'review-policy'`.
- `crossCheck` route sub-record: `{risk, implementerReliability, evidenceQuality, depth}`
  (ARCH worked record 2 shape).
- OutcomeRecord += `implementer`, `reviewer`, `reviewVerdict` (nullable, additive).
- `decisions.tsv` feature packet: bounded counters/enums only — no strings from transcripts.

## 8. API contract

- `extractHistorySignals({transcriptPath, routeFingerprint, requestKey, maxBytes?}) →
  {priorAttemptCount, sameSymptomReask, correctionEvents, fixLoopCount, degraded:bool,
  reason?}` — sync-ish bounded read, ≤50ms, never throws.
- `loadVerificationMap(root?) → VerificationMap`; `recipeForArtifact({playbookId,
  artifactClass}) → {check?, fallback?, evidenceRequired[]}` — `unknown` class → `null`.
- `evaluateReviewPolicy({signals, doneCriteria, evidenceClasses, fixLoopCount, round,
  cap}) → {action, namedCheck?, signalsHit[], rationale}` — action ∈ the five enums.
- `resolveCrossCheckDepth({riskFloor, rigor, implementerReliability, evidenceQuality,
  overrides}) → {depth, reasons[]}`.
- Consumed unchanged: `appendDecisionReceipt(entry)`, `resolveDecisionFamilyStage(config,
  family)`, `runRouteDecisionShadow(...)`, `evaluateCompletionPolicy({projectRoot, rawInput,
  budgetMs})`.

## 9. UI behavior

N/A — no user-facing UI; surfaces are `ukit doctor` rows, route state, `decisions.tsv`, and
stop-gate verdict text.

## 10. Edge cases

- Missing/unreadable/giant transcript → zeroed `historySignals`, `degraded:true`.
- Transcript text must never appear in `decisions.tsv` (asserted by grep test).
- Unknown artifact class → no recipe → existing guard/gate behavior.
- Recipe names a harness absent from `package.json` → fallback receipt + doctor warning,
  never a fabricated command.
- `unic-decision` endpoint down → typed failure → deterministic fallback (tier-bump /
  baseline policy).
- No independent reviewer on host → `runnable` checks + stated limit (`INCONCLUSIVE` if
  nothing runnable).
- Fix attempts on *different* fingerprints do not trip the loop threshold.
- `runtime-forensics` playbookId routed while file absent → `playbookLoad: missing` degrade,
  lane-deepening still applies.

## 11. Test matrix

| Surface | Cases | Test files |
|---|---|---|
| History extractor | two-prompt fixture → counters ≥1; no transcript strings in sinks; missing transcript → zeroed; malformed lines skipped | `tests/index/sessionHistoryExtractor.test.js` (new); `tests/consistency/sessionHistoryParity.test.js` (new) |
| Verification map | 3 artifact classes × 2 recipes → right receipt class; unverified-UI block; docs no-block; absent-harness fallback | `tests/index/verificationMap.test.js` (new); `tests/hooks/verificationGuardPlaybook.test.js` (extend); `tests/hooks/stopCoordinatorPlaybook.test.js` (extend); `tests/core/unattendedDoctor.test.js` (extend) |
| Review policy | 6-task fixture (3 clean / 3 seeded) → Finish ×3, named-check non-Finish ≥2/3; inconclusive round cap; no-confidence basis | `tests/index/reviewPolicy.test.js` (new); `tests/hooks/stopCoordinatorPlaybook.test.js` (extend) |
| Cross-check | 3 ARCH cases → asserted depth; <10% latency on (a); no-reviewer fallback; different-family rule | `tests/index/crossCheckMatrix.test.js` (new); `tests/core/runtimeConfig.test.js` (extend); `tests/consistency/runtimeConfigParity.test.js` (extend) |
| Shadow families | 100-route fixture ≥90% receipts; <100ms median; zero rewrites; endpoint-down typed failure | `tests/index/routeResolver.test.js` (extend); `tests/index/unicDecision.test.js` (extend); `tests/decision/shadow.test.js` (extend); `tests/hooks/skillRouterHook.test.js` (extend) |
| Fix loop | two same-fingerprint failures → escalate + laneDeepening receipt; different fingerprint → no trip; endpoint down → tier-bump | `tests/index/routeTaskRiskEscalation.test.js` (extend); `tests/core/feedbackEvents.test.js` (extend); `tests/core/runtimeConfig.test.js` (extend) |

## 12. Acceptance criteria

- All task §Test Cases green (RED→GREEN pasted per task); parity tests cover every new pair;
  `sync-installed-mirror.mjs --check` clean.
- BL-row acceptances met: counters land on follow-up asks; UI-block/docs-no-block falsifying
  bar; policy fixture ≥2/3 seeded detections; 3 depth cases resolve; ≥90% shadow coverage
  <100ms; same-fingerprint escalate observed + tier-bump fallback observed.
- No route-field rewrites from shadow; no raw transcript in sinks; single Stop authority
  intact; `enforcement: advisory` honesty preserved on Codex.

## 13. Migration / upgrade steps

Additive only: new modules, new additive fields (nullable), new data file, new config keys
with shipped defaults. Old ledgers/rows tolerated. No user action; install syncs mirrors.

## 14. Open questions and chosen defaults

- Verification-map format → **JSON** beside playbooks (`.md` frontmatter can't carry per-row
  recipes; JSON loads in shell-consumable form via the `.mjs` reader). Chosen over a markdown
  table so `verification-guard.sh` never parses prose.
- History extraction bound → tail **16KiB**, parse only bounded event shapes; counters clamp
  at 99.
- Policy action enum → camelCase in code (`runTargetedCheck` serialized as
  `run-targeted-check` in receipts); ARCH display names kept in docs.
- New shadow families ship at **`shadow`** stage (existing stage mechanism), not a new stage.
- TASK-C85-017 lists dep TASK-C85-013 for file-boundary serialization (shared
  route-resolver/route-task edits) **and** history-feature input — recorded, not incidental.
- Escalation destination when `runtime-forensics.md` is absent → lane deepens to
  `find-cause`-depth + `playbookLoad: missing` degrade (BL-023 owns the file).
- Fix-loop counter scope → `routeFingerprint` join (existing field), not session-global.

## 15. Review checklist

- [ ] Every FR has a task; every task carries Spec references back here.
- [ ] No same-wave file collisions (PLAN §3 ownership audit).
- [ ] ≥1 happy + ≥2 distinct edge kinds per task; regression/RED evidence where applicable.
- [ ] All paths verified on disk or marked `(new)`; all verification commands real scripts.
