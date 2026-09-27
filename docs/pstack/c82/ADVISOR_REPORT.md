# C82/C83 ADVISOR_REPORT — pstack mechanisms vs UKit: what to adopt, in what order, at what cost

Cycle: C83 wave 7 (final) / TASK-008 · Base: `main` @ cb5db4fa · Written 2026-09-27.
**Docs-only consolidation** — every claim below cites a deliverable on disk; nothing here
is new analysis. Audience: the owner, to pick which phase to fund.

**Source set (all under `docs/pstack/c82/`):** `GTA` = GROUND_TRUTH_AUDIT · `TM` =
TELEMETRY_MEASUREMENT · `GAP` = GAP_ANALYSIS (M01–M13) · `CENSUS` =
PSTACK_PLAYBOOK_CENSUS (PB-U01..U23) · `ARCH` = UKIT_PLAYBOOK_ARCHITECTURE_SPEC ·
`DRAFTS` = UKIT_PLAYBOOK_DRAFTS · `TASKS` = UKIT_PLAYBOOK_TASKS (BL-001..BL-032) ·
`EVAL` = EVAL_MATRIX · `MATRIX` = INTEGRATION_MATRIX · `ROADMAP` =
UKIT_PLAYBOOK_ROADMAP (P1..P6).

## Five most important findings

1. **Router split-brain is the load-bearing defect.** The automatic hook router
   (`skill-router.sh`, `running-real` on Claude Code + omp) reimplements routing inline and
   never calls `route-task.mjs` (`grep -c route-task` → 0); `rigor`, `fastPath`,
   `resumable`, `decisionPlane`, `playbookId` emissions exist only on the instruction-
   mediated helper path (GTA §2 KEY FINDING; GAP notes 1, 5). One shared-resolver fix
   (BL-006) unblocks four mechanism rows (M01, M03, M10, M11).
2. **The measurement floor is broken — UKit tunes blind.** Route↔outcome join = 25.7%
   (9/35, bounded by the 40-entry route-audit ring vs 200 ledger files); observability
   started→terminal join = 1.4% (1/74); skill-accuracy join = **0** (audit rows carry no
   skill-id — a schema gap, not data starvation); `outcome.observed` = 1 record in 3,934
   across 199 boots (TM §2–§4). The good news: ingest now runs at scale (1 → 3,934 records)
   and self-improve applied a real tuning change (`debugLoopThreshold` 2→1) — the loop is
   wired end-to-end, it just can't see (TM Results).
