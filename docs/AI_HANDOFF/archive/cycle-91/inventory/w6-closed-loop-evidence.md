# W6 Closed-Loop Evidence Contract (DF-12/DF-13, FINAL)

Evidence contract for the G6 slice: append-only optimization KB, optional
AI evaluator boundary, staged controlled-experiment planner, release
gates. Every normative statement below is pinned by the consistency suite
`tests/consistency/w6Evidence.test.js` — names cited in backticks are
verified verbatim against the shipped modules and test suites.

## 1. Findings contract — `optimizationKnowledge.js`

`createOptimizationStore({ root, clock? })` returns
`{ recordOptimization(entry), listOptimizations(filter?), storePath }` and
appends immutable JSONL records to `optimization-kb.jsonl` under `root`.
Records are never rewritten: a reversal is a NEW record linked via the
`supersedes` list on the new record, and negative results are never
erased (`tests/core/observability/optimization.test.js#rollback preserves the original entry immutably; reversal is a NEW linked record`).

Invariants enforced at construction:

- `decision: 'promoted'` or `applied: true` REQUIRE
  `controlled_rollout.evidence_refs` (non-empty string list) AND a
  non-empty `alternative_explanations` list — each entry a short
  falsifiable hypothesis string. Violations throw `TypeError`
  (`tests/core/observability/optimization.test.js#promoted with evidence_refs but missing/empty alternative_explanations throws naming the field`).
- An entry with no `evidence_refs` or an unknown `provenance.source` is
  stored with `decision: 'unsupported'` — unsupported coercion, never
  promoted, `applied` forced false
  (`tests/core/observability/optimization.test.js#unsupported AI finding is stored as unsupported and can never be promoted`).
- The store writes ONLY inside `root` — no runtime config mutation, no
  learning artifacts
  (`tests/core/observability/optimization.test.js#module writes only inside the observability storage root`).

## 2. Evaluator findings flow — `aiPacket.js` → `findings.js`

Outbound: `buildEvaluatorPacket(summaries)` builds a sanitized ≤16 KiB
packet (`PACKET_MAX_BYTES`, version `df-eval-packet-1`) carrying typed
anomaly codes and record-IDs-as-evidence-refs only — never record
content (`tests/core/observability/optimization.test.js#packet is ≤16KB, carries only sanitized summary/anomaly/evidence fields, deterministic`).

Inbound: `validateEvaluatorFindings(payload)` accepts `{ findings: [...] }`
or a bare array and returns `{ findings, rejected }`:

- accepted findings are re-shaped by construction to
  `{ claim, evidence_refs, confidence, alternatives?, decision: 'unsupported', applied: false }`
  and frozen — caller-injected `decision`/`applied`/`promoted` fields are
  never propagated; advisory `unsupported` is the only possible decision
  (`tests/core/observability/findings.test.js#accepts valid findings as advisory-only (unsupported, not applied)`,
  `tests/core/observability/findings.test.js#strips fabricated promoted/applied decision to unsupported`).
- a candidate without a non-empty `claim` or a non-empty all-string
  `evidence_refs` moves to `rejected[]` with `{ candidate_index, reason }`
  — never silently dropped
  (`tests/core/observability/findings.test.js#rejects missing claim with reason + index`,
  `tests/core/observability/findings.test.js#non-object candidates are rejected, never dropped`).
- out-of-enum `confidence` coerces to `'unknown'`; malformed payloads
  reject the whole payload (`candidate_index: null`) without throwing
  (`tests/core/observability/findings.test.js#coerces out-of-enum confidence to unknown`,
  `tests/core/observability/findings.test.js#malformed payloads reject all without throwing`).

The evaluator is mock-only in CI: no real model call is wired into the
pipeline; the validator proves contract enforcement, not recall.

## 3. Controlled-experiment vocabulary — removed

`experimentPlan.js` (`planControlledRollout`) had no production caller and was
deleted in V5-13 (see `docs/release/v5-lean-audit.md`). Quality-floor consumption
remains in `evaluation.js`'s `computeGateComparison`.

## 4. Kill-switch semantics — `rollout.js` recap

- `killSwitch(config)` writes `'off'` to the global
  `observability.stage` AND pins every seam override to `'off'` —
  absolute global kill; a later stage re-raise cannot silently revive a
  seam, so re-enabling after a kill is an explicit per-seam act.
- Per-seam overrides (`observability.seams.<seam>.stage`) are
  RESTRICTIVE-ONLY: effective stage = `min(global, override)` clamped to
  the seam minimum; an override can never raise a seam above the global
  stage (`tests/core/observability/rollout.test.js#analytics seam: shadow+ effective, malformed off, override restrictive-only`).
- `resolveSeamConfig(config, seam)` returns a live view bound to that
  seam; `killSwitch(view)` through a bound view redirects to the source
  config scoped to that seam only
  (`tests/core/observability/rollout.test.js#off at any seam: zero writes, zero throws; kill switch respected on next call`).

## 5. Release-gate evidence (G6-FR08)

- **Cross-engine**: the new module (`findings.js`) is pure Node, engine-agnostic — no engine
  surface, no hooks; Claude Code / Codex / omp run the same code path.
- **Package parity**: `npm pack --dry-run --json` output version equals
  `package.json` version, and `release:verify`/`docs:render:check` stay
  green (`tests/core/observability/rollout.test.js#npm pack version === package.json version; release:verify and docs:render:check green`).
- **Security gates are independent of stage**: forcing
  recorder+projector on with writer failure leaves the hook suite
  unaffected and never blocks a task
  (`tests/core/observability/rollout.test.js#recorder+projector force-enabled with writer failure → hook suite unaffected, task never blocked`).
- **Perf posture**: suite evidence only — the W2/W3 overhead benchmark
  and this cycle's green suite are the perf record; no new real-host
  benchmark was run this cycle.

## 6. Release posture — prepare-only

This cycle is **prepare-only** (like C62/C69): `package.json` `version`
is NOT bumped and nothing is shipped — "not shipped — still missing
push/release/npm". npm parity (npm view = tag = GitHub Release =
`package.json`) is only required if a future cycle bumps the version;
the consistency suite pins the worktree version against
`git show HEAD:package.json` to fail on any drift this cycle.

## 7. Explicit unknowns carried forward (SPEC §6)

- Alternative-explanations sufficiency is review judgment, not a metric;
  the contract enforces presence + non-emptiness, not correctness.
- Evaluator findings recall on real models is unmeasured; mock
  determinism proves contract enforcement only.
- Perf/security review is suite-evidence (existing tests + dry-run
  pack), not a new real-host benchmark this cycle.
