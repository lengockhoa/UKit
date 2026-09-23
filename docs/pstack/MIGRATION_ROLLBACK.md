# Migration, Rollout, and Rollback Plan

> Goal: introduce the seven streams without a flag day, state loss, adapter divergence, or duplicate policy authority.

## Migration Principles

Every change is additive before it becomes authoritative. The existing seven execution modes, route consumers, targeted-first verification, execution ledger, continuation, model roles, and memory candidate flow remain the compatibility baseline. New policy first runs `off`, then `shadow`, then bounded `canary`, then `default` only after M05 gates.

Rollback is one controlled boundary: disable the feature/stage and read prior-compatible state. No milestone may require destructive migration to roll back. Safety fixes may bypass ordinary canary duration, but not verification, package/release policy, or rollback proof.

## Feature Stage Model

```text
off -> shadow -> canary -> default
 ^        |         |         |
 +--------+---------+---------+
          rollback
```

`off` preserves current behavior. `shadow` computes redacted decisions without changing execution. `canary` enforces a bounded task class/config cohort. `default` is promoted behavior. Experimental M06 modes additionally require explicit opt-in even after implementation; promotion names a specific task class rather than enabling universal use.

## Compatibility Guarantees

Older route consumers continue receiving existing fields through the compatibility window. New fields are additive and unknown fields are ignored. Installed mirrors and source use equivalent compact semantics. Persisted readers support the immediately previous state schema. Unsupported newer major state produces a safe diagnostic, never a completion claim.

Existing configuration keys are not silently repurposed. M01.2 inventories every overlapping budget key and assigns one canonical compiler input or a documented deprecation. During migration, diagnostics identify disagreement; one value cannot silently override another.

## Stream Migration Plan

### M01

M01.1 adds `routeVersion` and grouped fields while preserving existing top-level fields. M01.2 emits rigor/budget/reason codes in shadow. M01.3 canaries R0 only, then R1; current tiny/local behavior is the fallback. M01.4 wires one evidence source at a time into the transition reducer.

Rollback disables enforcement and escalation inputs, returning selection/execution to current modes while retaining ignorable additive diagnostics. No persisted-data migration is required before M04.

### M02

Capability decisions begin shadow-only. Enforce suppression before new activation so the first behavioral effect reduces irrelevant ceremony. Enable bug workflow before issue workflow. Workflow state is ephemeral/versioned until M04.

Rollback bypasses workflow transitions/capability enforcement and uses existing route catalog, triage, and execution contracts. Additive reason data may remain for diagnostics.

### M03

Add verification depth/evidence metadata before enforcing new completion requirements. Enable artifact classes one by one: shared mirror/CLI/runtime first where current proof paths exist, then UI/migration/security/performance with explicit capability fallback. Enable D0–D2 before any fan-out; D3/D4 fan-out stays M06.

Rollback is per artifact class and per design/review mode. It restores prior completion behavior without deleting receipts. Hard safety/project constraints are not weakened merely to simplify rollback.

### M04

Dual-read old and new compact state; write the new schema only behind a flag. First persist the minimum route/workflow/next-action fields, then decisions/hypotheses/invariants. Resume enforcement precedes learning. Candidate generation is report-only; approved overlay application remains disabled until M05.

Rollback stops writing/consuming new fields and falls back to current continuation/memory paths. New records remain readable/ignorable; no destructive downgrade. Corrupt or incompatible state is quarantined/ignored with one actionable diagnostic.

### M05

The evaluator and baseline are additive. Shadow reports must be redacted and local. Canary configuration is reversible without source edits. Adapter promotion occurs only after installed-artifact tests.

Rollback returns the affected feature to its previous stage and records the cause/evidence. A failed experiment or capability can be removed; sunk implementation cost is not a reason to preserve it.

### M06

Experiments are disabled by default and store no required core state. They fall back to the strongest stable route on failure. Experimental files/modes must be deletable without stable-state migration.

Rollback turns off the mode, cancels bounded pending work, preserves relevant evidence, serializes/cleans isolated worktrees safely, and resumes the stable workflow where possible.

### M07

M07 begins only after the M01–M05 core is installed, evaluated, and rollback-proven. The Decision Agent adapter and catalog first land at `off`; offline fixtures prove protocol parsing, redaction, host capability mapping, lease invalidation, cache epochs, and application acknowledgement before any outbound decision call can affect execution.

