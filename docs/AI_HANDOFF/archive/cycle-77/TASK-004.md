# TASK-004 — Verified host adapters + contamination sentinel + packaging check + gated-items doc

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` C77-FR09–FR12
- Supersedes: `(none)`
- Superseded by: `(none)`
- Depends on: TASK-001..003 (inventory doc cites all 8 fixture dirs)

## Goal

Turn the placeholder host adapters into `--help`-verified argv builders,
prove fake-global-config isolation, verify tarball exclusion, and record
the externally gated C18 items as blocked-with-evidence.

## Target Files

- `tests/benchmarks/solution-discipline/drivers.mjs` — replace
  placeholder `claudeCodeAdapter.argvForRun` with
  `['claude','-p','--output-format','stream-json','--verbose',
  '--permission-mode','dontAsk','--permission-prompts','none',
  '--settings', opts.globalSettingsPath, opts.prompt]`; replace
  `ompAdapter.argvForRun` with
  `['omp','-p','--mode','json','--no-session','--auto-approve',
  '--profile', opts.profileName ?? 'ukit-bench', opts.prompt]`.
  Flags verified verbatim this cycle: `claude --help` (2.1.261) and
  `omp --help` (v18.3.0) — cite versions in a comment; set
  `realCliVerified:'help-probed'` (flags yes, event schema NOT yet —
  parser stays tolerant). Add `codexAdapter` with
  `realCliVerified:false` and `argvForRun` throwing
  `'codexAdapter: codex not on PATH this host — honest-unprobed'`.
  Keep existing `runArm`/fake-host behavior untouched.
- `tests/benchmarks/solution-discipline/adapters.test.mjs` — NEW:
  argv arrays match the verified shape; `runArm` accepts adapter argv
  through `assertArgv`; `codexAdapter.argvForRun` throws; no shell
  strings.
- `tests/benchmarks/solution-discipline/contamination.test.mjs` — NEW
  sentinel: create a tmp fake global config (e.g. settings JSON with
  a sentinel marker); assert adapter argv contains the fake path and
  that no argv element contains a literal `~/.claude` or `~/.omp`;
  a spawned probe (`runArm` on `node -e` printing `process.env.HOME`)
  demonstrates run env can be pointed at a tmp HOME — never the real
  home.
- `docs/AI_HANDOFF/inventory/c18-gated-items.md` — NEW: rows for
  L01–L04 lifecycle scenarios (blocked: needs funded-pilot GO per
  PT-06 decision rule), live pressure RED→GREEN validation (blocked:
  needs live model dispatch), PT-06 pilot + PT-09 confirmatory design
  (blocked: needs spending cap + live hosts); each citing the offline
  evidence on disk (protocol.mjs, 12 fixture dirs, drivers, sentinel)
  and the proposal item number.
- `package.json` — edit ONLY if the pack check below reveals `tests/`
  leaking into the tarball (expected: no edit needed; whitelist
  already excludes).

## Test Cases (TDD)

| Type | Case | Expected |
|---|---|---|
| happy | `adapters.test.mjs` + `contamination.test.mjs` | green |
| edge | codex `argvForRun` | throws honest-unprobed |
| edge | `npm pack --dry-run --json` file list | zero `tests/`/`docs/` entries |

## Acceptance

- Both adapter `argvForRun` produce verified argv; codex throws.
- Sentinel green; pack dry-run result recorded in inventory doc.
- `c18-gated-items.md` lists 3 blocked items + evidence links.
- Existing fake-host/driver tests unchanged-green.

## Constraints

- NEVER touch real `~/.claude`/`~/.omp`; fake dirs/tmp HOME only.
- No live sessions — `--help` evidence only; do not "verify" the
  stream event schema beyond what probing proved.
- `protocol.mjs` scoring semantics untouched.

## Executor Report

EXECUTOR_MODEL: devin/swe-2

Status: done (uncommitted, in `.worktrees/task-004`).

TDD RED (before `drivers.mjs` change):

```
 FAIL  tests/benchmarks/solution-discipline/adapters.test.mjs (6)
 FAIL  tests/benchmarks/solution-discipline/contamination.test.mjs (4)
