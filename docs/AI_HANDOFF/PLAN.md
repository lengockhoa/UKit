# PLAN — Cycle C21: hang/idle/silent-block audit + fix (target release 2.6.2)

## §1 Intent

User request (verbatim): "giờ ở patch này. tôi muốn review lại toàn bộ ukit. hãy debug và fix toàn bộ những lỗi liên quan tới đứng im hệ thống, treo lại và không làm gì. để ý mấy cái hook gây nghẽn mà im lặng không nói gì, nếu có thì phải thông báo ra để tôi biết và fix. tìm cho tôi ít nhất 10 lỗi với root cause cụ thể. phải có root cause mới fix. fix phải thật chính xác. không được fix chỗ này thì hư chỗ khác. tôi muốn lên 2.6.2 với bản ít bug nhất có thể. đặc biệt phải fix được lỗi đứng im và không làm gì tiếp."

C21 is a bug-hunt cycle, not a feature cycle: four read-only audit lanes produce a consolidated register `docs/AI_HANDOFF/BUGS-2.6.2.md`; a consolidation gate confirms ≥10 root-caused bugs; four fix lanes repair them (one bug ↔ one root cause ↔ one regression test ↔ one commit slice); a regression gate proves nothing else broke; release 2.6.2 ships atomically.

Locked constraints: C19 liveness architecture (bounded staging, stop coordinator, async-lock, telemetry) is the base — fixes work inside it, never rip it out. Sensitive-data gate stays fail-closed default-ON; no secret values in any output. Every blocking/degrading hook path announces (SPEC §8 shapes); silent exit stays legal ONLY for irrelevant events/no-op passes. No fix without a documented root cause. Fixes preserve surrounding contracts (FR-007) — fixing one place must not break another.

## §2 Scope

| Task | Deliverable | Target files (writes disjoint within each wave; wave-1 audit reads are declared shared-read) |
|---|---|---|
| TASK-049 | Lane-A audit: 22 hook scripts + stdin staging + settings registration | read-only audit of `.claude/hooks/**`, `templates/.claude/hooks/**`, `.claude/ukit/runtime/hook-input.*`, `.claude/settings.json`; writes `docs/AI_HANDOFF/audit/lane-a-hooks.md` |
| TASK-050 | Lane-B audit: installed runtime modules + index helpers + omp bridge + cache growth | read-only audit of `.claude/ukit/runtime/*.mjs`, `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/**`, `templates/.omp/**`, `.omp/**`, `.ukit/storage/cache/**` behavior; writes `docs/AI_HANDOFF/audit/lane-b-runtime.md` |
| TASK-051 | Lane-C audit: CLI + source core + diagnostics | read-only audit of `bin/ukit`, `src/cli/**`, `src/core/**`, `src/index/**`, `src/diagnostics/**`, `src/bug/**`; writes `docs/AI_HANDOFF/audit/lane-c-cli.md` |
| TASK-052 | Lane-D audit: wiring/state machinery — settings+manifest+omp config, handoff cursor, config drift | read-only audit of `.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/RUN.md` semantics, `.ukit/storage/config.json`; writes `docs/AI_HANDOFF/audit/lane-d-wiring.md` |
| TASK-053 | Consolidate register + gate ≥10 confirmed | `docs/AI_HANDOFF/BUGS-2.6.2.md` (sole writer; merges lane audits, adjudicates duplicates, sets Lane per §6 map) |
| TASK-054 | Lane-A fixes (hook/staging/announcement bugs) | `.claude/hooks/**`, `templates/.claude/hooks/**`, `.claude/ukit/runtime/hook-input.*`, `templates/.claude/ukit/runtime/hook-input.*`, `tests/hooks/**` |
| TASK-055 | Lane-B fixes (runtime/index/omp/cache bugs) | `.claude/ukit/runtime/**` (except hook-input.*), `.claude/ukit/index/**`, `templates/.claude/ukit/**` (except hook-input.*), `templates/.omp/**` except `config.yml`, `.omp/hooks/**`, `tests/liveness/**` except `classifyHang.test.js` |
| TASK-056 | Lane-C fixes (CLI/core/diagnostics bugs) | `bin/ukit`, `src/**`, `tests/cli/**`, `tests/core/**`, `tests/index/**`, `tests/context/**`, `tests/bug*/**`, `tests/liveness/classifyHang.test.js` |
| TASK-057 | Lane-D fixes (wiring/manifest/handoff-state bugs) | `.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/RUN.md`, `tests/manifest/**`, `tests/consistency/**`, `tests/handoff/**` |
| TASK-058 | Regression gate: full suite + announcement sweep + parity | `tests/**` (fix fallout only), `BUGS-2.6.2.md` status→verified |
| TASK-059 | Docs + atomic 2.6.2 release | `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md`, `docs/MEMORY.md`, `package.json`, `.ukit/storage/config.json`, publish |

