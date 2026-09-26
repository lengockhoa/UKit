# PLAN — Agent VM live-path driver (shadow-first evidence accumulation)

Status: draft 2026-09-27. Extends `AGENT_VM_RUNTIME_PLAN.md` phase 2 — the six
V-items shipped machinery at `off`/`shadow`; this plan adds the driver that
makes `shadow` actually produce evidence so `PROMOTION_CRITERIA` can be
evaluated and promoted only on data.

## 1. Baseline (what exists)

- `src/core/agentRuntime/`: vmEngine (deliver/start/state/resume, journals
  under a caller-chosen dir), planCompiler (IR v1 + flag-gated v2),
  planLibrary (4 reference plans, PLAN_PINS), promotion (`promote`,
  `PROMOTION_CRITERIA` = minSampledRuns 9 + quality floor + wall/cost ratios),
  adapters/supervisor (honest `unsupported-probe`), diagnostics bundle.
- `src/decision/runtimeDecide.js` + `createVmClassifyFn`: `runtime.node_route`
  / `runtime.node_classify` keys; vmEngine installs the adapter only when
  `decisionRuntime.vm` stage ≠ `off` (V-05). Decision model = `unic-decision`
  only, deterministic fallback on any failure.
- 3.3.1 shipped `decisionRuntime.*` dev stages at `shadow` (vm/context/
  completion/quality/promotion/resourcePolicy/diagnostics; diagnostics ships
  `default`).
- Nothing calls `createVmEngine`/`loadPlan` on the live path — evidence can
  never accumulate. That is the gap.

## 2. Slices

| # | Work item | Rationale / gate |
|---|---|---|
| D-01 | `ukit vm` CLI: `list` / `show <planId>` / `shadow-run <planId>` / `status` / `evidence <key>` | Stage-gated on `decisionRuntime.vm`; `off` → typed refuse `stage_off`, zero writes, exit 2. Discovery surface only. |
| D-02 | Shadow run driver (`src/core/agentRuntime/shadowRun.js`): loads plan via `loadPlan`, creates `createVmEngine({dir: .ukit/storage/agent-runtime/shadow/<planId>/, startFn: noop, config})`, replays deterministic synthetic events (each RUN node → `operation.completed`; BRANCH → `branch.selected` first declared choice; COMPLETE reached → stop) until terminal; returns {transitions, nodeStates, wallMs, irHash, planVersion} | startFn is a stub — zero real operations; journal + decision-node calls are the only writes/model calls. `unic-decision` answer is *recorded* (shadow) — never acted on beyond node transition it is designed to drive. |
| D-03 | Evidence accumulation: append one `{planId, irHash, transitions, wallMs, qualityDelta, wallP95Ratio, costRatio}` record per run to `.ukit/storage/agent-runtime/evidence/vm.jsonl`; `ukit vm evidence vm` reads the file, calls `promote(config, {key:'vm', runs})`, prints verdict + reason | Bounded file (rotate at 256 KiB); deterministic — promote() stays pure, caller reads it. |
| D-04 | Self-improve hook-in: `selfImprove.js` optionally runs one `shadow-run` per reference plan after diagnostics when `decisionRuntime.vm` ≥ shadow | Rate-limited by the trigger's existing 10-min gate; failure → logged step status 'error', never throws. |
| D-05 | Docs + twins: `docs/OBSERVABILITY.md` vm section, `docs/GATEWAY.md` §9 addendum, CHANGELOG | Decision-node calls stay dormant in synthetic shadow runs — every synthetic event is selector-matched so classifyFn is never invoked; live exercise of V-05 wiring needs a real ambiguous event, which cycle C/D-L3 cover. Shadow evidence measures deterministic-transition correctness, not model agreement. |

## 3. Gates

- **G-D1**: `off` stage → all commands typed-refuse, zero files under
  `.ukit/storage/agent-runtime/` (flagOff pattern).
- **G-D2**: shadow run is deterministic-modulo-model: with `unic-decision`
  unavailable, run still completes via fallback (fallbackCode recorded);
  classification answers recorded but never dispatched as tool_calls.
- **G-D3**: `evidence vm` prints `promote` verdict verbatim — never auto-writes
  config stage (promotion stays an operator/owner act).

## 4. Non-goals

- No real RUN execution: `startFn` stays a stub in shadow — the driver measures
  VM/decision behavior, not task outcomes.
- No auto-promotion: `promote()` informs, never writes config.
- No host-loop takeover (still `unsupported-probe` until V-02 live E2E).

## 5. Verification

Per slice: `yarn vitest run tests/cli/ tests/core/agentRuntime/`;
flag-off byte-identical behavior (no `.ukit/storage/agent-runtime/` created
when stage=off); `ukit vm shadow-run bugfix-loop` smoke on this repo.

## 6. Open owner decisions

- Whether `route-task.mjs` should invoke a shadow-run per classified task
  (adds per-task cost; deferred — self-improve cadence is enough evidence
  per day).
