# TASK-002 — Fixtures batch B: F07 (config migration), F08 (concurrent writers)

- Status: `ready`
- Size: `M`
- Owner: `-`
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
