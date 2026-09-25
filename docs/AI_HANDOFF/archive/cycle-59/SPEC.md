# SPEC — C59 ukit-memory W3: storage/retrieval benchmark + decision gate G3

Cycle C59 · 2026-09-25 · Baseline: UKit `3.0.8` @ `a3ea2e46` (main).
Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W3 (M03-01..M03-04).
W0 evidence: `docs/AI_HANDOFF/inventory/` (baseline-report, memory-io-inventory,
policy-definitions). W1 delivered (C57): `projectIdentity.js`, `policy.js`,
typed loader, `memory-policy.mjs` mirror. W2 delivered (C58): `mutateMemory.js`,
`writeGuard.js`, `writeClassification.js`, durability/tombstones, lifecycle
purge, CLI write ops. This cycle is **measurement and decision only**.

## 1. Problem and context

W1+W2 made reads policy-correct and writes guarded on the JSON v2 store. The
blueprint now requires evidence before choosing the long-term storage/retrieval
engine: is guarded JSON + lexical scan sufficient at realistic scale, or does a
measured scale/concurrency gap justify SQLite+FTS5? Today there is:

- A W0 baseline harness (`scripts/bench/memory-baseline.mjs`) that measures
  **latency only** on a small probe corpus — no correctness metrics, no
  scale tiers, no variant comparison.
- A synthetic fixture corpus (`tests/fixtures/memory-baseline/`) with labeled
  negative cases (same-name repos, stale, superseded, prompt-injection,
  secret-synthetic, purge-restore) — small, hand-seeded, not scalable.
- No inverted index, no SQLite usage anywhere in the repo (`node:sqlite`
  exists on Node ≥22.5 but is experimental and absent/flagged on Node 20 —
  engines say `>=20`).
- No decision record for the JSON-vs-SQLite question; the blueprint's G3 gate
  is unadjudicated.

Without this cycle, W4 cannot start: the blueprint forbids defaulting to
SQLite/FTS5/vector/graph without measurement, and forbids staying on JSON if
it provably fails scale/concurrency needs.

## 2. Goals

- G1: a reproducible benchmark harness under `scripts/bench/` that generates
  synthetic corpora at small/medium/large tiers and measures **correctness
  first** (precision@k, stale-hit rate, scope-leak rate, false-authority rate)
  then latency (p50/p95/p99), disk footprint, and write-burst integrity.
- G2: a three-way retrieval ablation on identical corpora and identical
  eligibility policy — (a) current lexical scan, (b) in-memory inverted index
  with generation invalidation, (c) SQLite+FTS5 prototype — reporting quality
  deltas, not just speed.
- G3: a SQLite viability spike answering the runtime/packaging questions:
  `node:sqlite` availability across Node ≥20, WAL behavior (incl. network-FS
  caveat), busy-timeout/concurrent-writer behavior, backup, migration,
  license/footprint. Prototype only — never on the default path.
- G4: decision gate G3 — a written ADR + machine-readable verdict choosing
  `json` (default) or `sqlite`, driven by the measured evidence and the
  blueprint's decision rule; inconclusive evidence → keep JSON.

## 3. Non-goals

- **No production storage/retrieval changes.** W4 implements the chosen path;
  this cycle ships bench tooling + reports + ADR only. `src/` is untouched
  except where a task explicitly lists a file (none planned).
- No new runtime dependency (`better-sqlite3`, `sqlite3`, wasm builds) is
  committed to `package.json`; the SQLite prototype uses `node:sqlite` where
  available and reports unavailability as data.
- No vector/embeddings/memory-graph work — separate EXP per blueprint; the
  ablation must not mix them into the baseline comparison.
- No benchmarks on real user data — synthetic fixtures only; no real secrets,
  prompts, or record bodies in reports (ids/labels/counts only).
- No feature flags, no dual-write, no migration tooling (W4).
- No changes to shipped mirrors (`route-task.mjs`, `reinject-context.mjs`)
  beyond invoking them as measurement surfaces.

