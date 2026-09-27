# SPEC — C87: playbook backlog phases 5–6 (BL-027..BL-033)

Cycle: C87 · Base: `main` · Date: 2026-09-28 · Written by handoff-planner (devin/swe-2).
Backlog source: `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` rows BL-027..BL-033 (full row text
is normative). Architecture contract: `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md`
("ARCH"); census: `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` ("CENSUS"). Predecessors:
C84 shipped BL-001..012; C85 shipped BL-013..018; C86 shipped BL-019..026 (tier selection,
feature-implementation rename, 7 playbook files, 15/15 routing-table rows verified live).

## 1. Problem and context

All 15 routing-table rows now resolve `playbookId`s, but five rows still land on the
`playbookLoad: missing` degrade because `template_user/playbooks/` ships 10 of the 15
files. The missing five are exactly C87's playbook items: `autonomous-run`,
`architecture-decision`, `migration`, `release`, `prototype`. In addition:

- The Agent-VM runtime (`src/core/agentRuntime/*` + `src/cli/commands/vm.js`) is
  `coded-not-wired` live (GTA §10): `ukit vm` exposes `list|show|status|shadow-run|
  evidence` over a stub `startFn`; no live `run` entry exists and the `off→shadow→
  canary→default` stage gate (`resolveDecisionRuntimeStage`, `promote()`) has no live
  caller to promote. BL-031 wires it — **evidence-gated**, never as a doc-pipeline
  replacement.
- Five release playbooks (PB-U13/14/17/18/23) sit deferred in CENSUS behind a single
  missing design: forge-CLI (`gh`) fallback semantics + a land-authorization boundary.
  BL-032 writes that contract doc so each deferred row can cite it.
- Three routing-table rows carry lane lists narrower than the ARCH §Work-Group Taxonomy
  lanes: `architecture-decision` has `['map-impact']` (ARCH: `map-impact, shared-edit`),
  `migration` has `['shared-edit']` (ARCH: `shared-edit, map-impact`), `autonomous-run`
  has `['shared-edit']` (ARCH: `shared-edit, map-impact`). Same drift class as C86
  FR-010; corrected verbatim this cycle.

## 2. Goals

- Five new playbook files in the shipped format (frontmatter `id:`+`lanes:`, ownership
  line, ordered steps, `Reply:` contract, `Ask the human` line, ≤~800 words), each wired
  so its routing-table row resolves a real file end-to-end: `autonomous-run`,
  `architecture-decision`, `migration`, `release`, `prototype`.
- Routing-table lanes corrected verbatim to ARCH rows 8/10/14 (registry + parity-locked
  mirror), and `platform.user.yaml` gains `user-playbook-*` seeds for all five new files.
- `ukit vm run` live entry behind the existing `decisionRuntime.vm` stage gate
  (`off→shadow→canary→default`), with three past handoff runs replayed through
  `vm shadow-run` and a recorded promote/no-promote verdict via `ukit vm evidence`.
- Release-cluster unblock contract doc (BL-032): per-engine capability matrix, `gh`/git
  fallback table, land-authorization boundary, hook-free enforcement story; all five
  CENSUS deferral rows updated to cite the contract by ID.
- Confusable-pair boundaries held: prototype vs architecture-decision, release ≠ handoff
  (release row stays `direct`), autonomous-run vs session-pickup.

## 3. Non-goals

- Replacing the doc-pipeline (handoff) with the VM live lane — BL-031 is evidence-gated;
  promotion happens only if the recorded replay evidence meets the stated bar.
- Implementing any of PB-U13/14/17/18/23 — BL-032 ships the contract doc they cite, not
  the playbooks themselves.
- `stop-coordinator.mjs` semantics changes — it stays the single Stop authority; BL-027's
  playbook only names it as the finish-predicate consumer (no second authority).
- `/playbook` UI, new user-facing settings, npm release chain itself, PB-U04 hillclimb,
  PB-U16 orchestrate, PB-U22 worktree-cleanup (CENSUS `defer` rows — unchanged).
- Authorizing land/publish actions from any automated path — irreversible writes keep
  the deterministic gate + explicit user authorization (ARCH §Safety Boundary).

## 4. User journeys

