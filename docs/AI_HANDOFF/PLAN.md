# PLAN — C85: playbook backlog phase 3 (BL-013..BL-018)

Cycle: C85 · Base: `main` · Date: 2026-09-27 · Spec: `docs/AI_HANDOFF/SPEC.md`
Backlog source: `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` (BL-013..018), roadmap P3.
Predecessor: C84 shipped BL-001..012 (shared resolver, registry+`playbookId`, session-boot
emit, outcome emitters, codex probes+advisory, three playbooks wired).

## §1 Intent

Build the policy layer above routing that the C82/C83 studies specified and C84's wiring made
possible: history-aware routes (bounded counters, never transcript text), a per-playbook
verification-map with real consumers, a deterministic review-policy evaluator with five
actions, an adaptive cross-check depth matrix with maintainer-level overrides, hook-path
decision-plane shadow coverage for every route (not just opted-in ones), and fix-loop
escalation out of same-fingerprint retry loops. Success = every BL-013..018 row's acceptance
clause passes on real runs; the falsifying bars in the rows (UI-block/docs-no-block, ≥2/3
seeded detections, ≥90% shadow coverage <100ms, escalate+fallback both observed) are met.

## §2 Scope

**In scope:** BL-013..BL-018 exactly — new parity-locked module pairs under `src/index/` +
`template_project/.claude/ukit/index/`, hook/stop-gate consumers, `runtimeConfig.js` config,
`verification-map.json` data file, doctor check, tests + parity tests, installed-mirror sync.

**Out of scope (explicit):** BL-019..BL-033 → stays queued in INDEX.md;
`runtime-forensics.md` file (BL-023 — escalation lands on the degrade path instead);
decision-plane promotion beyond `shadow` stage; new user-facing settings; `/playbook` UI;
npm release chain; editing `review-verdict.mjs`/`review-panel-aggregate.mjs` (reused as-is).

**Wave-file constraint:** two tasks in the same wave may not modify the same file.
Audit (resolved in §3): TASK-013 and TASK-017 both need `route-task.mjs` +
`route-resolver.mjs` + `skill-router.sh` → 017 sequenced after 013 (dependency recorded).
TASK-016 and TASK-018 both need `runtimeConfig.js` → serialized by BL dep chain anyway.
TASK-015 and TASK-017 in wave 2: disjoint file sets (015 owns `review-policy` pair +
`stop-coordinator.mjs`; 017 owns `route-task.mjs` + `route-resolver.mjs` +
`skill-router.sh`) — verified disjoint.

## §3 Approach

**Task map (BL → TASK):**

| TASK | BL | Title | Deps | Files (owned) |
|---|---|---|---|---|
| TASK-C85-013 | BL-013 | Bounded session-history extractor | none | `src/index/sessionHistoryExtractor.js` (new), `template_project/.claude/ukit/index/session-history-extractor.mjs` (new), `route-resolver.mjs`/`routeResolver.js` (historySignals merge), `route-task.mjs`+`skill-router.sh` (emission) + mirrors |
| TASK-C85-014 | BL-014 | Verification-map table + consumers | none (BL-011 done C84) | `template_user/playbooks/verification-map.json` (new), `src/index/verificationMap.js` (new), `template_project/.claude/ukit/index/verification-map.mjs` (new), `verification-guard.sh`, `stop-coordinator.mjs`, `src/cli/commands/doctor.js` + mirrors |
| TASK-C85-015 | BL-015 | Review decision policy evaluator | TASK-013, TASK-014 | `src/index/reviewPolicy.js` (new), `template_project/.claude/ukit/index/review-policy.mjs` (new), `stop-coordinator.mjs` (advisory consumption) + mirrors |
| TASK-C85-016 | BL-016 | Adaptive cross-check depth matrix + config | TASK-015 | `src/index/crossCheckMatrix.js` (new), `template_project/.claude/ukit/index/cross-check-matrix.mjs` (new), `src/core/runtimeConfig.js` (+parity mirror), `review-policy.mjs`/`reviewPolicy.js` (depth input) |
| TASK-C85-017 | BL-017 | Hook-path decision shadow + question families | TASK-013 (file boundary + history features) | `route-resolver.mjs`/`routeResolver.js` (`ROUTE_SHADOW_QUESTIONS` + families), `route-task.mjs` (batched shadow), `skill-router.sh` (hook emission) + mirrors |
| TASK-C85-018 | BL-018 | Fix-loop escalation to deeper lane | TASK-015, TASK-017, TASK-013 | `route-task.mjs` (`debugLoopThreshold` region), `src/diagnostics/feedbackEvents.js`, `src/core/runtimeConfig.js`, `src/index/taskRouting.js` + mirrors |

**Waves:** `wave 1: T-013 T-014 | wave 2: T-015 T-017 | wave 3: T-016 | wave 4: T-018`.
Deviation from the brief's suggested split (013/014/017 in wave 1): TASK-013 and TASK-017
both edit `route-task.mjs`, `route-resolver.mjs` and `skill-router.sh` — same-wave parallel
edits would collide, so 017 moves to wave 2 and pairs with 015 (disjoint file sets, both
deps on wave-1 output satisfied). Wave width stays 2,2,1,1; no chain lengthening vs the
suggested 3,1,1,1.