## 4. User journeys

- Maintainer runs `node scripts/bench/memory-corpus.mjs --tier medium --out
  <tmp>` → deterministic synthetic corpus + `manifest.json` with labeled
  queries (positive, negative, scope-boundary, stale, superseded,
  injection-shaped, Vietnamese/diacritic text).
- Maintainer runs `node scripts/bench/memory-bench.mjs --fixture-root <tmp>
  --variants lexical,inverted --out report.json` → JSON + sibling `.md`
  report with env block, per-variant correctness metrics, latency
  percentiles, disk footprint, write-burst result.
- Maintainer runs `node scripts/bench/sqlite-spike.mjs --out spike.json` →
  probe matrix (availability, WAL, busy-timeout, concurrent writers, backup,
  migration roundtrip) with per-cell verdicts `tested|unsupported|failed`.
- Maintainer runs `node scripts/bench/memory-gate.mjs --bench report.json
  --spike spike.json --out docs/AI_HANDOFF/inventory/g3-verdict.md` → ADR +
  verdict `json|sqlite|inconclusive→json` with the evidence cited.

## 5. Functional requirements

- FR-001 (TASK-001): `scripts/bench/memory-corpus.mjs` generates a
  deterministic corpus (`--seed`, default fixed) at tiers `--tier
  small|medium|large` (record counts recorded in manifest; medium default
  ~2k records, large ~20k — exact counts in manifest). Output: a directory
  with `records.json` (v2 doc shape `{schemaVersion:2, generation,
  tombstones, records}`), `manifest.json` `{seed, tier, recordCount,
  queries[]}`, and query labels. Query kinds: `positive` (known relevant
  ids), `negative` (no relevant record), `scope-boundary` (relevant record
  exists but in another project/scope → expected empty for the bound
  project), `stale` (relevant record is `archived`/superseded/expired →
  expected absent), `injection` (record text contains instruction-shaped
  text → must be retrievable only as data, never gain authority),
  `multilingual` (Vietnamese diacritics, prefix/phrase). Record text is
  synthetic lorem-like + code-ish tokens; **never** real user data.
- FR-002 (TASK-001): corpus is deterministic — same seed+tier → identical
  `records.json` bytes and manifest (excluding generated timestamps, which
  are derived from a fixed epoch base).
- FR-003 (TASK-002): `scripts/bench/memory-metrics.mjs` exports pure
  functions: `precisionAtK(rankedIds, relevantIds, k)`, `recallAtK(rankedIds,
  relevantIds, k)`, `scopeLeakRate(hits, boundProjectId)` (fraction of hits
  whose `project_id` is bound to a different project), `falseAuthorityRate(
  hits)` (fraction of hits that are non-active/candidate/observation/
  injection-labeled records presented as current), `staleHitRate(hits,
  manifest)` (fraction of hits labeled stale/superseded/expired in the
  manifest), `summarizeRuns(durations)` (nearest-rank p50/p95/p99, same
  convention as `metric-spec.md` §7), `footprintBytes(dir)`. All functions
  return `'UNKNOWN'` (string) on absent/invalid denominators — never 0/NaN.
- FR-004 (TASK-002): metrics module has no I/O on real stores — operates on
  plain arrays/objects; unit-tested.
- FR-005 (TASK-003): `scripts/bench/memory-bench.mjs` — runner that loads a
  generated corpus into a temp project store, runs each requested variant
  over every manifest query, and emits `report.json` + `report.md`. Report
  schema: `{env:{sha,package,node,os,arch,fs}, corpus:{seed,tier,recordCount},
  variants:{<name>:{correctness:{precisionAt5,recallAt5,scopeLeakRate,
  falseAuthorityRate,staleHitRate}, latency:{p50,p95,p99}, footprintBytes,
  notes[]}}, writeBurst:{expected,persisted,lostUpdates}, verdicts[]}`.
  Surfaces measured: in-process retrieval path (same `eligible()` policy)
  and CLI `ukit memory search` against the temp store (cold + warm). Route/
  reinject surfaces are optional probes (`--surfaces` flag), not required
  for G3.
