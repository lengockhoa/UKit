# W0 Baseline Report — data-foundation G0 (C70)

> 2026-09-25 · **baseline_sha `4e5dcdef`** · package 3.0.8 · TASK-002.
> Evidence-only measurement of the shipped DF harness
> (`scripts/bench/data-foundation.mjs`). **No thresholds and no
> improvement claims** — numbers are recorded, not judged. Machine-readable
> twin: `w0-baseline-report.json` (SPEC §4 shape). Metric vocabulary:
> `../benchmark/w0-metric-definitions.md`.

## 1. Environment

| field | value |
|---|---|
| baseline sha | `4e5dcdef` |
| recorded-at sha | `07af637a` (worktree tip = `4e5dcdef` + handoff-plan commit `07af637a`; DF source under test is identical — `git log 4e5dcdef..HEAD` shows only the plan commit) |
| package | 3.0.8 |
| node | v22.22.1 |
| os / arch | darwin / arm64 |
| filesystem | apfs, local volume (`/dev/disk7s1`, `/Volumes/KHOA_EXTENAL`) |
| network-FS | **unknown** — never tested (SPEC §7) |

## 2. Recorded commands (2 runs each; real output)

### 2.1 `--fixture` — regenerate synthetic corpus

```text
$ node scripts/bench/data-foundation.mjs --fixture    # exit 0, 57ms (both runs)
wrote tests/fixtures/observability/corpus.json (seed=42, traces=5)
```

Deterministic: run 2 output byte-identical.

### 2.2 `--recorder` — emit corpus through createRecorder (run 1)

```json
{
  "metric_version": "df-m1",
  "bench": "recorder",
  "records": 24,
  "accepted": 24,
  "dropped": 0,
  "written": 24,
  "read_back": 24,
  "flush_status": "ok",
  "flush_ms": 9.975,
  "emit_latency_ms": { "p50": 0.0466, "p95": 0.1787, "p99": 1.4538, "max": 1.4538 },
  "health": { "stage": "default", "queue_depth": 0, "accepted": 24,
              "written": 24, "dropped_stage_off": 0, "dropped_invalid": 0,
              "dropped_sanitized": 0, "dropped_oldest": 0, "dropped_write": 0,
              "write_failures": 0, "invalid_spans": 0, "last_error": null }
}
```

Run 2: exit 0, 75ms wall; same counts, `flush_ms`/emit latencies jitter only
(timing noise, expected on a local temp store).

### 2.3 `--analytics` — rebuild derived index (run 1, trimmed)

```json
{
  "metric_version": "df-m1",
  "bench": "analytics",
  "records": 24,
  "flush_status": "ok",
  "rebuild_ms": 1.044,
  "equivalent_to_direct": true,
  "coverage": { "records_read": 24, "untraced_records": 0, "traces": 5,
                "expired_segments": 0, "quarantined_segments": 0,
                "corrupt_lines": 0, "partial_tail_bytes": 0,
                "cursor_missed": false, "degraded": [] }
}
```

Per-trace resource sources (all 5 summaries): `sources: { UNKNOWN: 1 }` on
one trace and numeric `PROVIDER` values elsewhere — see §4. Run 2 identical
except `rebuild_ms` jitter.

### 2.4 `--evaluate` — replay golden corpus under both policies (run 1, trimmed)

```text
exit 0 · policies: baseline, variant-b
scorecard verdict (both policies): pass
quality: met=9 unmet=0 violated=0 unknown=0 forbidden=0
         bounds: checked=12 violated=0 unknown=0
latency_to_success: {n=8, mean=233.75, p50=200, p95=null}
tokens_to_success:  {n=8, mean=912.5,  p50=900, p95=null}
cohorts: golden-success pass (n=3) · golden-retry pass (n=3) · golden-gap pass (n=3)
```

Run 2: byte-identical report (deterministic, seed=42 bootstrap).

## 3. Variance (≥2 runs)

| command | wall Δ | content Δ |
|---|---|---|
| `--fixture` | 0 ms | byte-identical |
| `--recorder` | 2 ms | timing fields only (`flush_ms`, `emit_latency_ms`); all counts identical |
| `--analytics` | 0 ms | `rebuild_ms` only; coverage identical |
| `--evaluate` | 1 ms | byte-identical scorecard |

Wall timings are shell-measured on this host; they are environment notes,
not performance claims.

## 4. Coverage / UNKNOWN percentages

- **Token-source coverage** (fixture corpus, `--analytics` summaries):
  23/24 model-usage values numeric `PROVIDER` → **known_pct 96.0**;
  1/24 `source: UNKNOWN` (a `model.failed` record carries no resource
  value) → **unknown_pct 4.0**. Reported verbatim; UNKNOWN is never
  counted as 0 tokens.
- **Evaluation quality**: 9 met / 0 unmet / 0 violated / 0 unknown across
  3 cohorts × n=3 (new `golden-gap` covers failure, `telemetry.dropped`,
  and `resource.source: UNKNOWN`).
- **Capability-map coverage**: claude-code/codex cells are mostly
  `unknown` per `w0-df-capabilities.yaml` — engine capability UNKNOWNs are
  enumerated there, not folded into the numeric percentage above.
- **Recorder round-trip**: 24/24 accepted → written → read_back, 0 dropped.

## 5. Golden corpus disposition (G0-FR06)

`tests/fixtures/observability/golden/cases.json` was **refreshed**: envelope
fields did not drift (compact `semantic_name`/`span_id`/`dt_ms`/`payload`
encoding unchanged, `metric_version: df-m1`), but the corpus lacked
failure / dropped / UNKNOWN representation, so a third cohort
`golden-gap` (3 cases) was added and `pre_registered.cohorts` updated.
`golden-success` and `golden-retry` bytes are unchanged. All content is
synthetic (seed=42 convention); no real user content.

## 6. Regression

`yarn vitest run tests/core/observability/baseline.test.js` — **5 passed
(5)** at this SHA (exit 0).

## 7. Explicit limits (carried from SPEC §7)

- Provider-reported token usage: `UNKNOWN` on all engines — no documented
  integration exists; fixture `PROVIDER` values are authored, not observed.
- `writeOk` remains a named proxy; no objective correctness signal exists.
- Numbers above are single-host, local-APFS, synthetic-corpus measurements.
  Nothing here is a threshold, target, or regression gate.
