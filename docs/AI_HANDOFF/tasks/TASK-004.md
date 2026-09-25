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
