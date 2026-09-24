# PLAN — C53: full source audit + defect fixes + release 3.0.4

## §1 Intent

Audit the entire UKit source (`src/`, `scripts/`, `bin/`, shipped hooks, installed
mirror, template payload, manifests, test suite health) for real defects — crashes,
hangs, logic errors, races, security issues, drift, dead code — fix what is found with
regression tests, then ship `3.0.4` (git tag + GitHub Release + npm publish) per the
release policy. Success = every area audited with findings recorded, all fixes green
under fresh verification, and `npm view @ngockhoale/ukit version` == `3.0.4`.

P0 question window: none needed — the request is unambiguous (audit everything, fix
defects, ship). Defaults chosen are recorded in `SPEC.md §14`.

## §2 Scope

**In scope** — 15 tasks, one per audit area + release (full file lists: `SPEC.md §6`):

- TASK-001 CLI entry + commands (`bin/ukit`, `src/cli/**`)
- TASK-002 core lifecycle (`src/core` install/update/uninstall/plan/paths/config, 19 files)
- TASK-003 core hooks/policy/doctor (`src/core` 11 files)
- TASK-004 core handoff/contracts/compact/experiments (`src/core` 11 files)
- TASK-005 core codeintel + output + token (18 files)
- TASK-006 core memory (11 files)
- TASK-007 index + routing (`src/index`, 13 files)
- TASK-008 decision plane (`src/decision`, 7 files)
- TASK-009 diagnostics/render/skill/learning/stack/context/bug/manifest (20 files)
- TASK-010 scripts toolchain (`scripts/**`, 18 files incl. `perf-measure.md`)
- TASK-011 shipped hooks (`template_project/.claude/hooks/*`, 27 files incl. `session-start.md`)
- TASK-012 installed mirror + omp/codex payload (`template_project/.claude/ukit/**` 49,
  `.omp` 11, `.codex` 2, `.ukit` 1 = 63 payload files; installed `.claude/{ukit,hooks,
  skills,agents,commands,config}` + `.codex/*` + `.claude/settings.json` audit-only)
- TASK-013 template payload + manifests + docs drift (skills/agents/commands/config,
  `template_project/.claude/settings.json`, `template_project/ukit/` seed,
  `template_user/**`, `LICENSE`, ignore files, `manifests/*.yaml`, root docs,
  `docs/` subdirs reference-drift only, `docs/AI_HANDOFF/RULES.md` §7 fix)
- TASK-014 test suite health (`tests/**` excluding `tests/audit/**`, `vitest.config.js`,
  `package.json` scripts)
- TASK-015 release: version bump, CHANGELOG, tag, GitHub Release, npm publish

**Out of scope**: refactors/cleanup without a defect; new features; dependency upgrades;
executor edits to `INDEX.md`/`ACTIVE.md`/`RUN.md` task rows, `CHANGELOG.md`,
`docs/WORKLOG.md`, `docs/STATUS.md`; `.cache/**` and `.ukit/storage/**` generated state;
`docs/AI_HANDOFF/archive/**`.

**Same-wave file constraint**: TASK-001..014 are wave 1 (all `Dependencies: none`) and
own disjoint file sets — no two share a target file. `package.json` is owned by
TASK-014 (scripts field only) in wave 1 and TASK-015 (version field) in wave 2 —
sequential, no collision. TASK-015 is wave 2, depends on all audit tasks.

## §3 Approach

- **Audit-then-fix in one task**: each task reads its whole scope, records findings,
  fixes real defects with RED→GREEN regression tests, and reports per-file accounting.
  Splitting audit and fix into separate tasks would double the waves for no review gain.
- **Defect classes** (SPEC §5 FR-002): crash/hang, logic, concurrency, security, drift,
  dead code. The BUG-C23-04 class (import-time `process.exit` in library modules) is a
  named pattern to grep for everywhere.
- **Disjoint ownership** is the wave-1 enabler: areas were split along directory/module
  boundaries so 14 tasks run fully parallel; the only shared file (`package.json`) is
  split by field across waves.
- **New tests live in `tests/audit/<area>.test.js`** — one new file per task keeps test
  files disjoint too; vitest auto-collects the directory.
- **Alternatives rejected**: (a) one mega-audit task — violates task-budget validator
  and is unreviewable; (b) audit-only tasks + later fix cycle — doubles latency, loses
  context; (c) per-file tasks — 200+ tasks, orchestration overhead dominates.
