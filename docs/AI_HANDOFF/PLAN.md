# PLAN — C59 ukit-memory W3: storage/retrieval benchmark + decision gate G3

Cycle C59 · 2026-09-25 · Base: `main` @ `a3ea2e46` · UKit 3.0.8
Source spec: `docs/AI_HANDOFF/SPEC.md` · Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W3 (M03-01..M03-04) · W0 evidence: `docs/AI_HANDOFF/inventory/` · W1+W2 delivered: C57+C58 (archived)

## §1 Intent

Execute wave W3 of the queued ukit-memory blueprint: build the measurement
substrate and adjudicate gate G3. Deliverables are a deterministic synthetic
corpus generator, a pure correctness-metrics module, a benchmark runner
(correctness-first: precision@k, scope-leak, false-authority, stale-hit;
then p50/p95/p99, footprint, write burst), a three-way retrieval ablation
(lexical scan vs in-memory inverted index vs SQLite+FTS5 prototype), a
SQLite viability spike (`node:sqlite` availability across Node ≥20, WAL,
busy-timeout, concurrent writers, backup, migration, footprint, license),
and the G3 decision ADR + verdict. Success = a signed, evidence-backed
storage decision; default `json` unless SQLite proves an unmet
scale/concurrency need AND passes every packaging/FS gate.

## §2 Scope

In scope: M03-01 (bench harness + corpus + metrics), M03-02 (three-variant
ablation), M03-03 (SQLite viability spike), M03-04 (G3 decision gate).

Out of scope (queued remainder): W4 implementation of the chosen path
(migration/distribution), W5 evidence-aware recall, W6 rollout/flags.
Explicit non-goals per SPEC §3: no `src/` changes, no new runtime
dependency committed, no vector/graph, no real user data, no shipped-mirror
changes, no feature flags.

CONSTRAINT: same-wave tasks must not share files — waves below are disjoint
by file ownership; ≤2 tasks parallel per wave.

Phase 0 sweep: INDEX clean (C58 archived 8/8 done); `tasks/` holds only
`_TEMPLATE.md`; `git status` WIP = RUN.md cursor + this cycle's docs;
queued remainder W4–W6 stays queued.

## §3 Approach

- Corpus (TASK-001): `scripts/bench/memory-corpus.mjs` — seeded PRNG,
  tiers small/medium/large (~200/~2k/~20k records), emits v2 doc
  `records.json` + `manifest.json` with labeled queries (positive,
  negative, scope-boundary, stale, injection, multilingual/Vietnamese).
  Deterministic: same seed+tier → identical bytes.
- Metrics (TASK-002): `scripts/bench/memory-metrics.mjs` — pure functions
  `precisionAtK`/`recallAtK`/`scopeLeakRate`/`falseAuthorityRate`/
  `staleHitRate`/`summarizeRuns`/`footprintBytes`; `'UNKNOWN'` on invalid
  denominators (metric-spec convention). Parallel with TASK-001 (disjoint
  files; interface contract fixed in SPEC §8).
- Runner (TASK-003): `scripts/bench/memory-bench.mjs` — loads corpus into a
  temp project store, runs variants × queries, measures in-process +
  CLI surfaces, write burst, footprint; emits report.json/.md with env
  block; full temp-HOME isolation (memory-baseline.mjs contract).
- Ablation (TASK-004): `scripts/bench/memory-ablation.mjs` — variant
  adapter `createVariant(name, …)`; `lexical` (current scan semantics),
  `inverted` (postings map + generation invalidation), `sqlite-fts5`
  (`node:sqlite` prototype, `unsupported` when unavailable). All variants
  apply the same imported `eligible()` policy.
- Spike (TASK-005): `scripts/bench/sqlite-spike.mjs` — probe matrix per
  SPEC FR-009; temp-dir only; `--wal-dir` for optional network-FS probe.
  Parallel with TASK-004 (disjoint files).
- Gate (TASK-006): `scripts/bench/memory-gate.mjs` — consumes bench +
  spike reports, applies the FR-011 rule, writes
  `inventory/g3-verdict.{md,json}`; inconclusive → `json`.