M07.2 enables one mandatory **shadow** preflight before an eligible lane opens. The deterministic baseline still opens the lane; the shadow bundle is compared but never committed. Later registered decision families enter shadow independently. An R0/R1 task receives at most one atomic preflight batch and no retry fan-out.

M07.3 canaries the atomic preflight first on named low-risk cohorts, then promotes decision families one at a time. A canary bundle is committed only when it is complete, schema-valid, inside owner-supplied candidates, compatible with the selected host/model, above any family threshold, and consistent with deterministic risk, safety, verification, permission, and completion floors. A partial preflight never opens a lane.

M07.4 promotes a family to `default` only after quality, latency, outage, lease, cache, acknowledgement, and cross-engine gates pass. Promotion does not make the Decision Agent a second policy owner: existing owners still construct candidates, validate answers, and commit state.

Rollback is available at two boundaries. A per-family stage reduction returns that family to deterministic owner policy while other proven families continue. A global emergency disable prevents all outbound Decision Agent calls and uses the complete deterministic baseline bundle before lane entry. If deterministic policy cannot produce a safe complete bundle, the lane remains unopened with an explicit blocker. Rollback never substitutes another provider/model silently, reuses a stale lease, treats a suggestion as applied, or weakens hard floors.

Lease and cache state are disposable optimization metadata. On rollback, active leases are invalidated, pending batches are abandoned, and unacknowledged settings are not recorded as applied. Cache-sensitive lane/model/effort changes occur before a new epoch unless the host has already proven and acknowledged a native cache-safe update. Decision receipts remain redacted evidence; raw state, prompts, source excerpts, credentials, secret-like values, unrestricted paths, and personal data are never retained.

## M07 Promotion and Rollback Gates

| Transition | Required evidence | Rollback target |
|---|---|---|
| `off → shadow` | Offline typed-protocol, secret-scan, endpoint/config, deterministic fallback, one-owner, and zero-dispatch/feed-back tests | `off` |
| Shadow preflight → canary preflight | Preflight always precedes lane open; baseline comparison has no critical safety miss; bounded latency; complete host capability maps | Shadow preflight |
| Family shadow → family canary | Complete catalog entry, calibrated threshold or explicit ranking-only policy, owner validator, fallback, lease/cache sensitivity, negative fixtures | Family shadow |
| Family canary → family default | Non-regressed quality, acceptable latency/cost, outage simulation, native application acknowledgement, cross-engine conformance | Family canary or shadow |
| Global default coverage | Every enabled lane has accepted/fallback preflight; no uncataloged consequential AI judge; CI coverage guard passes | Per-family stages or global `off` |

Immediate M07 stage reduction occurs on secret leakage, executable dispatch of returned `tool_calls`, feedback of answers as tool results, partial preflight lane entry, unsupported effort application, stale-lease reuse, unsafe cache-preservation claims, missing host acknowledgement recorded as applied, duplicate active owner, silent provider substitution, hard-floor bypass, or deterministic-fallback drift.

## State Schema Migration

| From | To | Reader behavior | Writer behavior | Rollback |
|---|---|---|---|---|
| Existing route | Route v1 | Fill additive defaults; preserve old fields | Dual-shape during compatibility | Disable new policy |
| Ephemeral workflow | Workflow v1 | No old state required | In-memory/versioned | Drop ephemeral record |
| Current ledger/continuation | Compact run v1 | Adapter maps existing route/completion/next action | Flagged atomic write | Ignore new fields/use old record |
| Current candidate records | Candidate/overlay v1 | Normalize existing candidate shape | Report-only, then approved deltas | Disable overlay/remove delta |
| No decision metadata | Decision receipt/lease/cache v1 | Defaults to no active lease and deterministic owner policy | Additive, bounded, redacted write after validation/acknowledgement | Disable Decision Agent; ignore/invalidate optimization state |
| v1 → future major | Explicit migrator required | Reject unknown unsafe semantics | Never overwrite unreadable major | Restore previous version/record |

All state writes use existing atomic/locking discipline. There is no synchronous filesystem work on deadline-guarded hook paths. Migrations are idempotent and preserve a recoverable prior record until the new read/write cycle is verified.

## Configuration Migration

