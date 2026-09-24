# SPEC — C56 decision-first-runtime G0: feasibility & baseline

> 2026-09-24. Activates `docs/AI_HANDOFF/queued/decision-first-runtime/` gate **G0 only**
> (DR-00, DR-01). Investigation/measurement cycle: docs + tests + bench scripts only.
> No `src/` or `template_project/` runtime changes. Later gates G1–G7 stay queued.

## 1. Problem and context

The queued decision-first-runtime blueprint (nine advisor docs adapted to UKit) proposes an
event-driven supervisor, durable continuations and a small Agent VM so known steps can
continue without routine external-model wakes. Before any of that is built, G0 must answer
two questions with evidence: (a) what do Claude Code / Codex / omp actually expose for
owned-process handles, completion events and resume — vs what the blueprint *assumes*; and
(b) what is the reproducible baseline + metric definition that later gates will be measured
against. Current state: package `3.0.8`, HEAD `4c664222` (main), Node `v22.22.1`,
darwin/arm64. Existing owners already cover routing (`src/index/taskRouting.js`),
execution contracts (`src/core/executionContracts.js`), decision client/registry
(`src/decision/*`, stage default off per `src/core/runtimeConfig.js`), Stop ledger
(`template_project/.claude/ukit/runtime/execution-ledger.mjs`), resumable run
(`template_project/.claude/ukit/runtime/resumable-run.mjs`), memory v2 (`src/core/memory/*`),
diagnostics (`scripts/bench/data-foundation.mjs`). A feature-axis host matrix exists
(`manifests/hostCapabilities.yaml` + `docs/HOST_CAPABILITY_MATRIX.md` +
`tests/consistency/hostCapabilityMatrix.test.js`) but says nothing about
operation-handle/event/resume — a different axis.

## 2. Goals

- Reconciled baseline + owners inventory under `docs/AI_HANDOFF/inventory/` with
  file:line evidence for every claimed owner.
- Host **operation-capability** matrix (per host × capability, evidence-backed states) —
  the G0 feasibility artifact.
- Benchmark corpus + metric spec + pure metric module + baseline runner producing a
  versioned report — the DR-01 measurement substrate.
- G0 verdict doc: per DR-03/DR-04/DR-06/DR-09 either `supported_path_found` (with
  evidence) or `deferred_capability`. The verdict itself is a deliverable.

## 3. Non-goals

- No runtime/source changes: zero writes to `src/`, `template_project/`, `bin/`,
  `manifests/`, `package.json`.
- No supervisor, VM, IR, scheduler, adapter, or storage ADR (DR-02..DR-10 — all queued).
- No host takeover, daemon, persistent process, or permission bypass.
- No SQLite evaluation beyond recording it as an open ADR branch.
- No real user prompts, secrets, or live traces in fixtures/reports.
- No improvement claims — G0 measures and adjudicates feasibility only.
- No version bump, release, or npm publish.

## 4. User journeys

- Executor agent: reads TASK-xxx → writes doc/script/test artifacts → runs Verification
  Commands → appends Executor Report. Unhappy path: a capability that cannot be probed is
  recorded `unknown`, never upgraded to `supported`.
- Reviewer agent: re-runs Verification Commands fresh, checks evidence refs resolve,
  refuses verdicts without evidence.
- Next-cycle planner: reads `inventory/g0-verdict.md` to decide whether G1+ activates or
  the VM branch is stopped per blueprint §7.

## 5. Functional requirements

- FR-001: `docs/AI_HANDOFF/inventory/owners-inventory.md` enumerates the 8 owner areas —
  routing, execution contracts, decision client, decision registry, Stop ledger,
  resumable run, memory v2, diagnostics — each with `path:line` evidence; every
  referenced path exists in the repo.
  - Given: repo @ baseline SHA. When: inventory written. Then: consistency test passes.
  - Error: a listed path missing → test fails naming the path.
- FR-002: `docs/AI_HANDOFF/inventory/baseline-reconciliation.md` records git SHA,
  package version, node/os/arch, fs type, and C55 close-out state; SHA/version match
  `git rev-parse HEAD` and `package.json` at write time.
  - Error: drift between doc and repo → test fails.
- FR-003: `docs/AI_HANDOFF/inventory/operation-capabilities.yaml` (`version: 1`) +
  `docs/AI_HANDOFF/inventory/operation-capability-matrix.md`. Hosts: `claude-code`,
  `codex`, `omp`. Capabilities: `spawn-owned-process`, `operation-handle`,
  `completion-event`, `cancel-operation`, `resume-continuation`,
  `session-state-across-compact`. States: `tested | observed | unsupported | unknown`.
  Every `tested`/`observed` cell cites an evidence ref (probe command, file, or doc
  path). `unknown` is never rendered as support. Matrix doc table mirrors the manifest.
  - Error: `tested`/`observed` without evidence, or state outside vocabulary → test fails.
