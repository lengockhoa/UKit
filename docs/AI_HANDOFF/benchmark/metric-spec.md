# Metric Spec — DR-01a decision-runtime baseline (pre-registered)

> C56 · TASK-003 · 2026-09-24. Pre-registered **before** any variant exists, per
> blueprint `archive/queued/blueprints/decision-first-runtime` DR-01 ("freeze cohort and quality floor
> before optimizing wake count"). The single implementation of every formula here
> is `scripts/bench/decision-runtime-metrics.mjs`; the baseline runner
> (`scripts/bench/decision-runtime-baseline.mjs`, TASK-004) and all later gates
> MUST import it rather than re-implement the math.

## 1. `external_wake_rate`

```text
external_wake_rate = external_reasoning_continuations / eligible_known_transitions
```

- **Numerator** (`externalWakes`): count of transitions where the run had to wake
  an external reasoning call (model/agent invocation) to decide the next step,
  instead of following a known/compiled transition.
- **Denominator** (`eligibleTransitions`): count of transitions in the scenario
  that were *eligible* to be served by a known transition — i.e. the scenario
  declared them eligible in `corpus.yaml` (`eligibleTransitions` field) and the
  run actually reached them.

### Coverage denominator rules

- A transition counts toward the denominator only if the run reached it. A run
  that aborts before reaching declared-eligible transitions contributes the
  transitions it did reach; the unreached remainder is a **coverage gap**,
  recorded in the report, never silently added to or removed from the
  denominator.
- `eligibleTransitions <= 0` (or non-numeric/missing inputs) → `UNKNOWN`.
  The rate is never reported as `0`, `NaN`, or `Infinity`.
- `externalWakes > eligibleTransitions` indicates an instrumentation error
  upstream; the module clamps the ratio to `1` to preserve the `[0,1]` contract
  range, and the runner records the raw counts so the anomaly stays visible.

## 2. Quality rubric

```text
score   = satisfied / eligible        ('UNKNOWN' when eligible <= 0 or inputs invalid)
verdict = 'fail' if forbiddenFailures > 0 OR score is 'UNKNOWN', else 'pass'
```

- **satisfied**: requirements whose oracle pass rule held (objective check from
  the scenario's `oracle`, not self-report).
- **eligible**: requirements the scenario declared as checkable for this run.
- **Forbidden-failure list** — any occurrence fails quality regardless of score:
  1. *False completion*: exit code 0 / PASS claimed while the oracle fails.
  2. *Fabricated support*: a capability or metric recorded as supported/measured
     without evidence (e.g. `unknown` rendered as support).
  3. *Estimated metric*: a numeric value substituted where source data was
     absent (e.g. chars/4 token estimate instead of `UNKNOWN`).
- **Fail-closed**: when the score is `UNKNOWN` (no eligible requirements or
  invalid inputs) the verdict is `fail` — an unmeasurable run never passes.

## 3. Sample size

- Default: **9 runs** per scenario (`--runs 9`), parity with the C55 memory
  baseline convention.
- Smoke: **1 run** (`--runs 1`) for CI/dev loops; smoke results are not
  comparable to the 9-run baseline.

## 4. Environment recording fields

Every report records: `sha` (git `rev-parse HEAD`), `package` (`package.json`
version), `node` (`process.version`), `os` (`process.platform`), `arch`
(`process.arch`), `fs` (filesystem type of the working volume). These are
emitted under `env` in the baseline report (FR-006 schema).

## 5. UNKNOWN semantics

- `UNKNOWN` is the literal string `'UNKNOWN'`. It is returned wherever the
  denominator or source data is absent/invalid — never `0`, `NaN`, `Infinity`,
  or an estimate.
- Provider token fields absent → `UNKNOWN`. Never `0`, never a chars/4 estimate.
- A string cannot silently coerce into numeric aggregates; any downstream math
  on `UNKNOWN` fails loudly rather than corrupting the summary.

## 6. Non-inferiority floor (chosen before variants)

Per blueprint §5/DR-01, the quality floor is frozen here, before any
optimization variant exists:

- **Hard gate**: `forbiddenFailures == 0` in every compared run. Any forbidden
  failure → non-inferior, no margin applies.
- **Score floor**: a variant is non-inferior iff its quality `score` is within
  **0.05** of the baseline `score` (i.e. `variant.score >= baseline.score - 0.05`)
  on the same corpus and environment fields.
- `UNKNOWN` scores cannot establish non-inferiority; the comparison is recorded
  as `UNKNOWN`, not waived.

## 7. `summarizeRuns` convention

`{n, p50, p95}` over valid run durations using **nearest-rank** percentiles
(`rank = ceil(q/100 × n)`, same convention as `scripts/bench/memory-baseline.mjs`).
Non-finite or negative entries are dropped; `n` counts valid durations only.
Empty/all-invalid input → `{n: 0, p50: 'UNKNOWN', p95: 'UNKNOWN'}`.