**Wave structure (file-ownership verified write-disjoint within each wave; wave-1 audit read surfaces may overlap — audits are read-only-shared-read, only writes must be disjoint):**

- Wave 1 (parallel audits, all read-only + one audit file each): TASK-049, TASK-050, TASK-051, TASK-052
- Wave 2 (gate): TASK-053 — depends on all four audits
- Wave 3 (parallel fixes, write-disjoint file families per SPEC §6 lane map — `templates/.omp/config.yml` is lane D's, carved out of lane B's `templates/.omp/**`): TASK-054, TASK-055, TASK-056, TASK-057 — each depends on TASK-053; a lane with zero confirmed bugs is cancelled by the gate (`cancelled_superseded` with Discussion note) and its register entries are reassigned to the owning lane before wave 3 opens
- Wave 4: TASK-058 — depends on all fix tasks
- Wave 5: TASK-059 — depends on TASK-058

**Cross-lane file rules (prevent same-wave collisions):** `tests/liveness/classifyHang.test.js` belongs to lane C; all other `tests/liveness/**` to lane B. `tests/handoff/**` belongs to lane D even when the bug's code lives in lane A — lane A documents the needed assertion in its register row instead of editing there. `docs/AI_HANDOFF/RUN.md` semantics fixes are lane D regardless of which hook reads it. If a confirmed bug's `Surface:` sits outside its lane's file set, TASK-053 reassigns the Lane field to the owning lane before wave 3 — never two lanes editing one file. A confirmed bug whose fix spans two lanes' file sets is assigned wholly to the lane owning the majority of the fix's files; that lane gains explicit ownership of the foreign file(s) for this cycle via the register row's `Cross-lane files:` field (SPEC §6 lane-assignment rules).

**Out of scope:** PT-06/PT-09 benchmark fixtures (deferred, needs spending cap); C19 redesign; provider-side gateway availability; latency work that is not a freeze/idle/silent-block class.

## §3 Approach

Audit-first, then fix — because the user demanded root cause before fix. Each audit lane walks its file family against the defect-class checklist (SPEC FR-001): missing spawn timeouts, unbounded waits/loops, sync I/O on hot paths, stdin reads, lock waits, unbounded growth, dead-letter exits, and — mapped per file — silent `exit 0` on configured work vs. legal silence for irrelevant events (SPEC §8). Lane audits also clear-or-confirm the planner's seed list (SPEC §1); `.claude/ukit/.ukit/` is a verified convention and must not be re-flagged.

Root-cause standard (SPEC FR-002): `confirmed` requires repro output OR code-level proof (file:line + mechanism). Audits may write small throwaway repro scripts under `/tmp` or `tests/fixtures/` scratch space but MUST NOT modify shipped source. Suspects without proof stay `suspect` and are never fixed.