M01.2 produces a key inventory with these outcomes: `canonical-input`, `derived-output`, `deprecated-alias`, or `unrelated`. Each Ceremony Budget dimension has one resolved authority. Deprecated aliases emit bounded diagnostics in shadow/canary, then are removed only in a versioned release with tests and changelog/worklog evidence.

Feature-stage keys must support stream or narrowly scoped capability rollback. Avoid one giant `pstackEnabled` switch because it prevents isolated canary and rollback. Conversely, do not create a switch for every research concept; flags align to implemented behavior boundaries such as route schema, rigor shadow/enforcement, Fast Path, escalation source, artifact class, resume schema, overlay application, named M06 experiment, and M07 preflight/decision-family stages. M07 additionally has one global outbound-call emergency switch; it disables transport, not deterministic owner policy.

Named keys (shipped defaults in `template_project/ukit/storage/config.json` and `.ukit/storage/config.json`, deep-merged over `runtimeConfig.js` defaults — a key absent from user config resolves to its default, so rollback is `stage: "off"` or key removal, never a repurposed existing key):

| Key | Shipped default | Controls |
|---|---|---|
| `routing.routeSchema.stage` | `"off"` | M01.1 additive route fields emission |
| `routing.rigor.stage` | `"shadow"` | M01.2 shadow → M01.3/M01.4 enforcement |
| `routing.fastPath.stage` | `"shadow"` | M01.3 R0/R1 ceremony suppression |
| `routing.escalation.stage` | `"shadow"` | M01.4 evidence-driven transitions (per-source subkeys allowed) |
| `decisionPlane.stage` | `"off"` | M07 per-family stages (`decisionPlane.families.<family>.stage`) |
| `decisionPlane.emergencyDisabled` | `false` | M07 global outbound-call kill switch; deterministic owner policy unaffected |

Every stage key treats absence as `off`. Stage keys are additive namespaces; `validateRuntimeConfig` must accept them without rejecting unknown siblings.

The shipped `"shadow"` values above are the rollout lever only — the code default in `buildDefaultRuntimeConfig` remains `"off"` for every key, so rollback is `stage: "off"` or removing the key from the config file; no code change is required.

## Source and Installed-Mirror Migration

Canonical source changes land before or atomically with shipped mirror changes. Consistency tests fail on drift. Temporary-project installation validates what users actually receive. An installed helper may use a compact implementation but must preserve route, role, verification, escalation, and completion semantics.

If package version changes, the cycle includes `npm publish --dry-run`, real `npm publish`, and `npm view @ngockhoale/ukit version` equality with `package.json`; npm and git must not diverge. This repository-only release rule is never copied into installed templates.

## Data Protection and Telemetry

Shadow/canary telemetry stores only reason codes, counts, cost/timing classes, feature stage, and outcome labels. Full prompts, command payloads, source excerpts, sensitive paths, secret-like values, and raw tool outputs are forbidden. Existing sensitive-data gates remain fail-closed. Migration scripts and diagnostics must redact before write, not only before display.

## Rollback Triggers

Immediate rollback or stage reduction occurs on any critical safety miss, false completion, secret leakage, state corruption/lost evidence, concurrent write violation, stop/liveness regression, adapter semantic drift, or inability to disable behavior cleanly. Non-critical triggers include material R0/R1 ceremony regression, excessive false escalation, correction-rate increase, unstable fixture behavior, or latency/cost outside project-owned gates.

Rollback does not erase evidence. Record feature/stage, failing fixture or receipt IDs, last known-good version/config, rollback action, and remaining uncertainty. Never persist sensitive request/source content in that record.

## Rollback Verification

Each behavior has a test that enables it, creates representative state, disables/reverts it, and proves baseline execution remains possible. State-bearing tests cover previous-schema read, partially written/corrupt record, newer-major record, source change, stale evidence, and interrupted migration. Adapter rollback tests operate on temporary installed projects, not source copies alone.

## Promotion Checklist

A feature advances only when its contract and owner are stable, targeted and negative tests pass, source/mirror parity is green, shadow differences are understood, seeded safety cases have no critical miss, R0/R1 ceremony remains within baseline guardrails, state/telemetry is redacted, cross-engine logical conformance passes where applicable, and one-boundary rollback has been demonstrated.

Promotion evidence is recorded compactly in [`docs/pstack/STATUS.md`](STATUS.md); detailed implementation evidence goes to `docs/WORKLOG.md`. Documentation status never substitutes for source/test evidence.
