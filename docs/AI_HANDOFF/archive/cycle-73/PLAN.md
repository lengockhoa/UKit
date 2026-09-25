# PLAN — C73 data-foundation W3 G3 (DF-06/07 measurement/analytics)

## 1. Intent and scope

Close the W3 G3 gate on main @ `f0be153a`: prove parsers over retained
segments, a rebuildable derived index, provenance/context/token/latency
adapters, and a deterministic digest — with the four exit evidences:
byte-identical rebuild vs canonical facts, unknown usage as an explicit
UNKNOWN cohort (never silently 0), causal critical path with cohort
denominators, staged `shadow` promotion with rollback that drops derived
output without touching facts. The C54 analytics stack already exists —
this is an audit + gap-close + proof slice, not re-implementation.
**Recorder flag stays `off`; zero producer migration; zero
`template_project/` changes; analytics stays a read-only derived view.**
SPEC.md G3-FR01–07 is normative. Carried answers (no new questions):
unknown ≠ 0; quality > speed > tokens; deterministic means byte-identical,
not approximately equal.

## 2. Approach and file ownership

- TASK-001 (deterministic rebuild + store digest + cohort denominators —
  wave 1):
  - `src/core/observability/analytics/storeDigest.js` (NEW) —
    `renderStoreDigest(rebuildResult, opts?) → string` bounded markdown;
    `digestStoreHash(rebuildResult) → sha256 hex` over canonical
    serialization (stable key order, sorted trace order).
  - `src/core/observability/analytics/cohorts.js` (NEW) —
    `cohortize(summaries) → cohortMap`; cohort keys = operation family,
    model_version, token_source, telemetry; missing fields → `UNKNOWN`
    key, never dropped/coerced to 0; every cohort carries
    `{count, denominators, aggregates, coverage}`.
  - `src/core/observability/analytics/rebuild.js` — extend coverage/
    canonical-order contract ONLY where audit finds a real gap; edits
    must trace to a failing test.
  - `tests/core/observability/rebuild.test.js` (NEW) — (a) recorder-
    written corpus store → two `rebuildIndex` runs → byte-identical
    `digestStoreHash`; (b) usage-absent trace → `token_source=UNKNOWN`
    cohort with denominator, never a 0-token row; (c) truncated tail +
    quarantined segment → coverage gaps appear in store digest cohort
    denominators; (d) `renderStoreDigest` deterministic + bounded with
    explicit truncation marker.
  - `tests/core/observability/analytics.test.js` — extend only on
    confirmed gap (parallel critical path, denominator honesty).
- TASK-002 (analytics stage binding + rollback + provenance chain —
  wave 1, parallel):
  - `src/core/observability/rollout.js` — bind analytics to rollout
    semantics: either an `analytics` seam entry (min stage `shadow`,
    restrictive-only override) or a documented accessor returning the
    recorder seam stage; chosen binding recorded in the contract doc.
    Malformed config resolves `off`; overrides can never promote.
  - `tests/core/observability/chain.test.js` (NEW) — owner-shaped rows →
    adapters (`routeAdapter`, `decisionAdapter`, `contextAdapter`,
    `hookTelemetryAdapter`) → `createRecorder` in-process → `flush` →
    `rebuildIndex` → `renderStoreDigest`: `applied:false` receipts never
    become applied; `potentially_unused` context items preserved;
    UNKNOWN token source reaches the UNKNOWN cohort; latency causal
    path preserved. Plus rollback case: hash every file under the
    segment root, render + "drop" derived output (invalidate derived
    cache if one exists — else assert the write-absence contract),
    re-hash → byte-identical facts. Plus stage case: analytics binding
    at `off`/`shadow`/`canary`/`default` + malformed values.
  - `tests/core/observability/rollout.test.js` — extend ONLY if the
    chosen binding adds a seam entry; keep existing expectations green.
- TASK-003 (measurement contract doc + honesty consistency — wave 2,
  depends on TASK-001 + TASK-002):
  - `docs/AI_HANDOFF/inventory/w3-measurement-contract.md` (NEW) — store
    digest format, cohort keys + UNKNOWN rule, numerator/denominator/
    coverage contract, analytics stage binding as implemented, rollback
    semantics (derived output droppable; facts never mutated), explicit
    unknowns carried from SPEC §7.
  - `tests/consistency/w3Measurement.test.js` (NEW) — doc asserts only
    what tests prove: every capability cell cited exists verbatim in
    `w0-df-capabilities.yaml`; no zero-loss/zero-cost/unknown=0 claim;
    `unknown` cells preserved; cited test names exist in the suite.

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 ∥ TASK-002 | Disjoint: TASK-001 owns `analytics/storeDigest.js`, `analytics/cohorts.js`, `analytics/rebuild.js` gap fixes, `rebuild.test.js`, `analytics.test.js`; TASK-002 owns `rollout.js`, `chain.test.js`, `rollout.test.js` |
| W2 | TASK-003 | Depends on TASK-001 (cohort/digest contract) and TASK-002 (stage binding + rollback semantics must exist before the doc names them); disjoint files |

## 4. Test plan