- **Global constraints** (inherited by every task): Node ≥20, ESM only, yarn PM; fix
  real defects only — no refactors; keep Claude Code + Codex + omp compatibility
  (PROJECT_IMPORTANT §3); 1 commit per wave; never force-push; `npm publish` only after
  `--dry-run`; no executor edits to orchestrator state files or CHANGELOG/WORKLOG/STATUS.

## §4 Test Plan

Per-task test cases live in each `TASK-xxx.md` (≥1 happy + ≥2 edge cases of different
kinds + regression per fixed defect). Plan-level coverage:

| Type | Test Name | Expected |
|------|-----------|----------|
| happy | Existing suites for each audited module stay green (`tests/cli`, `tests/core`, `tests/index`, `tests/decision`, `tests/hooks`, `tests/consistency`) | 0 regressions at wave boundary `yarn test` |
| edge (malformed input) | Audit invariant tests: corrupt JSON config/package → graceful degradation not crash (per area) | non-zero exit or degraded path, never unhandled throw |
| edge (concurrency) | Lock/atomic-write invariants: concurrent invocations don't corrupt state files | second writer blocked or serialized; file valid JSON after |
| edge (boundary/hang) | No import-time `process.exit`/unbounded await in library modules; CLI deadline fires | grep/AST check + deadline test pass |
| regression | One failing-before test per fixed defect, in `tests/audit/<area>.test.js` or module suite | RED on pre-fix code, GREEN after |
| regression (known defects) | `RULES.md` §7 reference gone; `INDEX.md` enum contains `pending_review`, single `done` | grep checks pass |
| release | `yarn release:verify` + `verify-release.mjs --post-publish` | exit 0; npm/git/package versions equal |

## §5 Verification

Per-task commands are in each task file (narrowed per RULES.md test-selection:
tests-map → path convention → `yarn test:release-core` floor). Plan-level:

```bash
yarn test                                   # wave-boundary regression net (full vitest suite)
yarn test:handoff                           # node:test handoff suites (29 files)
yarn docs:render:check                      # instruction render drift
node .claude/ukit/index/task-budget-validator.mjs docs/AI_HANDOFF/tasks/TASK-0XX.md
yarn release:verify                         # artifact smoke + doc contracts + release-core + npm pack dry-run
node scripts/release/verify-release.mjs --post-publish   # registry parity (TASK-015 only)
```

Lint/typecheck: **none exists** in `package.json` scripts (verified — no `lint`,
`typecheck`, or `tsc` script; project is plain ESM JS). Stated explicitly per RULES.md;
syntax validity is covered by the test suite importing every module.

## §6 Acceptance

- [ ] All 15 tasks `done` in INDEX.md (14 audit + 1 release).
- [ ] Each audit task's Executor Report accounts for every file in its scope.
- [ ] Every fixed defect has RED→GREEN evidence in its task file.
- [ ] `grep -n '§7' docs/AI_HANDOFF/RULES.md` → no `PLAN.md §7` reference; `INDEX.md`
      header enum includes `pending_review` and lists `done` once.
- [ ] `yarn test` + `yarn test:handoff` green after wave 1 and after release prep.
- [ ] `package.json` version `3.0.4`; `git tag -l v3.0.4` exists; `gh release list`
      shows `v3.0.4`; `npm view @ngockhoale/ukit version` prints `3.0.4`;
      `verify-release.mjs --post-publish` exits 0.

## Planner Report

PLANNER_MODEL: @slow (devin/swe-2)

## Planner Self-Audit

Checklist: 14/14 pass
Fixed during audit: INDEX.md header enum corrected in the C53 rewrite (duplicate `done`
removed, `pending_review` added) — folded into FR-004 rather than left for an executor
since the planner owns the INDEX rewrite; `package.json` split across TASK-014 (scripts,
wave 1) and TASK-015 (version, wave 2) to keep wave 1 collision-free; `tests/audit/`
created as the per-task disjoint test home.
Known gaps: audit tasks cannot enumerate defects before they run — each task's Test
Cases therefore combine (a) named audit-invariant tests that must pass and (b) the
mandatory per-defect regression test; a task finding zero defects reports "clean" with
evidence instead of inventing fixes. `src/core` split (TASK-002..006) is by module
cluster, not file count — boundaries are listed file-by-file in SPEC §6 to remove
ambiguity.

