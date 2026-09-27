# PLAN — C87: playbook backlog phases 5–6 (BL-027..BL-033)

Cycle: C87 · Base: `main` · Date: 2026-09-28 · Spec: `docs/AI_HANDOFF/SPEC.md`
Backlog source: `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` (BL-027..033), roadmap P5–P6.
Predecessors: C84 shipped BL-001..012; C85 shipped BL-013..018; C86 shipped BL-019..026.

## §1 Intent

Close the last playbook coverage gap and wire the Agent-VM live lane behind its
evidence gate. Today five routing-table rows resolve `playbookId`s whose files do not
exist — every such route lands on `playbookLoad: missing` — the `ukit vm` surface stops
at shadow replay with no live `run` entry, and five CENSUS-deferred release playbooks
have no fallback/authorization contract to cite. Success = each BL-027..033 acceptance
clause passes on real runs: fixture prompts for autonomous-run, architecture-decision,
migration, release, prototype route their `playbookId`, load a real file, and produce
their BL-row receipts; the three registry lane drifts (ARCH rows 8/10/14) are corrected
and parity-locked; `ukit vm run` exists stage-gated with a recorded three-replay
promote/no-promote verdict; `RELEASE_CLUSTER_CONTRACT.md` ships and all five CENSUS
deferral rows cite `RCC-01`.

## §2 Scope

**In scope:** BL-027..BL-033 exactly — 5 playbook files, routing-table lane alignment
(3 rows × 2 twins), 5 `platform.user.yaml` seeds + manifest/install test fallout, `ukit
vm run` stage-gated entry + evidence-replay comparison + recorded promotion verdict,
`RELEASE_CLUSTER_CONTRACT.md` + 5 CENSUS citation edits, tests per task, mirror sync.

**Out of scope (explicit):** implementing PB-U13/14/17/18/23 themselves (BL-032 ships
the contract they cite, not the playbooks); replacing the doc pipeline with the VM
live lane (evidence-gated only); `stop-coordinator.mjs` second-authority semantics;
`/playbook` UI; new user-facing settings; npm release chain execution; PB-U04
hillclimb / PB-U16 orchestrate / PB-U22 cleanup (CENSUS `defer` rows — unchanged).
Phase-0 sweep: C86 closed 8/8 approved + archived; no stale task records; no
`docs/TASKS.md`; `git status` shows only `RUN.md` cursor mutation. No legacy items to
fold in.

**Wave-file constraint:** two tasks in the same wave may not modify the same file.
Audit (§3): `playbookRegistry.js`(+mirror), `platform.user.yaml`,
`userManifest.test.js`, `userLayerInstall.test.js`, `playbookRouting.test.js` are
cycle-shared → consolidated under TASK-C87-030 (same precedent as C86 TASK-C86-020).
`tests/cli/vmCommand.test.js`, promotion/shadowRun tests are T-031-private.
`PSTACK_PLAYBOOK_CENSUS.md` is T-032-private.

## §3 Approach

**Task map (BL → TASK):**

| TASK | BL | Title | Deps | Files (owned) |
|---|---|---|---|---|
| TASK-C87-027 | BL-027 | autonomous-run playbook | none | `template_user/playbooks/autonomous-run.md` (new), `tests/index/playbookAutonomousRun.test.js` (new) |
| TASK-C87-028 | BL-028 | architecture-decision playbook | none | `template_user/playbooks/architecture-decision.md` (new), `tests/index/playbookArchitectureDecision.test.js` (new) |
| TASK-C87-029 | BL-029 | migration playbook | none | `template_user/playbooks/migration.md` (new), `tests/index/playbookMigration.test.js` (new) |
| TASK-C87-030 | BL-030 | release playbook + shared consolidation | TASK-C87-027, -028, -029, -033 | `template_user/playbooks/release.md` (new), `src/index/playbookRegistry.js` + `template_project/.claude/ukit/index/playbook-registry.mjs`, `manifests/platform.user.yaml`, `tests/index/playbookRelease.test.js` (new), `tests/manifest/userManifest.test.js`, `tests/core/userLayerInstall.test.js`, `tests/index/playbookRegistry.test.js`, `tests/index/playbookRouting.test.js`, `tests/consistency/registryParity.test.js` |
| TASK-C87-031 | BL-031 | evidence-gated `ukit vm run` + promotion verdict | none | `src/cli/commands/vm.js`, `src/core/agentRuntime/promotion.js` (criteria only if needed), `src/core/agentRuntime/shadowRun.js` (only if replay needs it), `tests/cli/vmCommand.test.js`, `tests/core/agentRuntime/promotion.test.js`, `tests/core/agentRuntime/shadowRun.test.js` |
| TASK-C87-032 | BL-032 | release-cluster unblock contract (RCC-01) | none | `docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md` (new), `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md`, `tests/docs/releaseClusterContract.test.js` (new) |
| TASK-C87-033 | BL-033 | prototype playbook | none | `template_user/playbooks/prototype.md` (new), `tests/index/playbookPrototype.test.js` (new) |

