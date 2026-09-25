# SPEC — C76 data-foundation W6 G6 (DF-12/13 closed-loop + rollout, FINAL)

> Normative target for cycle C76 on main @ `8a57462e`. Source: queued
> roadmap `docs/AI_HANDOFF/archive/queued/blueprints/data-foundation/PLAN.md` §3 W6 + §4–6 +
> `queued/data-foundation/tasks/DF-12.md`, `DF-13.md`. The W6 machinery
> already exists on main: `src/core/observability/evaluation/
> {optimizationKnowledge,aiPacket,replay,scorecard,perturbation}.js`,
> `src/core/observability/rollout.js` (SEAM_MIN_STAGE +
> killSwitch machinery), `src/core/agentRuntime/evaluation.js`
> (pre-registered `QUALITY_SCORE_FLOOR=0.05`, `computeGateComparison`
> with forbidden-failures → quality → p95 verdict order), plus
> `tests/core/observability/rollout.test.js` end-to-end/seams/security/
> parity suites and `scripts/bench/data-foundation.mjs`
> (`--evaluate`/`--perturb` honesty exits). This cycle is **audit +
> gap-close + proof**, not re-implementation. No automatic policy
> change; evaluation stays advisory; release is evidence-only —
> **prepare-only default (like C62/C69): no version bump, no npm
> publish unless the owner approval chain explicitly permits it.**

## 1. Scope

Close W6 G6 (FINAL): optimization KB findings contract with
evidence-linked findings + alternative explanations, an optional
advisory AI-evaluator findings contract, staged controlled experiments
over the existing off→shadow→canary→default seam ladder with a
pre-registered quality floor + latency/token comparison, kill-switch
proof, and release-gate evidence (cross-engine/package/security/perf).
Recorder flag stays `off`; zero producer migration; zero
`template_project/` changes; no model calls anywhere in
`observability/evaluation`/`analytics` — the AI evaluator is OPTIONAL,
advisory, and mocked/deterministic in CI (DF-12).

## 2. Functional requirements (G6-FR)

| ID | Requirement | Audit status on main |
|---|---|---|
| G6-FR01 | Optimization KB: hypothesis→experiment→decision→rollback lineage | EXISTS — `optimizationKnowledge.js` append-only JSONL, immutable records, `supersedes` links, `promoted`/`applied` require `controlled_rollout.evidence_refs` (TypeError), `unsupported` can never be `applied` |
| G6-FR02 | **Findings carry alternative explanations** | **GAP-a** — record shape has `baseline`/`variant`/`guardrail` but no `alternative_explanations` slot. DF-12 requires alternative causes persisted separately from facts. Add `alternative_explanations: string[]` on the record; a `promoted` decision with ≥0 evidence-linked alternatives documented is REQUIRED — the spec floor is: promotion requires `alternative_explanations` non-empty (each entry a short falsifiable hypothesis string). Unsupported/hypothesis records MAY omit it |
| G6-FR03 | Evaluator versions, provenance, confidence, limits persist separately from facts | EXISTS — `versions`/`provenance.source`/`confidence` free fields copied by `dataCopy`; add `alternative_explanations` + `confidence`/`limits` passthrough under the same immutability rules (shape pin only, no new enforcement) |
| G6-FR04 | Optional AI evaluator findings contract | **GAP-b** — `aiPacket.js` builds the outbound SafePacket (16 KiB cap, sanitized, refs-only) but nothing validates the evaluator's *returned* findings. Add `src/core/observability/evaluation/findings.js`: pure `validateEvaluatorFindings(payload) → { findings[], rejected[] }` where each finding MUST carry `evidence_refs` (≥1) + `claim` + `confidence` in an open enum; missing refs → moved to `rejected[]` with reason, never dropped silently; a finding can NEVER set `decision:'promoted'`/`applied:true` — validation rewrites to `unsupported` (advisory only, consistent with KB invariant). No model call in CI: tests feed deterministic mock payloads |
| G6-FR05 | Staged controlled experiments over seam ladder | **GAP-c** — `rollout.js` resolves stages and kills seams but nothing plans a controlled promotion. Add `src/core/observability/evaluation/experimentPlan.js`: pure `planControlledRollout({ optimization, stages, gate }) → { actions[] }` mapping each seam stage (off→shadow→canary→default) to `{ seam, stage, requires_evidence_refs, gate }`; promotion action is emitted only when gate verdict `'pass'` AND `controlled_rollout.evidence_refs` non-empty; gate `non-inferior`/`unknown` → emit `hold` (not promotion) + `kill` action when `forbiddenFailures>0` or hard-cap/abort criterion met. Consume `computeGateComparison` output — never recompute the verdict |
| G6-FR06 | Pre-registered quality floor + latency/token comparison | EXISTS — `evaluation.js` floor 0.05, p95 wall gate, p50 reported-never-gated, env-mismatch → `unknown`, `COMPARABLE_RUNS=9`. Token comparison is `tokens_to_success` in scorecard paired deltas (estimated, labeled) — pin the honesty: never billed-cost |
| G6-FR07 | Kill switch | EXISTS — `killSwitch(config[, seam])` pins global+seam overrides to `off`, restrictive-only overrides, live-view binding; rollout.test.js proves ladder, malformed→off, absolute global kill. Extend pins: kill through bound view kills that seam only (already in file contract — assert); re-raise requires explicit per-seam act |
| G6-FR08 | Cross-engine/package/security/perf release review | PARTIAL — rollout.test.js covers version+artifact+docs parity, security gates independent, update/uninstall ownership, e2e evidence chain. **GAP-d**: no W6 evidence doc tying G6 exit to the full gate list (cross-engine matrix note, package artifact, security/perf scan results, prepare-only release posture) |
| G6-FR09 | npm parity only if version bump | EXISTS by contract — rollout.test.js parity test + `yarn release:verify`/`npm pack --dry-run`; default prepare-only: package.json version NOT bumped this cycle |