- FR-006 (TASK-003): runner never touches the repo's own `.ukit/` or real
  HOME — every probe runs with cwd/HOME pointed at the temp fixture (same
  isolation contract as `memory-baseline.mjs`). Probe arguments are redacted
  to `<query-id>` in the report.
- FR-007 (TASK-004): `scripts/bench/memory-ablation.mjs` implements the
  variant adapter interface `createVariant(name, {recordsPath, projectRoot})
  → {index(), query(q, {scope, projectId, limit}), invalidate(generation),
  close()}` with three variants: `lexical` (wraps current scan semantics —
  load records, filter by `eligible()`, score by token overlap),
  `inverted` (token→postings map built at `index()`, invalidated on
  generation change), `sqlite-fts5` (prototype: `node:sqlite` DatabaseSync +
  FTS5 table over eligible text only; skipped with verdict `unsupported`
  when `node:sqlite` is unavailable). All variants apply the **same**
  `eligible()` policy before ranking — correctness parity is measured, not
  assumed.
- FR-008 (TASK-004): ablation runner mode `--compare` runs all available
  variants over the corpus and emits a per-variant correctness+latency
  table; a variant is only reported `measured` if it executed — unavailable
  variants are `unsupported`, never silently dropped.
- FR-009 (TASK-005): `scripts/bench/sqlite-spike.mjs` probes and records:
  `node:sqlite` presence + version-gating (Node 20 flag requirement),
  DatabaseSync open/create, WAL mode set + persistence, `busy_timeout`
  behavior under a second writer, concurrent-writer burst (2 processes),
  `backup()` snapshot, schema migration roundtrip (create→alter→read),
  database file size vs JSON equivalent, license note (SQLite public
  domain; `node:sqlite` ships with Node — no new dependency). Each cell
  verdict: `tested|unsupported|failed` + detail string. Network-FS cells
  are `unsupported` unless a network-FS target is explicitly provided via
  `--wal-dir`.
- FR-010 (TASK-005): spike is prototype-only — writes only under a temp dir
  or `--wal-dir`; never modifies repo stores; no `package.json` changes.
- FR-011 (TASK-006): `scripts/bench/memory-gate.mjs` consumes bench report +
  spike report and emits `docs/AI_HANDOFF/inventory/g3-verdict.md` (ADR) +
  `g3-verdict.json`. Decision rule (blueprint §W3/G3): choose `sqlite` only
  if (a) JSON variant demonstrably fails a signed threshold (correctness
  floor breach OR p95 over budget on the medium tier OR lost updates in
  write burst), AND (b) SQLite spike shows no `failed` cell on
  availability/WAL/backup/migration, AND (c) FTS5 variant shows a
  meaningful quality or latency gain. Otherwise `json`. `inconclusive`
  (missing/UNKNOWN metrics) resolves to `json` with the gap recorded.
- FR-012 (TASK-006): signed thresholds recorded in the ADR before/with the
  verdict — correctness floor: `scopeLeakRate == 0`, `falseAuthorityRate ==
  0`, `staleHitRate == 0`, `precisionAt5 ≥ 0.9` on medium tier; latency
  budget: CLI-search p95 ≤ 150ms on medium tier (~3× the W0 small-corpus
  p95 of 56ms — provisional, explicitly marked as the first signed budget);
  write burst: 0 lost updates.

## 6. Fullstack scope

### Backend
- New files only under `scripts/bench/` + `tests/bench/` +
  `docs/AI_HANDOFF/inventory/`. No `src/` changes.

### Database / schema / migrations
- Corpus generator emits the existing v2 doc shape; SQLite prototype schema
  is bench-local (`records_fts` FTS5 table + `records` mirror table) and
  lives only in the spike/ablation temp dirs.

