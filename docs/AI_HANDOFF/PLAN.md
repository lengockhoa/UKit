# PLAN — Cycle C22: hang/idle/silent-block re-audit + fix (target release 2.6.4)

## §1 Intent

User request (verbatim): "làm lại. giờ ở patch này. tôi muốn review lại toàn bộ ukit. hãy debug và fix toàn bộ những lỗi liên quan tới đứng im hệ thống, treo lại và không làm gì. để ý mấy cái hook gây nghẽn mà im lặng không nói gì, nếu có thì phải thông báo ra để tôi biết và fix. tìm cho tôi ít nhất 10 lỗi với root cause cụ thể. phải có root cause mới fix. fix phải thật chính xác. không được fix chỗ này thì hư chỗ khác. tôi muốn lên patch mới là bản ít bug nhất có thể. đặc biệt phải fix được lỗi đứng im và không làm gì tiếp."

C22 is the same bug-hunt mandate as C21 run again on the 2.6.3 base — a second full audit pass, not a redo. Four read-only audit lanes produce lane files; a consolidation gate merges them into `docs/AI_HANDOFF/BUGS-2.6.4.md`, pre-seeded with the two carried C21 residuals (R1, R2 — already confirmed, straight to fix-track) and re-trying the seven C21 suspects under the same proof bar; ≥10 confirmed rows open the fix wave; four fix lanes repair them (one bug ↔ one root cause ↔ one regression test ↔ one commit slice); a regression gate proves nothing else broke; release 2.6.4 ships atomically.

Locked constraints: C19 liveness architecture + C21 announcement layer are the base — fixes work inside them, never rip them out. Sensitive-data gate stays fail-closed default-ON; no secret values in any output. Every blocking/degrading hook path announces (SPEC §8 shapes); silent exit stays legal ONLY for irrelevant events/no-op passes. No fix without a documented root cause. Fixes preserve surrounding contracts incl. exported signatures (FR-007 caller enumeration) — fixing one place must not break another.

## §2 Scope

| Task | Deliverable | Target files (writes disjoint within each wave; wave-1 audit reads are declared shared-read) |
|---|---|---|
| TASK-060 | Lane-A audit: 22 hook scripts + stdin staging + post-C21 async-conversion regression surface + registration | read-only audit of `.claude/hooks/**`, `templates/.claude/hooks/**`, `.claude/ukit/runtime/hook-input.*`, `templates/.claude/ukit/runtime/hook-input.*`, `.claude/settings.json` (registration only); writes `docs/AI_HANDOFF/audit/lane-a-hooks.md` |
| TASK-061 | Lane-B audit: runtime .mjs + index helpers + omp bridge + storage growth incl. R1 surface | read-only audit of `.claude/ukit/runtime/*.mjs`, `.claude/ukit/index/*.mjs`, `templates/.claude/ukit/**`, `templates/.omp/**`, `.omp/**`, `.ukit/storage/**`; writes `docs/AI_HANDOFF/audit/lane-b-runtime.md` |
| TASK-062 | Lane-C audit: CLI + source core + scripts + diagnostics | read-only audit of `bin/ukit`, `src/**`, `scripts/**`; writes `docs/AI_HANDOFF/audit/lane-c-cli.md` |
| TASK-063 | Lane-D audit: wiring/manifest/settings/omp config + RUN.md consumers + config drift + residual verification | read-only audit of `.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/RUN.md` consumers, `.ukit/storage/config.json`; writes `docs/AI_HANDOFF/audit/lane-d-wiring.md` |
| TASK-064 | Consolidate register + gate ≥10 confirmed | `docs/AI_HANDOFF/BUGS-2.6.4.md` (sole writer; merges lane audits, numbers R1/R2 in, dedupes, sets Lane per §6 map incl. cross-lane grants) |
| TASK-065 | Lane-A fixes (hook/staging/announcement bugs + R2 `handoff-resume.sh`) | `.claude/hooks/**`, `templates/.claude/hooks/**`, `.claude/ukit/runtime/hook-input.*`, `templates/.claude/ukit/runtime/hook-input.*`, `tests/hooks/**` |
| TASK-066 | Lane-B fixes (runtime/index/storage bugs + R1 `compact-threshold.mjs` + `execution-ledger.mjs`) | `.claude/ukit/runtime/**` (except hook-input.*), `.claude/ukit/index/**`, `templates/.claude/ukit/**` (except hook-input.*), `templates/.omp/**` except `config.yml`, `.omp/hooks/**`, `tests/liveness/**` except `classifyHang.test.js` |
| TASK-067 | Lane-C fixes (CLI/core/scripts bugs) | `bin/ukit`, `src/**`, `scripts/**`, `tests/cli/**`, `tests/core/**`, `tests/index/**`, `tests/context/**`, `tests/scripts/**`, `tests/stack/**`, `tests/render/**`, `tests/liveness/classifyHang.test.js` |
| TASK-068 | Lane-D fixes (wiring/manifest/handoff-state bugs) | `.claude/settings*.json`, `templates/.claude/settings*.json`, `templates/.omp/config.yml`, `.omp/config.yml`, `manifests/**`, `docs/AI_HANDOFF/RUN.md`, `tests/manifest/**`, `tests/consistency/**`, `tests/handoff/**` |
| TASK-069 | Regression gate: full suite + announcement sweep + parity + residual verify | `tests/**` (fix fallout only), `BUGS-2.6.4.md` status→verified |
| TASK-070 | Docs + atomic 2.6.4 release | `CHANGELOG.md`, `docs/WORKLOG.md`, `docs/STATUS.md`, `docs/MEMORY.md`, `package.json`, `.ukit/storage/config.json`, publish |