**Key design decisions:**
- Verification map = JSON data file (SPEC §14) — shell hooks must not parse prose tables;
  a `.mjs` reader gives `verification-guard.sh` a stable query.
- Policy evaluator is *advisory* at the pre-Stop gate (verdict recorded on outcome, no second
  block authority) — preserves the single-Stop-authority constraint; enforcement reads stay
  in `evaluateCompletionPolicy`.
- New shadow families ship at `shadow` stage via existing `resolveDecisionFamilyStage` — no
  config schema change; deterministic policy stays authoritative (zero field rewrites).
- TASK-017's dep on TASK-013 is real (not ordering preference): file-boundary serialization
  plus `laneDeepening`/`verificationDepth` families consume `historySignals` counters.
- `runtime-forensics` escalation destination uses the registry's missing-file degrade
  (`playbookLoad: missing`); lane-deepening still applies — BL-023 ships the file later.

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | two-prompt fixture (failed fix → re-ask) → route state counters | `priorAttemptCount`/`fixLoopCount` ≥1, `sameSymptomReask` true (T-013) |
| happy | 3 artifact classes (UI, CLI, docs) × 2 recipes | correct receipt class per case; UI unverified → block; docs → no block (T-014) |
| happy | 6-task policy fixture (3 clean / 3 seeded) | `finish` on all clean; named-check non-finish ≥2/3 seeded (T-015) |
| happy | ARCH cross-check cases (a)(b)(c) through fixtures | depths `none`/`review-round`/`escalate` respectively; (a) <10% latency (T-016) |
| happy | 100 hook-path routes | ≥90% `decisions.tsv` shadow receipts; zero route-field rewrites (T-017) |
| happy | two same-fingerprint failures | `escalate` + `laneDeepening` receipt; deeper-lane route record (T-018) |
| edge (privacy/malformed) | transcript strings vs `decisions.tsv` | grep shows zero transcript text; malformed transcript lines skipped (T-013) |
| edge (missing input) | missing/unreadable transcript; absent playbook map row | zeroed signals `degraded:true`; unknown class → existing behavior (T-013/T-014) |
| edge (capability) | recipe demands harness absent from `package.json` | fallback receipt + doctor warning; no fabricated command (T-014) |
| edge (endpoint down) | `unic-decision` unreachable at shadow + escalate paths | typed failure → deterministic fallback (baseline policy / tier-bump) (T-017/T-018) |
| edge (boundary/different-kind) | fix attempts on different fingerprints at threshold | loop does NOT trip — same-fingerprint join only (T-018) |
| edge (no reviewer) | `independent-review` required, no different-family reviewer | `runnable` checks + stated limit; never self re-read counted (T-016) |
| regression | hook route emits no `historySignals` today | RED: field absent; GREEN: counters on both surfaces (T-013) |
| regression | unverified UI change passes gate today | RED: pass; GREEN: block with named check (T-014) |
| parity | every new canonical↔mirror pair | `tests/consistency/*Parity*` green (T-013/014/015/016) |

## §5 Verification

Per-task commands live in each TASK file. Cycle-level:

```bash
yarn test                                          # wave-boundary regression net
yarn test:release-core                             # release-core floor
node scripts/install/sync-installed-mirror.mjs --check   # zero mirror drift
node bin/ukit doctor                               # recipe-vs-package check row
node .claude/ukit/index/route-task.mjs "fix the save button"   # historySignals on helper path
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-C85-0NN.md  # planner gate
```

Lint/typecheck: **N/A** — `package.json` defines no `lint`/`typecheck`/`tsc` script; the
correctness surface is vitest + parity/consistency tests + mirror `--check` (same as C84).

## §6 Acceptance

- [ ] §4 table green on `yarn test`; every new canonical↔mirror pair parity-locked;
      `sync-installed-mirror --check` clean.
- [ ] BL-013: follow-up re-ask emits counters into route state + `decisions.tsv`; zero raw
      transcript in either sink; missing transcript → zeroed struct.
- [ ] BL-014: recipes consulted by guard + stop gate; unverified UI blocked, docs-only not
      blocked; absent-harness → fallback receipt, never fabricated command.
- [ ] BL-015: fixture → `finish` ×3 clean, named-check non-finish ≥2/3 seeded; `inconclusive`
      caps rounds, never blocks forever; decision+outcome logged.
- [ ] BL-016: cases (a)(b)(c) resolve to spec depths; (a) <10% added latency; different-family
      reviewer rule enforced; `crossCheck` overrides bounded + shipped ON.
- [ ] BL-017: ≥90% shadow coverage on 100 hook routes; median <100ms; zero field rewrites;
      endpoint down → typed failure → fallback.
- [ ] BL-018: same-fingerprint threshold → `escalate` + laneDeepening receipt; different
      fingerprint → no trip; endpoint down → tier-bump fallback.
- [ ] INDEX.md rows all `done`; BL-019..033 queued line preserved.

## §7 Global Constraints