**Waves:** `wave 1: T-027 T-028 T-029 T-031 T-032 T-033 (6 parallel) | wave 2: T-030`.

Same-wave file sets are disjoint: wave-1 tasks own only their new `.md`/doc + per-item
test file (T-031 owns the vm/promotion surface, T-032 owns docs+CENSUS). T-030 is wave
2 because its manifest seeds stat all four wave-1 playbook files (install data
dependency — `buildPlan` throws on a missing `sourceTemplate`, same failure class C86
round-1 review caught) AND it owns the cycle's shared registry/manifest edits.

**Why the consolidation (recorded dependency justifications):**
- The routing table already contains all 15 rows, so the playbook tasks need no
  registry edit *except* lane alignment (FR-009) — which would put T-027/028/029 all
  on `playbookRegistry.js`+mirror and every file task + T-030 on
  `platform.user.yaml`. Consolidating in T-030 buys a wave-1 width of 6.
- T-030's verification (`userManifest`/`userLayerInstall`) stats the playbook files,
  so it depends on T-027/028/029/033 — a data dependency, not ordering preference.
- T-031/T-032 are BL-031/BL-032 self-contained surfaces; BL-031's `Depends-on:
  BL-015` and BL-032's `Depends-on: BL-008` were satisfied in C85 — both are wave-1.

**Demotions/merges:** none — 7 BL rows → 7 tasks, no merges, no needs_breakdown.

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | "finish this backlog" fixture | `playbookId: autonomous-run`, `path: direct`, file resolves (no missing degrade); loop = work→verify→re-check; finish predicate + escape hatch + no-second-stop-authority contract (T-027) |
| happy | "should we use A or B" fixture | `architecture-decision` routes; file contract = constraints→compare→recorded decision + alternatives + falsifiable rationale (T-028) |
| happy | "move the sessions data to the new schema" fixture | `migration` routes; pin→migrate→verify→rollback-demo contract (T-029) |
| happy | "bump and publish X" fixture | `release` routes on `path: direct` (never `handoff`); ship-chain + 3 parity probes + "not shipped" verbatim (T-030) |
| happy | "try a spike to pick between A and B" fixture | `prototype` routes; disposable-artifact + no-ship-obligation contract (T-033) |
| happy | `vm run` at `canary`/`default` | executes via real `VmEngine` path + appends evidence row; 3 archived-run shadow replays produce comparison artifact + recorded verdict (T-031) |
| happy | RCC-01 doc | exists; sections: capability matrix ×3 engines, provider-API vs `gh`/git fallback table, land-authorization boundary, hook-free enforcement; all 5 CENSUS rows cite `RCC-01` (T-032) |
| edge (boundary) | resume ask WITH resumable record | `session-pickup`, NOT `autonomous-run` (`s.hasResumableRecord` discriminator) (T-027) |
| edge (confusable pair) | "should we use A or B" vs "try a spike" | architecture-decision vs prototype split both directions (`!s.disposable`) (T-028/T-033) |
| edge (confusable pair) | "add changelog entry" vs "publish it" | small-feature vs release (`releaseAsk`) (T-030) |
| edge (confusable pair) | "extract retry logic" vs "move sessions table" | refactor vs migration (`dataMove` signal both directions) (T-029) |
| edge (capability) | `vm run` at `off` and at `shadow` | typed refuse `stage_off`, exit 2, zero writes under `.ukit/storage/agent-runtime/`; shadow stage does not execute live (T-031) |
| edge (malformed) | each new playbook frontmatter missing `lanes:`/`id:` | registry marks `frontmatterValid: false` + doctor-warn shape; route degrades mode-only (each file task) |
| edge (missing data) | promotion evidence < required comparable runs / noisy run | `promote()` returns non-promoting stage + verbatim reason; live stays shadow (T-031) |
| regression | handoff-cycle trigger ask | "run the handoff pipeline" still routes `path: handoff`, `playbookId: null` — release/autonomous rows must not steal it (T-030) |
| parity | registry canonical↔mirror lane edits | `tests/consistency/registryParity.test.js` green; `sync-installed-mirror --check` clean (T-030) |

## §5 Verification

Per-task commands live in each TASK file (scoped per RULES test-selection: tests-map
entries for `src/` targets — `vm.js` maps to `tests/cli/vmCommand.test.js`,
`promotion.js`→promotion tests, `shadowRun.js`→shadowRun tests, `playbookRegistry.js`
→registry tests; path conventions for `template_user/`/`docs/` targets). Cycle-level:

```bash
yarn test                                          # wave-boundary regression net
yarn test:release-core                             # release-core floor
node scripts/install/sync-installed-mirror.mjs --check   # zero mirror drift
node bin/ukit playbook list                        # 15 builtin playbooks enumerate
node .claude/ukit/index/route-task.mjs "finish this backlog"  # playbookId cue
node bin/ukit vm status                            # stage + evidence counts honest
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-C87-0NN.md  # planner gate
```

Lint/typecheck: **N/A** — `package.json` defines no `lint`/`typecheck`/`tsc` script;
the correctness surface is vitest + parity/consistency tests + mirror `--check`
(verified against `package.json` scripts, same as C84/C85/C86).

## §6 Acceptance

- [ ] §4 table green on `yarn test`; every touched canonical↔mirror pair
      parity-locked; `sync-installed-mirror --check` clean.
- [ ] BL-027: bounded-goal fixture → `playbookId: autonomous-run` + file load;
      loop/finish/escape-hatch contract; `session-pickup` boundary intact; single
      Stop authority (`stop-coordinator.mjs`) — no second.
- [ ] BL-028: decision fixture → `architecture-decision` + recorded-decision
      contract; prototype pair holds (`!s.disposable` both ways).
- [ ] BL-029: migration fixture → pin/migrate/verify/rollback contract; refactor
      pair holds (`dataMove`).
- [ ] BL-030: release fixture → `release` on `path: direct` (never `handoff`);
      ship-chain + parity-probe + "not shipped" verbatim; all 5 manifest seeds land;
      ARCH rows 8/10/14 lanes corrected + parity-locked.
- [ ] BL-031: `ukit vm run` stage-gated (off→refuse/exit 2/zero writes; live only at
      canary|default); 3 archived-run replays → comparison artifact + `ukit vm
      evidence` verdict recorded; promote iff VM catches ≥1 defect doc missed OR
      ≥25% cycle-time cut at equal verdicts — else stays shadow.
- [ ] BL-032: `RELEASE_CLUSTER_CONTRACT.md` (RCC-01) ships all required sections;
      PB-U13/14/17/18/23 CENSUS rows each cite RCC-01; docs test green.
- [ ] BL-033: spike fixture → `prototype` + disposable-artifact contract;
      architecture-decision pair holds.
- [ ] `platform.user.yaml` seeds all 5 playbooks; `ukit playbook list` shows 15
      builtins; INDEX.md rows all `done`.

## §7 Global Constraints

- Mirrors: canonical `src/` ↔ `template_project/` pairs parity-locked; installed
  `.claude/` copies synced via `sync-installed-mirror.mjs` in the same commit;
  mirrors never import `src/`.
- `stop-coordinator.mjs` stays the single Stop authority; new fields additive +
  nullable; unknown fields tolerated both directions.
- Playbook files keep shipped format: frontmatter `id:`+`lanes:`, ownership line,
  numbered steps, `Reply:` contract, `Ask the human` line, ≤~800 words.
- Agent-VM: `decisionRuntime.vm` stage gate is fail-safe (unreadable config → `off`;
  `off` → typed refuse, exit 2, zero writes); the live lane never replaces the doc
  pipeline; `promote()` is the only stage-advance mechanism.
- Authorization is deterministic: irreversible writes (merge/publish/push-to-default)
  require explicit user authorization — never model-assumed (ARCH §Safety Boundary,
  RCC-01 contract).
- Codex honesty: `enforcement: advisory` where hooks can't fire; no `PROVEN LIVE`
  claims on instruction-mediated paths.
- Test framework: vitest (`yarn test tests/<file>`); `yarn test:handoff` only for
  `tests/handoff/**`. TDD mandatory: every task pastes RED then GREEN excerpts.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79); separation enforced via subagent + verification rerun.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: consolidated all shared-file edits (playbookRegistry twins lane
alignment, platform.user.yaml seeds, manifest/install test fallout) into TASK-C87-030
so wave-1 tasks stay file-disjoint — same precedent as C86 TASK-C86-020, and the
C86 review's wave-2-seed→wave-3-file failure is designed out by making T-030 depend
on ALL four file-owning wave-1 tasks; verified every Target File on disk (new files
marked); confirmed routing table already carries all 15 rows and exactly 3 lane
drifts (ARCH 8/10/14); confirmed `vm.js` currently has 5 subcommands with no `run`
entry and `tests/cli/vmCommand.test.js` exists (extend, not create); `package.json`
has no lint/typecheck script (stated in §5); task-budget validator run on all 7
files — T-030/T-031 initially exceeded maxTargetFiles, fixed by grouping related
edits under consolidated bullets (test files listed under §Test Files per
template); final verdicts: 7/7 `ok`.
Known gaps: BL-031's "three past handoff runs" replay uses archive summaries as the
doc-pipeline side of the comparison — archive task files carry verdicts but not
cycle-time telemetry, so the ≥25%-time-cut arm may evaluate to `insufficient-data`
on real replays (recorded honestly, not fabricated); whether `shadow` stage should
refuse `vm run` vs redirect to shadow-run is left executor's-choice, pinned by the
stage-gate test contract; BL-027's checkpoint claim rests on the existing
resumable-run + milestone machinery — the test asserts the playbook names them, not
that a live multi-hour run completes.

## Plan Review Log

### Round 1 — 2026-09-28 · devin/swe-2
Status: Approved

COMPLETENESS:
  - none — all 7 BL rows (BL-027..033) map 1:1 to TASK-C87-027..033; every
    acceptance clause traced: BL-027 loop/finish/escape + single Stop authority
    (FR-001), BL-028 decision+alternatives+falsifiable rationale (FR-002),
    BL-029 conjunctive target-verified AND rollback-demonstrated (FR-003),
    BL-030 ship chain + 3 parity probes + "not shipped" verbatim + `path: direct`
    (FR-004), BL-031 stage-gated `vm run` + 3-replay comparison + verbatim
    promotion bar (FR-006), BL-032 RCC-01 sections + 5 CENSUS citations (FR-007),
    BL-033 disposable-artifact contract (FR-005). Shared consolidation FR-008/009
    explicitly owned by T-030. Every task ≥5 test cases incl. ≥2 edge kinds.
CONSISTENCY:
  - none — wave sets verified disjoint: wave-1 tasks own only their new file +
    own test file (T-031 vm/promotion/shadowRun surface, T-032 CENSUS+doc);
    T-030 wave-2 data-dep on all four wave-1 file-owners is correct (manifest
    `buildPlan` stats `sourceTemplate`; seeds for all 5 files incl. release.md).
    Registry drift claims verified exact on disk: `architecture-decision` =
    `['map-impact']` (src:169/mirror:169), `migration` = `['shared-edit']`
    (:186), `autonomous-run` = `['shared-edit']` (:219) — all need FR-009 union
    to ARCH rows 8/10/14 verbatim (map-impact first for row 8 confirmed).
CLARITY:
  - none blocking — `vm run` shadow-stage semantics (refuse vs redirect) is
    deliberately executor-choice but test-pinned (T-031 case 5 + SPEC §14); the
    promotion bar and 3-replay evidence source are verbatim. Archive cycle-time
    telemetry thinness is recorded honestly in the self-audit, not hidden.
SCOPE:
  - none — 7 BL rows → 7 tasks, no merges; explicit out-of-scope list matches
    the backlog's defer rows (PB-U04/13/14/16/17/18/22/23 untouched; CENSUS
    citations don't flip any `defer` decision — T-032 case 5 pins this).
YAGNI:
  - none — every new file is a named BL-row deliverable; `vm run` reuses the
    existing stage gate/evidence sink/`promote()`; conditional edits to
    promotion.js/shadowRun.js are tighten-only-if-needed, not speculative.

NOTES: All anchors verified on disk — 10/15 playbook files ship (5 missing =
exactly C87's set), `vm.js` has 5 subcommands with `refuseStageOff()` at :69,
`PROMOTION_STAGE_ORDER` = off→shadow→canary→default, all 5 verification-map
keys exist, CENSUS rows at :359/:382/:462/:484/:599 carry `defer` with no
RCC-01 cite yet, `package.json` has no lint/typecheck script (§5 N/A claim
correct), module paths are `.claude/ukit/runtime/{resumable-run,stop-coordinator}.mjs`
(task files name modules, not paths — fine). Mirror lane values are
parity-identical to canonical, so FR-009 edits both twins as stated.