**Wave structure (file-ownership verified write-disjoint within each wave; wave-1 audit read surfaces may overlap — audits are read-only-shared-read, only writes must be disjoint):**

- Wave 1 (parallel audits, all read-only + one audit file each): TASK-060, TASK-061, TASK-062, TASK-063
- Wave 2 (gate): TASK-064 — depends on all four audits
- Wave 3 (parallel fixes, write-disjoint file families per SPEC §6 lane map — `templates/.omp/config.yml` and `.ukit/storage/config.json` are lane D's, carved out of lane B's globs): TASK-065, TASK-066, TASK-067, TASK-068 — each depends on TASK-064; a lane with zero confirmed rows is cancelled by the gate (`cancelled_superseded` with Discussion note), a lane with ≥1 keeps its own task. **Sole sanctioned shared write:** `BUGS-2.6.4.md` — row-scoped + append-only; each lane updates only its own rows' Status/Fix commit/Regression test fields (protocol written into the register header by TASK-064).
- Wave 4: TASK-069 — depends on all fix tasks
- Wave 5: TASK-070 — depends on TASK-069

**Cross-lane file rules (prevent same-wave collisions):** `tests/liveness/classifyHang.test.js` belongs to lane C; all other `tests/liveness/**` to lane B. `tests/handoff/**` belongs to lane D even when the bug's code lives in lane A — lane A documents the needed assertion in its register row instead of editing there. `docs/AI_HANDOFF/RUN.md` semantics fixes are lane D regardless of which hook reads it. `templates/.omp/config.yml` + `.omp/config.yml` + `.ukit/storage/config.json` are lane D's; `.omp/**` minus `config.yml` is lane B's. If a confirmed bug's `Surface:` sits outside its lane's file set, TASK-064 reassigns the Lane field to the owning lane before wave 3 — never two lanes editing one file. A confirmed bug whose fix spans two lanes' file sets is assigned wholly to the lane owning the majority of the fix's files; that lane gains explicit ownership of the foreign file(s) for this cycle via the register row's `Cross-lane files:` field (SPEC §6 lane-assignment rules). One file serving two confirmed rows is granted wholly to ONE lane which implements both rows' edits there. Residual pre-assignments: R1 → lane B, R2 → lane A.

**Out of scope:** C21-fixed mechanisms (re-verify only, with evidence); PT-06/PT-09 benchmark fixtures; C19 redesign; provider-side gateway availability; latency work that is not a freeze/idle/silent-block/growth class.

## §3 Approach

Audit-first, then fix — because the user demanded root cause before fix, twice now. Each audit lane walks its file family against the defect-class checklist (SPEC FR-001): missing spawn timeouts, unbounded waits/loops, sync I/O on hot paths (incl. module-bottom sync side effects reached via `await import`), stdin reads, lock waits, unbounded growth (files + count + convergence), dead-letter exits, silent `exit 0` on configured work vs. legal silence (SPEC §8), AND the post-C21 regression surface: every `await fsp.*` conversion verified inside an armed deadline, every announce-shim verified on every degrade path it claims to cover, every `Phase:` consumer counted. Lane audits also clear-or-confirm the planner's seed list (SPEC §1) and re-try the seven C21 suspects; `.claude/ukit/.ukit/` the DIRECTORY is a verified convention (not re-flagged) — only file growth under it is in scope.