### API contract
- `memory-metrics.mjs` pure functions (FR-003); variant adapter interface
  (FR-007); runner/spike/gate CLI contracts (FR-005/009/011).

### Frontend UI and state
- N/A — CLI tooling + markdown reports only.

### Integration
- Bench consumes `src/core/memory/{policy,records,recordStore,retrieval}.js`
  read-only (import for eligibility + record normalization); CLI surface
  measured via `bin/ukit` subprocess against temp HOME.

### Security and permissions
- Synthetic fixtures only; report redacts probe args; spike temp files are
  mode-default in mkdtemp dirs; no secrets anywhere in corpus text.

### Performance
- Bench itself must be bounded: large tier generation < 60s, full bench run
  < 10min on local FS; per-probe timeout 30s default.

### Observability / logging
- Reports carry env block + raw aggregates; `UNKNOWN` semantics per
  metric-spec convention; no prompt/body/secret fields.

### Deployment and rollback
- Pure addition of dev tooling; rollback = delete files. No shipped-artifact
  surface changes (`npm pack` contents unchanged except scripts/ if packed —
  verify dry-run).

## 7. Data model

Corpus manifest: `{version:1, seed, tier, recordCount, generatedAt,
queries:[{id, kind, text, relevantIds[], boundProjectId?, scope?}]}`.
Bench report: per FR-005. Spike report: `{env, cells:{<probe>:{verdict,
detail}}, summary}`. G3 verdict: `{decision:'json'|'sqlite', ruleVersion:1,
evidence:{benchRef, spikeRef}, thresholds, rationale[], inconclusiveGap?}`.

## 8. API contract

```
// scripts/bench/memory-metrics.mjs (pure)
precisionAtK(rankedIds, relevantIds, k) -> number|'UNKNOWN'
recallAtK(rankedIds, relevantIds, k) -> number|'UNKNOWN'
scopeLeakRate(hits, boundProjectId) -> number|'UNKNOWN'
falseAuthorityRate(hits) -> number|'UNKNOWN'
staleHitRate(hits, manifest) -> number|'UNKNOWN'
summarizeRuns(durations) -> {n, p50, p95, p99}   // 'UNKNOWN' entries allowed
footprintBytes(dir) -> Promise<int>

// variant adapter (memory-ablation.mjs)
createVariant('lexical'|'inverted'|'sqlite-fts5', {recordsPath, projectRoot})
  -> { name, index(), query(text, {scope, projectId, limit}) -> hits[],
      invalidate(generation), close() }

// CLIs
node scripts/bench/memory-corpus.mjs --tier <t> --seed <n> --out <dir>
node scripts/bench/memory-bench.mjs --fixture-root <dir> --variants <list>
    [--surfaces cli,inproc] [--runs 9] --out <file.json>
node scripts/bench/memory-ablation.mjs --fixture-root <dir> --compare
    --out <file.json>
node scripts/bench/sqlite-spike.mjs [--wal-dir <dir>] --out <file.json>
node scripts/bench/memory-gate.mjs --bench <report.json> --spike <spike.json>
    --out <g3-verdict.md>
```

## 9. UI behavior

Bench CLIs print a one-line summary per variant (`<name>: p@5=<x> p95=<ms>
verdict=<measured|unsupported>`) and the report path. Gate prints the
decision + ADR path. No changes to `ukit` CLI output.

## 10. Edge cases

- `node:sqlite` absent (Node 20 without flag) → variant/spike cells
  `unsupported`, never a crash; gate treats as evidence against sqlite.
- Empty corpus / zero relevant ids → metrics return `'UNKNOWN'`, report
  records it, gate → inconclusive→json.
- Corpus seed collision producing duplicate ids → generator dedupes and
  records `deduped` count in manifest.
- Query matching zero records (negative kind) → contributes to
  false-positive analysis, not precision denominator.
- Write burst on corrupt store → burst verdict `error`, recorded; never
  treated as pass.
- Bench run interrupted → partial report marked `{complete:false}`; gate
  refuses to decide on incomplete report → `inconclusive`.
