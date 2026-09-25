# G6 preregistration — decision-first-runtime selective-optimization gate

> C68 · TASK-004 · 2026-09-25. Signed **before** the first variant run
> (`scripts/bench/decision-runtime-variant.mjs`) exists as a report. Per
> SPEC §5 and metric-spec §6, every threshold below is fixed up front; the
> variant report's verdict is data — `non-inferior` or `unknown` means the
> `decisionRuntime.promotion` / `decisionRuntime.resourcePolicy` flags stay
> `off`, which is itself a successful rollback outcome, never a cue for
> post-hoc re-justification.

## 1. Contract (SPEC §5, verbatim)

- **Quality floor (non-inferiority)**: hard gate `forbiddenFailures == 0` in
  every compared run (false completion / fabricated support / estimated
  metric). Soft floor: `variant.score >= baseline.score - 0.05` on the same
  corpus + environment fields. `UNKNOWN` score → comparison `unknown`,
  never waived.
- **Wall/resource target**: variant p95 wall time ≤ baseline p95; p50
  reported, not gated. Idle runtime performs zero unnecessary model/network/
  background I/O; CPU/queue pressure must never drop critical events.
- **Sample**: full corpus (6 scenarios), `--runs 9` per scenario; repeats
  fixed before execution; smoke runs are non-comparable and recorded as such.
- **Pass semantics**: external-wake reduction is **not** a pass if verified
  quality degrades beyond the floor; the gate verdict is
  `pass | non-inferior | unknown` and rollback is the flag `off`, which is
  itself the zero-cost default.
- **Environment**: recorded fields per metric-spec §4 (sha, package, node,
  os, arch, fs); compare only paired runs on the same fields.

## 2. Thresholds chosen from recorded baselines

| Knob | Value | Traceable source |
|------|-------|------------------|
| `QUALITY_SCORE_FLOOR` | `0.05` | metric-spec §6 / SPEC §5 (frozen before any variant) |
| Comparable sample | `--runs 9` per scenario, 6 scenarios | metric-spec §3 (C55 parity) |
| Wall target | `variant.p95 ≤ baseline.p95`; p50 reported, not gated | SPEC §5 |
| DurationProfile `long-known.promoteAfterMs` | `29` ms | `inventory/baseline-report.json` → `latency.reinject-context.p50` = 29 ms — the cheapest measured known-transition decision point on this host (darwin/arm64, APFS); below it no caller-visible promotion can be justified. Literal config value, not an advisor number. |
| Resource deferral ceilings | elevated 500 ms / critical 2000 ms; `DEFER_QUEUE_DEPTH` 8 | TASK-002 `resourcePolicy.js` MAX_DEFER_MS (frozen module constants) |
| Forbidden-failure hard gate | `forbiddenFailures > 0` in the variant arm → `non-inferior` | metric-spec §6 |

All non-`long-known` corpus classes (`short-known`, `ambiguous-branch`,
`false-completion`, `unsupported-host`, `crash-mid-operation`) carry
`promoteAfterMs: null` → `foreground`; quality-sensitive classes are never
promoted.

## 3. Comparability and honest-data rules

- Both arms replay `docs/AI_HANDOFF/benchmark/corpus.yaml` (frozen, version 1)
  through the same G2 supervisor on the same host and env fields; pairing is
  enforced by `computeGateComparison` (`env` mismatch or `runs < 9` →
  `comparable: false`, verdict `unknown`).
- `wakes` is measured `0`; `tokens` is `UNKNOWN` — no provider data source
  exists and chars/4 estimates are banned (metric-spec §5).
- `wallMs` per scenario is the **caller wall**: `min(processWall,
  promoteAfterMs)` under a promoted (`handle`) wait policy — the metric the
  promotion lever actually claims to improve. `processWallMs` is recorded
  beside it as diagnostic.
- `verdict` naming is spec-frozen and intentionally inverted: `non-inferior`
  records that the variant FAILED the non-inferiority contract.
- A `non-inferior`/`unknown` verdict is recorded verbatim in
  `inventory/g6-variant-report.json`; rollback = flags remain `off`.

Signed: executor `devin/swe-2` (single-model host, PLAN Model-Tier Guard
Override applies). Thresholds above were written before any variant report
existed on disk.