3. **No playbook is `PROVEN LIVE` — not even the two shipped.** `bug-fix.md` and
   `issue-implementation.md` are `SHADOW`: reachable only via the instruction path or manual
   `ukit playbook show`; the router never selects a playbook (`userPlaybooks.js` has no
   router caller — GTA gap #4). Every other playbook cell is `SOURCE ONLY` (MATRIX Notes).
4. **Codex is the honest weak surface.** Below the instruction layer Codex has no hooks, no
   Stop gate, no PostToolUse — guards are advisory text; subagent consumption and review-lane
   reachability are `INCONCLUSIVE`/`unverified` pending BL-001/BL-002 probes; the shipped
   `routeParity: shared-mirror` manifest claim is stale for the auto path (GTA §Codex,
   MATRIX runtime edges). No CX cell may claim `PROVEN LIVE` above the BL-008 advisory
   contract — instruction-mediated is `SHADOW` at best.
5. **The detection layer for owner mandates already exists; the *targets* don't.** Fix-loop
   counters (`repeatCount`, `rescueMode`, `debugLoopThreshold: 2`) are live — but escalate
   to a tier bump only, never to a `unic-decision` deeper-lane question; `transcript_path`
   reaches hook payloads with zero consumers (GAP M12/M13). Review machinery is `running-
   real` but doc-triggered, not signal-driven (GAP M05 `reuse` + M12 `wire`).

## Decisions

### Mechanisms (M01–M13) — all 13 named; no `drop`, no `replace`

| Row | Decision | One-line basis |
|-----|----------|----------------|
| M01 intake + playbook routing | **wire** | routers exist; add `playbookId` emission + registry read (GAP M01) |
| M02 evidence-based investigation | **wire** | `find-cause` lane + bug-fix playbook content already right; needs selection (GAP M02) |
| M03 rigor-tiered design | **wire** | schema + stages ship `default`; emission coverage only (GAP M03) |
| M04 verification maps | **wire** | guard/gate live; the per-work-type recipe table is `docs-only` (GAP M04) |
| M05 independent review | **reuse** | `review-verdict.mjs` + `review-panel-aggregate.mjs` running-real; M12 supplies the trigger (GAP M05) |
| M06 eval harnesses + hillclimb | **fix** | three confirmed defects: skill-id schema gap, ring asymmetry, missing `startLifecycle` caller (GAP M06; BL-003/004/005/007) |
| M07 autonomous runs | **wire** | handoff pipeline `running-real` is the incumbent; Agent-VM live lane promotes only via evidence gate (GAP M07; BL-031) |
| M08 release verification | **reuse** | `verify-release.mjs` + parity policy already mandatory; wrap as playbook (GAP M08; BL-030) |
| M09 role-based model routing | **wire** | static `modelRoles` map + guard live; measured selection gated on joined outcomes (GAP M09; BL-019) |
| M10 unic-decision decision plane | **wire** | ON (`decisionPlane` stage `default`) but helper-path-only; broadcast shadow to hook path (GAP M10; BL-017) |
| M11 small-feature fast path | **wire** | `fastPath` field helper-only; done-criteria policy absent — "wired into usage flow" is the anti-cheat (GAP M11; BL-010) |
| M12 review decision policy | **wire** | new evaluator over existing signals → five finite actions; fix-loop `Escalate` fires `laneDeepening`/`verificationDepth` question (GAP M12; BL-015/BL-018) |
| M13 adaptive cross-check | **wire** | risk × reliability × evidence matrix; defaults neutral until joins produce samples (GAP M13; BL-016) |

### Playbooks (PB-U01..U23) → UKit taxonomy — 23 sources → 15 work groups, 15 files

Census tally: **9 adopt / 6 merge / 8 defer / 0 drop** (CENSUS §Work-Group Coverage).
`merge` folds into a same-group file on same trigger/sequence/finish-predicate evidence;
`defer` rows are captured, not scheduled.

| Work group (`playbookId`) | Source playbooks (decision) |
|---|---|
| small-feature | `no-source` — owner-mandated |
| feature-implementation | PB-U07 (`merge` into `issue-implementation.md`) |
| bug-fix | PB-U02 (`merge` into `bug-fix.md`) |
| investigation | PB-U01 (`adopt`) |
| refactor | PB-U08 (`adopt`) |
| performance | PB-U03 (`adopt`); PB-U04 (`defer`) |
| runtime-forensics | PB-U05 (`adopt`) + PB-U06 (`merge` as input-branch) |
| architecture-decision | `no-source` (PB-U09 adjacent only) |
| prototype | PB-U09 (`adopt`) — **flagged gap: route-side covered by BL-009, no dedicated file-wire BL** (MATRIX Notes) |
| migration | `no-source` |
| verification | PB-U10 (`merge` as visual channel) + owner-side review policy |
| skill-evaluation | PB-U11 + PB-U12 (`adopt` — authoring + measurement halves) |
| session-pickup | PB-U19 (`adopt`) + PB-U20 (`merge` suspend half); PB-U22 (`defer` — hygiene tail) |
| autonomous-run | PB-U15 (`adopt`) + PB-U21 (`merge` phases); PB-U16 (`defer`) |
| release | maintainer lane `reuse` (M08); PB-U13/14/17/18/23 all `defer` — one contract (BL-032) unblocks the cluster; PB-U23 flagged lead |

Deferred sources — captured with trigger/sequence in CENSUS, not scheduled (each named for
traceability):

- PB-U04 hillclimb (`defer`) — performance extension; high per-invocation cost, low demand.
- PB-U13 babysit (`defer`) — gated on forge-CLI fallback + provider permissions (BL-032).
- PB-U14 shipping (`defer`) — same cluster; plus land-authorization policy.
- PB-U16 orchestrate (`defer`) — highest-cost playbook; file-based orchestration already covers the bounded case.
- PB-U17 autopilot-full (`defer`) — parallelism is a cost optimization; sequential fallback preserves semantics.
- PB-U18 autopilot-stack (`defer`) — same cluster; operator landing stays manual.
- PB-U22 worktree-cleanup (`defer`) — safety-gated destructive ops deserve their own pass.
- PB-U23 open-PR (`defer`) — simplest of the cluster; flagged as the release group's lead entry.


### Routing-taxonomy answer (direct path vs handoff conflation)

**Not conflated today — the lanes are genuinely separate, and this design keeps them
separate** (GAP M01/M11/M12/M13 conflation checks; ARCH §Routing Taxonomy). `direct`
(in-session, zero ceremony: no task files, no worktree, no INDEX/RUN cursor) vs `handoff`
(multi-task cycles or gated changes only). The real defect is *inverse*: the fast path is
implicit — absence of ceremony, not a recorded decision — and the richer route fields exist
only when the model opts into `route-task.mjs`. Wiring makes `direct + fastPath` an
explicit, evaluable route outcome (`unnecessary-ceremony` metric = 0 on simple ops, EVAL
E-01/E-03/E-10/E-11/E-25) while the bug-fix floor (root cause + failing→passing proof) and
the working-slice floor apply on *both* lanes — handoff is a routing decision, not a
verification quality bar.

### Owner-provided claims vs current source — diffs

| Owner/corpus information | Current source says | Resolution |
|---|---|---|
| `engineConformance.yaml:12` `routeParity: shared-mirror` — "all engines route through the same route-task.mjs" | `skill-router.sh` never calls `route-task.mjs`; auto path reimplements routing (GTA §2) | Source wins; manifest row stale — BL-006 unifies, BL-008 corrects the cell |
| Corpus written against earlier UKit (C82 shipped Agent-VM phase 2; decisionRuntime in shadow) | Agent-VM live lane still `coded-not-wired`; reachable only via `shadowRun` + self-improve vmShadow (GTA §10) | Treat all corpus capability claims as pointers; every status re-audited (GTA enum) |
| Shipped playbooks imply routing adoption | `userPlaybooks.js` has zero router callers; playbooks are manual-only (GTA §12) | M01 `wire` + BL-009 registry/emission |
| Owner directive: everything default-ON, no user settings | Stage ladder is already `default` for decisionPlane/memoryV2/routing.*; `decisionRuntime.*` still `shadow`; several ON-flagged seams have no production caller (`experiments.*`, `startLifecycle`) | Default-ON maps to *evidence-gated promotion* (promotion.js ladder), not flag flips (GTA D-A table) |
| Owner directive: UKit decides (routing/review/model-role) | Six decision points are manual/doc-prescribed today (playbook choice, helper invocation, model-role binding, memory approve, Codex broad-verify ask, review trigger) — GTA D-B table | M09/M12/BL-015 wire policy decisions onto existing signals; authorization stays deterministic (safety bound already in source) |
| pstack 23-playbook catalog is the target surface | 23 sources → 15 owner-mandated groups; 8 defer (5 are the release cluster gated on forge-CLI + land-authorization), 0 drop (CENSUS) | No cloning of pstack's subsystem map; merges only on matching evidence (SPEC §1) |

## Roadmap — fund in this order (ROADMAP P1..P6, owner-brief phase order)

| Phase | Contents (BL entries) | GO gate (headline) | What it buys per cost |
|-----|----------------------|--------------------|-----------------------|
| **P1** measurement floor + router unification | BL-001..BL-008 | joins ≥60% fresh keys; skill-accuracy `joined ≥1`; `outcome.observed` ≥3/session; zero resolver divergence on M03 fixture; CX probes return tested values | One-time schema/emit/resolver fixes ≈0 recurring; buys *measurement itself* — every later gate is only as real as these joins |
| **P2** vertical slice | BL-009..BL-012 (registry + small-feature + bug-fix + investigation) | `playbookId` precision ≥8/13; bug-fix floor enforced; `unnecessary-ceremony`=0; release gate passes 3×3 | ~1 lazy file read per matched route; pays via ceremony suppression (net-negative cost) |
| **P3** verification map + review policy + cross-check + history + decision shadow + fix-loop escalation | BL-013..BL-018 | policy `Finish` on clean / right check on ≥2/3 seeded; E-27 fires, E-28 suppresses; shadow ≥90% coverage <100ms | Rule eval ≈0; review rounds gated to suspicion cells; escalation pays only when it ends a fix loop |
| **P4** expansion (6 more groups) | BL-020..BL-025 | per-group floor evidence on fixtures; confusable pairs resolve on discriminators; release gate 6×3 | ~1 file read per route; verification runs replace unguided effort |
| **P5** eval spine + decision/prototype/migration + measured tiers | BL-026, BL-028, BL-029, BL-019 (+prototype route-side gap flagged) | E-22 scored comparison recorded; BL-019 promotes only on ≥60% agreement skewing cheaper | Fixture scoring bounded by corpus; tier selection ≈0 lookup that saves tokens |
| **P6** autonomous-run + release + VM promotion + release-cluster contract | BL-027, BL-030..BL-032 | F-17/F-22 finish-or-escape; F-18 three probes equal; VM promotes only if it beats doc pipeline (≥1 caught defect or ≥25% faster) | Doc pipeline stays incumbent; VM spend gated by evidence; single contract unblocks 5 deferred release playbooks |

Removal-if-no-value is mandatory at every gate: a mechanism that cannot show value is
deleted, not deferred (ROADMAP contract).

## Backlog — first tasks to execute (TASKS BL-001..BL-032, full file is the executable list)

Start with P1; these five unblock everything downstream:

1. **BL-006 — Router split-brain: shared route resolver** (foundation-fix, `none` deps).
   One extracted resolver gives hook-path and helper-path identical `rigor`/`fastPath`/
   `riskFloor`/`resumable`/shadow fields. It is the load-bearing fix: M01/M03/M10/M11 and
   every playbook-routing entry depend on it (GAP note 1).
2. **BL-003 + BL-004 — route-audit schema + ring-buffer repair** (confirmed-bug-fix).
   `skillIds`/`routeFingerprint` on audit rows + spill-to-segment before eviction; unblocks
   skill-accuracy (structurally 0 today) and lifts the 25.7% join toward the ≥60% gate.
3. **BL-005 + BL-007 — live-emit caller + `outcome.observed` emitters** (confirmed-bug /
   foundation). Without a `startLifecycle` caller and terminal emitters the joined data the
   entire roadmap consumes never accumulates (1 record in 3,934 today).
4. **BL-001 + BL-002 — Codex capability probes** (investigation). One manual Codex session
   each converts `unverified`/`INCONCLUSIVE` cells (subagents, review lane) into tested
   values *before* anything builds on them — honest-parity prerequisite, not fix work.
5. **BL-008 — Codex no-hook advisory contract** (foundation-fix, deps BL-001/002). Defines
   `enforcement: advisory` + instruction-mediated fallback every CX cell cites; prevents any
   future `PROVEN LIVE` claim resting on a surface that doesn't exist.

Then P2's spine: **BL-009** (registry + `playbookId` emission) → BL-010/011/012 (the three
highest-frequency groups live end-to-end).