1. "Finish this backlog" (fresh, bounded goal) → `playbookId: autonomous-run`,
   `autonomous-run.md` loads (no missing degrade); work → verify → re-check-finish
   loops over the existing resumable machinery; phases checkpoint via the milestone
   format; ends with the finish condition verified or the escape hatch fired + named
   blocker. "Làm tiếp" with a resumable record still routes `session-pickup`
   (discriminator `!s.hasResumableRecord` splits the pair).
2. "Should we use A or B" → `architecture-decision`: constraints → compare → recorded
   decision with alternatives + falsifiable rationale; never silently resolves a fork
   by prototyping. "Try a spike / cheapest way to pick between A and B" → `prototype`:
   throwaway artifact + observed evidence, ends with the artifact marked
   disposable/promoted and no shipping/integration obligations.
3. "Move the sessions data to the new schema" → `migration`: pin → migrate →
   verify-on-target → rollback-demo; finish predicate requires BOTH target verification
   and a demonstrated rollback.
4. "Bump and publish X" → `release` on the maintainer lane, `path: direct` (never
   handoff-fullstack): version → `yarn test:release-core` → push+tag → gh release →
   npm dry-run → publish → three parity probes; unequal probes → report says
   "not shipped" verbatim.
5. Maintainer replays three archived handoff runs through `ukit vm shadow-run`, then
   reads `ukit vm evidence vm` → recorded promote/no-promote verdict; `ukit vm run`
   refuses at `off` and only executes at `canary`/`default` after evidence gates pass.

## 5. Functional requirements

- **FR-001 (BL-027): `autonomous-run.md`.** New file,
  `template_user/playbooks/autonomous-run.md`; `id: autonomous-run`,
  `lanes: [shared-edit, map-impact]` (post-FR-011 alignment). Content: bounded long
  goal → work → verify → re-check-finish loop over the existing resumable machinery
  (`resumable-run.mjs` record format); phase = checkpointed segment via the existing
  milestone format (`taskProgressGuard.js` Progress-entry contract); escape hatch fires
  `Escalate` with a named blocker; `stop-coordinator.mjs` named as the single Stop
  authority — the playbook must NOT instruct creating a second stop/finish authority.
  Finish predicate: finish condition verified, or escape hatch + named blocker.
- **FR-002 (BL-028): `architecture-decision.md`.** New file; `id:
  architecture-decision`, `lanes: [map-impact, shared-edit]` (ARCH row 8 verbatim —
  note ARCH order is map-impact first). Sequence: gather constraints → compare
  alternatives → record decision with alternatives + falsifiable rationale; explicit
  confusable-pair rule vs `prototype` (a recorded decision is required, not a spike).
- **FR-003 (BL-029): `migration.md`.** New file; `id: migration`, `lanes: [shared-edit,
  map-impact]` (ARCH row 10). Sequence: pin → migrate → verify-on-target →
  rollback-demo; finish predicate = target verified AND rollback demonstrated.
- **FR-004 (BL-030): `release.md` on the maintainer lane.** New file; `id: release`,
  `lanes: [review-release]` (ARCH row 15). Body names the mandatory ship chain exactly:
  version bump → `yarn test:release-core` → git push + tag → GitHub Release →
  `npm publish --dry-run` → `npm publish` → parity probes (`npm view
  @ngockhoale/ukit version`, `gh release list`, `git tag`); unequal probes → output
  says "not shipped" verbatim (PROJECT_IMPORTANT §4). The routing row stays
  `path: direct` — a release ask must never route `handoff` (asserted by test).
  This task also owns the cycle's shared-file consolidation (PLAN §3): the
  `platform.user.yaml` seeds for all five new playbooks + the FR-011 lane alignment +
  the registry-manifest test fallout.
- **FR-005 (BL-033): `prototype.md`.** New file; `id: prototype`, `lanes:
  [local-build]` (ARCH row 9). Disposable spike contract: state the design question →
  cheapest experiment → observed evidence → artifact marked disposable/promoted;
  explicitly no shipping/integration obligations; confusable-pair note that a fork
  needing a recorded decision routes `architecture-decision`.
