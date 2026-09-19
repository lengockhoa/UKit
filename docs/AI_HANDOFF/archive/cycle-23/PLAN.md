# PLAN — Cycle C23: third-pass hang/idle/silent-block re-audit + fix (target release 2.6.5)

## §1 Intent

User request (verbatim): "làm lại. giờ ở patch này. tôi muốn review lại toàn bộ ukit. hãy debug và fix toàn bộ những lỗi liên quan tới đứng im hệ thống, treo lại và không làm gì. để ý mấy cái hook gây nghẽn mà im lặng không nói gì, nếu có thì phải thông báo ra để tôi biết và fix. tìm cho tôi ít nhất 10 lỗi với root cause cụ thể. phải có root cause mới fix. fix phải thật chính xác. không được fix chỗ này thì hư chỗ khác. tôi muốn lên patch mới là bản ít bug nhất có thể. đặc biệt phải fix được lỗi đứng im và không làm gì tiếp."

C23 is the same bug-hunt mandate run a THIRD time, now on the 2.6.4 base — a third full audit pass, not a redo. FIVE read-only audit lanes produce lane files (A hooks, B runtime/storage, C cli/src, D wiring, E residual — the new lane that re-verifies all 25 C22 fixes and re-tries the 6 C22 suspects); a consolidation gate merges them into `docs/AI_HANDOFF/BUGS-2.6.5.md`; ≥10 confirmed NEW-mechanism rows open the fix wave; four fix lanes repair them (one bug ↔ one root cause ↔ one regression test ↔ one commit slice); a regression gate proves nothing else broke; release 2.6.5 ships atomically.

Locked constraints: C19 liveness architecture + C21/C22 announcement layer are the base — fixes work inside them, never rip them out. Sensitive-data gate stays fail-closed default-ON; no secret values in any output. Every blocking/degrading hook path announces (SPEC §8 shapes); silent exit stays legal ONLY for irrelevant events/no-op passes. No fix without a documented root cause. Fixes preserve surrounding contracts incl. exported signatures (FR-007 caller enumeration) — fixing one place must not break another.

New-mandate items this cycle (beyond the C22 template): (a) **async-export vs sync-caller census** — C22 converted `compact-threshold.mjs` + `src/core/compact/threshold.js` to async; a Promise consumed as a value produces undefined/NaN wrong-branch silence (undefined thresholds bricked the hardcap gate when observed live in C22); every caller of every converted export must be verified `await`ing; (b) **gate-blocks-own-fix lockout class** — every blocking gate × its own source files must have a working announced escape valve; (c) lane E residual — all 25 C22 rows re-checked, regressions feed the register as `C22-regression` rows.

## §2 Scope

