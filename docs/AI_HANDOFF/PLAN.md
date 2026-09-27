# PLAN — C86: playbook backlog phase 4 (BL-019..BL-026)

Cycle: C86 · Base: `main` · Date: 2026-09-28 · Spec: `docs/AI_HANDOFF/SPEC.md`
Backlog source: `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` (BL-019..026), roadmap P4.
Predecessors: C84 shipped BL-001..012; C85 shipped BL-013..018 (+advisory fix).

## §1 Intent

Close the playbook coverage gap and add measured tier selection. Today seven
routing-table rows resolve `playbookId`s whose files do not exist — every such
route lands on the `playbookLoad: missing` degrade — and `modelTier` is a static
lane→tier map with no feedback loop. Success = each BL-019..026 acceptance clause
passes on real runs: measured-tier shadow A/B logged with a recorded
promote/hold decision; fixture prompts for feature-implementation, refactor,
performance, runtime-forensics, session-pickup, verification, skill-evaluation
route their `playbookId`, load a real file, and produce their BL-row receipts;
`issue-implementation.md` is cleanly cut over to `feature-implementation.md`;
unmeasured slowness routes `investigation`; all 7 playbooks install via the user
manifest.

## §2 Scope

**In scope:** BL-019..BL-026 exactly — new `tierSelection` parity pair,
route-resolver/route-task emission edits, `routeOutcomes`/`metrics` reporting,
`issue-implementation` → `feature-implementation` rename + alias flip, 7 playbook
files, routing-table lane/discriminator corrections, `platform.user.yaml` seeds,
resumable-run/reinject consumer wiring, tests + parity tests, mirror sync.

**Out of scope (explicit):** BL-027..BL-033 → queued in INDEX.md for C87
(autonomous-run, architecture-decision, migration, release, Agent-VM promotion,
release-cluster design, prototype; their rows keep degrading
`playbookLoad: missing`). No `modelRoles` auto-rewrite, no
`handoff-model-guard.sh` enforcement change, no `/playbook` UI, no new
user-facing settings, no npm release chain, no PB-U04 hillclimb absorption.

**Wave-file constraint:** two tasks in the same wave may not modify the same
file. Audit (§3 details): `route-task.mjs`, `taskRouting.js`,
`playbookRegistry.js`(+mirror), `platform.user.yaml`, `userManifest.test.js`,
`userPlaybooks.test.js`, `playbookCommand.test.js`, `userLayerInstall.test.js`
are cycle-shared; they are consolidated under TASK-C86-020 (+ BL-022's
discriminator under TASK-C86-022) rather than spread per-task — see §3.

## §3 Approach

**Task map (BL → TASK):**

| TASK | BL | Title | Deps | Files (owned) |
|---|---|---|---|---|
| TASK-C86-019 | BL-019 | Measured reliability → tier selection | none | `src/index/tierSelection.js` (new), `template_project/.claude/ukit/index/tier-selection.mjs` (new), `src/index/routeResolver.js` + `route-resolver.mjs` mirror, `route-task.mjs` + mirror, `src/diagnostics/routeOutcomes.js`, `src/cli/commands/metrics.js`, `tests/index/tierSelection.test.js` (new), `tests/consistency/tierSelectionParity.test.js` (new), `tests/core/routeOutcomes.test.js`, `tests/cli/metricsCommand.test.js`, `tests/index/routeResolver.test.js`, `tests/decision/shadow.test.js` |
| TASK-C86-020 | BL-020 | feature-implementation rename + shared routing/manifest cutover | TASK-C86-019 (route-task.mjs), TASK-C86-021..026 (manifest seeds files) | `template_user/playbooks/feature-implementation.md` (new; deletes `issue-implementation.md`), `src/index/playbookRegistry.js` + mirror, `src/index/taskRouting.js` + `route-task.mjs` mirror, `manifests/platform.user.yaml`, `src/cli/commands/playbook.js`, `tests/index/playbookFeatureImplementation.test.js` (new), `tests/index/{playbookRegistry,playbookRouting,taskRouting}.test.js`, `tests/core/{userPlaybooks,userLayerInstall}.test.js`, `tests/cli/playbookCommand.test.js`, `tests/manifest/userManifest.test.js`, `tests/hooks/verificationGuardPlaybook.test.js` |
| TASK-C86-021 | BL-021 | refactor playbook | none | `template_user/playbooks/refactor.md` (new), `tests/index/playbookRefactor.test.js` (new) |
| TASK-C86-022 | BL-022 | performance playbook + unmeasured→investigation discriminator | TASK-C86-020 (playbookRegistry boundary) | `template_user/playbooks/performance.md` (new), `src/index/playbookRegistry.js` + mirror, `tests/index/playbookPerformance.test.js` (new) |
| TASK-C86-023 | BL-023 | runtime-forensics playbook | none | `template_user/playbooks/runtime-forensics.md` (new), `tests/index/playbookRuntimeForensics.test.js` (new) |
| TASK-C86-024 | BL-024 | session-pickup playbook + pickup consumers | none | `template_user/playbooks/session-pickup.md` (new), `template_project/.claude/ukit/runtime/resumable-run.mjs` + `.claude/` mirror, `template_project/.claude/ukit/runtime/reinject-context.mjs` + `.claude/` mirror, `tests/index/playbookSessionPickup.test.js` (new), `tests/core/resumableRun.test.js`, `tests/hooks/reinjectContextHook.test.js` |
| TASK-C86-025 | BL-025 | verification playbook | none | `template_user/playbooks/verification.md` (new), `tests/index/playbookVerification.test.js` (new) |
| TASK-C86-026 | BL-026 | skill-evaluation playbook | none | `template_user/playbooks/skill-evaluation.md` (new), `tests/index/playbookSkillEvaluation.test.js` (new) |