- **FR-006 (BL-031): evidence-gated `ukit vm run` entry.** `src/cli/commands/vm.js`
  gains a `run` subcommand (added to `SUBCOMMANDS`/`OPERAND_SUBCOMMANDS`, usage text,
  dispatch) that executes a real plan through `VmEngine` (not the shadow `startFn`
  stub), gated identically on `decisionRuntime.vm`: `off` → typed refuse `stage_off`,
  exit 2, zero writes; `shadow` → typed refuse or shadow-only redirect (the live lane
  is `canary`/`default`-gated — executor picks the narrower refuse consistent with the
  stage semantics); `canary|default` → executes and appends one evidence record per run
  (same `.ukit/storage/agent-runtime/evidence/<key>.jsonl` sink as `shadow-run`).
  Evidence batch: three archived handoff runs (from `docs/AI_HANDOFF/archive/`) replayed
  through `vm shadow-run` vs the doc pipeline's recorded outcomes; promotion criterion
  recorded verbatim: live lane promotes ONLY if the VM catches ≥1 defect the doc
  pipeline missed OR cuts cycle time ≥25% at equal verdicts — otherwise stays shadow.
  `promote()` (`src/core/agentRuntime/promotion.js`) and `ukit vm evidence` print the
  verdict verbatim; the criterion constants may extend `PROMOTION_CRITERIA['vm']` or a
  dedicated comparison in the replay artifact (executor's choice, test-pinned).
- **FR-007 (BL-032): release-cluster unblock contract.** New doc
  `docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md` (contract id `RCC-01`) covering:
  (a) per-engine capability matrix (Claude Code / omp / Codex) for every step the five
  deferred playbooks need; (b) which steps are provider-API-dependent vs which fall
  back to `gh`/git over Bash; (c) the land-authorization boundary — irreversible writes
  (merge, publish, push-to-default) require explicit user authorization, deterministic
  enforcement, never model-assumed; (d) hook-free enforcement story per the BL-008
  advisory contract (`enforcement: advisory` on Codex). CENSUS
  (`docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md`) deferral rows PB-U13/14/17/18/23 each
  updated to cite `RCC-01`. Docs-only task — no product code.
- **FR-008: user-layer install seeds.** `manifests/platform.user.yaml` gains
  `user-playbook-autonomous-run`, `user-playbook-architecture-decision`,
  `user-playbook-migration`, `user-playbook-release`, `user-playbook-prototype` items
  (same `type: config`, `mergeStrategy: skip`, `packs: [core]` shape as the existing
  items); `tests/manifest/userManifest.test.js` `EXPECTED_ITEMS` updated in the same
  commit.
- **FR-009: routing-table lane alignment (ARCH rows 8/10/14).**
  `architecture-decision` → `[map-impact, shared-edit]`, `migration` → `[shared-edit,
  map-impact]`, `autonomous-run` → `[shared-edit, map-impact]` — in BOTH
  `src/index/playbookRegistry.js` and the mirror
  `template_project/.claude/ukit/index/playbook-registry.mjs`, parity-locked.

## 6. Fullstack scope

### Backend
- New `template_user/playbooks/{autonomous-run,architecture-decision,migration,release,
  prototype}.md`.
- Edited twins: `src/index/playbookRegistry.js` + `template_project/.claude/ukit/index/
  playbook-registry.mjs` (lane alignment only — no trigger/discriminator changes).
- Edited: `src/cli/commands/vm.js` (run subcommand); possibly
  `src/core/agentRuntime/promotion.js` (`PROMOTION_CRITERIA` entries — tighten only,
  never widen) and `src/core/agentRuntime/shadowRun.js` (only if replay needs an
  archive-plan source — prefer reusing `runShadowPlan` unchanged).
- Edited: `manifests/platform.user.yaml`; `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md`
  (contract citations only, no decision changes).
- New doc: `docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`.
### Database / schema / migrations
N/A — no schema. Evidence `.jsonl` rows reuse the existing evidence schema
(`shadowRun.js` `appendEvidence`/`readEvidence` — additive fields only if needed).
### API contract
`runVm({projectRoot, argv})` dispatch gains `run <planId>`; exit codes unchanged
(0/2/1). `promote(config, evidence)` signature unchanged.
### Frontend UI and state
N/A — CLI surfaces only (`ukit vm`, `ukit playbook`, `ukit doctor`).
### Integration
Router → playbook lazy-load cue (`playbookLoad` degrade cleared for the 5 rows);
manifest → user-layer install (`~/.ukit/playbooks/`); `decisionRuntime.vm` stage →
vm subcommand gate → evidence → `promote()`.
### Security and permissions
Land-authorization boundary is contract doc content (RCC-01); `vm run` at `off`/`shadow`
never executes writes. Playbook `Ask the human` lines stay.
### Performance
Playbook route adds ~1-3k tokens on matching routes only (lazy load). `vm run` adds
real supervisor/event-store spend — gated behind the evidence bar, per owner economics.
### Observability / logging
`vm` evidence records + `vm evidence` verdict print; route records gain nothing new
(`playbookId`/`playbookLoad` fields already exist).
### Deployment and rollback
`decisionRuntime.vm` stage rollback = set back to `off`/`shadow` (stage never
self-promotes; `promote()` rolls back on `evidence.rollback`/forbidden failure).

## 7. Data model

- Playbook frontmatter (unchanged format): `id:` + `lanes:` + ownership line.
- Route record: no schema change — `playbookId`, `workGroup`, `lane`, `path`,
  `playbookLoad` already exist.
- VM evidence row (existing schema, extended additively if needed): `{ planId,
  status, code, wallMs, qualityDelta?, costRatio?, forbidden?, docPipelineRef? }` —
  the BL-031 comparison artifact records per-run vm-vs-doc verdict/cycle-time pairs.
- `platform.user.yaml` items: `id`, `type: config`, `sourceTemplate`, `target`,
  `mergeStrategy: skip`, `packs: [core]` — identical shape to `user-playbook-bugfix`.

## 8. API contract

- `runVm({ projectRoot, argv })` — `run <planId>` subcommand; stage-off → stderr
  typed refuse + exit 2; live stages → `VmEngine` execution + evidence append.
- Consumed unchanged: `resolvePlaybookRoute({promptText, …})`,
  `promotionCriteriaFor(key)`, `promote(config, evidence)`,
  `runShadowPlan(...)`, `readEvidence(projectRoot, key)`,
  `resolveDecisionRuntimeStage(config, 'vm')`.

## 9. UI behavior

N/A — no user-facing UI. Surfaces: `ukit vm run|evidence|status`, `ukit playbook
list|show`, route state, `~/.ukit/playbooks/` seeds, `RELEASE_CLUSTER_CONTRACT.md`.

## 10. Edge cases

- Confusable pairs: resume-with-record → `session-pickup` not `autonomous-run`;
  "should we use A or B" → `architecture-decision` not `prototype` (discriminator
  `!s.disposable`); "try a spike" → `prototype`; "add changelog entry" →
  `small-feature` not `release` (`releaseAsk` split); release ask → `direct`, never
  `handoff` path.
- `vm run` at `decisionRuntime.vm: off` → typed refuse, exit 2, zero writes (fail-safe
  same as today); config unreadable → resolves `off` (loadConfig fail-safe posture).
- Promotion evidence insufficient (fewer than the required comparable runs, any noisy/
  forbidden run) → `promote()` returns non-promoting stage + verbatim reason; live lane
  stays shadow.
- Malformed playbook frontmatter → registry skip + doctor warn (existing path,
  asserted per new file).
- Manifest seed for a file that doesn't exist → `buildPlan` throws — the seed owner
  (TASK-C87-030) depends on all five file-owning tasks (PLAN §3 data dependency).
- Autonomous-run unbounded-loop failure: escape hatch + named blocker is the honest
  terminal; finish predicate unverified → never claims done.
- Codex: no hook surface → instruction-mediated playbook load, `enforcement:
  advisory`; RCC-01 records per-engine reality honestly (BL-008 contract).

## 11. Test matrix

| Surface | Cases | Test files |
|---|---|---|
| autonomous-run | fixture routes playbookId + file loads; loop/finish/escape contract; session-pickup pair stays split; no second stop authority | `tests/index/playbookAutonomousRun.test.js` (new) |
| architecture-decision | fixture routes + decision-record contract; prototype confusable pair; resumable/explanation boundaries | `tests/index/playbookArchitectureDecision.test.js` (new) |
| migration | fixture routes + pin/verify/rollback contract; refactor confusable pair (`!s.dataMove` holds both ways) | `tests/index/playbookMigration.test.js` (new) |
| release | fixture routes `direct` (not handoff); ship-chain contract + "not shipped" wording; small-feature confusable pair | `tests/index/playbookRelease.test.js` (new) |
| prototype | fixture routes + disposable-artifact contract; architecture-decision pair; feature-implementation pair | `tests/index/playbookPrototype.test.js` (new) |
| vm run + promotion | stage-off refuse; shadow-stage gate; evidence append; 3-replay comparison artifact; promote/no-promote verdict recorded | `tests/cli/vmCommand.test.js` (extend), `tests/core/agentRuntime/promotion.test.js`, `tests/core/agentRuntime/shadowRun.test.js` (extend if replay source added) |
| release-cluster contract | doc exists with required sections; per-engine matrix complete; all 5 CENSUS rows cite RCC-01 | `tests/docs/releaseClusterContract.test.js` (new) |
| install + lanes | 5 seeds valid + install; lanes match ARCH verbatim; parity locked | `tests/manifest/userManifest.test.js`, `tests/core/userLayerInstall.test.js`, `tests/index/playbookRegistry.test.js`, `tests/consistency/registryParity.test.js` (extend) |

## 12. Acceptance criteria

- All five rows resolve a real file (no `playbookLoad: missing`); after FR-008/009:
  `ukit playbook list` shows 15 builtins; `sync-installed-mirror --check` clean.
- BL-027: bounded-goal fixture → autonomous-run + loop contract; escape-hatch path
  produces named blocker; session-pickup boundary intact.
- BL-028/033: decision fixture → architecture-decision with alternatives + rationale;
  spike fixture → prototype; confusable pair holds in both directions.
- BL-029: migration fixture → pin/migrate/verify/rollback contract.
- BL-030: release fixture → `playbookId: release`, `path: direct`; ship-chain +
  parity-probe + "not shipped" wording in file; manifest seeds + lane alignment landed.
- BL-031: `vm run` entry exists, stage-gated; three-replay comparison artifact +
  `ukit vm evidence` verdict recorded (promote iff the stated bar is met, else shadow).
- BL-032: `RELEASE_CLUSTER_CONTRACT.md` present with all required sections; all five
  CENSUS deferral rows cite `RCC-01`; docs test green.
- INDEX rows all `done`; mirrors parity-locked; `yarn test` green at wave boundary.

## 13. Migration / upgrade steps

Additive only: new playbook files seeded via `mergeStrategy: skip` (existing user copies
untouched); lane-list edits are behavioral-neutral order/union corrections on registry
metadata; `vm run` is inert until `decisionRuntime.vm` is raised past `shadow` — an
operator act, never automatic. No user data migration.

## 14. Open questions and chosen defaults

- Shared `platform.user.yaml`/registry-twin edits → **consolidated under TASK-C87-030**
  (the release task already owns routing-review surface; same precedent as C86
  TASK-C86-020) so the six wave-1 tasks stay file-disjoint.
- `autonomous-run` stop authority → **no new consumer code**; the playbook names
  `stop-coordinator.mjs` as the existing single Stop authority and the resumable record
  + milestone format as the checkpoint machinery (extend-only-if-gap, executor decides
  within the test contract — same posture as C86 TASK-C86-024).
- `vm run` stage semantics → **`off` refuses; `shadow` is evidence-collection only;
  live execution requires `canary`/`default`** — matching `PROMOTION_STAGE_ORDER` and
  GAP M07 ("do NOT replace the doc pipeline").
- Promotion evidence source → **archived handoff runs** (`docs/AI_HANDOFF/archive/`)
  replayed through `vm shadow-run`, compared to recorded doc-pipeline outcomes — three
  runs, recorded artifact under `.ukit/storage/agent-runtime/evidence/` (test fixtures
  use temp projectRoots).
- Contract doc location → **`docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`, id `RCC-01`**
  — same directory as CENSUS, the doc the five deferral rows cite.
- New playbook builtin literals → **not added to `WORKFLOW_POLICIES`** (C86 §14
  precedent: playbooks ship file-only).
- BL-031 cost stance → **evidence first, spend after**: shadow replay is one bounded
  batch; live supervisor spend starts only post-promotion (owner economics rule).
- Codex release-cluster honesty → RCC-01 records provider-API vs `gh`-fallback per
  engine; no `PROVEN LIVE` claim rests on advisory-only enforcement (SPEC FR-012 rule
  from C84).

## 15. Review checklist

- [ ] Every FR has a task; every task carries Spec references back here.
- [ ] No same-wave file collisions (PLAN §3 ownership audit).
- [ ] ≥1 happy + ≥2 distinct edge kinds per task; regression/RED where applicable.
- [ ] All paths verified on disk or marked `(new)`; all verification commands real.
- [ ] Legacy sweep items resolved (C86 leftovers: none — 8/8 done + archived).
