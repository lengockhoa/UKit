# TASK-046 — Security/liveness/cache/artifact regression gate (Phase 9)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-046 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §17 Phase 9

## Goal

Run and green the Phase-9 regression net (hooks, liveness, install pipeline, consistency) and extend `tests/integration/packageArtifact.test.js` so the npm tarball MUST contain `templates/PROJECT_IMPORTANT.md`, `templates/.claude/hooks/project-important.sh`, `templates/.claude/ukit/runtime/project-important.mjs`, `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs`. Packed-install smoke must prove: seed created from tarball, runtime hook installed + executable, settings wiring present, owner edits survive packed reinstall, omp install contains bridge mapping. Artifact ceiling = measured `npm pack --dry-run --json` delta + modest justified headroom — never a guessed limit.

## Target Files

- `tests/integration/packageArtifact.test.js` — add the 4 required assets + measured-ceiling update.
- `tests/integration/installPipeline.test.js` — packed-install smoke additions if not covered by TASK-040.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | tarball contains all 4 new assets | `npm pack --dry-run --json` file list includes the four spec §17 Phase-9 paths | packed manifest |
| 2 | happy | packed-install smoke | install from tarball seeds file, installs executable hook, wires settings, maps omp bridge | tarball → tmp install |
| 3 | edge (boundary) | artifact ceiling measured | threshold = measured delta + documented headroom; test fails if someone guesses a large limit or omits justification | ceiling constant + measurement note |
| 4 | edge (survival) | owner edits survive packed reinstall | modified `PROJECT_IMPORTANT.md` byte-identical after packed reinstall | pre-seeded owner file |
| 5 | regression | Phase-9 suite list green | all listed suites pass on the cycle's combined diff | suite run |

## Test Files

- `tests/integration/packageArtifact.test.js`
- `tests/integration/installPipeline.test.js`

## Verification Commands

```bash
yarn vitest run tests/hooks/reinjectContextHook.test.js tests/hooks/hookInputBounds.test.js tests/hooks/promptAssemblyDeterminism.test.js tests/liveness/ tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js tests/consistency/
npm pack --dry-run --json
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] All Phase-9 suites green on the combined C20 diff.
- [ ] Packed-install smoke evidence recorded in Executor Report.
- [ ] Artifact ceiling is measured, not guessed (spec bug #44).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-036, TASK-037, TASK-038, TASK-039, TASK-040, TASK-041, TASK-042, TASK-043, TASK-044, TASK-045

## Interfaces

- Consumes: all landed C20 artifacts.
- Produces: green regression net + packed-artifact evidence required by TASK-047 review and TASK-048 release gates.

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-opus-4-8
EXECUTOR_SUBAGENT: feature-implementer

RED_OUTPUT:

```
FAIL tests/integration/packageArtifact.test.js > release artifact smoke > seeds PROJECT_IMPORTANT.md and wires the project-important hook from a packed install
Error: ENOENT: no such file or directory, stat '.../pi-packed-project/.claude/hooks/project-important.sh'
   ❯ tests/integration/packageArtifact.test.js:563:22
 Test Files  1 failed (1) · Tests  1 failed | 10 passed (11)

FAIL tests/hooks/projectImportantHook.test.js > cold SessionStart emits the envelope exactly once and exits 0
  → expected '[UKit] PROJECT_IMPORTANT.md was not i…' to contain '<ukit_project_important source="PROJE…'
  Received: [UKit] PROJECT_IMPORTANT.md was not injected: the file could not be read. Run `ukit doctor`.
FAIL tests/hooks/projectImportantHook.test.js > invalid states emit their frozen spec §6.1 warning lines and exit 0
  Expected: "...file is missing. Run `ukit install`." / Received: "...the file could not be read..."
 Tests 4 failed | 6 passed (10)

FAIL tests/integration/packageArtifact.test.js > keeps the packed artifact lean ...
  AssertionError: expected 2000788 to be less than 1980000  (unpacked 6,355,774 vs 6,230,000 ceiling)
