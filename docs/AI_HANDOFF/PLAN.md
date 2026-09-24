# PLAN — C56 decision-first-runtime G0: feasibility & baseline

Cycle C56 · 2026-09-24 · Base: `main` @ `4c664222` · UKit 3.0.8
Source spec: `docs/AI_HANDOFF/SPEC.md` · Blueprint input: `docs/AI_HANDOFF/queued/decision-first-runtime/` (PLAN.md gate G0, tasks DR-00/DR-01)

## §1 Intent

Execute gate G0 of the queued decision-first-runtime blueprint: reconcile current state
and prove (or honestly defer) host operation capability before any runtime work. Success =
evidence-backed owners inventory + baseline reconciliation, a host operation-capability
matrix (handle/event/resume axis), a versioned benchmark corpus + metric spec + working
baseline runner, and a G0 verdict doc adjudicating DR-03/04/06/09 as
`supported_path_found` or `deferred_capability`. No runtime changes; the feasibility
verdict is itself a deliverable.

## §2 Scope

In scope: DR-00 (owners inventory, baseline reconciliation, host capability matrix) and
DR-01 (metric definitions, synthetic corpus, baseline runner, G0 verdict).

Out of scope (queued remainder, not dropped): DR-02..DR-10 (gates G1–G7 — event contract,
supervisor, scheduling, VM, adapters, optimization, replay/release); ukit-memory W1–W6;
data-foundation cycle. CONSTRAINT: same-wave tasks must not share files — tasks are split
along file boundaries; TASK-004 depends on TASK-003 (imports its metric module), TASK-005
depends on TASK-001+002 (consumes their artifacts).

Phase 0 sweep: INDEX clean (C55 archived 4/4 done); no stale task files; `docs/TASKS.md`
absent (N/A); `git status` WIP = RUN.md cursor only — folded into this cycle's commits.

## §3 Approach

- Reuse C55 conventions: inventory docs under `docs/AI_HANDOFF/inventory/`, bench
  harnesses under `scripts/bench/` (`node:` builtins only), tests under
  `tests/consistency/` + `tests/bench/` with inline validate functions (precedent:
  `hostCapabilityMatrix.test.js`, `memoryBaseline.test.js`).
- New `operation-capabilities.yaml` rather than extending `manifests/hostCapabilities.yaml`:
  different axis (operation runtime vs UKit features), zero blast radius on shipped
  manifest parity tests. Chosen over extension — recorded in SPEC §14.
- Corpus fixtures inline in `corpus.yaml` (single fixture/metric owner shared with
  data-foundation per blueprint overlap map).
- Metric math as a pure module (`decision-runtime-metrics.mjs`) so both the runner and
  tests import real code — no doc-only claims.
- Honest-negative design: `unknown`/`unsupported`/`UNKNOWN` are first-class states;
  tests assert they are never rendered as support.
- Alternatives rejected: extending the shipped hostCapabilities manifest (axis mismatch,
  parity-test blast radius); a `tests/fixtures/decision-runtime/` dir (premature —
  payloads are small); live-probing claude-code/codex (not this host — `observed` via
  installed files/docs is the honest ceiling).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | owners-inventory doc validates (8 owner areas, paths exist) | pass |
| edge (missing-data) | synthetic doc missing an owner area | validator reports the area |
| edge (drift) | baseline doc SHA ≠ `git rev-parse HEAD` | validator reports drift |
| happy | capability manifest↔doc parity | pass |
| edge (missing-evidence) | `tested` cell without evidence ref | validator reports it |
| edge (vocabulary) | state outside `tested/observed/unsupported/unknown` | validator reports it |
| happy | `computeExternalWakeRate({4,10})` | `0.4` |
| edge (boundary) | `eligibleTransitions: 0` | `'UNKNOWN'` not 0/NaN |
| edge (malformed) | absent provider tokens | `'UNKNOWN'` not 0 |
| edge (false-completion) | `forbiddenFailures: 1` with high score | `verdict: 'fail'` |
| happy | runner `--runs 1` on real corpus | schema-valid report, exit 0 |
| edge (malformed input) | corpus missing `version` / dup ids | exit 2 |
| happy | g0-verdict doc validates (4 DR rows, refs resolve) | pass |
| edge (missing-evidence) | `supported_path_found` without resolving ref | validator reports it |

## §5 Verification

```bash
yarn vitest run tests/consistency/ownersInventory.test.js tests/consistency/operationCapabilityMatrix.test.js tests/consistency/g0Verdict.test.js
yarn vitest run tests/bench/decisionRuntimeMetrics.test.js tests/bench/decisionRuntimeBaseline.test.js
node scripts/bench/decision-runtime-baseline.mjs --corpus docs/AI_HANDOFF/benchmark/corpus.yaml --runs 3 --out /tmp/c56-baseline.json
yarn test:release-core   # regression floor for scripts/ tasks (tests-map has no entry for new files)
git diff --check
```