- Mirrors: canonical `src/` ↔ `template_project/` pairs parity-locked; installed
  `.claude/`/`.codex/`/`.omp/` copies synced via `sync-installed-mirror.mjs` in the same
  commit — mirrors never import `src/`.
- `stop-coordinator.mjs` is the single Stop authority — the review policy is advisory at the
  gate (recorded verdict), never a second block path.
- New route/receipt fields are additive + nullable; unknown fields tolerated both directions;
  no raw transcript text in any sink (bounded enums/counters only).
- Hook latency: extractor ≤50ms, resolver+registry ≤10ms, shadow call ≤3s cap async
  `.unref()`'d, never throws — all inside `HOOK_DEADLINE_MS`.
- No user-facing settings; decision plane shadow-only (never rewrites route fields);
  `unic-decision` ranks within deterministic candidate sets only.
- Codex honesty: `enforcement: advisory` where hooks can't fire; no `PROVEN LIVE` claims.
- Test framework: vitest (`yarn test tests/<file>`); `yarn test:handoff` (node --test) only
  for `tests/handoff/**` — vitest excludes that dir.
- TDD mandatory: every task pastes RED output (failing test before implementation) then GREEN
  in its Executor Report (`RED_OUTPUT`/`GREEN_OUTPUT` excerpts).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79); separation enforced via subagent + verification rerun.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: re-sequenced wave 1 — TASK-017 moved to wave 2 (route-task.mjs /
route-resolver.mjs / skill-router.sh collision with TASK-013); assigned runtimeConfig.js
ownership to T-016 and T-018 serially; verified every Target File path on disk (new files
marked); confirmed no lint/typecheck script exists in package.json; mapped tests via
tests/ path conventions (tests-map.json carries no entries for these hook/mirror paths).
Known gaps: BL-018's runtime-forensics destination relies on the registry degrade path
(playbookLoad: missing) until BL-023 ships the file — recorded in SPEC §14; the 100-route
shadow-coverage fixture is measured over the synthetic corpus driver, not 100 real sessions;
cross-check case (a) latency delta is fixture-measured, which may be noisier than a live
p95 measure.

## Plan Review Log

### Round 1 — 2026-09-27 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - BL-015 row's falsifying test method includes "review-round count compared
    baseline-vs-policy on the same fixtures" (docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md
    BL-015 acceptance text). Neither TASK-C85-015 §Test Cases nor §Acceptance Criteria
    carries this baseline-vs-policy review-round comparison — the action-log/≥2-of-3
    detection bar is covered, the cost-side measurement is silently dropped. Add a
    counting assertion (review rounds under policy vs fixed-policy baseline on the same
    6-task fixture) to TASK-C85-015, or explicitly record the deferral.
CONSISTENCY:
  - TASK-C85-018 Interfaces consumes `resolveCrossCheckDepth` output from TASK-C85-016
    ("T-016, additive"), but TASK-016 is absent from TASK-C85-018's `## Dependencies`
    block (only 015/017/013 listed). Wave order (016=w3, 018=w4) already serializes
    correctly, so no scheduling break — but the dep edge is unrecorded and a future
    re-scheduling pass would miss it. Add `TASK-C85-016 (additive verificationDepth
    input)` to TASK-C85-018 Dependencies.
  - none otherwise: all six task files pass `task-budget-validator.mjs`; waves w1{013,014}
    w2{015,017} w3{016} w4{018} honor every recorded dep edge; within-wave file sets
    verified disjoint (013∩014=∅, 015∩017=∅); cross-wave shared files (013↔017 on
    route-task.mjs/route-resolver.mjs/skill-router.sh, 014↔015 on stop-coordinator.mjs,
    015↔016 on review-policy pair, 016↔018 on runtimeConfig.js) all carry recorded deps.
CLARITY:
  - none. All Target-File anchors verified on disk: ROUTE_SHADOW_QUESTIONS
    (route-resolver.mjs:268), runRouteDecisionShadow (route-task.mjs:1548),
    debugLoopThreshold consumers (route-task.mjs:3634-3697, 3816-3863;
    runtimeConfig.js:379), evaluateCompletionPolicy (stop-coordinator.mjs:434),
    transcriptPath (ukit-bridge.js:217,228,243). PLAN §5 lint/typecheck N/A claim
    verified — package.json ships no such script.
SCOPE:
  - none. In-scope = BL-013..BL-018 exactly; runtime-forensics.md file, decision-plane
    promotion past shadow, review-lane rewrites, npm chain all explicitly excluded.
    No unbacked plan content — every task maps 1:1 to a BL row.
YAGNI:
  - none. New modules all carry BL-row justification; five shadow families, JSON map
    format, and advisory-only stop-gate consumption each trace to an ARCH/BL requirement.

NOTES: BL-018 row says repeat counting joins on `routeFingerprint`/`requestKey`; the
existing join in feedbackEvents.js:162-166 is `promptFingerprint + targetFile`.
TASK-C85-018's text already directs the fingerprint join — executor should treat that
existing join as the code to change, not merely extend. Two findings are
task-file-edit-level fixes; no re-plan needed once applied.