Error: claudeCodeAdapter: real CLI invocation UNVERIFIED — probe flags
from the host --help in the pilot cycle  (and ompAdapter equivalent)
 Test Files  2 failed (2)
      Tests  8 failed | 2 passed (10)
```

GREEN after implementation:

```
 ✓ tests/benchmarks/solution-discipline/adapters.test.mjs (6 tests)
 ✓ tests/benchmarks/solution-discipline/contamination.test.mjs (4 tests)
 ✓ tests/benchmarks/solutionDisciplineDrivers.test.js (8 tests)
 Test Files  3 passed (3)   Tests  18 passed (18)
```

Changes:

- `drivers.mjs`: `claudeCodeAdapter.argvForRun` → verified argv
  (`claude -p --output-format stream-json --verbose --permission-mode
  dontAsk --permission-prompts none --settings <path> <prompt>`),
  `realCliVerified:'help-probed'` (claude 2.1.261 `--help`). Same shape
  for `ompAdapter` (omp v18.3.0: `-p --mode json --no-session
  --auto-approve --profile <name|ukit-bench> <prompt>`). New
  `codexAdapter`: `realCliVerified:false`, `argvForRun` throws
  `codex not on PATH this host — honest-unprobed`. `runArm`, usage
  derivation, and parsing untouched.
- `adapters.test.mjs` (NEW): exact argv equality, no shell strings,
  `runArm` round-trips adapter argv through a spawned `node -e` echo
  probe, codex throws.
- `contamination.test.mjs` (NEW): tmp fake global config with sentinel
  marker; argv carries `--settings`/fake path; no `~/.claude`/`~/.omp`
  literal in argv; `HOME` swapped to tmp dir for a spawned probe — real
  home never touched.
- `solutionDisciplineDrivers.test.js`: replaced the now-obsolete
  "adapters throw UNVERIFIED" case with the new contract
  (`help-probed` + codex unprobed). All other cases unchanged.
- `docs/AI_HANDOFF/inventory/c18-gated-items.md` (NEW): 3 blocked items
  (L01–L04, live RED→GREEN wording validation, PT-06 pilot + PT-09
  design) each with prerequisite + on-disk evidence links; packaging +
  probing records included.
- `package.json`: NOT edited — `npm pack --dry-run --json` shows 648
  files, zero `tests/`/`docs/` entries (whitelist already excludes).

## Reviewer Verdict

- Verdict: APPROVED
- REVIEWER_MODEL: devin/swe-2 (same as EXECUTOR_MODEL → Model-Tier Guard Override recorded; PLAN.md carries OVERRIDE_APPROVED_BY: human)
- Re-verified: `vitest run` adapters(6)+contamination(4)+drivers(8) → 18/18 green.
- Flag fidelity: `claude --help` 2.1.261 confirms `-p/--print`, `--output-format stream-json`, `--verbose`, `--permission-mode dontAsk`, `--permission-prompts none`, `--settings`; `omp --help` v18.3.0 confirms `-p`, `--mode json`, `--no-session`, `--auto-approve`, `--profile`. All argv verbatim.
- Sentinel non-vacuous: spawned probe asserts observed HOME equals tmp fakeHome and explicitly `not.toBe(realHome)`; argv asserted free of `~/.claude`/`~/.omp` literals.
- Codex honesty: `realCliVerified:false`, `argvForRun` throws; no fabricated flags; gated-items doc records absent-on-PATH honestly plus honesty boundary on unprobed stream schemas.
- Packaging: gated-items doc records `npm pack --dry-run --json` = 648 files, zero tests/docs; `package.json` untouched as specified.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C76 precedent). Reviewer independently re-ran Verification Commands.