Alternatives rejected: extending `memory-baseline.mjs` in place (it is the
frozen W0 baseline — a new runner keeps baseline comparability); committing
`better-sqlite3` for the spike (new runtime dep is exactly what G3 must
adjudicate — `node:sqlite` availability is itself spike data); folding the
gate into the spike task (decision needs both bench + spike reports —
separate task keeps the ADR reviewable); benchmarking real user stores
(leak risk — forbidden by blueprint and SPEC §3).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | corpus gen medium tier | valid v2 doc via `readRecordStore`; all query kinds present |
| edge (determinism) | same seed+tier twice | identical records.json bytes + manifest |
| edge (dedupe) | forced id collision | deduped count in manifest, unique ids |
| happy | precisionAtK/recallAtK | correct fractions on known ranking |
| edge (UNKNOWN) | empty relevantIds / zero denominators | `'UNKNOWN'`, never 0/NaN |
| edge (leak) | hits containing other-project ids | scopeLeakRate = fraction |
| edge (authority) | hits containing candidate/injection-labeled records | falseAuthorityRate > 0 |
| happy | bench run small tier, lexical | report schema complete; env block; p50/p95/p99 |
| edge (isolation) | repo `.ukit/` + real HOME untouched | no writes outside temp dir |
| edge (incomplete) | interrupted run | `{complete:false}` marker |
| happy | inverted variant | same eligible set as lexical; index invalidated on generation bump |
| edge (sqlite absent) | `node:sqlite` import fails | variant verdict `unsupported`, no crash |
| edge (parity) | all variants on same corpus+policy | identical eligible-id sets before ranking |
| happy | spike on Node ≥22.5 | cells `tested` with details; temp-only writes |
| edge (wal-dir) | `--wal-dir` on unsupported FS | cell `failed` + detail (data, not crash) |
| happy | gate: JSON passes all thresholds | decision `json` |
| edge (gate: sqlite path) | JSON fails threshold + spike clean + FTS gain | decision `sqlite` |
| edge (gate: inconclusive) | UNKNOWN metrics / missing report | decision `json` + `inconclusiveGap` recorded |

## §5 Verification

```bash
yarn vitest run tests/bench/memoryCorpus.test.js
yarn vitest run tests/bench/memoryMetrics.test.js
yarn vitest run tests/bench/memoryBench.test.js
yarn vitest run tests/bench/memoryAblation.test.js tests/bench/sqliteSpike.test.js
yarn vitest run tests/bench/memoryGate.test.js
node scripts/bench/memory-corpus.mjs --tier small --out /tmp/c59-corpus-smoke
node scripts/bench/memory-bench.mjs --fixture-root /tmp/c59-corpus-smoke --variants lexical --runs 3 --out /tmp/c59-bench.json
yarn test            # wave boundary regression net (RULES.md)
npm pack --dry-run --json
git diff --check
```

Lint/typecheck: **N/A** — `package.json` defines no lint/typecheck script
(verified C58: scripts are test*/release:verify/docs:render*/index:*).

## §6 Acceptance

- [ ] All task test cases PASS (RED→GREEN per task).
- [ ] Corpus deterministic; all query kinds labeled; generated doc passes
      `readRecordStore` (SPEC §12).
- [ ] Bench report: env block + per-variant correctness + p50/p95/p99 +
      footprint + write burst; ≥9 runs per latency probe (default).
- [ ] Ablation compares all available variants on identical corpus+policy;
      `unsupported` variants marked, never dropped silently.
- [ ] Spike covers every FR-009 cell with explicit verdicts.
- [ ] `inventory/g3-verdict.{md,json}` written; decision follows FR-011;
      inconclusive → `json`.
- [ ] No `src/` changes; no `package.json` dependency changes; `npm pack
      --dry-run` passes; `git diff --check` clean.
- [ ] No real user data/secrets in fixtures, reports, or committed files.

## §7 Global Constraints

- Node >=20; ESM only; vitest. No new runtime dependencies — `node:sqlite`
  usage is dynamic-import + try/catch gated.
