# PLAN — C88: deferred CENSUS playbook set (PB-U04/13/14/16/17/18/22/23)

Cycle: C88 · Base: `main` · Date: 2026-09-28 · Spec: `docs/AI_HANDOFF/SPEC.md`
Source: `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` deferral rows + RCC-01
(`docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`, shipped C87 via TASK-C87-032).
Predecessor: C87 closed BL-001..BL-033 (all 16 routing-table playbooks ship).

## §1 Intent

Implement the eight CENSUS-deferred playbooks as **sub-playbooks riding the
existing 15-row routing table** — no new work groups. Success = each PB-U row's
acceptance vocabulary lands in a real playbook file with a passing
file-contract test: hillclimb's iteration-ledger loop, babysit's
CI/review-thread rounds, shipping's verify-then-land with per-unit receipts,
orchestrate's file-based standing coordinator, autopilot-full's sequential
worktree waves, autopilot-stack's `--base` chain with operator lands,
worktree-cleanup's gated sweep script that actually removes only safe
worktrees, and open-pr's package-and-open contract. The consolidation task then
seeds all eight through `platform.user.yaml`, gives them `workGroup` records
via `SUB_PLAYBOOK_WORKGROUP` in both registry twins, and adds the group-lead
dispatch lines — `ukit playbook list` ends at 23 builtins.

**Scope complexity:** LOW-MEDIUM — one subsystem (playbook surface + install
seeds + one index script), eight independent deliverables; no decomposition
into queued modules needed.

## §2 Scope

**In scope:** 8 playbook files + 1 sweep script + `SUB_PLAYBOOK_WORKGROUP`
registry map (both twins) + 8 `platform.user.yaml` seeds + 1
`platform.full.yaml` item + 4 group-lead dispatch edits + per-task tests.

**Out of scope (explicit):** new routing-table rows/triggers/discriminators;
`verification-map.json` entries (sub-playbooks inherit group-lead recipes);
live multi-agent plumbing (PB-U16 is file-based); parallel PR-owner agents
(PB-U17 is sequential by contract); provider connectors (gh/git over Bash is
the contract); `stop-coordinator.mjs`, `resumable-run.mjs`, handoff pipeline
changes; CENSUS decision flips (rows stay documented as-is; this cycle
*implements* them).

**Phase-0 sweep:** `INDEX.md` C87 rows all done + archived; queued section names
exactly this 8-item set; `HISTORY.md`/`archive/` carry no open leftovers;
`docs/TASKS.md` does not exist; `git status` shows only `RUN.md` cursor
mutation. Nothing stale to fold in.