| Task | Deliverable | Target files (writes disjoint within each wave; wave-1 audit reads are declared shared-read) |
|---|---|---|
| TASK-071 | Lane-A audit: 22 hook scripts + stdin staging + post-C22 async/emission regression surface + async-caller sites inside `.sh` node blocks | read-only audit of `.claude/hooks/**`, `templates/.claude/hooks/**`, `.claude/ukit/runtime/hook-input.*`, `templates/.claude/ukit/runtime/hook-input.*`, `.claude/settings.json` (registration only); writes `docs/AI_HANDOFF/audit/lane-a-hooks.md` |
| TASK-072 | Lane-B audit: runtime .mjs + index helpers + omp bridge + storage growth + async-export census inside runtime/index/omp | read-only audit of `.claude/ukit/runtime/*.mjs`, `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/**`, `templates/.omp/**`, `.omp/**`, `.ukit/storage/**`; writes `docs/AI_HANDOFF/audit/lane-b-runtime.md` |
| TASK-073 | Lane-C audit: CLI + source core + scripts + diagnostics + src-side async callers | read-only audit of `bin/ukit`, `src/**`, `scripts/**`; writes `docs/AI_HANDOFF/audit/lane-c-cli.md` |
| TASK-074 | Lane-D audit: wiring/manifest/settings/omp config + RUN.md consumers + config drift + registered-vs-internal timeout re-verify | read-only audit of `.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/RUN.md` consumers, `.ukit/storage/config.json`; writes `docs/AI_HANDOFF/audit/lane-d-wiring.md` |
| TASK-075 | Lane-E audit (RESIDUAL): all 25 BUG-C22 rows re-verified on 2.6.4 + 6 C22 suspects re-tried + async/sync caller census + gate-lockout enumeration | read-only across ALL lane surfaces + `archive/cycle-22/BUGS-2.6.4.md`; writes `docs/AI_HANDOFF/audit/lane-e-residual.md` |
| TASK-076 | Consolidate register + gate ≥10 NEW confirmed | `docs/AI_HANDOFF/BUGS-2.6.5.md` (sole writer; merges five lane files, dedupes, sets Lane per §6 map incl. cross-lane grants — lane-E rows always reassign to A–D) |
| TASK-077 | Lane-A fixes | `.claude/hooks/**`, `templates/.claude/hooks/**`, `.claude/ukit/runtime/hook-input.*`, `templates/.claude/ukit/runtime/hook-input.*`, `tests/hooks/**` |
| TASK-078 | Lane-B fixes | `.claude/ukit/runtime/**` (except hook-input.*), `.claude/ukit/index/**`, `templates/.claude/ukit/**` (except hook-input.*), `templates/.omp/**` except `config.yml`, `.omp/**` except `config.yml`, `.ukit/storage/**` except `config.json`, `tests/liveness/**` except `classifyHang.test.js` |
| TASK-079 | Lane-C fixes | `bin/ukit`, `src/**`, `scripts/**`, `tests/cli/**`, `tests/core/**`, `tests/index/**`, `tests/context/**`, `tests/scripts/**`, `tests/stack/**`, `tests/render/**`, `tests/liveness/classifyHang.test.js` |
| TASK-080 | Lane-D fixes | `.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/RUN.md`, `.ukit/storage/config.json`, `tests/manifest/**`, `tests/consistency/**`, `tests/handoff/**` |
| TASK-081 | Regression gate: full suite + §8 announcement sweep + parity + async-caller re-census + C22 residual re-verify | `tests/**` (fix fallout only), `BUGS-2.6.5.md` status→verified |
| TASK-082 | Docs + atomic 2.6.5 release | `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md`, `docs/MEMORY.md`, `package.json`, `.ukit/storage/config.json`, publish |

**Wave structure (file-ownership verified write-disjoint within each wave; wave-1 audit read surfaces may overlap — audits are read-only-shared-read, only writes must be disjoint):**

- Wave 1 (parallel audits, all read-only + one audit file each): TASK-071, TASK-072, TASK-073, TASK-074, TASK-075
- Wave 2 (gate): TASK-076 — depends on all five audits
- Wave 3 (parallel fixes, write-disjoint file families per SPEC §6 lane map): TASK-077, TASK-078, TASK-079, TASK-080 — each depends on TASK-076; a lane with zero confirmed rows is cancelled by the gate (`cancelled_superseded` with Discussion note), a lane with ≥1 keeps its own task. **Sole sanctioned shared write:** `BUGS-2.6.5.md` — row-scoped + append-only; each lane updates only its own rows' Status/Fix commit/Regression test fields (protocol written into the register header by TASK-076). **Lane E has NO wave-3 task** — its confirmed rows are reassigned to lanes A–D at TASK-076.
- Wave 4: TASK-081 — depends on all fix tasks
- Wave 5: TASK-082 — depends on TASK-081

**Cross-lane file rules (prevent same-wave collisions):** `tests/liveness/classifyHang.test.js` belongs to lane C; all other `tests/liveness/**` to lane B. `tests/handoff/**` belongs to lane D even when the bug's code lives in lane A — lane A documents the needed assertion in its register row instead of editing there. `docs/AI_HANDOFF/RUN.md` semantics fixes are lane D regardless of which hook reads it. `templates/.omp/config.yml` + `.omp/config.yml` + `.ukit/storage/config.json` are lane D's; `.omp/**` minus `config.yml` is lane B's. If a confirmed bug's `Surface:` sits outside its lane's file set, TASK-076 reassigns the Lane field to the owning lane before wave 3 — never two lanes editing one file. A confirmed bug whose fix spans two lanes' file sets is assigned wholly to the lane owning the majority of the fix's files; that lane gains explicit ownership of the foreign file(s) for this cycle via the register row's `Cross-lane files:` field (SPEC §6). One file serving two confirmed rows is granted wholly to ONE lane which implements both rows' edits there.