Lint/typecheck: **N/A** — `package.json` scripts define none (verified: start, doctor,
diff, index:*, bug:triage, skill:audit, docs:render*, test*, release:verify). Full
`yarn test` runs at the wave boundary per RULES.md.

## §6 Acceptance

- [ ] All 5 new test files pass under `yarn vitest run`.
- [ ] Baseline runner exits 0 on the real corpus and writes a schema-valid report.
- [ ] `inventory/g0-verdict.md` carries a verdict + resolving evidence for DR-03/04/06/09.
- [ ] Every `tested`/`observed` capability cell cites evidence; no `unknown` rendered as support.
- [ ] Zero modifications under `src/`, `template_project/`, `bin/`, `manifests/`, `package.json` (`git status`).
- [ ] `git diff --check` clean; INDEX all rows `done` at cycle end.

## §7 Global Constraints

- Node >=20 (`engines`); ESM only (`"type": "module"`); vitest for tests.
- No new runtime dependencies — scripts use `node:` builtins + the `yaml` package (already a runtime `dependencies` entry, used by existing consistency tests).
- No real secrets, prompts, or user traces in fixtures/reports.
- No writes to `src/`, `template_project/`, `bin/`, `manifests/` this cycle.
- Reports reference scenario IDs, never raw text payloads.
- All new files marked `(new)` in task Target Files.
- `unknown`/`unsupported`/`UNKNOWN` are first-class — never upgrade without evidence.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor tier separation is structurally unavailable; standing human-approved override on record for C52–C55 (same host). Reviewer must still independently re-run Verification Commands and refuse rubber-stamping.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: split DR-00 into TASK-001+002 and DR-01 into TASK-003+004 to satisfy
maxTargetFiles=3 and same-wave file disjointness; chose new inventory-scoped capability
manifest over extending shipped `manifests/hostCapabilities.yaml` (axis mismatch);
verified all §5 commands against real package.json scripts (no lint/typecheck — stated
N/A); verified all owner source paths exist; confirmed `yaml` is a devDependency used by
existing consistency tests.
Known gaps: claude-code/codex capabilities can only reach `observed` (file/doc evidence)
on this host — live `tested` probes require those hosts; recorded in SPEC §14. Baseline
numbers are measured at executor run time, so §6 uses schema/verdict checks, not fixed
thresholds — intentional for a measurement cycle.

## Plan Review Log

### Round 1 — 2026-09-24 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - none — all 8 FRs map to tasks (FR-001/002→001, FR-003→002, FR-004→003, FR-005/006→004, FR-007/008→005); every task ≤3 target files, all marked (new); schemas, exit codes, and state vocabularies pinned.
CONSISTENCY:
  - `--runs` default contradicts itself: SPEC §14 + FR-004 say "default 9 runs, parity with memory baseline" (verified: `scripts/bench/memory-baseline.mjs:28` `DEFAULT_RUNS = 9`), but SPEC §8 and TASK-004 pin `--runs <n=3>` / "default 3". Executor will implement 3 while metric-spec.md documents 9 — baked-in doc/behavior mismatch. Resolve to one value before/during wave 1 (recommend 9 per the stated parity rationale, or amend §14/FR-004 to 3).
  - minor: PLAN §4 test table lists 14 rows; tasks define 16 cases — TASK-004's absent-data `tokens:'UNKNOWN'` edge and TASK-005's missing-DR-row edge are absent from §4 (SPEC §11 does cover them). Cosmetic under-listing only.
  - minor: Planner Self-Audit calls `yaml` a devDependency; `package.json` has it in `dependencies`. Harmless mislabel — usable either way.
CLARITY:
  - minor: runner per-scenario `wakes` semantics implicit — corpus carries `expectedExternalWakes` but FR-006 doesn't state whether the runner measures wakes or replays expected values (baseline = current architecture → expected ≈ eligible). One line in metric-spec.md would pin it; executor can derive from corpus fields meanwhile.
SCOPE:
  - none — G0-only confirmed: zero target files under `src/`, `template_project/`, `bin/`, `manifests/`, `package.json`; DR-02..DR-10 + ukit-memory + data-foundation explicitly out; same-wave file sets disjoint (001/002/003 and 004/005 verified pairwise); DAG acyclic (004→003, 005→001+002) and matches wave assignment.
YAGNI:
  - none — every artifact traces to DR-00/DR-01 or the G0 verdict; new inventory-scoped manifest over extending shipped `manifests/hostCapabilities.yaml` is justified (axis mismatch + parity-test blast radius).

NOTES: Verified against repo: HEAD `4c664222`, Node v22.22.1, all 8 owner paths exist, precedent tests exist, no lint/typecheck script (N/A claim correct), `yaml` in dependencies, vitest + `test:release-core` runnable. Evidence-binding is honest: `tested`/`observed` require resolving refs, claude-code/codex capped at `observed`, `unknown` never rendered as support. Non-blocking: the `--runs` contradiction is the only finding that must be reconciled — executor should implement the TASK-004 value (3) and write metric-spec.md to match, unless the planner amends to 9 first.