## Plan Review Log

### Round 1 — 2026-09-24 · devin/swe-2
Status: Issues Found
**Planner resolution (2026-09-24) — all findings applied:**
  - `src/manifest/*` → folded into TASK-009 (src grab-bag; SPEC §6 + task updated).
  - `template_project/ukit/` seed, `template_project/.claude/settings.json`,
    `template_project/{.gitignore,.npmignore}`, root `.{gitignore,npmignore}`, root
    docs → TASK-013 (goal + Target Files aligned, md-only at template root).
  - Root `.claude/settings.json` → TASK-012 (installed settings surface).
  - `scripts/perf/perf-measure.md` → TASK-010.
  - TASK-014 Target Files now exclude `tests/audit/**` (sibling-owned).
  - PLAN §2 counts corrected: TASK-012 = 49+11+2+1 = 63 payload files + settings.
  - SPEC §6 rows for TASK-009/010/012/013/014 updated to match.

COMPLETENESS:
  - `src/manifest/{loadManifest,selectItems,validateManifest}.js` (3 files) is in no
    task's Target Files — SPEC §6 "Backend: All of `src/`" and FR-001 require full
    coverage. Fold into TASK-013 (owns `manifests/*.yaml` + `tests/manifest/`) or
    TASK-009 grab-bag.
  - `template_project/ukit/` shipped seed dir (`README.md`, `storage/config.json`,
    `storage/cache/*.json`, `storage/memory/user.json`, `.gitkeep`s) uncovered —
    TASK-012 globs match only dotted `.ukit`; `template_project/*.{md,json}` does not
    descend. Add to TASK-012 or TASK-013.
  - `template_project/.claude/settings.json` (hook wiring for all 3 engines) not in
    TASK-013 scope — `config/` glob does not match it. Add explicitly.
  - `template_project/.npmignore` + `.gitignore` uncovered; `.npmignore` decides npm
    tarball contents — release-relevant, add to TASK-013 or TASK-015.
  - `scripts/perf/perf-measure.md` uncovered (TASK-010 covers `*.mjs` + 2 named JSON
    only). Trivial.
  - SPEC §6 TASK-013 row names "root docs drift spot-check" but TASK-013 Target Files
    omit `docs/**` — either add the glob or drop the phrase from SPEC.
CONSISTENCY:
  - TASK-014 Target Files `tests/**` overlaps sibling-created `tests/audit/*.test.js`
    — carve `tests/audit/**` out of TASK-014's fix surface or state sibling files are
    excluded, else the "disjoint file sets" claim is false.
  - PLAN §2 "TASK-012 … 61 files" conflates installed-mirror count (SPEC §1) with
    template scope (SPEC §6: 53 + `.omp` 11 + `.codex` + `.ukit`) — cosmetic count fix.
  - TASK-013 Goal says `template_project/*.{md,json}`; Target Files say `*.md` only —
    align the two (no root `.json` exists today, but `ukit/README.md` is missed either
    way — see Completeness).
CLARITY:
  - none — defect classes, named audit-invariant tests, per-defect RED→GREEN mandate,
    and the "clean report" path are all explicit; audit tasks correctly do not
    pre-enumerate defects.
SCOPE:
  - `src/manifest/` gap (above) is the only hole in the "audit everything" claim; wave
    split, disjoint ownership, and the TASK-015 depends-on-all edge are otherwise
    sound.
YAGNI:
  - none — no unrequested features; `tests/audit/` dir and rejected alternatives are
    justified.