**Out of scope:** C21/C22-fixed mechanisms (re-verify only, with evidence — lane E); PT-06/PT-09 benchmark fixtures; C19 redesign; provider-side gateway availability; latency work that is not a freeze/idle/silent-block/growth/lockout class.

## §3 Approach

Audit-first, then fix — because the user demanded root cause before fix, three times now. Each audit lane walks its file family against the defect-class checklist (SPEC FR-001): missing spawn timeouts, unbounded waits/loops, sync I/O on hot paths (incl. module-bottom sync side effects reached via `await import`), stdin reads, lock waits, unbounded growth (files + count + convergence), dead-letter exits, silent `exit 0` on configured work vs. legal silence (SPEC §8), the post-C22 regression surface (every C22-added `await fsp.*` inside an armed deadline, every C22-added §8 emission reachable, every new deadline firing), AND the two new classes: async-export/sync-caller mismatches (Promise-as-value → undefined/NaN wrong-branch; rejected-promise swallowed to fallback) and gate-blocks-own-fix lockout. Lane audits also clear-or-confirm the planner's seed list (SPEC §1).

Lane E (TASK-075) is the residual specialist: for each of the 25 BUG-C22 rows it (i) re-checks the fixed mechanism is still absent/present per spec in BOTH template + installed copies, (ii) confirms the row's regression test still exists in the suite and passes, (iii) records `holds`/`regressed`/`incomplete` with evidence. It also re-tries the 6 C22 suspects (LA-05, LA-06, LA-07, LA-08, LD-05, LD-06) under the unchanged proof bar, runs the async-caller census across every boundary (the 18 async exports of `compact-threshold.mjs` + 13 of `src/core/compact/threshold.js` + any other module converted in C21/C22), and enumerates the gate-lockout matrix. Its findings feed TASK-076 like any other lane — confirmed NEW defects get reassigned to A–D by file ownership.

Audit hygiene rule (carried): all source-tree greps MUST exclude `**/.ukit/backups/**` and `**/*.bak` — 239 stale `.bak` copies still produce false hits; a finding whose only evidence is a `.bak` file is automatically `suspect`.

Root-cause standard (SPEC FR-002): `confirmed` requires repro output OR code-level proof (file:line + mechanism). Audits may write small throwaway repro scripts under `/tmp` ONLY — never under `tests/fixtures/` or any other repo path, so each wave-1 lane's repo writes stay exactly one audit file and `git status` shows only that file — and MUST NOT modify shipped source. Suspects without proof stay `suspect` and are never fixed.

Consolidation gate (TASK-076): merges the five lane files into `BUGS-2.6.5.md` (schema SPEC §7, incl. `Source:` lineage), dedupes cross-lane sightings of the same mechanism, assigns each confirmed bug to exactly one lane by file ownership (lane-E rows always reassign; cross-lane-spanning fixes use the SPEC §6 majority-ownership rule recorded in `Cross-lane files:`), and verifies ≥10 confirmed NEW-mechanism rows. If <10: mandated second audit round INLINE on deprioritized surfaces (benchmarks helpers, adapter-presets, docs/tooling, `templates/.codex/**`) BEFORE any fix starts — fabricating bugs is worse than an honest shortfall, but the user asked for ≥10 so the hunt widens before it concedes.

Fix tasks: per assigned register row — write the RED regression test first (reproduces the root cause, fails before fix), implement the fix spec, GREEN, run the lane's suite slice, record commit in the register. Announcement fixes assert the exact §8 JSON shape. Async/sync boundary fixes MUST attach the caller census to the row. Mirror edits always land template + installed dev-mirror together. No drive-by refactors; any change outside the register row needs a Discussion note first.

## §4 Test Plan

Audit tasks are evidence tasks: their "tests" are verification procedures proving each register claim; fix tasks are TDD bugfix work. Edge kinds are genuinely different per RULES. All wave-1 audit scratch/repro space is `/tmp`-only (§3) — no lane writes a second repo file, so the "git status shows only the audit file" checks below stay truthful. Headline matrix:

