# PLAN — C71 data-foundation W1 G1 (DF-02/03 semantics + privacy)

## 1. Intent and scope

Close the W1 G1 gate on main @ `580f8e68`: versioned envelope + registries
with lifecycle enforcement, synthetic fixtures (success/retry/crash/
unknown) proven against validator + sanitizer, pre-persistence privacy
boundary proven leak-free against `leak-corpus.json`, and a field-taxonomy
map onto W0 capability cells where `unknown` stays `unknown`. The C54
implementation already exists — this is an audit + gap-close + freeze
slice, not re-implementation. **Flag off; zero producer migration; zero
changes to emit/recorder/support/segments/analytics.** SPEC.md G1-FR01–05
is normative. Answers from prior cycles (no new questions needed): reuse
existing sanitize conventions; unknown ≠ 0; quality > speed > tokens.

## 2. Approach and file ownership

- TASK-001 (semantic contract + fixtures + compatibility validator):
  - `schemas/observability/v1/{envelope.schema.json,reason-codes.json}` —
    additive fixes only (e.g. `schemaVersion`/`deprecated` gaps found in
    audit).
  - `src/core/observability/schema/{constants.js,registry.js,validate.js}`
    — audit vs G1-FR01/02; fill lifecycle metadata gaps; no meaning change.
  - `src/core/observability/schema/compatibility.js` (NEW) —
    `checkRegistryCompatibility(prev,next)`, `validateEnvelopeSchemaVersion`.
  - `tests/core/observability/schema.test.js` (extend) +
    `tests/core/observability/compatibility.test.js` (NEW) — registry
    no-reuse/no-in-place-mutation, additive-optional tolerated, incompatible
    major rejected, golden cases round-trip.
  - `tests/fixtures/observability/golden/cases.json` — ensure success/
    retry/crash/unknown coverage incl. `RESOURCE_SOURCE: UNKNOWN` and
    orphan-parent/malformed-unit negative cases.
- TASK-002 (privacy boundary + leak proof):
  - `src/core/observability/privacy/{allowlist.js,redaction.js,
    sanitizeObserved.js,sanitizeForSupport.js}` — audit vs W0 threat model +
    G1-FR04; close gaps only (no second redactor).
  - `tests/core/observability/privacy.test.js` — extend: full
    `leak-corpus.json` → both gates → serialized-byte scan = 0 forbidden
    substrings; rejection reasons never echo secrets; unicode/log-injection/
    oversize cases.
- TASK-003 (capability-cell taxonomy map — depends on TASK-001 taxonomy
  surface, runs in wave 2):
  - `docs/AI_HANDOFF/inventory/w1-field-taxonomy.md` (NEW) — field →
    producer → capability cell, values verbatim from `w0-df-capabilities.yaml`.
  - `tests/consistency/w1Taxonomy.test.js` (NEW) — closed vocabulary,
    yaml-verbatim cells, honesty probes (no fabricated `tested` for
    claude-code/codex; ≥1 `unknown` row per engine where yaml says unknown).

## 3. Waves (≤2 parallel)

| Wave | Tasks | Ownership |
|---|---|---|
| W1 | TASK-001 + TASK-002 | Disjoint: TASK-001 owns `schemas/`, `schema/`, schema/compat tests, golden fixtures; TASK-002 owns `privacy/` + privacy.test.js + leak-corpus.json |
| W2 | TASK-003 | Depends on TASK-001 (registry/taxonomy surface frozen); disjoint files |

## 4. Test plan

TDD where behavior is new: compatibility validator and taxonomy test are
RED-before-code (new failing test → implement). Audit-gap fixes to
existing modules follow the same RED→GREEN discipline (failing assertion
demonstrating the gap first). TASK-002's leak proof is an extension of the
existing privacy suite — corpus-scan assertions added before any privacy
code change; if they already pass, record the GREEN and move on (no
manufactured RED). Tests-map resolution: `tests-map.json` has sparse
coverage for `observability/schema/*` and `privacy/*` — per RULES §test
selection, Verification Commands name the suite files directly
(`tests/core/observability/{schema,compatibility,privacy}.test.js`,
`tests/consistency/w1Taxonomy.test.js`); all exist or are created by the
task. Full `yarn test` at wave boundary. Lint/typecheck: N/A (no scripts).

## 5. Verification Commands