- FR-004: `docs/AI_HANDOFF/benchmark/metric-spec.md` pre-registers:
  `external_wake_rate = external_reasoning_continuations / eligible_known_transitions`
  (with coverage denominator rules), quality rubric (satisfied/eligible requirements,
  forbidden-failure list), sample size (default 9 runs, parity with memory baseline),
  environment recording fields, and UNKNOWN semantics for unavailable provider data.
  `scripts/bench/decision-runtime-metrics.mjs` exports pure functions:
  `computeExternalWakeRate({externalWakes, eligibleTransitions})`,
  `computeQualityScore({satisfied, eligible, forbiddenFailures})`,
  `summarizeRuns(durations[]) -> {n, p50, p95}` — all returning `UNKNOWN` (string) where
  the denominator/data is absent, never 0/NaN.
- FR-005: `docs/AI_HANDOFF/benchmark/corpus.yaml` (`version: 1`) — ≥6 synthetic
  scenarios covering classes: short-known, long-known, ambiguous-branch,
  false-completion, unsupported-host, crash-mid-operation. Each scenario: `id`, `class`,
  `description`, `steps[]` (inline synthetic commands), `oracle` (objective pass rule),
  `eligibleTransitions`, `expectedExternalWakes`. No secrets/real prompts. A
  coordination note names this corpus the single fixture/metric owner shared with
  `queued/data-foundation` (DF-00/01 append scenarios, do not fork).
- FR-006: `scripts/bench/decision-runtime-baseline.mjs` — CLI
  `--corpus <path> --runs <n> --out <path>`; replays corpus scenarios, computes metrics
  via FR-004 module, writes JSON report (schema: `version`, `env{sha,package,node,os,
  arch,fs}`, `runs`, `scenarios[{id,verdict,wallMs,wakes,eligible,quality,tokens}]`,
  `summary{externalWakeRate,qualityScore,p50,p95}`). Provider token fields are
  `UNKNOWN` when unavailable. Malformed corpus → exit 2 + stderr message.
- FR-007: `docs/AI_HANDOFF/inventory/g0-verdict.md` — one row per DR-03, DR-04, DR-06,
  DR-09 with verdict `supported_path_found | deferred_capability`, evidence refs that
  resolve to files produced this cycle, and a one-line rationale. A
  `supported_path_found` verdict requires a `tested`/`observed` cell in FR-003 covering
  handle+event+resume for at least one host.
- FR-008: every artifact records unknowns explicitly; nothing is simulated as supported.

## 6. Fullstack scope

### Backend
N/A — no runtime code. Only `scripts/bench/*.mjs` (dev tooling, not shipped runtime).
### Database / schema / migrations
N/A — no schema changes; JSON/YAML artifacts only.
### API contract
N/A — no endpoints. Module exports in §8.
### Frontend UI and state
N/A.
### Integration
Docs (`docs/AI_HANDOFF/inventory/`, `docs/AI_HANDOFF/benchmark/`) + scripts
(`scripts/bench/`) + tests (`tests/consistency/`, `tests/bench/`).
### Security and permissions
No secrets in fixtures/reports; no host permission bypass; no spawned persistent
processes; bench runner executes only synthetic inline commands from the corpus.
### Performance
Runner bounded: `runs × scenarios × per-step timeout (default 30s)`; smoke test uses
`--runs 1`.
### Observability / logging
The report JSON + inventory docs are the observability surface; unknowns are recorded,
not hidden.
### Deployment and rollback
N/A — no version bump, no publish, no install-path changes.

## 7. Data model

- `operation-capabilities.yaml`: `{version: 1, generated, hosts: {<host>: {capabilities:
  {<cap>: {state, evidence[], notes?}}}, evidence: {<ref>: {kind: probe|file|doc, detail}}}}`.
- `corpus.yaml`: `{version: 1, owner, coordination, scenarios: [{id, class, description,
  steps: [{run, expectExit?}], oracle: {type: exit-code|output-match|file-exists, ...},
  eligibleTransitions, expectedExternalWakes}]}`.
- Baseline report: see FR-006 schema.

## 8. API contract

`scripts/bench/decision-runtime-metrics.mjs` (ESM, `node:` builtins only):