| Task | Happy | Edge kind A | Edge kind B | Regression |
|---|---|---|---|---|
| TASK-071–074 | each seed suspect resolved (confirmed with evidence OR cleared with proof) | boundary: seed marked `suspect` when proof incomplete — never confirmed | negative: `.bak`/backups-dir evidence never counted; verified-clean C21/C22 surface not re-flagged | none (read-only; `git status` shows only the audit file) |
| TASK-075 | every C22 row has `holds`/`regressed`/`incomplete` verdict + evidence; 6 suspects re-tried | census: every caller of converted exports classified awaited/un-awaited | lockout: every blocking gate × own-source has announced escape valve OR is a confirmed row | regression: C22 regression tests still in suite and passing |
| TASK-076 | ≥10 NEW confirmed merged, each Lane assigned, zero file collisions in wave 3 | gate: <10 triggers mandated second-round audit, not fixes | dedup: two lanes reporting one mechanism merge to one BUG-ID | schema: every `confirmed` row has root cause + evidence + Source |
| TASK-077–080 | every assigned bug: RED test → fix → GREEN → commit recorded | contract: §8 JSON shapes byte-asserted for announcement fixes; async-caller census attached for boundary fixes | isolation: fix diff touches only register-listed files (precision check) | regression: repro test permanent + lane suite slice green |
| TASK-081 | `yarn test` + `test:liveness` + `test:release-core` + `test:artifact` green | sweep: scripted assertion that every blocking/degrade hook path emits §8 output | parity: template↔mirror byte-parity suites green; async-caller re-census clean | status: every `fixed` row → `verified`; all C22 `holds` verdicts re-confirmed |
| TASK-082 | bump 2.6.5 + publish + `npm view` parity | atomicity: no bump without same-cycle publish | completeness: CHANGELOG enumerates every fixed BUG-ID | regression: `release:verify --post-publish` |

## §5 Verification Commands

`package.json` scripts available: `test` (vitest), `test:liveness`, `test:release-core`, `test:artifact`, `release:verify`, `doctor`, `index:build`, `index:refresh`, `index:query`, `bug:triage`. **No lint/typecheck script exists — N/A stated explicitly.**

Per-task targeted commands live in each task file. Wave boundaries: `yarn test`. Gate sweeps:

```bash
yarn test
yarn test:liveness
yarn test:release-core
yarn test:artifact
yarn release:verify          # pre-publish
npm publish                  # orchestrator's real publish step — PRE-APPROVED, never ask
yarn release:verify --post-publish
npm view @ngockhoale/ukit version   # == 2.6.5
```

## §6 Acceptance Criteria

- [ ] `docs/AI_HANDOFF/BUGS-2.6.5.md`: ≥10 bugs at `verified` (NEW mechanisms); every `confirmed`/`fixed`/`verified` row carries root cause + evidence + regression test + commit.
- [ ] Announcement contract enforced: scripted sweep proves no blocking/degrade hook exit is silent (SPEC §8).
- [ ] ≥1 confirmed bug in the "sits idle and does nothing" class (hang/idle-loop/silent-block/lockout) is fixed — the user's named priority.
- [ ] Async-caller census: zero un-awaited callers of converted exports remain.
- [ ] All 25 C22 rows re-verified; `audit/lane-e-residual.md` records per-row verdicts.
- [ ] All fix diffs land inside register-listed files; template↔mirror parity green.
- [ ] Full suite + liveness + release-core + artifact green at TASK-081.
- [ ] `package.json` + runtime config = `2.6.5`; CHANGELOG lists BUG-IDs; publish + registry parity in the same cycle.
- [ ] `ukit install` remains the only user command; security invariants verbatim.

## §7 Task split

The §2 table IS the task split: 5 audit lanes (071–075) → consolidation gate (076) → 4 fix lanes (077–080) → regression gate (081) → release (082). Rationale: identical shape to C22 which produced 25 confirmed; audits stay read-only so wave-1 parallelism is safe; whole-file lane grants in wave 3 prevent same-file collisions; the residual work gets its own audit lane (E) rather than being folded into lane D — C22 folded residual-verify into lane D and it competed with new-finding hunts; a dedicated lane makes the 25-row re-check a first-class deliverable with no wave-3 write rights, so it can never collide with fix lanes.