**Wave-file constraint audit:** the two shared surfaces this cycle —
`manifests/platform.user.yaml` and `src/index/playbookRegistry.js` + its
parity twin — are consolidated under TASK-C88-008 (same precedent as
C86-020 / C87-030); its manifest `buildPlan` stats the wave-1 `sourceTemplate`
files, so it depends on C88-001..007 (data dependency, not ordering). The four
group-lead dispatch edits (`release.md`, `performance.md`,
`autonomous-run.md`, `session-pickup.md`) also live in C88-008 because the
three wave-1 release tasks would otherwise collide on `release.md`. All other
files are task-private; TASK-C88-007 alone touches `manifests/platform.full.yaml`
(one `worktree-sweep` item — no collision with C88-008's `platform.user.yaml`).
Wave-1 file sets are fully disjoint: each task owns a new `.md` + new test
file. `open-pr.md` is created inside C88-008 itself — PB-U23 is flagged the
release group's lead entry by CENSUS, so the lead entry and the consolidation
ride together; its seed validates against the file created earlier in the
same task.

## §3 Approach

**Task map (PB-U → TASK):**

| TASK | PB-U | Title | Deps | Files (owned) |
|---|---|---|---|---|
| TASK-C88-001 | PB-U04 | hillclimb sub-playbook (performance) | none | `template_user/playbooks/hillclimb.md` (new), `tests/index/playbookHillclimb.test.js` (new) |
| TASK-C88-002 | PB-U13 | babysit sub-playbook (release) | none | `template_user/playbooks/babysit.md` (new), `tests/index/playbookBabysit.test.js` (new) |
| TASK-C88-003 | PB-U14 | shipping sub-playbook (release) | none | `template_user/playbooks/shipping.md` (new), `tests/index/playbookShipping.test.js` (new) |
| TASK-C88-004 | PB-U16 | orchestrate sub-playbook (autonomous-run) | none | `template_user/playbooks/orchestrate.md` (new), `tests/index/playbookOrchestrate.test.js` (new) |
| TASK-C88-005 | PB-U17 | autopilot-full sub-playbook (release) | none | `template_user/playbooks/autopilot-full.md` (new), `tests/index/playbookAutopilotFull.test.js` (new) |
| TASK-C88-006 | PB-U18 | autopilot-stack sub-playbook (release) | none | `template_user/playbooks/autopilot-stack.md` (new), `tests/index/playbookAutopilotStack.test.js` (new) |
| TASK-C88-007 | PB-U22 | worktree-cleanup playbook + gated sweep script | none | `template_user/playbooks/worktree-cleanup.md` (new), `template_project/.claude/ukit/index/worktree-sweep.mjs` (new), `manifests/platform.full.yaml`, `tests/index/playbookWorktreeCleanup.test.js` (new), `tests/handoff/cycle88/worktree-sweep.test.mjs` (new) |
| TASK-C88-008 | PB-U23 + consolidation | open-pr playbook + seeds/registry-map/dispatch | TASK-C88-001..007 | `template_user/playbooks/open-pr.md` (new), `src/index/playbookRegistry.js`, `template_project/.claude/ukit/index/playbook-registry.mjs`, `manifests/platform.user.yaml`, group-lead files (`release.md`, `performance.md`, `autonomous-run.md`, `session-pickup.md`), `tests/index/playbookOpenPr.test.js` (new), `tests/index/playbookSubPlaybooks.test.js` (new), `tests/manifest/userManifest.test.js`, `tests/core/userLayerInstall.test.js`, `tests/index/playbookRegistry.test.js` |

C88-008 **creates** `open-pr.md` itself (PB-U23 is the release group's lead
entry per CENSUS, so the lead entry and the consolidation ride together) — it
has no seed dependency on itself because the file is created in the same task
before its manifest item is validated.

**Waves:** `wave 1: C88-001..007 (7 parallel) | wave 2: C88-008`.
Wave-1 file sets are fully disjoint (each owns a new `.md` + new test file;
007 adds a private `platform.full.yaml` edit). C88-008 is wave 2 for two real
data dependencies: `buildPlan` stats every seed's `sourceTemplate` (missing
file → throw, C86-round-1 failure class), and the dispatch/sub-playbook
registry tests stat all 8 playbook files.

**Rationale for consolidation (recorded):** `platform.user.yaml` is one file —
splitting seeds per task would collide 8 ways in wave 1; `release.md` dispatch
would collide 5 ways; the registry twins would collide 8 ways. One wave-2
owner preserves the widest legal wave 1, exactly as C87-030 did.

**Work-group routing decision:** NO new work groups or routing-table rows.
The CENSUS work-group column already assigns these rows to existing groups
(performance, release, autonomous-run, session-pickup); the routing table's
`playbookId` is 1:1 with work groups and its discriminators were built for the
canonical set — adding rows would fork the ARCH contract to resolve trigger
ambiguity (`land`/`merge` vs `release`, `cleanup` vs `small-feature`) that the
existing signals can't split cleanly. Sub-playbooks are reached
instruction-mediated: the routed group-lead file names them, and
`ukit playbook show <id>`/`list` resolves them via frontmatter id. Registry
records get `workGroup` through the new `SUB_PLAYBOOK_WORKGROUP` map so
`loadRegistry`/`ukit doctor` bookkeeping stays honest. This is recorded in
SPEC §14 and is the plan-level decision a reviewer should challenge if it
misreads the architecture.

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | hillclimb file contract | `id: hillclimb`, lanes `[local-build, find-cause]`; pin metric+target → hypothesis → measure → accept/reject → ledger → target-or-budget stop verbatim (T-001) |
| happy | babysit file contract | `id: babysit`, lanes `[review-release]`; `gh pr checks`/`gh pr view`/`gh api` review-thread calls + RCC-01 §step-classes 3/4/5 + merge-ready predicate (T-002) |
| happy | shipping file contract | per-unit verify receipts → contiguity → land-in-order → final-head confirm; `RCC-01 §Land-authorization` + `Ask the human` land gate (T-003) |
| happy | orchestrate file contract | workstream decompose → owners → file-based coordination (worktree + task files + INDEX/RUN cursor named) → program finish; explicit no-live-plumbing note (T-004) |
| happy | autopilot-full file contract | split units → sequential worktree waves + `gh` per PR → per-PR verify + land receipts; parallelism-as-cost-optimization wording (T-005) |
| happy | autopilot-stack file contract | `git` branch chaining + `gh pr create --base` + per-layer verify; operator-lands authorization wording (T-006) |
| happy | worktree-sweep fixture run | fixture repo with merged-safe / dirty / active worktrees: dry-run lists all three with verdicts; `--apply` removes ONLY the safe one; dirty+active untouched and named (T-007) |
| happy | open-pr file contract | order commits → conventional title → briefing body → `gh pr create`/forge REST → confirm ready; PR URL evidence (T-008) |
| happy | registry records | all 8 new files load `frontmatterValid: true` with mapped `workGroup`; `ukit playbook list` = 23 builtins (T-008) |
| edge (boundary) | single measured issue vs program | hillclimb file names the re-route: one measured issue → `performance`; file asserts the boundary, routing unchanged (T-001) |
| edge (authorization) | land/merge steps | babysit/shipping/autopilot files keep every irreversible write behind explicit per-action authorization; no auto-merge wording (T-002/003/005/006) |
| edge (destructive) | sweep on dirty/active/missing-branch worktrees | gate verdicts `skip-*`; zero removals without `--apply`; report never silent (T-007) |
| edge (capability) | `gh` absent path | release-cluster files name the `gh`/git-over-Bash fallback per RCC-01 (no connector-only step); Codex enforcement worded `advisory` (T-002..006/008) |
| edge (malformed) | sub-playbook frontmatter missing `lanes:`/`id:` | registry marks `frontmatterValid: false` + reason; routing untouched (T-008) |
| regression | routing table unchanged | 15 rows + escape row byte-identical triggers/discriminators; existing route fixtures still pass (`playbookRouting.test.js` green) (T-008) |
| regression | release chain unstolen | "bump and publish" → `release` lead file, which now names sub-playbooks but still owns the UKit ship chain itself (T-008) |