- Bench tooling only: `scripts/bench/`, `tests/bench/`,
  `docs/AI_HANDOFF/inventory/` are the only write targets; `src/` and
  `template_project/` are read-only this cycle (imported/invoked, never
  edited).
- Synthetic fixtures only; reports carry ids/labels/counts/latencies —
  never record bodies, probe text, or secrets.
- Variants MUST import `eligible()`/`resolveEffectiveScope` from
  `src/core/memory/policy.js` — no policy reimplementation.
- Bounded: corpus ≤50k records; per-probe timeout 30s; bench run <10min.
- Multi-engine: tooling is engine-agnostic node scripts; measured surfaces
  are the shared shipped CLI/route/reinject paths.
- All new files marked `(new)` in task Target Files; ≤5 target files per
  task; same-wave file sets disjoint.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C58 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report
PLANNER_MODEL: devin/swe-2

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: corpus generation split from the runner (TASK-001 vs
TASK-003) so the metrics module (TASK-002) can proceed in parallel against
the fixed SPEC §8 contract; gate kept as its own task (TASK-006) since it
consumes both bench and spike reports and owns the ADR; `memory-baseline.mjs`
left untouched as the frozen W0 baseline rather than extended in place.
Budget validator: all tasks `ok` except TASK-004 `needs_breakdown` dismissed
with rationale in its Discussion (three variants behind one adapter are a
coherent unit; splitting would ship an ablation without its comparison).
Known gaps: network-FS WAL stays `unsupported` unless a `--wal-dir` target
is provided at run time (honest W0 unknown); `node:sqlite` on Node 20.x
requires `--experimental-sqlite` — recorded as spike data, may itself push
G3 toward `json`; medium-tier p95 budget (150ms) is the first signed budget,
marked provisional in SPEC §14.

## Plan Review Log

(pending — Phase 2.5)

## Plan Review

REVIEWER: code-reviewer · REVIEWER_MODEL: devin/swe-2 · REVIEW_TARGET_TYPE: plan · DATE: 2026-09-25
VERDICT: **APPROVED-WITH-MINOR**

Blocking findings: none.

Minor findings:
1. TASK-003 `Dependencies` omits TASK-002 although its `Interfaces` consumes
   `memory-metrics.mjs` functions — scheduling is unaffected (both precede
   wave 2), but the dependency list should name it for accuracy.
2. Gate condition (c) "FTS5 gain" evidence reaches `memory-gate.mjs` only
   implicitly — the CLI has `--bench`/`--spike` but no `--ablation` flag, so
   the bench report must include the `sqlite-fts5` variant (or the compare
   report must be merged in) for condition (c) to be evaluable. Executor
   should run bench with `--variants lexical,inverted,sqlite-fts5` or pass
   the compare report; SPEC FR-011 could state this explicitly.
3. PLAN §5 smoke runs `--variants lexical` only; the G3 evidence chain needs
   a multi-variant bench run on the medium tier (noted in TASK-006
   Discussion) — ensure the wave-4 executor performs it before the gate.

Verified checks:
- Coverage: M03-01 → TASK-001/002/003, M03-02 → TASK-004, M03-03 → TASK-005,
  M03-04 → TASK-006. All four milestone items covered.
- Wave/dependency consistency: INDEX wave map matches task Dependencies;
  same-wave file sets disjoint (W1: corpus vs metrics; W3: ablation vs
  spike); TASK-003's soft dep on wave-3 TASK-004 is handled via inline
  `lexical` + `--variant-module` seam — sound.
- Acceptance criteria testable: every task has concrete expected values;
  UNKNOWN/unsupported/inconclusive paths covered.
- Verification commands runnable: vitest + node CLI invocations only; no
  lint/typecheck claimed (correct — none exist in package.json).
- No real-data leak risk: synthetic corpus, `<query-id>` redaction,
  ids/labels/counts-only reports, temp-HOME isolation per
  `memory-baseline.mjs` contract.
- SQLite stays prototype-only: `node:sqlite` dynamic-import gated,
  `unsupported` verdicts are data, no `package.json` dep, temp-dir writes.
- Model-Tier Guard Override present and correctly scoped (single-model
  host; reviewer still required to re-run verification).