## Planner self-audit

Audit lanes are read-only-by-contract (each writes exactly one audit file; the five paths are unique → wave 1 has no write collisions; read surfaces declared shared-read). Lane E is audit-only — it owns no fix files, so it can never collide in wave 3; its confirmed rows reassign to A–D at TASK-076. Wave-3 lanes own write-disjoint file families per SPEC §6 + cross-lane rules; TASK-076's Lane assignment is the arbitration point for any bug surfacing in the "wrong" file set (incl. all lane-E rows). The ≥10 gate counts NEW mechanisms only — honest per the user's ask; the second-round fallback widens the hunt before conceding. Recon census (tee 2,727 / backups 239+1,017 / vision 37 live files) + the async-caller class + lockout class + 6 re-tried suspects make ≥10 reachable without fabrication. No cycle in the dependency graph (071–075 → 076 → 077–080 → 081 → 082).

## Planner Report

PLANNER_MODEL: unic-smart (session identity: swe-2-medium)
PLAN_REVIEW: self-audit passed (see §Planner self-audit) — independent P2.5 review runs inside the handoff-fullstack flow per RULES §Phase-2 gate; any Issues Found are applied as surgical edits logged in a Plan Review Log section appended below, never a re-plan.
REVISION: round-1 findings applied
PLAN_REVIEW: Approved by code-reviewer (round 2 — see ## Plan Review Log)

## Plan Review Log

### Round 1 — Issues Found

- **F1 (consistency, must-fix):** §3 permits audit lanes to write throwaway repro scripts under `tests/fixtures/`, but §4 (TASK-071–074) asserts "read-only; `git status` shows only the audit file" and the self-audit claims each lane writes exactly one file. `tests/fixtures/` is a shared repo path — wave-1 writes there break the write-disjointness claim and falsify the §4 regression check. Resolve: restrict scratch to `/tmp` only, or require per-lane namespaced paths (e.g. `tests/fixtures/c23-lane-<X>-*`) declared in that lane's writes.
- **F2 (clarity, minor):** SPEC §1 cites "C22-69 fix-fallout" — a lineage ID outside the 25-row BUG-C22 register; confirm it is a real archive row, not a typo.
- **F3 (minor):** Lane D write surface — PLAN §2 lists `docs/AI_HANDOFF/RUN.md` only, while SPEC §6 grants `docs/AI_HANDOFF/**` state semantics; align or note that majority-ownership arbitration covers the gap.

All other checklist items pass: all five layers covered (hooks/runtime/src-cli/wiring/residual), dependency graph acyclic, ≥10 gate honest with mandated second round before conceding, wave-3 file families disjoint with explicit arbitration + row-scoped register protocol, release atomic (bump+publish+registry parity same cycle).

### Round 2 — Approved

- **F1 verified resolved:** PLAN §3 + §4 and SPEC §6 now restrict audit scratch/repro to `/tmp` ONLY — explicitly banning `tests/fixtures/` and any other repo path — preserving the one-file-per-lane write contract and keeping the `git status` regression checks truthful.
- **F2 verified resolved:** SPEC §1 now cites `BUG-C22-25` fix-fallout with explicit lineage (logged by C22 review TASK-069, commit `6d3e58f`), consistent with the chain-child-budget 4000/16000 → 12000/52000 re-baseline described elsewhere in the same section.
- **F3 verified resolved:** PLAN §2 (TASK-080) and SPEC §6 lane D both scope the write grant to `docs/AI_HANDOFF/RUN.md` semantics only; SPEC §6 now states any other `docs/AI_HANDOFF/**` file resolves via TASK-076 majority-ownership arbitration — no blanket lane-D grant remains.
- **Full re-check clean:** 12-task split acyclic (071–075 → 076 → 077–080 → 081 → 082); wave-1 writes are five unique audit files; wave-3 file families write-disjoint with explicit arbitration (cross-lane grant, two-rows-one-file, unlisted-test-path rule) plus the row-scoped append-only register protocol; ≥10 gate honest (mandated inline second audit round before conceding, fabrication banned); lane E audit-only with mandatory reassignment; release atomic (bump + publish + `npm view` parity in-cycle). No new findings.