**Waves:** `wave 1: T-019 T-021 T-023 T-024 T-025 T-026 | wave 2: T-020 | wave 3: T-022`.

Same-wave file sets are disjoint (§Self-Audit): wave 1 tasks own only their new
`.md` + per-playbook test file (T-024 additionally owns resumable-run/reinject,
T-019 owns the tier module + shared *route* files — no overlap with T-020 because
T-020 is sequenced after it).

**Why the consolidation (recorded dependency justifications):**
- The routing table already contains all 15 rows, so the playbook tasks need no
  registry edit *except* TASK-020 (alias flip + lane alignment per FR-010) and
  TASK-022 (unmeasured→investigation discriminator). Spreading the alias flip,
  lane fixes, 7 manifest items, and rename fallout across per-BL tasks would put
  every task on `playbookRegistry.js`/`platform.user.yaml`/`route-task.mjs` —
  an 8-way same-file collision forcing a serial chain. Consolidating in
  TASK-020 (+ registry dep for 022) buys a wave-1 width of 6 instead.
- `manifests/platform.user.yaml` seeds are owned by TASK-020 entirely (rename +
  6 adds). Its verification (`userManifest`, `userLayerInstall`, install
  pipeline) stat the playbook files, so TASK-020 depends on the file-owning
  wave-1 tasks — a data dependency, not an ordering preference.
- TASK-020 vs TASK-019 share `route-task.mjs`/`taskRouting.js` mirror edits →
  file-boundary serialization (either order correct; 019 first so the wave-2
  task lands everything shared in one wave).