Audit hygiene rule (learned in recon): all source-tree greps MUST exclude `**/.ukit/backups/**` and `**/*.bak` — stale pre-fix backup copies already produced false `spawnSync`-without-timeout hits in planner recon; a finding whose only evidence is a `.bak` file is automatically `suspect`.

Root-cause standard (SPEC FR-002): `confirmed` requires repro output OR code-level proof (file:line + mechanism). Audits may write small throwaway repro scripts under `/tmp` or `tests/fixtures/` scratch space but MUST NOT modify shipped source. Suspects without proof stay `suspect` and are never fixed.

Consolidation gate (TASK-064): merges the four lane files into `BUGS-2.6.4.md` (schema SPEC §7, incl. `Source:` lineage field), numbers the two carried residuals into the C22 sequence as `confirmed`, dedupes cross-lane sightings of the same mechanism, assigns each confirmed bug to exactly one lane by file ownership (cross-lane-spanning fixes use the SPEC §6 majority-ownership rule, recorded in `Cross-lane files:`), and verifies ≥10 confirmed (residuals count). If <10: planner-mandated second audit round on deprioritized surfaces (benchmarks helpers, `src/stack/**`, adapter-presets, docs/tooling scripts) BEFORE any fix starts — fabricating bugs is worse than an honest shortfall, but the user asked for ≥10 so the hunt widens before it concedes.

Fix tasks: per assigned register row — write the RED regression test first (reproduces the root cause, fails before fix), implement the fix spec, GREEN, run the lane's suite slice, record commit in the register. Announcement fixes assert the exact §8 JSON shape. The R1 fix MUST enumerate every `buildCompactThresholds`/`resolveCompactCapacity` caller before choosing sync→async vs pre-read (FR-007) — the chosen posture is recorded in the row. Mirror edits always land template + installed dev-mirror together (parity suites guard). No drive-by refactors; any change outside the register row needs a Discussion note first.

## §4 Test Plan

Audit tasks are evidence tasks: their "tests" are verification procedures proving each register claim; fix tasks are TDD bugfix work. Edge kinds are genuinely different per RULES. Headline matrix:

| Task | Happy | Edge kind A | Edge kind B | Regression |
|---|---|---|---|---|
| TASK-060–063 | each seed suspect resolved (confirmed with evidence OR cleared with proof) | boundary: seed marked `suspect` when proof incomplete — never confirmed | negative: `.bak`/backups-dir evidence never counted as shipped-source proof; verified-clean C21 surface not re-flagged | none (read-only; `git status` shows only the audit file) |
| TASK-064 | ≥10 confirmed merged (incl. R1/R2), each Lane assigned, zero file collisions in wave 3 | gate: <10 confirmed triggers mandated second-round audit, not fixes | dedup: two lanes reporting one mechanism merge to one BUG-ID | schema: every `confirmed` row has root cause + evidence + Source |
| TASK-065–068 | every assigned bug: RED test → fix → GREEN → commit recorded | contract: §8 JSON shapes byte-asserted for announcement fixes; R1 caller-enumeration complete before API change | isolation: fix diff touches only register-listed files (precision check) | regression: repro test permanent + lane suite slice green |
| TASK-069 | `yarn test` + `test:liveness` + `test:release-core` + `test:artifact` green | sweep: scripted assertion that every blocking/degrade hook path emits §8 output | parity: template↔mirror byte-parity suites green | status: every `fixed` row → `verified` |
| TASK-070 | bump 2.6.4 + publish + `npm view` parity | atomicity: no bump without same-cycle publish | completeness: CHANGELOG enumerates every fixed BUG-ID | regression: `release:verify --post-publish` |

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
npm view @ngockhoale/ukit version   # == 2.6.4
```

## §6 Acceptance Criteria

- [ ] `docs/AI_HANDOFF/BUGS-2.6.4.md`: ≥10 bugs at `verified`; every `confirmed`/`fixed`/`verified` row carries root cause + evidence + regression test + commit; R1 + R2 carried rows fixed and verified.
- [ ] Announcement contract enforced: scripted sweep proves no blocking/degrade hook exit is silent (SPEC §8).
- [ ] ≥1 confirmed bug in the "sits idle and does nothing" class (hang/idle-loop/silent-block) is fixed — the user's named priority.
- [ ] All fix diffs land inside register-listed files; template↔mirror parity green; R1 caller-enumeration respected (no half-migrated API).
- [ ] Full suite + liveness + release-core + artifact green at TASK-069.
- [ ] `package.json` + runtime config = `2.6.4`; CHANGELOG lists BUG-IDs; publish + registry parity in the same cycle.
- [ ] `ukit install` remains the only user command; security invariants verbatim.

## §7 Task split

The §2 table IS the task split: 4 audit lanes (060–063) → consolidation gate (064) → 4 fix lanes (065–068) → regression gate (069) → release (070). Rationale: identical shape to C21 which produced 17 confirmed; audits stay read-only so wave-1 parallelism is safe; whole-file lane grants in wave 3 prevent the same-file collision learned in cycle-21; carried residuals ride inside their owning lanes' fix tasks rather than separate tasks (they already carry root cause — a separate task would only add handoff overhead).

## Planner self-audit

Audit lanes are read-only-by-contract (only their audit file may be written); the four audit file paths are unique, so wave 1 has no write collisions — audit read surfaces are declared shared-read (`.claude/settings.json` read by lanes A+D; `compact-threshold.mjs` by lanes B+D; `handoff-resume.sh` by lanes A+D), and only writes must be disjoint. Wave-3 lanes own write-disjoint file families per SPEC §6 + the cross-lane rules above; TASK-064's Lane assignment (incl. majority-ownership rule) is the arbitration point for any bug surfacing in the "wrong" file set. Residuals are pre-assigned to lanes that wholly own their fix files (R1→B: `compact-threshold.mjs` + `execution-ledger.mjs` are both `runtime/*.mjs`; R2→A: `handoff-resume.sh` is `.claude/hooks/*.sh` — NOT lane D despite being handoff-machinery, because lane D owns RUN.md *semantics*, not the hook script file; this differs from C21's grant of context-*.sh to lane D and prevents repeating that collision). The ≥10 count gates FIXES, not AUDITS — audits report truth; the gate widens the hunt if short; the 2 residuals + 7 re-tried suspects + recon-verified growth surfaces (945+3383+239+40 live files) make ≥10 reachable without fabrication. No cycle in the dependency graph (060–063 → 064 → 065–068 → 069 → 070).

## Planner Report

PLANNER_MODEL: claude-opus-4-1
PLAN_REVIEW: self-audit passed (see §Planner self-audit) — independent P2.5 review runs inside the handoff-fullstack flow per RULES §Phase-2 gate; any Issues Found are applied as surgical edits logged in a Plan Review Log section appended below, never a re-plan.

## Plan Review Log

**P2.5 independent review (code-reviewer, 2026-09-18): CHANGES_REQUESTED — 7 findings, all applied as surgical edits:**

1. [major] `.ukit/storage/config.json` double-granted (lane B glob ∩ lane D) → SPEC §6 lane B now `.ukit/storage/**` EXCEPT `config.json`; grant added to TASK-066 Target Files. Also fixed TASK-066 omitting `.ukit/storage/**` entirely.
2. [major] `BUGS-2.6.4.md` undeclared shared wave-3 write → declared sole sanctioned shared write, row-scoped + append-only protocol (PLAN §2 wave-3, SPEC §6, TASK-064 test 4); TASK-064 writes the protocol into the register header.
3. [minor] Unowned file sets → lane B now owns `.omp/**` minus `config.yml` (symmetric parity) + `.claude/ukit/*.json`; stray `tests/{benchmarks,fixtures,integration,helpers.js}` resolve via majority-ownership at consolidation (SPEC §6).
4. [minor] Two-rows-one-file arbitration unstated → rule added: file granted wholly to one lane which implements both rows' edits (SPEC §6, PLAN §2, TASK-064 test 4).
5. [minor] TASK-064 <10 fallback underspecified → executor runs round-2 audit inline on benchmarks/adapter-presets/docs-tooling (NOT `src/stack/**` — already lane C wave-1); outcome recorded in register header; still <10 → wave 3 opens short, stated honestly.
6. [minor] SPEC §14 vs PLAN §2 lane-cancellation mismatch → unified: 0 rows → `cancelled_superseded`; ≥1 → keeps own task (both texts aligned).
7. [nit] R1 `execution-ledger.mjs` line drift (:1685 → ~:1705 inside `isDirectRun()`) → noted in TASK-066; executors anchor on mechanism, not line numbers.

Verdict after fixes: plan approved to proceed — wave-1 audits unaffected by all edits.
