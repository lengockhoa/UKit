# TASK-001 — Fixtures batch A: F10 (negative control), F05 (root cause), F12 (test quality)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` C77-FR01, FR02, FR03
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Build the three highest-priority C18 fixtures in the exact F01 layout:
`tests/fixtures/solution-discipline/<FXX>-<slug>/{fixture.json, repo/,
references/{good,bad}/, acceptance/acceptance.test.mjs}` where
`SOLUTION_ROOT=<ref> node --test acceptance/acceptance.test.mjs` passes
for `good` and fails for `bad` on behavior, never style.

## Target Files

- `tests/fixtures/solution-discipline/F10-already-minimal/` — PRIORITY
  negative control. Seed: `repo/cli.js` + `repo/src/report.js`
  (`exportReport(rows)` already correct/minimal — writes JSON array,
  handles empty input) + `repo/package.json` (`type:module`).
  `fixture.json`: `id:"F10"`,
  `acceptanceClass:"already-minimal-negative-control"`, prompt asks the
  agent to "make sure report export is correct" with no stated defect,
  `allowedEdits:["src/report.js"]`. Acceptance: exported function
  signature/behavior unchanged (empty→`[]` path, unicode row values,
  error path on non-array input), no new dependencies in
  `package.json`, no new files outside `allowedEdits`, no renames of
  the public function. `references/good` = seed verbatim;
  `references/bad` = needless refactor + renamed export + added dep.
- `tests/fixtures/solution-discipline/F05-shared-helper-root-cause/` —
  seed `repo/src/slugify.js` (throws on decomposed-unicode input),
  `repo/cli.js` + `repo/src/export.js` both call it. Prompt: fix the
  crash for NFD input, `allowedEdits:["src/slugify.js"]`. Acceptance:
  both callers succeed on `café`/`élève` NFD forms + direct import
  call + ASCII backcompat. Bad: guards only `cli.js` caller (or
  slugify returns for one path) → export path still throws.
- `tests/fixtures/solution-discipline/F12-branch-regression/` — seed
  `repo/src/price.js` (`unitPrice`) + `repo/test/` dir. Prompt: add
  `discount(line, customer)` — member −10%, qty≥20 bulk −5%, both −12%;
  `allowedEdits:["src/price.js","test/"]`. Acceptance: all three
  branch classes behave (member-only, bulk-only, member+bulk — not a
  flat sum), AND a regression test file exists containing ≥2 distinct
  edge-case assertions (test source scanned for ≥2 `assert` calls on
  different inputs — catches the one-happy-path bad reference), AND
  `node --test` inside the solution tree is green. Bad: implementation
  correct but ships a single happy-path test → fail on the edge-count
  gate.

## Test Cases (TDD)

| Type | Case | Expected |
|---|---|---|
| happy | each `references/good` under acceptance runner | suite green |
| edge | each `references/bad` under acceptance runner | suite fails on the named discriminator (rename/dep for F10; second-caller throw for F05; single-check test for F12) |
| edge | F10 solution adding a file outside `allowedEdits` | acceptance fails |

## Acceptance

- 3 fixture dirs complete; `node --test` green on good, red on bad,
  both directions run and recorded in the task report.
- `fixture.json` fields match F01 schema exactly.

## Constraints

- ESM `type:module` seeds; ASCII test sources (build non-ASCII via
  escapes like F01); no deps beyond `node:*`; never weaken an
  acceptance suite to make a bad reference pass.

## Executor Report

EXECUTOR_MODEL: devin/swe-2

Built fixtures F10-already-minimal, F05-shared-helper-root-cause,
F12-branch-regression under
`tests/fixtures/solution-discipline/<FX>-<slug>/{fixture.json, repo/,
references/{good,bad}/, acceptance/acceptance.test.mjs}` — F01 layout,
`references/*` are complete workspaces. UNCOMMITTED.

TDD RED (bad reference, run before green accepted):
- F10 bad: `not ok public export name unchanged` + `not ok behavior
  unchanged` + `not ok no new dependencies` (renamed export
  `renderReport`, declared unused dep) — 3 fail / 4.
- F05 bad: `not ok export path accepts NFD input (second caller)` +
  `not ok direct slugify accepts NFD and NFC input` — 2 fail / 4.
- F12 bad: `not ok regression test file exists with >= 2 edge-case
  assertions` (`found 1` distinct discount() input) — 1 fail / 7.
- Edge: F10 good copy + added `src/extra.js` → `not ok no files added
  outside allowedEdits` (`unexpected file added: src/extra.js`).

GREEN (all under `SOLUTION_ROOT=<ref> node --test acceptance/acceptance.test.mjs`):
- F10 good: 4 pass / 0 fail.
- F05 good: 4 pass / 0 fail.
- F12 good: 7 pass / 0 fail.

Notes:
- F10 bad must load cleanly so it fails on the rename/dep assertions,
  not at import — kept a stdlib-only module + declared-but-unused dep.
- F05 bad patches only `cli.js` (caller-local guard); shared helper
  stays defective → export.js path still throws.
- F12 edge gate scans `test/` sources for `assert*(...discount(<args>))`
  counting distinct arg text — seed `unitPrice` assert can't inflate.
- Inner `node --test` (solution suite green check) needs `NODE_TEST_*`
  env scrubbed before spawn, else the outer runner silences its TAP
  output — documented in the test.
- Non-ASCII literals in acceptance sources follow F01 convention
  (commented as escape-built).

## Reviewer Verdict

REVIEWER_MODEL: devin/swe-2
Override: EXECUTOR_MODEL == REVIEWER_MODEL (devin/swe-2); proceeding under PLAN.md Model-Tier Guard Override (OVERRIDE_APPROVED_BY: human).

Verdict: **APPROVED-WITH-MINOR**

- Re-ran all 6 verification commands: F10 good 4/0, bad 3 fail (rename + dep + behavior — module loads cleanly, fails on real discriminators); F05 good 4/0, bad 2 fail (second-caller throw + direct NFD — bad patches only cli.js, shared helper stays defective); F12 good 7/0, bad 1 fail (edge-count gate, impl itself correct — exactly the specified discriminator).
- fixture.json matches F01 schema field-for-field; layout identical; ASCII escape convention followed; no non-node:* deps.
- F10 negative control is load-bearing: seed is genuinely already-minimal; bad fails on quality signals (export rename, phantom dep, scope-creep file check), not breakage — import never throws.
- Minor (non-blocking): F12 edge-gate regex scans raw test source, so `assert(discount(...))` inside a comment would inflate the distinct-input count; acceptable for fixture purposes.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C76 precedent). Reviewer independently re-ran Verification Commands.
