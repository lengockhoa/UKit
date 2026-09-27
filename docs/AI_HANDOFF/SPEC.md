# SPEC — C86: playbook backlog phase 4 (BL-019..BL-026)

Cycle: C86 · Base: `main` · Date: 2026-09-28 · Written by handoff-planner (devin/swe-2).
Backlog source: `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` rows BL-019..BL-026 (full row text
is normative). Architecture contract: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md`
("ARCH"). Predecessors: C84 shipped BL-001..012 (measurement floor, shared resolver,
registry + `playbookId`, Codex advisory contract, three playbooks); C85 shipped
BL-013..018 + advisory fix (history extractor, verification map, review policy,
cross-check matrix, hook-path shadow families, fix-loop escalation).

## 1. Problem and context

The routing taxonomy and policy layer now exist, but the system still (a) recommends
`modelTier` from a static lane→tier map with no feedback from measured outcomes
(GAP M09 — BL-019), and (b) routes seven work groups to playbook files that do not exist:
the `PLAYBOOK_ROUTING_TABLE` rows for `feature-implementation`, `refactor`,
`performance`, `runtime-forensics`, `session-pickup`, `verification`, and
`skill-evaluation` already resolve `playbookId`, but every route lands on the
`playbookLoad: missing` degrade because `template_user/playbooks/` only ships 4 of the
15 files (bug-fix, small-feature, investigation, issue-implementation — the last under
its pre-rename filename). BL-020..BL-026 close that gap end-to-end: file + registry +
installer seed + lazy-load cue + recorded outcome.

## 2. Goals

- Measured reliability → tier selection: joined route↔outcome data produces a measured
  per-(execution-mode, tier) reliability table; routes log the measured pick vs the
  static tier (shadow A/B); promotion to authoritative happens only through the BL-019
  gates (≥50 joined routes, ≥60% agreement, disagreements skew cheaper, no verdict
  regression); roles stay provider-neutral tier names; thin data → static map stays.
- Seven new playbook files shipped in the shipped format (frontmatter `id:`+`lanes:`,
  ordered steps, `Reply:` contract, `Ask the human` line, ≤~800 words), each wired so
  its routing-table row resolves to a real file end-to-end.
- `issue-implementation.md` evolves to `feature-implementation.md` (BL-020): canonical
  file + workflow-policy key renamed, alias flips direction, manifest + tests updated.
- Routing-table lanes match the ARCH taxonomy lanes verbatim where they currently
  differ (refactor, performance, skill-evaluation, session-pickup).
- Unmeasured slowness ("X is slow" with no measurable signal) routes `investigation`,
  not `performance` (BL-022 discriminator requirement).
- All manifest-seeded playbooks installed via `platform.user.yaml` items; zero
  same-wave file collisions; mirrors + installed copies in sync.

## 3. Non-goals

- BL-027..BL-033 (autonomous-run, architecture-decision, migration, release, Agent-VM
  promotion, release-cluster design, prototype) — queued for C87; their routing rows
  continue to degrade via `playbookLoad: missing`.
- Auto-promoting measured tiers into `modelRoles` config or rewriting user config —
  promotion gates report a decision; the static map stays authoritative until the
  evidence bar is met (BL-019 semantics).
- Changing `handoff-model-guard.sh` enforcement semantics (BL-019 explicitly:
  "enforcement unchanged").
- `/playbook` UI, new user-facing settings, decision-plane promotion beyond shadow,
  npm release chain.
- PB-U04 hillclimb (noted in BL-022 as deferred — not absorbed).

## 4. User journeys

1. "Implement OAuth login flow" → `playbookId: feature-implementation`, `feature-
   implementation.md` loads (not a missing-file degrade), runs predicate → smallest
   change → verify → widen-once; impact-sweep recorded. "Create a search-list
   component" still routes `small-feature` (confusable-pair discriminator unchanged).
2. "Rename X / extract Y" → `refactor` playbook: pin → change → re-pin → zero legacy
   callers. "X is slow and takes 40s" → `performance` (measurable); "X is slow" bare →
   `investigation` (new discriminator).
3. "App hangs after ~10 min" or a dropped `.cpuprofile` → `runtime-forensics`
   (replaces C85's `playbookLoad: missing` degrade on this row — the file now exists);
   reproducible defect still routes `bug-fix`.
4. "Làm tiếp" after interruption → `session-pickup`: load resumable record → verify
   state vs worktree → resume at cursor; pause writes a consumable record; Codex uses
   the instruction-mediated advisory path (BL-008 contract).
5. "Verify the fix holds" / visual-parity ask → `verification`: named check runs,
   pass/fail/inconclusive verdict recorded verbatim; no feature ceremony spins up.
6. "Make this a skill" → `skill-evaluation` authoring half (validated, discoverable
   skill via `yarn skill:audit`); "did this change help" → measurement half (scored
   fixture comparison with arm assignment recorded).
7. Once ≥50 joined route↔outcome pairs exist, every route logs
   `measuredTier` + `modelTier` (shadow A/B); `ukit metrics` reports agreement and the
   promote/no-promote decision with the metric values.

## 5. Functional requirements

- **FR-001 (BL-019): measured-reliability tier selection.** New parity-locked pair
  `src/index/tierSelection.js` + `template_project/.claude/ukit/index/tier-selection.mjs`:
  - `deriveTierStats(joinedRows) → { byModeTier: { "<mode>|<tier>": { routes, successes, reliability } }, joinedRoutes }` — per-(execution-mode, modelTier) success rates; joined rows come from route-audit (+spill) × exec-ledger outcome fields (BL-003/004/007 machinery).
  - `resolveMeasuredTier({ executionMode, staticTier, stats, reliabilityFloor }) → measuredTier|null` — cheapest tier whose measured reliability for that mode meets the floor; provider-neutral tier names only (`lite|code|smart` — never model IDs); `null` when data is thin.
  - `evaluateTierPromotion({ stats, staticMap, minJoined=50, minAgreement=0.60 }) → { decision: 'promote'|'hold', agreement, cheaperShare, regressionFree, reasons[] }` — promote only when joined ≥ 50 AND agreement ≥ 60% AND disagreements skew cheaper AND no verdict regression.
  - Route emission: `routeResolver`/`route-task.mjs` add an additive `measuredTier` field + a `tier-selection` shadow receipt on `decisions.tsv` (measured pick vs static pick, `promotion` decision field). Authoritative `modelTier` switches to the measured map ONLY when `evaluateTierPromotion` returns `promote`; otherwise static map stays.
  - `src/diagnostics/routeOutcomes.js` buckets gain per-(mode,tier) rates (additive);
    `src/cli/commands/metrics.js` prints the tier-selection rollup (joined, agreement,
    promote/hold + reasons). `modelRoles` config boundary: measured maps only produce
    tier names consumed through `resolveModelRoles`; `handoff-model-guard.sh`
    enforcement unchanged (not edited).
- **FR-002 (BL-020): `feature-implementation.md` evolution.** Rename
  `template_user/playbooks/issue-implementation.md` → `feature-implementation.md`
  (frontmatter `id: feature-implementation`, `lanes: [local-build, shared-edit,
  map-impact]`; body evolved per PB-U07 merge — keep predicate→smallest-change→verify→
  widen-once sequence). `PLAYBOOK_ID_ALIASES` flips to `{ 'issue-implementation':
  'feature-implementation' }` (old id kept as alias for user-dir installs).
  `WORKFLOW_POLICIES` key + `WORKFLOW_POLICY_BY_MODE` values renamed in
  `src/index/taskRouting.js` + `route-task.mjs` mirror; `platform.user.yaml` item
  renamed; `src/cli/commands/playbook.js` builtin label updated; every test asserting
  `issue-implementation` updated. Shared-file ownership note: this task also owns the
  cycle's `playbookRegistry`/manifest/route-task literal edits (see PLAN §3).
- **FR-003 (BL-021): `refactor.md`.** New file, `id: refactor`, `lanes: [shared-edit,
  map-impact]`, sequence: pin behavior → stepwise change → re-pin → caller sweep;
  finish = pin green before+after + zero legacy callers.
- **FR-004 (BL-022): `performance.md` + unmeasured-slowness discriminator.** New file,
  `id: performance`, `lanes: [local-build, find-cause]`, sequence: baseline → trace →
  improve → re-measure on same harness; finish = measured delta. Registry edit: asks
  with slowness signal but `!s.measurable` route `investigation` (routing-table signal
  or investigation-row discriminator change — executor picks the narrower one).
- **FR-005 (BL-023): `runtime-forensics.md`.** New file, `id: runtime-forensics`,
  `lanes: [find-cause]`, two input branches (live symptom / captured artifact),
  sequence: capture/observe → isolate → name mechanism with instrumentation evidence;
  it is the registered fix-loop escalation destination (BL-018 consumer already ships
  — file presence flips its degrade off). Reproducible defects stay `bug-fix`
  (existing `!s.testHarness` discriminator — asserted, not edited).
- **FR-006 (BL-024): `session-pickup.md` + pickup consumers.** New file,
  `id: session-pickup`, `lanes: [local-fix, local-build]`, resume + suspend halves:
  resume = load record → verify vs worktree → continue at cursor; suspend = write
  consumable record. Consumers verified/finished in `resumable-run.mjs` +
  `reinject-context.mjs` (+`.claude/` mirrors) so the playbook's `resumable-run.mjs
  read` usage is real; Codex path documented per BL-008 advisory contract
  (`enforcement: advisory`, instruction-mediated).
- **FR-007 (BL-025): `verification.md`.** New file, `id: verification`, `lanes:
  [local-fix, review-release]`, incl. visual-parity evidence channel; run named check
  → record pass/fail/inconclusive verdict with verbatim output; an ask that IS a
  check never spins up feature ceremony.
- **FR-008 (BL-026): `skill-evaluation.md`.** New file, `id: skill-evaluation`,
  `lanes: [local-build, review-release]`; authoring half (skill → `yarn skill:audit`
  clean + discoverable) + measurement half (arms → scored fixture comparison → verdict
  recorded with fixture IDs + arm assignment).
- **FR-009: user-layer install seeds.** `manifests/platform.user.yaml` gains
  `user-playbook-*` items for all seven new/renamed playbooks (same `type: config`,
  `mergeStrategy: skip`, `packs: [core]` shape as the existing four items);
  `tests/manifest/userManifest.test.js` `EXPECTED_ITEMS` updated in the same commit.
- **FR-010: routing-table lane alignment.** Rows whose lane lists diverge from ARCH
  §Work-Group Taxonomy are corrected verbatim: refactor `[shared-edit, map-impact]`,
  performance `[local-build, find-cause]`, skill-evaluation `[local-build,
  review-release]`, session-pickup `[local-fix, local-build]` — canonical
  `src/index/playbookRegistry.js` + mirror, parity-locked.

## 6. Fullstack scope

- New parity-locked module pair: `src/index/tierSelection.js` +
  `template_project/.claude/ukit/index/tier-selection.mjs`.
- Edited twins: `src/index/playbookRegistry.js` + mirror, `src/index/taskRouting.js` +
  `route-task.mjs`, `src/index/routeResolver.js` + `route-resolver.mjs` mirror,
  `src/diagnostics/routeOutcomes.js`, `src/cli/commands/{metrics,playbook,doctor}.js`
  (doctor only if a new playbook row needs it), `manifests/platform.user.yaml`.
- New files: 7 `template_user/playbooks/*.md` (one renamed); per-playbook test files.
- Runtime consumers touched: `resumable-run.mjs`, `reinject-context.mjs` (+mirrors).
- Tests: new `tests/index/playbook<Ig>.test.js` per playbook task (per-file convention
  chosen to keep same-wave test files disjoint), `tests/index/tierSelection.test.js`
  + `tests/consistency/tierSelectionParity.test.js`, extensions listed per task.

## 7. Data model

- `RouteRecord` += `measuredTier` (nullable tier name; additive — `ROUTE_MODEL_TIERS`
  vocabulary reused, `null` when data is thin/promotion off).
- `decisions.tsv` += `tier-selection` receipt: `{ staticTier, measuredTier,
  joinedRoutes, agreement, promotion }` — bounded enums/numbers only.
- `.ukit/storage/cache/tier-map.json` (derived artifact): `{ version: 1,
  derivedAt, joinedRoutes, agreement, decision, byMode: { <mode>: <tier> } }` —
  written by the metrics/diagnostics side, read by the router; absent/stale → static.
- Playbook files: unchanged format — frontmatter `id:` + `lanes:`, ownership line,
  numbered steps, `Reply:` + `Ask the human` lines.
- `verification-map.json` rows for all 7 playbooks already exist (C85) — no schema
  change; tasks assert the row exists.

## 8. API contract

- `deriveTierStats(joinedRows) → { byModeTier, joinedRoutes }`
- `resolveMeasuredTier({executionMode, staticTier, stats, reliabilityFloor?}) → 'lite'|'code'|'smart'|null`
- `evaluateTierPromotion({stats, staticMap, minJoined?, minAgreement?}) → {decision, agreement, cheaperShare, regressionFree, reasons[]}`
- `loadTierMap(projectRoot) → TierMap|null` (cache artifact reader; absent → null)
- Consumed unchanged: `collectRouteOutcomes(projectRoot, {limitLedgers})`,
  `resolveModelTier({executionMode, riskFloor, hostCapabilities})`,
  `resolvePlaybookRoute({promptText, …}) → {playbookId, workGroup, lane, path, fastPath, reason?, playbookLoad?}`,
  `resolveWorkflowPolicy(policyName, {projectRoot}) → {body, source}|null`,
  `writeResumableRun / readResumableRun / resumableRunPath / validateResumableRun`
  (`resumable-run.mjs`), `appendDecisionReceipt(entry)`.

## 9. UI behavior

N/A — no user-facing UI. Surfaces: `ukit metrics` tier rollup, `ukit playbook
list/show`, `ukit doctor` rows, route state (`measuredTier`, `playbookId`),
`decisions.tsv`, seeded `~/.ukit/playbooks/` files.

## 10. Edge cases

- Thin joined data (<50) → `measuredTier` computed but promotion `hold`; static map
  stays authoritative; receipt still logged (the A/B data collection is the point).
- Disagreements skewing *expensive* or any verdict regression → `hold`, reasons
  recorded verbatim.
- Config `modelRoles` explicit override vs measured pick → roles vocabulary stays
  tier-names only; measured map never emits a model ID (asserted).
- `feature-implementation` route while a user-dir `issue-implementation.md` exists →
  reverse alias resolves it; no missing-file degrade.
- "X is slow" without measurable signal → `investigation`; with measurable →
  `performance`; live/intermittent symptom → `runtime-forensics` (3-way boundary).
- Resume ask with no resumable record → `session-pickup` discriminator already
  requires `hasResumableRecord` — playbook never fabricates continuity.
- Malformed playbook frontmatter → registry skip + doctor warning (existing path —
  asserted for each new file).
- Codex: no hook surface → instruction-mediated load; outcome `enforcement:
  advisory`; resumable coverage per BL-008 contract.

## 11. Test matrix

| Surface | Cases | Test files |
|---|---|---|
| Tier selection | ≥50 joined → promote iff ≥60% agree + cheaper skew + no regression; thin → hold; model-ID never emitted; measuredTier on route + decisions.tsv | `tests/index/tierSelection.test.js` (new); `tests/consistency/tierSelectionParity.test.js` (new); `tests/core/routeOutcomes.test.js`, `tests/cli/metricsCommand.test.js`, `tests/index/routeResolver.test.js`, `tests/decision/shadow.test.js` (extend) |
| feature-implementation | fixture routes playbookId + file loads (no missing degrade); confusable pair vs small-feature; alias flip; policy literal renamed | `tests/index/playbookFeatureImplementation.test.js` (new); `tests/index/{playbookRegistry,playbookRouting,taskRouting}.test.js`, `tests/core/userPlaybooks.test.js`, `tests/cli/playbookCommand.test.js`, `tests/manifest/userManifest.test.js`, `tests/core/userLayerInstall.test.js`, `tests/hooks/verificationGuardPlaybook.test.js` (extend/rename) |
| refactor | route → playbookId + file; pin-before/after + zero-legacy-caller acceptance asserted on fixture | `tests/index/playbookRefactor.test.js` (new) |
| performance | measurable → performance; unmeasured → investigation (RED before); seeded delta fixture | `tests/index/playbookPerformance.test.js` (new) |
| runtime-forensics | artifact/live route resolves file (degrade gone); reproducible defect stays bug-fix; BL-018 destination registry check | `tests/index/playbookRuntimeForensics.test.js` (new) |
| session-pickup | resume verify vs worktree; suspend writes consumable record; Codex advisory path | `tests/index/playbookSessionPickup.test.js` (new); `tests/core/resumableRun.test.js`, `tests/hooks/reinjectContextHook.test.js` (extend if consumer edits needed) |
| verification | check ask → playbookId + verdict receipt; no feature ceremony; confusable vs skill-evaluation | `tests/index/playbookVerification.test.js` (new) |
| skill-evaluation | authoring → audit-valid skill; eval → fixture scores + arm recorded; confusable vs verification | `tests/index/playbookSkillEvaluation.test.js` (new) |
| install | 7 manifest items valid; seeds install; `ukit playbook show <id>` works per file | `tests/manifest/userManifest.test.js`, `tests/core/userLayerInstall.test.js` (extend, owned by TASK-020) |

## 12. Acceptance criteria

- BL-row acceptances met: measured-tier shadow logged + promote decision recorded
  (BL-019); each playbook's fixture prompt routes its `playbookId`, the file loads via
  the lazy-read cue (no `playbookLoad: missing`), and its BL acceptance receipts are
  produced (BL-020..026); BL-022's unmeasured→investigation boundary observed.
- `issue-implementation.md` absent; `feature-implementation` resolves via file +
  alias; zero stale `issue-implementation` references outside docs.
- `manifests/platform.user.yaml` seeds all 7 playbooks; `ukit playbook list` shows
  them builtin; mirror `--check` clean; parity tests green.
- No same-wave file collisions shipped (PLAN §3 audit); INDEX rows all done.

## 13. Migration / upgrade steps

Additive only: new files, new additive route field, new derived cache artifact.
`feature-implementation` rename keeps `issue-implementation` as an alias so user-dir
installs and old ledgers still resolve; old playbooks tolerated. `ukit install` seeds
the new files into `~/.ukit/playbooks` (`mergeStrategy: skip` — existing user copies
are never overwritten).

## 14. Open questions and chosen defaults

- Measured-tier persistence → **derived cache artifact** `.ukit/storage/cache/
  tier-map.json` (metrics side writes, router reads) over config: measured state is
  derived data, not user configuration; stale/missing → static map. Chosen over
  editing `runtimeConfig` schema (no user-facing setting per owner directive).
- Promotion application → **decision reported + measured map applied only after
  gates pass**, never auto-written into `modelRoles` (roles stay maintainer-owned;
  BL-019's "promoted" = the resolver uses the measured table, recorded in receipts).
- New playbook builtin literals → **not added to `WORKFLOW_POLICIES`** (precedent:
  small-feature/investigation ship file-only); only the `issue-implementation` →
  `feature-implementation` rename touches the literal + `WORKFLOW_POLICY_BY_MODE`.
- Shared routing/config file edits (alias, lanes, discriminator needs, manifest
  items, issue→feature rename fallout) → **consolidated under TASK-C86-020 / -022**
  to keep same-wave file sets disjoint (recorded in PLAN §3, not incidental drift).
- BL-022 discriminator placement → **investigation-row/signal change owned by
  TASK-022** (its acceptance names the behavior); file lands wave 1 is unnecessary —
  the task serializes after TASK-020's registry edits.
- `runtime-forensics` escalation destination → now resolves a real file; the C85
  `playbookLoad: missing` degrade path stays as the fallback contract.
- `modelTier` for handoff tasks → `handoff-model-guard.sh` untouched (BL-019
  "enforcement unchanged"); measured tier is a recommendation layer only.

## 15. Review checklist

- [ ] Every FR has a task; every task carries Spec references back here.
- [ ] No same-wave file collisions (PLAN §3 ownership audit).
- [ ] ≥1 happy + ≥2 distinct edge kinds per task; regression/RED where applicable.
- [ ] All paths verified on disk or marked `(new)`; all verification commands real.