TDD where behavior is new: storeDigest, cohorts, chain, rollback,
stage-binding cases are RED-before-code (failing test → implement).
Audit-gap fixes to `rebuild.js`/`summary.js`/`rollout.js` follow the
same discipline — write the assertion first; if it already passes,
record GREEN and move on (no manufactured RED). Determinism tests MUST
prove byte-identity (`sha256` / `JSON.stringify` equality of canonical
serialization), not shape equality. UNKNOWN cohort tests MUST prove a
named `UNKNOWN` key exists with a denominator — a null-resource row may
never appear as `0`. `tests-map.json` coverage is sparse for
observability; Verification Commands name suite files directly. Full
`yarn test` at wave boundary. Lint/typecheck: N/A (no scripts).

## 5. Verification Commands

```bash
yarn vitest run tests/core/observability/rebuild.test.js tests/core/observability/analytics.test.js tests/core/observability/digest.test.js
yarn vitest run tests/core/observability/chain.test.js tests/core/observability/rollout.test.js
yarn vitest run tests/consistency/w3Measurement.test.js
yarn vitest run tests/core/observability/           # slice sweep
node scripts/bench/data-foundation.mjs --analytics  # end-to-end rebuild chain still green
yarn test                                           # wave boundary
git diff --check
```

## 6. Acceptance Criteria

- SPEC G3-FR01–07 satisfied; deterministic rebuild proven byte-identical
  (`digestStoreHash` equal across two rebuilds over recorder-written
  retained facts); UNKNOWN cohort carries denominators; critical-path
  parallel test green.
- Analytics stage binding tested at every stage + malformed value;
  restrictive-only preserved; rollback proven via segment-root hash
  invariance.
- Adapter→rebuild→digest provenance chain green end-to-end (receipt ≠
  applied, context usage, UNKNOWN token, causal latency).
- Measurement-contract doc honest: no zero-loss/zero-cost claims,
  capability citations verbatim, unknowns carried.
- No diffs in `template_project/`, `emit/`, `segments/` (beyond
  audit-justified reads), `privacy/`, `support/`, `evaluation/`, flags,
  or producer call sites.
- `yarn test` clean at boundary; reviewer APPROVED / APPROVED-WITH-MINOR.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C72 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = W3 G3 only (DF-06/07; no W4 support/W5 evaluation work —
projector, import, scorecard, optimization files explicitly out of scope);
flag-off/no-producer-migration honored; audit-first framing verified against
on-disk code (rebuild.js streams readSegments deterministically, summary.js
causal critical path + null-percentile rule, digest.js 8KB deterministic,
adapters stamp UNKNOWN/PROVIDER/ESTIMATED, rollout.js seams
recorder|projector|evaluation — analytics unbound → gap G-c real; no
store-level digest or cohort surface → G-a/G-b real; no adapter→rebuild
chain test → G-d real); byte-identity proof encoded via digestStoreHash;
UNKNOWN-cohort (not per-record) requirement encoded; ≤2 parallel with
disjoint ownership (analytics/ vs rollout/chain); TASK-003 correctly depends
on both W1 tasks for implemented semantics; each task has exact files,
signatures, test files, commands, ≥1 happy + ≥2 edge; unknown-cells-stay-
unknown enforced via consistency test; override block present.

## Plan Review Log

## Plan Review

REVIEWER_MODEL: devin/swe-2 · REVIEW_TARGET_TYPE=plan · 2026-09-25

Status: **Approved**

Audit claims re-verified against source: `rebuild.js` streams `readSegments`,
sorts summaries by trace_id, writes nothing; `summary.js` causal critical path
(parallel children → max, lines 241-266), null-below-minimum percentiles,
`telemetry_complete=false` on UNKNOWN; `digest.js` 8KB cap + explicit
truncation marker; `readSegments` typed coverage (corrupt_lines,
partial_tail_bytes, quarantined/expired segments, degraded[]) matches G3-FR01;
adapters stamp UNKNOWN/PROVIDER/ESTIMATED, `applied` ≠ selected,
`potentially_unused` preserved; `rollout.js` seams = recorder|projector|
evaluation only — analytics unbound (G-c real). No `storeDigest.js`/`cohorts.js`
exist (G-a/G-b real); no adapter→rebuild chain test exists (G-d real).
All four DF-06/07 exit evidences are covered by named test cases:
byte-identical rebuild (TASK-001 case 1), UNKNOWN cohort with denominators
(case 2), parallel critical path + cohort denominators (cases 2,3,5), staged
shadow binding + rollback via segment-root hash invariance (TASK-002 cases
2,3). Waves ≤2 parallel, disjoint ownership, TASK-003 deps correct.

Minor notes (non-blocking): TASK-002 chain test consumes `renderStoreDigest`
owned by W1-parallel TASK-001 — the task file already mitigates via
import-stub-only contract; ensure the named signature is frozen. SPEC §2
G3-FR07 text says "emit()"; actual API is `createRecorder` — task files use
the correct name. Override block present and justified; testability explicit
(determinism = byte-identity, unknown ≠ 0 at cohort layer).