```bash
yarn vitest run tests/core/observability/schema.test.js tests/core/observability/compatibility.test.js
yarn vitest run tests/core/observability/privacy.test.js
yarn vitest run tests/consistency/w1Taxonomy.test.js tests/consistency/w0Inventory.test.js
yarn vitest run tests/core/observability/        # slice sweep
yarn test                                         # wave boundary
git diff --check
```

## 6. Acceptance Criteria

- SPEC G1-FR01–05 satisfied; golden cases cover success/retry/crash/unknown;
  leak scan = 0 forbidden bytes; taxonomy cells verbatim from yaml with
  `unknown`/`unsupported` preserved.
- No diffs under `emit/`, `support/`, `segments/`, `analytics/`,
  `rollout.js`, flags/config, or producer call sites.
- `yarn test` clean at boundary; reviewer APPROVED / APPROVED-WITH-MINOR.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Host offers a single model (devin/swe-2) — planner/reviewer/executor
tier separation is structurally unavailable; standing human-approved override
on record for C52–C70 (same host). Reviewer must still independently re-run
Verification Commands and refuse rubber-stamping.

## Planner Report

PLANNER_MODEL: devin/swe-2

## Planner Self-Audit

Checklist: scope = W1 G1 only (DF-02/03; no W2 recorder/durability work);
flag-off/no-producer-migration constraint honored — emit/support/segments/
analytics explicitly out of Target Files; reuse of sanitizeForSupport
conventions required, second redactor forbidden; ≤2 parallel tasks with
disjoint file ownership; each task has exact files, signatures, test files,
commands, ≥1 happy + ≥2 edge; unknown-cells-stay-unknown enforced by test;
override block present.
## Plan Review

- Reviewer: devin/swe-2 (REVIEW_TARGET_TYPE=plan) · 2026-09-25
- Verdict: **APPROVED-WITH-MINOR**

Findings:

- **C54 claim verified against code.** All cited artifacts exist on disk:
  `schemas/observability/v1/{envelope.schema.json,reason-codes.json}`;
  `schema/{constants,registry,validate}.js` export `SCHEMA_VERSION=1`,
  `RECORD_TYPES`, `PRIVACY_CLASSES`, `RESOURCE_SOURCES` (includes
  `'UNKNOWN'`), `REQUIRED_ENVELOPE_FIELDS` (constants.js:31),
  `SEMANTIC_REGISTRY`, `REASON_CODES`, `validateSemanticRecord`; privacy
  modules carry `REDACTION_VERSION='df-redact-3'`, `MAX_RECORD_BYTES=64KiB`,
  `MAX_SUPPORT_RECORD_BYTES=16KiB`. Audit-slice framing is correct — this
  is not greenfield. Golden fixtures confirmed: 9 cases
  (success×3, retry×3, gap-failure/dropped/unknown×3); `leak-corpus.json`
  exists (`corpus_version` + `entries`).
- **Coverage complete.** DF-02 (envelope/registries/compat validator) →
  TASK-001; DF-03 privacy (pre-persistence gates, corpus byte-scan,
  fail-closed, no reason echo) → TASK-002; taxonomy/honesty → TASK-003.
  SPEC G1-FR01–05 each map to ≥1 named test.
- **Waves/deps sound.** W1 TASK-001 ∥ TASK-002 with disjoint ownership
  (schema/schemas/fixtures vs privacy/privacy.test/leak-corpus); W2
  TASK-003 genuinely depends on TASK-001's frozen registry surface.
- **Testability adequate.** TDD applied only to genuinely new behavior
  (compatibility validator, taxonomy honesty); corpus-scan may already be
  GREEN — plan correctly forbids manufactured RED. Verification commands
  name real suite files; `tests/core/sensitiveValueScanner.test.js`,
  `support.test.js`, `w0Inventory.test.js` all exist.
- **Constraint enforcement credible.** Flag-off/no-producer-migration is
  checkable via "no diff outside Target Files" + explicit non-goal paths.
- **Minor (non-blocking):** (a) TASK-001 cites stale line numbers
  (`validate.js:117`, `constants.js:526/552` — actual
  REQUIRED_ENVELOPE_FIELDS at constants.js:31); executors should resolve
  symbols by name. (b) `leak-corpus.json` `entries` list is currently
  small (3 top-level keys / limited entries) — TASK-002 must confirm it
  covers all w0-threat-model residual-risk rows before claiming the leak
  proof; the task already allows additive corpus growth for this.
- **Model-Tier Guard Override:** present, dated, human-approved; single-
  model host rationale accurate. Independent re-run of Verification
  Commands at Phase 3 review is still required — no rubber-stamp.