NOTES: Headline issue is the `src/manifest/` coverage hole — small fix (add 3 files to
a named task's Target Files). Everything else is minor scope-tightening; the plan is
executable as written once coverage is patched.

### Round 2 — 2026-09-24 · devin/swe-2
Status: Issues Found

R1 fix verification: all landed — `src/manifest/*` in TASK-009 (goal+targets+test case),
`template_project/ukit/`+settings+ignore files+root docs in TASK-013 (goal/targets aligned,
md-only), `perf-measure.md` in TASK-010, root `.claude/settings.json` in TASK-012,
`tests/audit/**` excluded from TASK-014, PLAN §2 count = 63, SPEC §6 rows updated.
`src/` coverage re-verified complete: 125 files, `src/core` 36-file split is an exact
3-way partition (diff-verified). No lint/typecheck script exists — PLAN §5 claim correct.

COMPLETENESS:
  - `template_user/` (4 files: `README.md`, `playbooks/{bug-fix,issue-implementation}.md`,
    `storage/config.json`) is shipped via `package.json` files field and referenced by
    `src/core/{paths,runInstallPipeline}.js`, but is in no task's Target Files — same
    gap class as R1's `template_project/ukit/` finding. Add to TASK-013.
  - `template_project/.claude/hooks/session-start.md` (shipped) is missed by TASK-011's
    `*.{sh,mjs}` Target Files glob — add `*.md` to TASK-011 or fold into TASK-013.
  - Root `.codex/{settings.json,README.md}` — installed codex surface, verified drifted
    vs `template_project/.codex/` — uncovered: TASK-012 audits `template_project/.codex/**`
    + root `.claude/settings.json` but not the parallel root `.codex/` files. Add to TASK-012.
  - `LICENSE` (in `package.json` files field) uncovered — trivial, fold into TASK-013.
  - `docs/` subdirs (`research/`, `archive/`, `plans/`, `AI_REPORT/`, `pstack/`,
    `_baseline/` — 95 files) fall outside TASK-013's `docs/*.md` glob. Historical prose;
    either widen to `docs/**` or record an explicit exclusion in SPEC §3 — currently
    ambiguous whether "audit everything" intends to skip them.
CONSISTENCY:
  - TASK-012 Goal still says `template_project/.claude/ukit/{index,runtime}/**` (53 files)
    — actual 49; PLAN §2 + SPEC §6 correctly say 49. Stale goal count.
  - PLAN §2 + SPEC §1/§6 say hooks = 26 files — actual 27 (incl. `session-start.md`).
  - TASK-009 Goal/PLAN §2 say 21 files — actual 20 (7+3+1+2+1+2+1+3).
  - SPEC §1 "61-file installed mirror (`template_project/.claude/ukit/**`)" still conflates
    installed (172 incl. runtime state) with template (49) — the R1 fix corrected PLAN §2
    but not this SPEC §1 instance.
CLARITY:
  - Installed `.claude/{hooks,skills,agents,commands,config}` mirrors are not named in any
    task's Target Files (only `.claude/ukit` + `settings.json` are); drift is covered by
    parity tests, but the "audit every file" claim has this implicit hole — state whether
    installed mirrors are audit scope or test-only scope.
SCOPE:
  - none — wave split, disjoint ownership, and the TASK-015 depends-on-all edge remain
    sound; `package.json` field-split across waves is correctly documented in both tasks.
YAGNI:
  - none — no unrequested features; all scope additions are shipped/source files.

NOTES: R1 fixes are correct and complete as far as they went; the remaining findings are
the same coverage-gap class in 3 spots the R1 sweep missed (`template_user/`, hooks `*.md`,
root `.codex/`) plus stale counts. All fixes are one-line Target Files additions — the plan
is executable once patched.

### Round 3 — findings applied without re-review
Loop cap reached (2 rounds); planner applied every Round 2 finding directly:
  - `template_user/**` (4 files) → TASK-013 Target Files + goal + SPEC §6.
  - `template_project/.claude/hooks/session-start.md` → TASK-011 glob widened to `*`
    (all file types); count corrected 26 → 27; new test case 5 covers stale hook docs.
  - Root `.codex/{settings.json,README.md}` → TASK-012 installed audit-only surface
    (confirmed drifted today); fix via `template_project/.codex/**` + sync script.
  - `LICENSE` → TASK-013.
  - `docs/` subdirs (95 files) → TASK-013 scoped to reference-drift audit only;
    prose review of archive/pstack material explicitly out of scope.
  - Stale counts corrected: TASK-009 21→20, TASK-011 26→27, TASK-012 53→49,
    SPEC §1 "61-file installed mirror" → "63-file shipped engine payload" with
    breakdown (49+11+2+1).
  - Installed `.claude/{hooks,skills,agents,commands,config}` mirrors now named in
    TASK-012 Target Files as audit-only surfaces — fix surface stays in owning
    template tasks (011/013) + `template_project/.codex/**`, preserving wave-1
    disjointness.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