## INCONCLUSIVE / unverifiable items (kept honest, not smoothed)

- Codex subagent consumption — `hostCapabilities.yaml:22` `unknown` (MATRIX `INCONCLUSIVE`;
  resolves via BL-001 probe).
- Codex review-lane reachability — `review-verdict.mjs`/`review-panel-aggregate.mjs` on CX
  unverified (BL-002 probe).
- Codex ledger + metrics coverage — partial, invocation-gated (`INCONCLUSIVE`; BL-008).
- `sessionHistoryWrite` reachability — `engineConformance.yaml:34` `unverified` (GTA).
- Observability live emit — `startLifecycle` has zero production callers; whether live emit
  produces *better* joins than collect-ingest is unproven until BL-005 lands.
- Owner assessment of `unic-decision` effectiveness — per PROJECT_IMPORTANT §2.4 recorded
  as owner directive, not an invented benchmark; calibration must be measured (see risks).

## Risks and Open Questions

Every entry names the experiment/observation that resolves it.

1. **Corpus staleness.** `uKit_pstack_Master_v6.md` (snapshot 0.15.2, last touched
   73dc5bab 2026-09-22) was written against earlier UKit; upstream pstack
   (`github.com/cursor/plugins`) may have moved. *To resolve:* re-fetch/diff upstream
   corpus in the next audit cycle (CENSUS Access Record method); any adopted playbook's
   mandatory sequence re-verified against upstream before implementation.
