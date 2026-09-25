# SPEC — C68 decision-first-runtime G6 (DR-09 selective optimization)

> 2026-09-25. Canonical spec for cycle C68. Implements queued
> `decision-first-runtime/PLAN.md` §3 gate G6 + `tasks/DR-09.md` on top of the
> G1–G5 runtime landed on main @ `2b2c6199` (package 3.0.8). omp-scoped per
> `inventory/g0-verdict.md`. MUST applies only to this slice; the whole slice
> stays `off` by default and is reversible by flags, never by deletion.

## 1. Problem and evidence

G1–G5 shipped a full opt-in decision-first runtime (`src/core/agentRuntime/`:
contract, eventStore, supervisor, recovery, artifacts, liveness, planCompiler,
vmEngine, adapters, context, completionGate, qualityComparison) plus the
decision plane (`src/decision/runtimeFilter|runtimeScheduler|runtimeDecide`)
behind 8 pinned `decisionRuntime.*` stage keys, all `off`. What is missing is
the G6 gate: deciding *whether* selective optimization is net-positive before
any caller-visible wait behavior changes, and if so, under which measured
profile — never adapting defaults from one noisy run.

The optimization levers named by DR-09, in scope:

1. **Caller-wait promotion profile** — a pure `selectWaitPolicy(profile,
   operation, resources)` decision choosing `foreground` vs `handle` wait
   semantics per operation, driven by an explicit operation-duration profile.
   Promotion changes *caller waiting semantics only* (queued SPEC §5
   DR-FR04): it never modifies an existing OS process, never spawns a second
   side-effecting action, and misprofile/cold-start races fall back to the
   current wait behavior deterministically.
2. **Resource policy** — bounds for idle CPU/DB/network I/O, polling, and
   queue behavior under CPU/storage pressure: coalesce redundant progress
   observations, never drop terminal/failure/permission/user-input events
   (DR-FR09).
3. **Evaluation gate** — a paired baseline-vs-variant A/B on the frozen
   `docs/AI_HANDOFF/benchmark/` substrate: pre-registered non-inferiority
   quality floor + signed wall/resource targets, pass or flag-rollback.

Optional deeper adapter/decision stages: not required for this gate; any
adapter/decision change needs measured justification from the A/B output and
is otherwise deferred (out of scope for C68 — see §3).

## 2. Goals

- G6-FR01 `selectWaitPolicy(profile, operation, resources): {mode:'foreground'|'handle', reason}` — pure, frozen result; `mode:'handle'` permitted only when the profile records the operation class as long-running AND `resources.pressure` is not `critical`; every other input (missing/unknown/malformed profile, `critical` pressure) resolves `foreground` with a typed `reason`. Never `undefined`/throwing.
- G6-FR02 `operationDurationProfile` — a versioned frozen profile: `{version, classes:{short:{promoteAfterMs:null}, long:{promoteAfterMs:number}}, fallback:'foreground'}`. Thresholds are literal config values chosen from the recorded baseline report, not advisor numbers; absent/malformed profile → `foreground` always.
- G6-FR03 `selectResourcePolicy({cpuPressure, eventClass, queueDepth}): {action:'emit'|'coalesce'|'defer', reason}` — pure; terminal/failure/permission/user-input classes always `emit` under any pressure; only `progress`-class observations may `coalesce`/`defer`, and deferral is bounded (`maxDeferMs`), never a drop.
- G6-FR04 Evaluation gate contract — variant report produced by replaying the frozen corpus through the same metric module (`scripts/bench/decision-runtime-metrics.mjs`); comparison rules pre-registered in §5 and signed before the variant run executes.
- G6-FR05 Rollback — every new behavior is gated by its own pinned `decisionRuntime.*` stage key; `off` restores exactly the G5-visible wait/scheduling behavior with zero files under `.ukit/storage/agent-runtime/` and zero pending-truth loss. No code deletion needed to roll back.
- G6-FR06 No single-run adaptation — stage promotion to `canary`/`default` requires the §5 contract satisfied on the full declared sample (9 runs/scenario; smoke `--runs 1` is dev-only and non-comparable). A policy that fails the floor cannot be justified post-hoc.

## 3. Non-goals

No G7 delivery/replay/packaging, no release or version bump, no default-stage
promotion, no new adapters/tool profiles, no deeper `unic-decision` stage
changes, no SQLite, no ledger/Stop edits, no host-loop takeover, no new event
log (do not fork the corpus or metrics module), no multi-host claims
(omp-only, darwin/arm64 local APFS is the tested surface), no fabricated cost
savings (chars/4 token estimates banned; absent provider data → `UNKNOWN`).

## 4. Shapes (target, frozen before tasks go `ready`)

```text
WaitPolicy = { mode: 'foreground'|'handle', reason: string }          // frozen
DurationProfile = { version: 1,
  classes: { <name>: { promoteAfterMs: number|null } },
  fallback: 'foreground' }                                             // frozen
ResourceDecision = { action: 'emit'|'coalesce'|'defer',
  maxDeferMs?: number, reason: string }                               // frozen
Pressure = 'normal'|'elevated'|'critical'
VariantReport = baseline report shape +
  { variantId, policy:{promotion,resource}, comparison: GateComparison }
GateComparison = { forbiddenFailures: number,
  qualityDelta: number|'UNKNOWN', wallP50Delta, wallP95Delta,
  verdict: 'pass'|'non-inferior'|'unknown' }
```

## 5. Pre-registered evaluation contract (signed BEFORE any variant exists)

Fixed up front per metric-spec §6 — fitted-afterward numbers are invalid:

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

## 6. Acceptance

- All unit/integration tests green (≥1 happy + ≥2 distinct edges per task);
  `yarn test` clean at wave boundary.
- `selectWaitPolicy`/`selectResourcePolicy` proven pure: no I/O, no config
  reads inside the modules; config parsed once at the flag boundary.
- Flags absent/malformed → `off`; `off` → zero new writes and prior
  behavior byte-identical (flag-off test).
- Evaluation gate run produces a recorded verdict + report artifact in
  `inventory/`; the verdict governs whether `canary` is even discussable —
  C68 does not promote any key beyond `off`/`shadow`.
- Independent reviewer re-runs Verification Commands fresh.

## 7. Edge cases / fault matrix

Cold-start threshold race or misprofile → deterministic `foreground`, no
duplicate spawn/event; `critical` CPU pressure + burst of terminal/progress
events → progress coalesced, terminal/failure/permission events all emitted;
unknown event class → `emit` (fail open for correctness, not throughput);
profile version mismatch → `foreground`; malformed stage key → `off`;
shadow-stage harness replays recorded fixtures only — zero side-effecting
duplicate commands; ENOSPC/oversize output unchanged (G1 artifacts caps).