- `computeExternalWakeRate({ externalWakes: number, eligibleTransitions: number })`
  → `number` in `[0,1]` or `'UNKNOWN'` when `eligibleTransitions <= 0` or inputs invalid.
- `computeQualityScore({ satisfied: number, eligible: number, forbiddenFailures: number })`
  → `{ score: number|'UNKNOWN', verdict: 'pass'|'fail' }`; any `forbiddenFailures > 0`
  → `verdict: 'fail'` regardless of score; `eligible <= 0` → `score: 'UNKNOWN'`.
- `summarizeRuns(durations: number[])` → `{ n, p50, p95 }`; empty input →
  `{ n: 0, p50: 'UNKNOWN', p95: 'UNKNOWN' }`.

`scripts/bench/decision-runtime-baseline.mjs` CLI: `--corpus <path>` (required),
`--runs <n>` (default 9), `--out <path>` (required), `--help` exits 0. Exit codes:
0 ok, 2 malformed corpus/args.

## 9. UI behavior

N/A — no user-facing surface.

## 10. Edge cases

- Zero eligible transitions → `external_wake_rate` UNKNOWN (never 0 or NaN).
- Provider token data absent → `UNKNOWN`, never 0 or chars/4 estimate.
- False completion: exit code 0 but oracle fails → quality failure, recorded.
- Unsupported/unknown host capability → `deferred_capability` verdict, not fabricated.
- Malformed corpus YAML / missing required scenario field → runner exit 2.
- Empty duration list → p50/p95 UNKNOWN.
- Duplicate scenario ids in corpus → runner exit 2.

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| owners inventory | real doc validates; missing owner area; SHA/version drift | `tests/consistency/ownersInventory.test.js` |
| capability matrix | manifest↔doc parity; evidence-required; state vocabulary | `tests/consistency/operationCapabilityMatrix.test.js` |
| metric math | wake rate; zero denominator; absent tokens; false completion | `tests/bench/decisionRuntimeMetrics.test.js` |
| baseline runner | schema-valid report; malformed corpus; UNKNOWN tokens | `tests/bench/decisionRuntimeBaseline.test.js` |
| G0 verdict | doc validates; verdict-without-evidence; missing DR row | `tests/consistency/g0Verdict.test.js` |

## 12. Acceptance criteria

- [ ] `yarn vitest run` on the 5 new test files — all pass.
- [ ] `node scripts/bench/decision-runtime-baseline.mjs --corpus docs/AI_HANDOFF/benchmark/corpus.yaml --runs 3 --out <tmp>` exits 0 and writes a schema-valid report.
- [ ] `g0-verdict.md` contains a verdict row for each of DR-03/04/06/09 with resolving evidence refs.
- [ ] `git status` shows no modifications under `src/`, `template_project/`, `bin/`, `manifests/`, `package.json`.
- [ ] `git diff --check` clean.

## 13. Migration / upgrade steps

N/A — no install or schema changes.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Extend `manifests/hostCapabilities.yaml` vs new file? | New `docs/AI_HANDOFF/inventory/operation-capabilities.yaml` | Different axis (operation runtime vs UKit features); keeps investigation cycle-scoped; zero blast radius on shipped manifest/tests. |
| Fixtures inline vs `tests/fixtures/decision-runtime/` dir? | Inline in `corpus.yaml` | Single fixture owner; ≤3 target files per task; payloads are small synthetic commands. Executor may split to the dir only if a payload exceeds ~40 lines. |
| Sample size | 9 runs default (runner `--runs`), smoke `--runs 1` | Parity with C55 memory baseline convention. |
| State vocabulary | `tested/observed/unsupported/unknown` | Extends existing matrix states with `unsupported` — needed for honest negative evidence. |
| Verdict when evidence absent | `deferred_capability` | Blueprint §7: missing capability is not success; never simulate support. |
| Which host can be live-probed | omp (this host); claude-code/codex via installed settings/hook files + docs → `observed` at best | Only the running host yields `tested` evidence; others get file/doc evidence or `unknown`. |

## 15. Review checklist

- [ ] Every FR testable via command or observable state.
- [ ] All layers covered or N/A with reason.
- [ ] No vague instructions — paths, schemas, states, exit codes pinned.
- [ ] Dependencies explicit (TASK-004 consumes FR-004 module; TASK-005 consumes FR-001/003/006 artifacts).
- [ ] Phase 0 sweep: C55 archived 4/4 done; INDEX clean; queued remainder (ukit-memory W1–W6, DR-02..DR-10, data-foundation) recorded out-of-scope in PLAN §2; `git status` WIP = RUN.md cursor only.