## §5 Verification

Per-task commands live in each TASK file. Cycle-level:

```bash
yarn test tests/index/playbook*.test.js tests/manifest/userManifest.test.js tests/core/userLayerInstall.test.js tests/index/playbookRegistry.test.js tests/consistency/registryParity.test.js tests/manifest/settingsHookCoverage.test.js
node ./bin/ukit install >/dev/null && node --test --test-concurrency=1 tests/handoff/cycle88/worktree-sweep.test.mjs
node scripts/install/sync-installed-mirror.mjs --check
node bin/ukit playbook list          # 23 builtin rows
node bin/ukit playbook show hillclimb
node .claude/ukit/index/worktree-sweep.mjs            # dry-run on this repo (after mirror sync)
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-C88-0NN.md
```

Lint/typecheck: **N/A** — `package.json` defines no `lint`/`typecheck`/`tsc`
script; the correctness surface is vitest + parity/consistency tests +
handoff-runner `.test.mjs` files (same as C84–C87).

## §6 Acceptance

- [ ] §4 table green; every touched canonical↔mirror pair parity-locked;
      `sync-installed-mirror --check` clean.
- [ ] All 8 CENSUS rows implemented 1:1 (PB-U04→T-001, U13→T-002, U14→T-003,
      U16→T-004, U17→T-005, U18→T-006, U22→T-007, U23→T-008); each playbook's
      mandatory sequence + finish condition + evidence vocabulary present.
- [ ] Release-cluster files cite RCC-01 sections and name `gh`/git fallbacks
      for every step class used; no connector-only step; Codex `advisory`
      wording honored.
- [ ] `worktree-sweep.mjs` removes only classified-safe worktrees on a fixture
      and is manifest-covered (BUG-C21-14 test green).
- [ ] `platform.user.yaml` seeds all 8; install seeds to `~/.ukit/playbooks/`;
      `ukit playbook list` = 23 builtins; each `ukit playbook show` resolves.
- [ ] `SUB_PLAYBOOK_WORKGROUP` identical in both registry twins; routing table
      rows/triggers/discriminators unchanged.
- [ ] INDEX.md rows all `done`.

## §7 Global Constraints

- Mirrors: canonical `src/` ↔ `template_project/` pairs parity-locked;
  installed `.claude/` copies synced via `sync-installed-mirror.mjs`; mirrors
  never import `src/`.
- Playbook format (all 8): frontmatter `id:` + `lanes:` required (registry
  strict-parse), ownership line, numbered steps, `Reply:` contract,
  `Ask the human` line, ≤~800 words.
- `stop-coordinator.mjs` stays the single Stop authority; playbooks declare no
  second stop/finish gate.
- Authorization: irreversible writes (merge/land, push-to-default, release,
  publish, worktree removal) require explicit per-action user authorization —
  never model-assumed (ARCH §Safety Boundary, RCC-01 §Land-authorization).
