# SPEC — C70 data-foundation W0 G0 (DF-00/01 inventory/baseline)

> 2026-09-25. Canonical spec for cycle C70. Implements queued
> `queued/data-foundation/PLAN.md` §3 row W0 G0 (DF-00, DF-01) + §4–§6 gates,
> re-based onto main @ `4e5dcdef` (package 3.0.8). The full DF program shipped
> in C54; this slice **re-establishes the evidence baseline** on the current
> tree after ukit-memory W0–W6 and decision-first-runtime G0–G7 landed.
> Evidence-only: no runtime enablement, no flag changes, no new collector —
> everything is collected from artifacts already on disk plus documented
> probes. MUST applies only to this slice.

## 1. Problem and evidence

The DF stack (`src/core/observability/{schema,emit,privacy,segments,
analytics,support,evaluation}`, `scripts/bench/data-foundation.mjs`,
`tests/fixtures/observability/`) was inventoried at C54 under baseline
3.0.3-era source. Since then two programs landed: ukit-memory W0–W6
(`src/core/memory/*` registry/records/store/retrieval/freshness/flags) and
decision-first-runtime G0–G7 omp-scoped (`src/core/agentRuntime/` 17 modules
incl. `diagnostics.js`, `runtimeSupport.js`; `src/decision/runtime*`; 10
pinned `decisionRuntime.*` flags all `off`, runtimeConfig.js). The G0
inventory artifacts on disk (`inventory/owners-inventory.md`,
`inventory/operation-capability-matrix.md`,
`inventory/operation-capabilities.yaml`, `benchmark/metric-spec.md`,
`inventory/baseline-report.*`) are pinned to older SHAs
(`ce5d1794`, `6236666e`) and cover the *decision-runtime* axis, not the full
DF reader/writer/host axis. An operator cannot currently answer, at the
current SHA:

1. Which owner writes each evidence stream (hooks, ledger, route outcomes,
   memory, agentRuntime journals, DF segments) and which reader consumes it.
2. What each engine — Claude Code, Codex, omp — actually exposes for the
   *data-foundation* axis (model/token usage, tool spans, cache hits,
   completion events), vs. what is `unknown`/`unprobed`.
3. What the current honest baseline numbers are (fixture corpus replay,
   segment overhead, environment) at `4e5dcdef`.
4. Whether the privacy boundary (sanitizeForSupport, leak corpus) still
   covers the newly landed memory/agentRuntime surfaces.

## 2. Goals

