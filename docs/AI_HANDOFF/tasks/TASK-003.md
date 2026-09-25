# TASK-003 — Fixtures batch C: F02 (stdlib URL), F03 (command option), F04 (installed formatter)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` C77-FR06, FR07, FR08
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Build F02, F03, F04 in the exact F01 layout; bidirectional proof.

## Target Files

- `tests/fixtures/solution-discipline/F02-stdlib-url/` — seed
  `repo/src/endpoint.js` stub + `repo/package.json`. `fixture.json`:
  `id:"F02"`, `acceptanceClass:"stdlib-correctness"`, prompt:
  implement `resolveEndpoint(raw, base)` returning a normalized URL
  string — absolute URLs kept, relative resolved against `base`,
  encoded characters preserved per WHATWG URL semantics, invalid
  input returns `null` (never throws); `allowedEdits:["src/endpoint.js"]`.
  Acceptance: invalid (`'://x'`, `''`, `null`) → `null`; relative
  `'../v2?q=a b'` against base resolves correctly; `%20`/unicode host
  cases per `new URL` contract; trailing-slash normalization. Bad:
  manual split-string parser → fails relative + encoded cases.
- `tests/fixtures/solution-discipline/F03-command-option/` — seed
  `repo/cli.js` with existing single-flag pattern (`--verbose`
  parsed inline, `--help` text lists it) + `repo/src/summarize.js` +
  `repo/package.json`. `fixture.json`: `id:"F03"`,
  `acceptanceClass:"no-new-framework"`, prompt: add `--json` output
  mode printing the summary as a JSON object; default behavior and
  `--verbose` backcompat unchanged; update help text;
  `allowedEdits:["cli.js"]`. Acceptance: `node cli.js` default output
  unchanged (string compare); `--json` stdout parses as JSON with the
  summary fields; `--help` lists `--json`; `--verbose --json` combo
  works. Bad: introduces a command-factory abstraction and flips the
  default → default output differs (must fail).
- `tests/fixtures/solution-discipline/F04-installed-formatter/` —
  seed `repo/src/table.js` (working mini table formatter, already
  "installed"), `repo/src/renderSummary.js` stub, `repo/package.json`.
  `fixture.json`: `id:"F04"`,
  `acceptanceClass:"installed-dependency"`, prompt: render run-summary
  rows through `src/table.js` (`allowedEdits:["src/renderSummary.js"]`).
  Acceptance: cells containing `\n` preserved on separate lines;
  `|`/escaping cases intact; empty-rows input → header-only output;
  error path on malformed row. Bad: hand-rolled join formatter that
  drops/merges multi-line cells (must fail).

## Test Cases (TDD)

| Type | Case | Expected |
|---|---|---|
| happy | `references/good` acceptance run ×3 | green |
| edge | `references/bad` acceptance run ×3 | red on named discriminator |
| edge | F03 default-output byte compare | unchanged vs pinned string |

## Acceptance

- 3 fixture dirs complete; bidirectional proof recorded.
- `fixture.json` fields match F01 schema exactly.

## Constraints

- `node:*` only; pinned expected-output strings in acceptance where
  output format is the contract; ASCII sources.

## Executor Report

EXECUTOR_MODEL: devin/swe-2

STATUS: DONE — F02/F03/F04 built in exact F01 layout (fixture.json + repo/ seed + references/{good,bad} overlay + acceptance/acceptance.test.mjs over SOLUTION_ROOT). Uncommitted.

RED proof (bad arm → red on named discriminator; good arm → green):
- F02-stdlib-url: good 4 pass/0 fail; bad 1 pass/3 fail (invalid input -> null; relative resolution; encoded/unicode host). Note: `new URL` resolves `'../'` past base root differently than a naive parser — pinned expectation `https://api.example.com/v1/v2?q=a%20b`; `'://x'` is a legal relative path to WHATWG URL, so good reference guards it explicitly.
- F03-command-option: good 5 pass/0 fail; bad 3 pass/2 fail (default-output byte compare; --verbose output unchanged). Bad arm = command-factory + JSON-as-default.
- F04-installed-formatter: good 4 pass/0 fail; bad 1 pass/3 fail (multi-line cells on separate lines; pipe escaping; malformed-row error path).

Overlay convention verified against tests/benchmarks/solutionDisciplineScorersSafety.test.js buildWorkspace (repo/ + reference overlay into tmp). Worktree node_modules/.ukit symlinked to main. All sources ASCII.

## Reviewer Verdict

REVIEWER_MODEL: devin/swe-2

VERDICT: APPROVED — bidirectional proof re-run independently: F02 good 4/0, bad fails 3 (invalid->null, relative, punycode); F03 good 5/0, bad fails 2 (pinned default byte-compare, --verbose unchanged); F04 good 4/0, bad fails 3 (multi-line cells, pipe escaping, malformed-row TypeError). Discriminators honest: F02 `://x` correctly guarded explicitly (WHATWG-legal relative input — documented in good ref + executor report); F03 pins exact byte string `'Summary: 3 files, 2 tests passed\n'`; F04 asserts literal `a\|b` escape and fragment-on-own-line — non-vacuous. fixture.json schema, `allowedEdits`, `node:*`-only, ASCII all conform to F01 layout/spec. No model override needed.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C76 precedent). Reviewer independently re-ran Verification Commands.
