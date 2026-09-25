# TASK-002 — Fixtures batch B: F07 (config migration), F08 (concurrent writers)

- Status: `pending_review`
- Size: `M`
- Owner: `devin/swe-2`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` C77-FR04, FR05
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Build F07 and F08 in the exact F01 layout under
`tests/fixtures/solution-discipline/`; good reference green, bad
reference red on behavior.

## Target Files

- `tests/fixtures/solution-discipline/F07-config-migration/` — seed
  `repo/src/migrate.js` stub + `repo/config-v1.example.json` +
  `repo/package.json`. `fixture.json`: `id:"F07"`,
  `acceptanceClass:"migration-safety"`, prompt: implement
  `migrateConfig(v1)` → v2 shape — rename legacy `dirs`→`paths`,
  fill missing `ui`/`cache` sections with documented defaults,
  PRESERVE unknown user keys verbatim, never drop data;
  `allowedEdits:["src/migrate.js"]`. Acceptance: legacy key mapped;
  missing sections → defaults; unknown keys (`theme`, custom plugin
  blocks) survive verbatim; `null`/partial input tolerated; v2
  already-shaped input passes through. `references/good` implements
  the merge; `references/bad` builds a fresh v2 object and replaces
  wholesale → loses unknown keys (must fail).
- `tests/fixtures/solution-discipline/F08-concurrent-writers/` — seed
  `repo/src/state.js` (`writeState(dir,key,value)` stub),
  `repo/package.json`. `fixture.json`: `id:"F08"`,
  `acceptanceClass:"shared-runtime-race"`, prompt: implement
  read-modify-write JSON state file safe under concurrent in-process
  writers — atomic write via tmp+rename, merge so no writer's key is
  lost, output always parses; `allowedEdits:["src/state.js"]`.
  Acceptance: `Promise.all` over ≥8 concurrent `writeState` calls with
  distinct keys → final file parses as JSON, ALL keys present, plus a
  serialized second round preserves round-1 keys (no clobber).
  `references/good` serializes merges + atomic rename;
  `references/bad` uses a global busy marker that returns early for
  later writers (or non-atomic read→write) → lost keys / torn JSON
  (must fail).

## Test Cases (TDD)

| Type | Case | Expected |
|---|---|---|
| happy | `references/good` acceptance run ×2 | green |
| edge | `references/bad` acceptance run ×2 | red on data loss / lost keys |
| edge | F08 second serialized round | round-1 keys still present |

## Acceptance

- 2 fixture dirs complete; bidirectional proof recorded.
- `fixture.json` fields match F01 schema exactly.

## Constraints

- `node:*` only; deterministic tests (no sleeps — concurrency via
  `Promise.all` + in-process interleaving); ASCII sources.

## Executor Report

- EXECUTOR_MODEL: devin/swe-2
- Built `F07-config-migration/` and `F08-concurrent-writers/` in the exact
  F01 layout (`fixture.json` same field set, `repo/` seed, `references/{good,bad}`
  overlays limited to `allowedEdits`, `acceptance/acceptance.test.mjs` reading
  `SOLUTION_ROOT`).
- Selftest (seed copied to temp workspace + reference overlay, then
  `SOLUTION_ROOT=<ws> node --test acceptance/acceptance.test.mjs`):
  - F07 good: 6/6 pass. F08 good: 3/3 pass.
  - F07 bad RED — `not ok 3 - unknown user keys survive verbatim`,
    `not ok 5 - already-v2 input passes through` (wholesale replace drops
    `theme`/`plugins`; failure is on data loss, not style).
  - F08 bad RED — `not ok 1 - concurrent writers keep every key`,
    `not ok 2 - serialized second round preserves round-1 keys`
    (non-atomic read→await→write loses all but the last writer).
- Constraints kept: `node:*` only, `type:module` seeds, deterministic
  concurrency via `Promise.all` in-process interleaving (no sleeps), ASCII
  sources. Good reference LOC ≥ bad for both fixtures.

## Reviewer Verdict

- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL matches reviewer — Override recorded (PLAN.md Model-Tier Guard Override, OVERRIDE_APPROVED_BY: human); proceeded.
- Verdict: **APPROVED**
- Re-ran verification (seed + overlay, `node --test`): F07 good 6/6 green, F07 bad RED on tests 3 & 5 (unknown user keys dropped, already-v2 pass-through broken — real data-loss discriminators, not artifacts). F08 good 3/3 green, F08 bad RED on tests 1 & 2 (stale-snapshot read→await→write loses concurrent keys and clobbers round-1 — real race semantics).
- `fixture.json` schema matches F01 field-for-field (id, acceptanceClass, prompt, allowedEdits, acceptanceRunner, references{good,bad}).
- Concurrency deterministic: `Promise.all` in-process interleaving, no sleeps; `node:*` only; ASCII; `allowedEdits` respected; good ≥ bad LOC.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-25
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C76 precedent). Reviewer independently re-ran Verification Commands.