Consolidation gate (TASK-053): merges the four lane files into `BUGS-2.6.2.md` (schema SPEC §7), dedupes cross-lane sightings of the same mechanism, assigns each confirmed bug to exactly one lane by file ownership (cross-lane-spanning fixes use the SPEC §6 majority-ownership rule, recorded in the row's `Cross-lane files:` field), and verifies ≥10 confirmed. If <10: planner-mandated second audit round on deprioritized surfaces (telemetry paths, benchmarks helpers, `src/stack/**`, adapter-presets) BEFORE any fix starts — fabricating bugs is worse than an honest shortfall, but the user asked for ≥10 so the hunt widens before it concedes.

Fix tasks: per assigned register row — write the RED regression test first (reproduces the root cause, fails before fix), implement the fix spec, GREEN, run the lane's suite slice, record commit in the register. Announcement fixes assert the exact §8 JSON shape. Mirror edits always land template + installed dev-mirror together (parity suites guard). No drive-by refactors; any change outside the register row needs a Discussion note first.

## §4 Test Plan

Audit tasks are evidence tasks: their "tests" are verification procedures proving each register claim; fix tasks are TDD bugfix work. Edge kinds are genuinely different per RULES. Headline matrix:

| Task | Happy | Edge kind A | Edge kind B | Regression |
|---|---|---|---|---|
| TASK-049–052 | each seed suspect resolved (confirmed with evidence OR cleared with proof) | boundary: seed marked `suspect` when proof incomplete — never confirmed | negative: verified-clean C19 surface not re-flagged as a bug | none (read-only; `git status` shows only the audit file) |
| TASK-053 | ≥10 confirmed merged, each Lane assigned, zero file collisions in wave 3 | gate: <10 confirmed triggers mandated second-round audit, not fixes | dedup: two lanes reporting one mechanism merge to one BUG-ID | schema: every `confirmed` row has root cause + evidence |
| TASK-054–057 | every assigned bug: RED test → fix → GREEN → commit recorded | contract: §8 JSON shapes byte-asserted for announcement fixes | isolation: fix diff touches only register-listed files (precision check) | regression: repro test permanent + lane suite slice green |
| TASK-058 | `yarn test` + `test:liveness` + `test:release-core` + `test:artifact` green | sweep: scripted assertion that every blocking/degrade hook path emits §8 output | parity: template↔mirror byte-parity suites green | status: every `fixed` row → `verified` |
| TASK-059 | bump 2.6.2 + publish + `npm view` parity | atomicity: no bump without same-cycle publish | completeness: CHANGELOG enumerates every fixed BUG-ID | regression: `release:verify --post-publish` |

## §5 Verification Commands

`package.json` scripts available: `test` (vitest), `test:liveness`, `test:release-core`, `test:artifact`, `release:verify`, `doctor`, `index:build`, `index:refresh`, `index:query`, `bug:triage`. **No lint/typecheck script exists — N/A stated explicitly.**

Per-task targeted commands live in each task file. Wave boundaries: `yarn test`. Gate sweeps:

```bash
yarn test
yarn test:liveness
yarn test:release-core
yarn test:artifact
yarn release:verify          # pre-publish
npm publish                  # orchestrator's real publish step
yarn release:verify --post-publish
npm view @ngockhoale/ukit version   # == 2.6.2
```

## §6 Acceptance Criteria

- [ ] `docs/AI_HANDOFF/BUGS-2.6.2.md`: ≥10 bugs at `verified`; every `confirmed`/`fixed`/`verified` row carries root cause + evidence + regression test + commit.
- [ ] Announcement contract enforced: scripted sweep proves no blocking/degrade hook exit is silent (SPEC §8).
- [ ] ≥1 confirmed bug in the "sits idle and does nothing" class (hang/idle-loop/silent-block) is fixed — the user's named priority.
- [ ] All fix diffs land inside register-listed files; template↔mirror parity green.
- [ ] Full suite + liveness + release-core + artifact green at TASK-058.
- [ ] `package.json` + runtime config = `2.6.2`; CHANGELOG lists BUG-IDs; publish + registry parity in the same cycle.
- [ ] `ukit install` remains the only user command; security invariants verbatim.

## Planner self-audit

Audit lanes are read-only-by-contract (only their audit file may be written); the four audit file paths are unique, so wave 1 has no write collisions — audit read surfaces are declared shared-read (e.g. `.claude/settings.json` is read by lanes A+D; `hook-input.mjs` by lanes A+B), and only writes must be disjoint. Wave-3 lanes own write-disjoint file families per SPEC §6 + the cross-lane rules above; TASK-053's Lane assignment (incl. the majority-ownership rule for cross-lane-spanning fixes) is the arbitration point for any bug surfacing in the "wrong" file set. The ≥10 count gates FIXES, not AUDITS — audits report truth, the gate widens the hunt if short. `.claude/ukit/.ukit/` was verified a convention during planning and is recorded in SPEC §1 to prevent re-flagging. No cycle in the dependency graph (049–052 → 053 → 054–057 → 058 → 059).

## Plan Review Log

### Round 1 — 2026-09-18 · independent plan reviewer (P2.5) · REVIEW_TARGET_TYPE=plan
Status: Issues Found

Findings:
1. Wave-3 write collision: `templates/.omp/config.yml` is inside TASK-055's `templates/.omp/**` AND listed explicitly in TASK-057 — the installed-side carve-out (`.omp/hooks/**` vs `.omp/config.yml`) was not mirrored for templates; TASK-055 should read `templates/.omp/**` except `config.yml`.
2. Minor — wave-1 read overlap vs "disjoint" claim: TASK-049 reads `.claude/settings.json` also inside TASK-052's `.claude/settings*.json`, and `hook-input.mjs` falls inside TASK-050's `runtime/*.mjs` glob; harmless (read-only, dedup at gate) but the disjointness claim covers reads inaccurately.
3. Minor — cross-lane fix unhandled: a confirmed bug whose fix needs files in two lanes' sets (e.g. `src/core/**` + `.claude/settings*.json`) gets exactly one Lane at TASK-053; no rule states who edits the foreign-set file.

Verified OK: ≥10 gate enforceable (confirmed requires root cause + evidence; <10 → mandated second audit round before any fix; deferred excluded); audits are read-only so no fix-without-root-cause path; sequencing 049–052 → 053 → 054–057 → 058 → 059 is acyclic and release is last + atomic; all 11 task files exist; every FR is testable via register/suite/§8-JSON assertion.

### Round 1 resolution — 2026-09-18 · planner (P2 revision)
Status: Findings Addressed

1. Wave-3 collision (fixed): `templates/.omp/config.yml` carved out of lane B — TASK-055 Target Files now read `templates/.omp/**` EXCEPT `config.yml` (lane D owns); PLAN §2 TASK-055 row, wave-structure note, and SPEC §6 lane-B boundary updated; TASK-057 notes it owns the file exclusively.
2. Read overlap (fixed — wording amendment chosen over narrowing surfaces): audits are declared read-only-shared-read — reads may overlap, only writes must be disjoint. Amended in PLAN §2 header + wave structure + self-audit, SPEC §6 intro + §15 checklist; shared-read pairs declared inline in TASK-049/050/052 Target Files.
3. Cross-lane fix rule (added): SPEC §6 gained "Lane-assignment rules" — a fix spanning two lanes' sets is assigned wholly to the lane owning the majority of the fix's files; that lane gains cycle-scoped ownership of the foreign file(s), recorded in the register row's new `Cross-lane files:` field (SPEC §7). TASK-053 consolidation text/test/AC now perform this assignment; all four fix tasks (054–057) reference the grant.
4. Re-verified: no remaining same-wave write overlap; lane-C's conditional `tests/manifest*/**` carve-out in TASK-056 dropped so `tests/manifest/**` is exclusively lane D's.

## Planner Report

PLANNER_MODEL: claude-opus-4-1
PLAN_REVIEW: Round 1 Issues Found → findings addressed (Round 1 resolution entry above; surgical edits only, no re-plan)

### Round 2 — 2026-09-18 · independent plan reviewer (P2.5, final round) · REVIEW_TARGET_TYPE=plan
Status: Approved

Verified resolutions:
1. `templates/.omp/config.yml` fully carved out of lane B — absent from TASK-055 Target Files and PLAN §2 row; TASK-057 claims it exclusively; SPEC §6 lane-B boundary + lane-assignment rule updated consistently.
2. Wave-3 write sets pairwise disjoint: 054 (hooks + `hook-input.*` + `tests/hooks/**`), 055 (runtime minus hook-input + index + `templates/.omp/**` minus `config.yml` + `.omp/hooks/**` + `tests/liveness/**` minus classifyHang), 056 (`bin/ukit` + `src/**` + own test trees + `classifyHang.test.js`; the lane-C `tests/manifest*` carve-out correctly dropped), 057 (settings + manifests + both `omp/config.yml` + RUN.md semantics + `tests/{manifest,consistency,handoff}/**`). `tests/handoff/**` correctly lane-D-exclusive in both task files.
3. Cross-lane grant rule present: SPEC §6 lane-assignment rules define whole-assignment majority-ownership + `Cross-lane files:` field; SPEC §7 schema + invariants carry the field; all four fix tasks (054–057) reference it in Target Files.
4. Shared-read amendment applied consistently (SPEC §6 intro, PLAN §2 header/wave-structure/self-audit, shared-read pairs declared inline in TASK-049/050/052).

Regressions checked: minor plan-vs-task drift only — TASK-056 claims `tests/stack*/**` (real dir, unclaimed elsewhere) absent from PLAN §2 row; harmless, no collision. `BUGS-2.6.2.md` shared-write by fix lanes is row-scoped per TASK-053 edit protocol — accepted design. No new overlaps or contradictions introduced.

PLAN_REVIEW: Approved by claude-opus-4-1 (Round 2, final)