2. **Cursor-specific dependencies.** PB-U10 assumes editor vision; PB-U13/14/16/17/18
   assume provider connectors + durable background agents. *To resolve:* the BL-032 design
   contract names per-step `gh`/git-Bash fallbacks and the land-authorization gate; E-12/
   F-21 fixtures observe whether the fallback cells degrade honestly on Codex.
3. **Engine gaps (Codex).** No hooks/Stop/PostToolUse; subagent + review consumption
   unproven. *To resolve:* BL-001/BL-002 probes flip cells to tested values; BL-008 defines
   the advisory ceiling — if probes show no subagent support, CX review cells stay
   `UNSUPPORTED` permanently and P3's review policy is CC/omp-only.
4. **Mirror drift.** Canonical `src/` and shipped `template_project/` mirrors diverge
   silently. *To resolve:* parity lock tests already exist (GTA method note); the roadmap's
   release gate step 4 re-runs every batch post-mirror-sync and fails on divergence.
5. **Decision-model calibration limits.** `unic-decision` shadow has no accuracy evidence;
   `confidence` is diagnostic-only (M07 probability policy). *To resolve:* BL-017 hook-path
   shadow run — ≥90% receipt coverage over 100 routes, zero route-field rewrites; then
   measure shadow-vs-actual agreement before any promotion (M09/M10 falsifiers).