## 3. Non-goals

No recorder enablement (flag stays `off`), no canonical-store changes,
no memory mutations, no automatic policy/experiment application
(`experimentPlan.js` EMITS actions — it never executes config writes or
seam mutations), no real model calls (evaluator mock-only), no version
bump/npm publish by default, no cross-project support changes.

## 4. Acceptance (gate evidence)

1. `yarn vitest run tests/core/observability/optimization.test.js tests/core/observability/evaluation.test.js tests/core/observability/rollout.test.js tests/consistency/w6Evidence.test.js` green.
2. KB findings contract: `promoted` without `alternative_explanations` non-empty → TypeError; entries carry them immutable; reversal via `supersedes` preserved.
3. Findings validator: mock payload with missing evidence_refs → `rejected[]` with reason; valid finding → advisory `unsupported`-eligible shape; fabricated `promoted`/`applied` in input can never survive validation.
4. Controlled-rollout planner: pass verdict + evidence → promotion actions in stage order with `requires_evidence_refs`; `non-inferior`/`unknown` → `hold`, zero promotion actions; forbidden failure → `kill` action; never writes config (pure function, pinned).
5. Kill switch: existing ladder/kill tests stay green; bound-view kill pinned.
6. Release evidence doc exists; `npm pack --dry-run --json` parity green; version untouched (prepare-only).
7. `yarn test` clean at wave boundary; reviewer APPROVED/APPROVED-WITH-MINOR.

## 5. Verification commands

See PLAN §5. Planning-review only: `git diff --check`, `git status`.

## 6. Explicit unknowns carried forward

- Alternative-explanations sufficiency is review judgment, not a metric;
  the contract enforces presence + non-emptiness, not correctness.
- `experimentPlan.js` action ordering is declared policy (stage rank);
  real promotion sequencing still requires a human applying stage
  edits — the planner emits, operators execute.
- Evaluator findings recall on real models is unmeasured; mock
  determinism proves contract enforcement only.
- Perf/security review is suite-evidence (existing tests + dry-run
  pack), not a new real-host benchmark this cycle.
