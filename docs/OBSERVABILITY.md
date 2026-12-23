# Observability — the local flight recorder

UKit ships a local telemetry pipeline, recording locally under the shipped config (`observability.stage: default`). It records **metadata about what the agent did** — timings, counts, error codes, cache hits — into append-only files inside your project's `.ukit/` directory. It does not send anything anywhere.

- Data lives at `<project>/.ukit/storage/observability/` — `segments/` for records, `crashes/` for crash reports.
- The shipped stage is **`default`** (`runtimeConfig.js`): local recording is on. **`off`** is the kill switch and also the fallback for an absent or malformed config; set it to stop all recording.
- Every surface degrades to `unknown`, never to a fabricated zero.
- No daemon, no sync fs on the hot path, no LLM required.

## Stages

One config key controls the ladder; each subsystem ("seam") activates at its own minimum stage:

```json
{
  "observability": { "stage": "default" }
}
```

| Stage | What is active |
| --- | --- |
| `off` | Nothing. Emits are dropped immediately; this is the kill switch and the absent/malformed-config fallback (not the shipped value). |
| `shadow` | `recorder` + `analytics` — records are written to segments; `status`/`digest` read them. |
| `canary` | adds `projector` — the `Documents/UKit Support` view starts refreshing (after `ukit telemetry collect` and on the recorder's refresh interval). |
| `default` (shipped) | adds `evaluation` — the evaluate lane is enabled, but the CLI passes no provider function to `runEvaluation` (`src/core/observability/evaluation/runner.js`), so `ukit telemetry evaluate` reports `skipped` (`no-provider` / `provider_unavailable`). |

Per-seam overrides are **restrictive-only**: `observability.seams.<seam>.stage` can lower or disable a seam (`recorder`, `analytics`, `projector`, `evaluation`), but can never raise one above the global stage. Setting `observability.stage` back to `"off"` stops everything; a malformed value resolves to `off` — a bad config can never promote anything.

## What is recorded vs never recorded

Two independent privacy gates stand between an event and disk:

1. **`sanitizeObserved`** — runs before every persistent write. It drops any field not on the allowlist and removes deny-listed free-form keys entirely.
2. **`sanitizeForSupport`** — an independent, default-deny second gate in front of the support view. It rejects (not repairs) records with unknown fields, residual content, or oversize values.

**Recorded:** semantic event names (`execution.*`, `tool.*`, `model.*`, `verification.completed`, `memory.write`, `retrieval.query`, `outcome.observed`, `anomaly.detected`, `telemetry.crashed`), durations, counts, error/reason codes, importance levels, pseudonymous refs (`proj-<sha256>` project dir names, trace/span ids), and typed resource usage — `UNKNOWN` when the host cannot tell us.

**Never recorded:** raw file paths, working directories, hostnames, URLs, prompts, tool arguments or output, transcripts, diffs, env values, and anything that looks like a secret. The persisted deny-list covers `prompt`, `command`/`argv`, `stdout`/`stderr`, `output`, `content`, `text`, `diff`, `env`, `token`, `api_key`, `password`, `authorization`, `path`, `cwd`, `hostname`, `stack`, and more (`src/core/observability/privacy/allowlist.js` is the canonical list). Crash reports carry only error kind, signal, exit code, and a sha256 digest of normalized stack frames — identical crashes correlate without leaking your filesystem layout.

## `Documents/UKit Support` and the zip-send flow

`ukit install` creates a `UKit Support` folder in your OS-native Documents directory (with a `README.md` stub and a skeleton `manifest.json`). This is the **user-facing export view**: a sanitized, pseudonymous projection of your telemetry, materialized per project as `proj-<sha256>` directories.

The flow when you want to share diagnostics with a maintainer:

1. Run `ukit telemetry export-support` — projects the support view now (works below `canary`; it is an explicit act).
2. Open `Documents/UKit Support`, find the `proj-<sha256>` folder for your project.
3. Zip the folder and send it. The bundle carries `AI_README.md`, `SUMMARY.md`, `traces/`, `manifest.json`, and checksums — a reviewer can also run `ukit telemetry import <path>` to validate it.

Uninstall never deletes this folder; it is your data.

### Per-run bundles (decisionRuntime.diagnostics)

`ukit telemetry export-run <operationId>` writes a **single-operation** support bundle beside the projected view: `Documents/UKit Support/proj-<sha256>/run-<sha256>/` with `README.md`, `journal.jsonl` (sanitized journal excerpt — seq, eventType, bounded code summary, artifact refs), `trace.jsonl` (double-gated span excerpt with pseudonymous ids), `SUMMARY.md`, and `manifest.json` (format `ukit-support/1`, sha256 checksums). It is hard-gated by `decisionRuntime.diagnostics.stage`: `off` → `skipped` with zero writes (unlike `export-support`, it is never lifted past the gate).

Same privacy contract as the projection, enforced per bundle: payloads are allowlist-pruned (no prompts, diffs, argv, output or paths), every string passes secret/path/PII redaction, trace records additionally pass `sanitizeForSupport`, and the assembled bytes are re-scanned — any residual secret blocks all writes. A missing or corrupt journal still produces a bundle: the hole is declared as `gap` entries and `coverage.journal.status` in the manifest. Bundles are byte-capped (256 KiB); excerpt lines are dropped deterministically and `coverage.dropped_lines` says how many. A received bundle validates with `ukit telemetry import <path>`.

## `ukit telemetry` commands

| Command | What it does |
| --- | --- |
| `ukit telemetry status [--json]` | Stage, segment/counter snapshot, support projection lag, crash count. |
| `ukit telemetry collect` | Ingests stored hook telemetry, route/decision ledgers, memory and context items into segments, then flushes and (at `canary+`) refreshes the support view. |
| `ukit telemetry digest [--json]` | Rebuilds the analytics index and prints anomalies, the task state from the mission record (owner STOP, plan and next step, background jobs with their result and session, open waits; `no data` with its reason when nothing is recorded) and the digests. |
| `ukit telemetry usage [--json]` | Read-only usage-readiness report over the recorded segments (verdict, per-source totals, gaps, store coverage). |
| `ukit telemetry export-support` | Runs the support projection immediately — the explicit zip-and-send step. |
| `ukit telemetry export-run <op>` | Writes the sanitized per-operation support bundle (V-06); hard-gated by `decisionRuntime.diagnostics.stage`. |
| `ukit telemetry import <path>` | Validates a received support bundle (manifest, checksums, traversal and decompression bounds). |
| `ukit telemetry evaluate [--json]` | Runs the configured evaluator provider (`default` stage + `observability.evaluator`); reports `skipped` (`no-provider` / `provider_unavailable`) because the CLI passes no provider function, even at the shipped `default` stage. |

Exit codes: `0` success, `2` typed failure, `1` usage error. `ukit doctor` reports recorder stage, queue/segment state, support freshness lag, and crash count — all `unknown` when unavailable.

## `ukit telemetry usage`

`ukit telemetry usage [--json]` scans the recorded segments and prints a usage-readiness report (report version `df-usage-1`): a verdict, per-source token totals, the gaps that stand between the store and a stronger verdict, and the store coverage behind the scan. The scan is capped at 200,000 records; a scan that reaches the cap says so (`scan_truncated`) instead of passing silently. `--json` prints the same report as one JSON document.

Readiness verdicts:

- `categorized` — at least one `model.completed`/`model.failed` record carries a provider-reported per-category value in `payload.usage_categories`.
- `aggregate_only` — provider-reported usage exists, but only as the aggregate `payload.resource`, not per category.
- `no_data` — the store holds no provider-reported usage. This is the expected verdict on real stores today: no production producer currently supplies the per-category fields. (Synthetic fixtures in the test suite exercise the schema contract; they are not producer output.)

The producer contract that would upgrade the verdict is named in the record schema: a producer reports `ledger.model.usage.categories` — an object with optional numeric keys `freshInput`, `cacheRead`, `cacheWrite`, `output`, `reasoning` (provider-reported token counts, normalized by the producer) — together with `ledger.model.usage.source` equal to `'PROVIDER'`. Categories the producer does not report stay `{ value: null, source: 'UNKNOWN' }`.

Honesty rules the report enforces:

- Totals are per source (`PROVIDER`, `LOCAL_TOKENIZER`, `ESTIMATED`, `UNKNOWN`) and are never added across sources. Model and subagent usage stay separate families — a subagent run may include model usage, and combining the two would double-count.
- A total prints `unknown` when no numeric value was recorded for that source; a provider-reported `0` prints `0`. Missing evidence is never filled in with a substitute value.
- Record counts count records, not unique runs — ingest may duplicate a record between collections.
- `cache.hit`/`cache.miss` counts are UKit's own internal lookup cache, not a provider prompt cache.
- Estimated or tokenizer-derived values never upgrade the verdict.

The JSON report also includes `next_actions`: one entry per reported gap, with the observed evidence and a suggested action. These are diagnostic suggestions, not actions executed by the command.

`usage` is strictly read-only: it does not configure, collect, flush, or quarantine — a corrupt sealed segment is skipped and reported (`unquarantined_segments` plus a degraded reason) and remains on disk untouched. Exit codes: `0` (including an empty store and segment-level corruption), `2` when the segments root itself cannot be read, `1` for usage errors.

## Configuration reference

All keys live under `observability` in the runtime config (`.ukit/storage/config.json`):

| Key | Values | Effect |
| --- | --- | --- |
| `observability.stage` | `off` \| `shadow` \| `canary` \| `default` | Global stage; absent or malformed → `off`. |
| `observability.seams.<seam>.stage` | same vocabulary | Restrictive per-seam override (`recorder`, `analytics`, `projector`, `evaluation`). |
| `observability.sampling.policy_version` | string (≤128 chars) | Identifies the sampling policy; stamped on every kept record. |
| `observability.sampling.rates.<level>` | `0`–`1` per `low`/`normal`/`high`/`critical` | Keep-rate per importance level (absent → `1.0`). `critical` is never sampled. Sampled-out records surface as one aggregate `telemetry.dropped` per flush (`reason_code: SAMPLED_OUT`); a malformed sampling node disables sampling and reports `CONFIG_INVALID` once per boot. |
| `observability.evaluator.provider` | provider id string | Enables the evaluate lane; absent → `status: skipped, reason: no-provider`. |
| `observability.evaluator.endpoint` / `.model` / `.timeoutMs` | string / string / ms | Provider wiring details. |

## Honest limits

- **Local only.** Nothing leaves the machine unless you zip and send the support folder yourself.
- **Lossy under pressure.** The emit queue is bounded (newest data wins), flush honors deadlines (`partial` over overrun), and sampling can drop records by design. `telemetry_complete=false` is stamped whenever drops or gaps exist — digests never pretend to be complete.
- **Host-blind stays unknown.** When the host cannot report resource usage, records carry `source: UNKNOWN` — never `0`, never estimated.
- **No invented numbers.** This doc intentionally contains no latency or overhead claims; overhead depends on your stage and workload and is measurable via `ukit telemetry status` counters.
- **Node ≥ 22.15** sealed segments compress to `.jsonl.zst`; older runtimes keep plain `.jsonl` (`compression: "none"`). Readers decode both transparently.