6. **Measurement may not improve even after fixes.** If joins stay ≤26% post-P1 the
   outcomes aren't being produced, not just not-joined. *To resolve:* P1 removal clause —
   delete the live-emit lane and document collect-only as the permanent design (ROADMAP P1
   removal-if-no-value).
7. **Ceremony creep / economics.** Review rounds, shadow calls, playbook reads all cost
   latency/tokens. *To resolve:* EVAL metrics `unnecessary-review`, `unnecessary-ceremony`,
   `review cost vs caught defects` are GO/NO-GO gates in every phase; a mechanism that
   can't beat its cost is removed (owner economics mandate).
8. **History-extractor privacy/noise.** Session-history features could leak transcript text
   or frustration noise into routing. *To resolve:* bounded enums/counters only
   (`priorAttemptCount`, `sameSymptomReask`, `fixLoopCount`), never raw text (ARCH Safety
   Boundary; M07 roadmap privacy boundary); BL-013 acceptance asserts it.
9. **Prototype file-wire gap.** PB-U09 adopted but has no dedicated BL entry (MATRIX
   Notes). *To resolve:* next backlog pass adds a file-wire entry; until then the group
   stays `SOURCE ONLY` honestly.
10. **VM-lane promotion may never be earned.** Agent-VM live could lose its evidence gate
    to the doc pipeline. *To resolve:* P6 pre-registered criterion — promote to `canary`
    only if shadow replay catches ≥1 defect or cuts cycle ≥25%; otherwise documented
    non-promotion (a pass, not a failure) or cleanup removal.

## Files written this cycle (deliverables)

`docs/pstack/c82/`: GROUND_TRUTH_AUDIT.md, TELEMETRY_MEASUREMENT.md, GAP_ANALYSIS.md,
PSTACK_PLAYBOOK_CENSUS.md, UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md, UKIT_PLAYBOOK_TASKS.md,
EVAL_MATRIX.md, UKIT_PLAYBOOK_DRAFTS.md, INTEGRATION_MATRIX.md, UKIT_PLAYBOOK_ROADMAP.md,
ADVISOR_REPORT.md (this file). Pointer block appended to `docs/pstack/STATUS.md`.