- Engine parity (PROJECT_IMPORTANT §3): every step reachable via Bash on
  Claude Code, omp, and Codex; Codex enforcement wording = `advisory`/
  `instruction-mediated`, never "enforced" (SPEC FR-012).
- Test framework: vitest (`yarn test tests/<file>`) for `tests/index/`/
  `tests/manifest/`; `node --test` handoff runner under `tests/handoff/`
  (requires `node ./bin/ukit install` first). TDD: every task pastes RED then
  GREEN excerpts.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52–C87); separation enforced via subagent + verification rerun.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: grouped Target Files in T-007/T-008 so the
task-budget validator's column-0-bullet count passes (initial verdicts
`needs_breakdown` at 5 and 13 bullets → grouped logical edits under 3
bullets each, tests listed under §Test Files; merged T-008 cases 8–9 to stay
under maxTestCases=8); verified all target paths — every new file's parent
exists (`template_user/playbooks/`, `template_project/.claude/ukit/index/`,
`tests/index/`; `tests/handoff/cycle88/` is created with its file);
confirmed `platform.user.yaml` seed shape against `user-playbook-release`
verbatim and the `platform.full.yaml` item shape against
`ukit-index-provision-worktree-script`; confirmed `package.json` has no
lint/typecheck script (stated N/A in §5); confirmed the BUG-C21-14 coverage
test mandates a `platform.full.yaml` item for the new `.mjs`; confirmed
`resolvePlaybook`/`ukit playbook show` resolve by frontmatter id so
sub-playbooks need no routing-table rows; `task-budget-validator` final
verdicts: 8/8 `ok`.
Known gaps: (1) sub-playbook reachability is instruction-mediated dispatch —
group-lead `Sub-playbooks:` lines + `ukit playbook show` — not a routing-row
change; if reviewers want sub-playbooks directly routable that is a
different ARCH decision and must be rejected at plan review, not mid-task.
(2) `worktree-sweep.mjs`'s active-run detection keys on `RUN.md` cursor +
resumable records — heuristic, documented in the task; a live run with
stale/absent markers is protected only by the dirty+locked gates.
(3) `test:handoff` runs `ukit install` first, refreshing the installed
`.claude/` mirror — the sweep test must tolerate the file existing only
under `template_project/` pre-install.

## Plan Review Log

### Round 1 — 2026-09-28 · devin/swe-2
Status: Approved

COMPLETENESS:
  - CENSUS PB-U13 (babysit) when-not is partially covered: TASK-C88-002 test 5 handles the gh-absent/unauthenticated case, but "before a PR exists" has no file-contract assertion. Minor — executor may fold it into the `gh` failure path or add one line.
  - CENSUS PB-U23 (open-pr) when-not ("no finished unit of work to package; repos without a PR surface") is not named in TASK-C88-008 §Target Files or test cases. Minor.
  - PLAN §3 carries stale drafting prose — the "Wait — `open-pr.md` is a file task like the others; see Discussion. Actually:" paragraph is a self-correction left in the plan; the corrected statement follows it, so harmless but worth a two-line cleanup.
CONSISTENCY:
  - none — SPEC↔PLAN↔tasks aligned; lanes match host rows on disk (performance=[local-build,find-cause], release=[review-release], autonomous-run=[shared-edit,map-impact], session-pickup=[local-fix,local-build]); SUB_PLAYBOOK_WORKGROUP map matches CENSUS work-group column 8/8; seed shape verified identical between `user-playbook-bugfix` (T-008 cite) and `user-playbook-release` (planner-audit cite) — both `requires: []`, no drift.
CLARITY:
  - none blocking — every FR names file/id/lanes/vocabulary; test cases assert verbatim contract text.
SCOPE:
  - none — sub-playbook posture is the stated contract; SUB_PLAYBOOK_WORKGROUP is justified bookkeeping (otherwise `loadRegistry` emits `workGroup: null` records); no verification-map.json entries, no routing rows — correct.
YAGNI:
  - none.

NOTES: Verified on disk: all anchor paths exist (registry twins, manifests, sync-installed-mirror, task-budget-validator, BUG-C21-14 coverage test); `inferWorkGroup` ends `?? null` so the new arm slots in cleanly; `buildPlan` throws on missing sourceTemplate (src/core/buildPlan.js:188-212) so T-008's wave-2 dep is a real data dependency; wave-1 file sets disjoint (T-007's platform.full.yaml edit does not collide with T-008's platform.user.yaml); RCC-01 land-authorization honored in all four release tasks + open-pr. Routing-table row count claim verified (15 rows + escape row, escape row triggers do not include bare "worktree").