- TASK-022 owns its discriminator edit (the acceptance is BL-022's), so it
  serializes after TASK-020's registry edits → wave 3.

**Demotions/merges:** none — 8 BL rows → 8 tasks, no merges, no needs_breakdown.

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | ≥50 joined rows → tier A/B | `measuredTier` emitted + `tier-selection` receipt on decisions.tsv; promote decision recorded w/ agreement metric (T-019) |
| happy | "implement OAuth login flow" fixture | `playbookId: feature-implementation`, file loads (no missing degrade), predicate+sweep contract holds; same-shape small ask stays small-feature (T-020) |
| happy | "rename/extract X" fixture | `refactor` routes + file contract: pin→change→re-pin→zero-legacy-callers (T-021) |
| happy | measurable slowness fixture | `performance` routes; baseline→re-measure contract (T-022) |
| happy | "hangs ~10 min" / `.cpuprofile` fixture | `runtime-forensics` resolves real file; registry check for BL-018 destination passes (T-023) |
| happy | interrupted→resumed fixture | `session-pickup` routes; state-verify vs worktree + resume-at-cursor receipts (T-024) |
| happy | "verify the fix holds" fixture | `verification` routes; verdict recorded verbatim, no feature ceremony (T-025) |
| happy | "make this a skill" + "did change help" fixtures | authoring → audit-clean skill; eval → fixture IDs + scores + arm recorded (T-026) |
| edge (boundary) | <50 joined / disagreements skew expensive / verdict regression | promotion `hold`, static map authoritative, reasons verbatim (T-019) |
| edge (config) | `modelRoles` explicit config present | measured map emits tier names only — never model IDs; user overrides untouched (T-019) |
| edge (boundary, 3-way) | "X is slow" bare vs measurable vs live/intermittent | investigation / performance / runtime-forensics respectively (T-022/T-023) |
| edge (alias/back-compat) | user-dir `issue-implementation.md` present | resolves via reverse alias, no degrade (T-020) |
| edge (missing record) | resume ask, no resumable record | `hasResumableRecord` discriminator fails → no session-pickup route (T-024) |
| edge (confusable pair) | check-an-artifact vs measure-a-change | verification vs skill-evaluation split correctly (T-025/T-026) |
| edge (capability) | Codex resume path | instruction-mediated advisory per BL-008; `enforcement: advisory` (T-024) |
| edge (malformed) | new playbook frontmatter variants | registry skip + doctor warn on malformed; shipped files parse (each file task) |
| regression | reproducible defect on forensics row | stays `bug-fix` (`!s.testHarness` discriminator) (T-023) |
| regression | rename fallout | zero stale `issue-implementation` refs; seed-body byte-identity test updated (T-020) |
| parity | every new/edited canonical↔mirror pair | `tests/consistency/*Parity*` green |

## §5 Verification

Per-task commands live in each TASK file (scoped per RULES test-selection:
tests-map entries used for `src/` targets; path conventions for
`template_project/` + `template_user/` targets). Cycle-level:

```bash
yarn test                                          # wave-boundary regression net
yarn test:release-core                             # release-core floor
node scripts/install/sync-installed-mirror.mjs --check   # zero mirror drift
node bin/ukit doctor                               # registry/frontmatter rows honest
node bin/ukit metrics --json                       # tier-selection rollup present
node bin/ukit playbook list                        # all 10 builtin playbooks enumerate
node .claude/ukit/index/route-task.mjs "implement OAuth login flow"   # playbookId cue
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-C86-0NN.md  # planner gate
```

Lint/typecheck: **N/A** — `package.json` defines no `lint`/`typecheck`/`tsc`
script; the correctness surface is vitest + parity/consistency tests + mirror
`--check` (verified against `package.json` scripts, same as C84/C85).

## §6 Acceptance

- [ ] §4 table green on `yarn test`; every touched canonical↔mirror pair
      parity-locked; `sync-installed-mirror --check` clean.
- [ ] BL-019: `measuredTier` + `tier-selection` receipt emitted once joined data
      exists; promote iff ≥50 joined ∧ ≥60% agreement ∧ cheaper skew ∧ no
      regression; thin data → static stays; tier names only, never model IDs;
      `handoff-model-guard.sh` enforcement unchanged.
- [ ] BL-020: `feature-implementation.md` exists, `issue-implementation.md`
      absent; canonical id resolves via file, old id via alias; OAuth fixture →
      predicate + impact-sweep evidence; small-ask confusable pair intact.
- [ ] BL-021: refactor fixture → pin-before/after + zero-legacy-caller sweep.
- [ ] BL-022: measurable → performance with before/after numbers; unmeasured →
      investigation (both observed).
- [ ] BL-023: forensics fixture → file loads, mechanism naming contract;
      reproducible defect still `bug-fix`; BL-018 destination resolves.
- [ ] BL-024: resume verifies state vs worktree, resumes at cursor; suspend
      record consumable; Codex advisory path honest.
- [ ] BL-025: verification fixture → verbatim check output + verdict; check asks
      spin no feature ceremony.
- [ ] BL-026: authoring → `yarn skill:audit`-clean discoverable skill; eval →
      scored fixture comparison + arm assignment.
- [ ] `platform.user.yaml` seeds all 7 playbooks; `ukit playbook list` shows 10
      builtins; `verify-release.mjs`/npm chain untouched.
- [ ] INDEX.md rows all `done`; BL-027..033 queued line present.

## §7 Global Constraints

- Mirrors: canonical `src/` ↔ `template_project/` pairs parity-locked; installed
  `.claude/` copies synced via `sync-installed-mirror.mjs` in the same commit;
  mirrors never import `src/`.
- `stop-coordinator.mjs` stays the single Stop authority; new fields additive +
  nullable; unknown fields tolerated both directions.
- Model roles stay provider-neutral (`lite|code|smart|vision` / `inherit-parent`)
  — measured tier maps never emit raw model IDs; `handoff-model-guard.sh`
  enforcement semantics unchanged.
- Decision plane stays shadow-class for new receipts (`tier-selection` logs A/B,
  never rewrites route fields before promotion gates pass).
- Playbook files keep shipped format: frontmatter `id:`+`lanes:`, ownership line,
  numbered steps, `Reply:` contract, `Ask the human` line, ≤~800 words.
- Codex honesty: `enforcement: advisory` where hooks can't fire; no `PROVEN LIVE`
  claims; PB-U04 hillclimb noted-deferred, not absorbed.
- Test framework: vitest (`yarn test tests/<file>`); `yarn test:handoff` only for
  `tests/handoff/**`. TDD mandatory: every task pastes RED then GREEN excerpts.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79); separation enforced via subagent + verification rerun.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: consolidated all shared-file edits (playbookRegistry twins,
taskRouting/route-task literals, platform.user.yaml, rename-fallout tests) into
TASK-C86-020 + TASK-C86-022 so wave-1 tasks stay file-disjoint; verified every
Target File on disk (new files marked); confirmed routing table already carries
all 15 rows + discriminators, FR-010 lane gaps (refactor/performance/
skill-evaluation/session-pickup) documented; `package.json` has no lint/
typecheck script (stated in §5); tests mapped via tests-map.json for `src/`
targets + path conventions for template/mirror targets; task-budget validator
run on all 8 files — target-file bullet counts consolidated to satisfy
maxTargetFiles (test files moved under §Test Files per template).
Known gaps: BL-019's "≥50 joined routes" fixture is seeded data, not 50 real
sessions (same caveat as C85's shadow corpus); the tier-map cache artifact is a
new derived-state file whose staleness contract is spec'd but only test-verified;
TASK-C86-024's consumer edits are "extend only where a gap exists" — the exact
state-verify receipt shape is executor-decided within the playbook contract;
unmeasured→investigation discriminator placement (row trigger vs path emit) is
executor's choice, contract pinned by test case 3.

## Plan Review Log

### Round 1 — 2026-09-28 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - All 8 BL rows → 8 tasks; every SPEC FR (001–010) maps to a task; test matrix rows all land in named test files; ≥1 happy + ≥2 distinct edge kinds per task confirmed. No gaps.

CONSISTENCY:
  - DEFECT (blocking as planned): TASK-C86-020 (wave 2) owns all 7 `platform.user.yaml` seeds including `user-playbook-performance`, but `template_user/playbooks/performance.md` ships only in TASK-C86-022 (wave 3). `buildPlan.js:209` throws on a selected item with a missing `sourceTemplate` → `runUserLayerPass` records `userLayer.error` → `tests/core/userLayerInstall.test.js:55,95,140` (`expect(result.userLayer.error).toBeNull()`) fails, breaking T-020's own verification AND the wave-2-boundary `yarn test`. The declared deps cover this only for wave-1 files; TASK-022 was explicitly excluded for file-ordering reasons, but the install semantics make it a real data dependency. FIX: move the `user-playbook-performance` manifest item (+ its `EXPECTED_ITEMS`/`userLayerInstall` assertions) to TASK-C86-022, or land `performance.md` in wave 1 and leave only the registry discriminator edit in wave 3.
  - Same root: PLAN §3 table lists T-020 deps as "TASK-C86-021..026" while TASK-022 is wave 3 — the task file itself lists 021,023,024,025,026 correctly; align §3 wording with whichever fix above is chosen.

CLARITY:
  - DEFECT (minor): PLAN §5 comment + §6 acceptance say "`ukit playbook list` shows all 11 builtin playbooks" — post-cycle builtin count is 10 `.md` files (4 existing − 1 renamed net-zero + 7 new); `verification-map.json` is not a playbook (`userPlaybooks.js:111` scans `.md` only). A literal "11" check would fail; restate as 10.
  - Otherwise clear: discriminator placements marked executor's-choice with the boundary test as contract; anchors verified on disk (`resolveDecisionFamilyStage` route-resolver.mjs:162, `PLAYBOOK_ID_ALIASES` registry:43, `MEASURABLE_RE` registry:330, `emitResumableRun` route-task.mjs:1980, `runtimeForensicsPresent` fixLoopEscalation.js:243, byte-identity pin userManifest.test.js:83).

SCOPE:
  - Wave-1 file sets verified disjoint against actual targets; consolidation rationale sound (alias/lane/manifest edits would otherwise put 8 tasks on the same files). Row-order safety checked: investigation (registry:125) precedes forensics/performance rows, so a new slowness trigger there is gated by `!s.forensicsSignal`/`!s.measurable` discriminators — no forensics theft. Note: `"the app feels slow"` currently routes performance via `slow` ∈ `MEASURABLE_RE`, so T-022's edge test is genuinely RED pre-change.

YAGNI:
  - none — SPEC §14 explicitly declines `WORKFLOW_POLICIES` literals for new files, `modelRoles` writes, and `/playbook` UI; measured tier stays shadow-class.

NOTES: Verified routing table has all 15 rows with claimed lane divergences (refactor/performance/skill-evaluation/session-pickup), all referenced test files exist, `package.json` has no lint/typecheck script (§5 N/A correct), and `yarn skill:audit`/`audit-skill.mjs` exists. One blocking consistency defect (wave-2 seed → wave-3 file) + one count nit; fix both before wave 1 starts.