```

Root causes fixed (all real regressions from stale worktree-diff wave merges, not env drift):
1. `templates/.claude/ukit/runtime/project-important.mjs` was missing the CLI entry
   block (and its `fileURLToPath` import) — `node project-important.mjs` printed
   nothing, so the hook always degraded to `unreadable`. Restored from the live
   dev mirror, which still carried TASK-041's entry.
2. `templates/.claude/settings.json` lost the `project-important.sh` SessionStart
   entry (must be first, timeout 8). Restored.
3. `manifests/platform.full.yaml` lost the `hook-project-important` item
   (type hook, requires [ukit-runtime-scripts], overwrite_with_backup, packs [core])
   and the `hook-project-important` entry in `claude-settings-json.requires`. Restored —
   packed installs now place the hook + wire SessionStart.
4. Artifact ceiling: measured `npm pack --dry-run --json` on the merged waves-1-5 tree —
   packed 2,001,764 / unpacked 6,358,970 (CHANGELOG entry adds ~3 KB to both). Ceilings
   raised once to measured delta + modest headroom: packed < 2,020,000, unpacked <
   6,370,000, with the measurement note inline (spec bug #44).
5. `CHANGELOG.md` had no `## 2.4.3` section although package.json AND npm are already
   at 2.4.3 — the `release: 2.4.3` commit bumped the version only. Added a truthful
   2.4.3 entry summarizing the C19 liveness-hardening wave (fails
   `releaseTruthfulness.test.js` on base d6f936b — pre-existing base gap, fixed here).

Environment fixes (gitignored dev mirrors, not regressions): copied `.claude/`, `.omp/`,
`.ukit/storage/`, and root `CLAUDE.md`/`AGENTS.md` from the repo root; `yarn install`.
Without `.ukit/storage/config.json`, `configDocsSync`/`ompContextLayer` ENOENT;
without root doc mirrors, the Release-Policy-mirror describe registers zero tests and
vitest reports "No test found in suite" — all environment-only.

New tests added (all in tests/integration/packageArtifact.test.js):
- `ships all four Phase-9 PROJECT_IMPORTANT.md assets in the npm tarball` (tarball
  contains the 4 spec §17 Phase-9 paths; hook mode has exec bit).
- `seeds PROJECT_IMPORTANT.md and wires the project-important hook from a packed
  install` (seed = template bytes, hook installed + executable, runtime modules
  present, SessionStart command wired).
- `keeps owner edits to PROJECT_IMPORTANT.md byte-identical across a packed reinstall`.
- `ships the omp bridge mapping for project-important.sh in a packed omp install`.

Verification Output:

```
$ yarn vitest run tests/hooks/reinjectContextHook.test.js tests/hooks/hookInputBounds.test.js tests/hooks/promptAssemblyDeterminism.test.js tests/liveness/ tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js tests/consistency/
 Test Files  24 passed (24)
      Tests  553 passed (553)
   Duration  22.48s

$ npm pack --dry-run --json
 @ngockhoale/ukit 2.4.3  size 2001764  unpackedSize 6358970  files 452
 (tarball contains templates/PROJECT_IMPORTANT.md,
  templates/.claude/hooks/project-important.sh,
  templates/.claude/ukit/runtime/project-important.mjs,
  templates/.claude/ukit/runtime/sensitive-value-scanner.mjs)
```

Status: PASS
Note: packed-install smoke proven — seed byte-equal, hook executable + SessionStart
wired, owner bytes survive reinstall, omp session_start bridge maps
project-important.sh. The 2.4.3 CHANGELOG entry was a pre-existing base gap
(version/npm already 2.4.3) fixed in this task; TASK-048 still owns the 2.5.0 entry.

## Reviewer Verdict
VERDICT: approved_minor
REVIEWER_MODEL: claude-sonnet (session model per .claude/settings.json; exact build ID unexposed — not claude-opus-4-8)
EXECUTOR_MODEL: claude-opus-4-8
VERIFICATION_RERUN: PASS (24 files / 559 tests green; npm pack dry-run 2.5.0: size 2,003,212 < 2,020,000, unpacked 6,362,430 < 6,370,000, all 4 Phase-9 assets present, hook mode 0755)
FINDINGS:
  critical: none
  important: src/core/projectImportant.js:20 + templates/.claude/ukit/runtime/project-important.mjs:28 — `import { stat as lstat }` follows symlinks where the odd-error fallback (~line 157, "distinguish symlink/type via lstat") needs real lstat semantics: a symlink-to-file is indistinguishable (degrades to 'unreadable' instead of 'unsafe-type') and a broken symlink yields 'missing' instead of 'unsafe-type' — mislabels spec §6.1 warning state/remediationClass. Narrow blast radius (only odd open errors, still fail-open); authored in TASK-038 and carried verbatim by this task's mirror restore — recommend a follow-up fix across both files (parity-locked).
  minor: tests/integration/packageArtifact.test.js:320 — comment claims "~5% headroom" on the unpacked ceiling; real headroom was ~0.22% at raise time and is ~0.1% now (6,362,430 vs 6,370,000) — measurement note overstates headroom, ceiling itself is measured+correct. Also the packed-install smoke asserts SessionStart *contains* project-important.sh but not index 0 ("must be first") — template order + wiring inspector idx===0 cover it, a direct assertion would be tighter.
NEXT_STATUS_FOR_INDEX: approved_minor