- G0-FR01 **Owner/reader/writer inventory** —
  `docs/AI_HANDOFF/inventory/w0-owners-inventory.md`: every evidence
  producer/consumer among hook-telemetry, execution-ledger, routeOutcomes,
  diagnostics/*, memory/*, agentRuntime/* (incl. diagnostics.js +
  runtimeSupport.js), observability/*, output/token — with `path:line`
  evidence refs, role, privacy class, retention, and host visibility.
- G0-FR02 **Host capability map (DF axis, all 3 engines)** —
  `docs/AI_HANDOFF/inventory/w0-df-capabilities.yaml` + generated-mirror
  `w0-df-capability-matrix.md`. Rows: model/token usage events, tool/span
  events, prompt-cache signal, completion event, hook surface, filesystem
  guarantees. Cells ∈ `tested | observed | unknown | unsupported`. omp is
  probeable locally; Claude Code / Codex cells MUST be `unknown`/`not-probed`
  unless repo evidence exists — never fabricated, never counted as 0.
- G0-FR03 **Privacy threat model** —
  `docs/AI_HANDOFF/inventory/w0-threat-model.md`: data-flow inventory of what
  each new owner (memory records, agentRuntime journals, runtimeSupport
  records) can carry through `sanitizeForSupport`; residual-risk table;
  explicit gaps where leak-corpus coverage is missing.
- G0-FR04 **Architecture ADRs + glossary** —
  `docs/AI_HANDOFF/inventory/w0-adr-evidence-boundaries.md` (project-local
  canon vs user-global; evidence-only G0 vs runtime enablement deferred;
  reuse-existing-inventory vs regenerate) +
  `docs/AI_HANDOFF/inventory/w0-glossary.md` (provenance layers
  observed/derived/evaluated/decision; coverage vs completeness; UNKNOWN
  semantics).
- G0-FR05 **Metric definitions** —
  `docs/AI_HANDOFF/benchmark/w0-metric-definitions.md`: unit, numerator,
  denominator, cohort, missingness, provenance, confidence per metric —
  `latency_to_success`, `tokens_to_success` (sources
  PROVIDER|LOCAL_TOKENIZER|ESTIMATED|UNKNOWN), `writeOk_rate` (named proxy,
  never correctness), `correction_observed`, cache/context coverage,
  segment overhead.
- G0-FR06 **Synthetic golden traces** —
  `tests/fixtures/observability/golden/cases.json` refreshed iff envelope
  fields drifted; else document byte-identity; plus any gap cases needed to
  represent success/retry/failure/dropped/UNKNOWN at current schema version.
  No real user content.
- G0-FR07 **Measurement baseline** —
  `docs/AI_HANDOFF/inventory/w0-baseline-report.md` (+`.json`): recorded
  commands, environment (sha, node, os, fs), fixture replay `--fixture`,
  `--recorder`, `--analytics`, `--evaluate` outputs, variance over repeated
  runs, coverage/UNKNOWN percentages; **evidence-only, no threshold claims**.

## 3. Non-goals

No runtime enablement, no new `emit()` producers, no flag or config change,
no Documents/support projection change, no real-user data collection, no
engine probing outside local omp, no cross-engine coverage claims, no
performance/cost promises, no version bump / npm publish. Existing C54
artifacts are *not* rewritten in place — W0 artifacts get new `w0-` filenames
so lineage stays auditable.

## 4. Deliverable shapes (frozen before tasks go `ready`)

```text
w0-df-capabilities.yaml:
  axis: data-foundation
  baseline_sha: 4e5dcdef
  engines: [claude-code, codex, omp]
  capabilities: {<name>: {claude-code: <cell>, codex: <cell>,
                          omp: <cell>, evidence: <path:line|note>}}
  cell ∈ tested | observed | unknown | unsupported
w0-baseline-report.json:
  {sha, version, node, os, arch, fs, date,
   commands: [{id, cmd, exit, durationMs, verdict}],
   coverage: {known_pct, unknown_pct}, notes: string}
```

## 5. Privacy contract

- All inventory/baseline artifacts carry **paths, codes, counts, timings** —
  never raw prompt text, secrets, or user content. Fixtures remain synthetic
  (seed=42 convention).
- Threat model must enumerate the *new* surfaces (memory records with user
  layer, agentRuntime `safePayload`, runtimeSupport records) and state which
  pass through `sanitizeForSupport` before any shareable view.
- `unknown` capability cells are reported verbatim — a capability map that
  rounds unknown→0 or unknown→supported fails the gate.

## 6. Acceptance

- Every identified producer has owner/reader/privacy-class/retention/host-
  visibility row; three engines all present; `unknown` cells explicit.
- Baseline report carries recorded commands + real output and environment;
  variance recorded over ≥2 runs where cheap.
- `tests/consistency/w0Inventory.test.js` green (doc existence, link
  integrity, capability cell vocabulary, sha pinning).
- Reviewer re-runs Verification Commands fresh; verdict APPROVED /
  APPROVED-WITH-MINOR.

## 7. Explicit unknowns (carried, not resolved)

Claude Code / Codex DF-axis cells mostly `unknown` — no probe surface inside
this repo; network-FS guarantees `unknown` (local APFS only tested);
provider-reported token usage `UNKNOWN` on all engines unless a documented
integration exists; user-level correctness (accepted-answer rate) has no
objective signal — `writeOk` remains a named proxy.