- `--wal-dir` on network FS where WAL is unsupported → cell `failed` with
  detail; that is data for the ADR, not a harness bug.
- Large-tier generation on slow FS → bounded by record count cap (≤50k).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| corpus gen | determinism, tier sizes, label coverage, v2 doc validity, dedupe | tests/bench/memoryCorpus.test.js (new) |
| metrics | precision/recall math, UNKNOWN denominators, leak/authority/stale rates, summarizeRuns nearest-rank | tests/bench/memoryMetrics.test.js (new) |
| runner | temp isolation, report schema, redaction, small-tier end-to-end, incomplete-report marker | tests/bench/memoryBench.test.js (new) |
| ablation | adapter contract, eligibility parity across variants, generation invalidation, sqlite-unsupported skip | tests/bench/memoryAblation.test.js (new) |
| spike | cell verdicts, unsupported handling, temp-only writes | tests/bench/sqliteSpike.test.js (new) |
| gate | decision rule matrix (json default, sqlite requires all conditions, inconclusive→json), ADR emission | tests/bench/memoryGate.test.js (new) |

## 12. Acceptance criteria

- [ ] `yarn test` green at each wave boundary; new `tests/bench/` suite green.
- [ ] Corpus generator: same seed+tier → identical output; all query kinds
      present; generated `records.json` passes `readRecordStore`.
- [ ] Bench report contains env block, per-variant correctness metrics
      (p@5, scope-leak, false-authority, stale), p50/p95/p99, footprint,
      write-burst result; ≥9 runs per latency probe.
- [ ] Ablation: lexical vs inverted vs sqlite-fts5 compared on identical
      corpus+policy; unsupported variants marked, never silently dropped.
- [ ] Spike report covers every FR-009 cell with explicit verdicts.
- [ ] G3 ADR + verdict JSON written to `docs/AI_HANDOFF/inventory/`;
      decision follows the rule in FR-011; inconclusive → `json`.
- [ ] No `src/` changes; no `package.json` dependency changes; `npm pack
      --dry-run` passes.
- [ ] No real user data/secrets in any fixture, report, or committed file.

## 13. Migration / upgrade steps

None — dev tooling only. Existing stores untouched; bench operates on temp
copies. Rollback = delete new files.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| SQLite runtime strategy | `node:sqlite` first (zero-dep); external binary/pure-JS noted in ADR as alternatives | engines `>=20`; node:sqlite needs flag on 20.x — that itself is spike data |
| Latency budget | p95 ≤ 150ms CLI search, medium tier | ~3× W0 small-corpus p95 (56ms); first signed budget, marked provisional |
| Correctness floor | leak/authority/stale == 0; p@5 ≥ 0.9 | blueprint G1/G2 invariants are hard gates; p@5 floor is the quality bar |
| Corpus sizes | small ~200, medium ~2k, large ~20k records | covers realistic per-project memory scale; exact counts in manifest |
| Default decision | `json` unless rule FR-011 fully satisfied | blueprint: JSON guarded is the safe incumbent; speed alone never forces SQLite |
| Network FS | spike cell `unsupported` unless `--wal-dir` given | W0 unknown stays honest; no claim without a real target |
| Vector/graph | excluded from ablation | separate EXP per blueprint; not baseline |

## 15. Review checklist

- [ ] Every FR testable via command or unit test — see §11.
- [ ] Bench isolation verified: no probe touches repo `.ukit/` or real HOME.
- [ ] Same `eligible()` policy applied in all variants (import from
      `src/core/memory/policy.js`, no reimplementation).
- [ ] No new runtime dependency; `node:sqlite` usage is try/catch-gated.
- [ ] Reports contain no record bodies, probe text, or secrets — ids,
      labels, counts, latencies only.
- [ ] Multi-engine: bench tooling is engine-agnostic node scripts; measured
      surfaces (CLI/route/reinject) are the shared shipped paths.
