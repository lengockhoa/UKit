# PLAN — Cycle C17: Ponytail offline-max (solution-discipline wording + offline instruments)

Source of truth: `docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md` (advisor proposal — adopted here only where offline-buildable; see §2/§3 for adopt/defer calls).

## §1 Intent

Make UKit's daily coding lane pick the **smallest solution that fully meets the requirements** — without weakening safety, tests, or verification — by (a) patching the instruction templates actually loaded in sessions (delivery skill, feature-implementer, code-reviewer), and (b) building the offline-self-testable measurement instruments (metric schema, acceptance fixtures, host drivers) so a future paid pilot can run without new design work.

Success looks like: the ladder + carve-out wording is present and parity-locked in every loaded copy (Claude template, active mirror, omp mirror); a reviewer rubric catches reuse/underbuild/guard-dropping failures; 4 acceptance fixtures demonstrate good-vs-bad discrimination offline (a "drop the tests for speed" solution and a "fewer LOC but misses a business requirement" solution both lose); protocol + drivers survive malformed/timeout/double-count inputs; and v2.4.0 is published with a truthful change note.

**P0 decisions locked by the project owner (binding):**
1. Scope = offline-max: PT-00, PT-01, PT-02, PT-03, PT-04, PT-05, PT-10 (reframed to packaging hygiene) + a release record task.
2. No paid API: PT-06 (pilot) and PT-09 (confirmatory benchmark) DEFERRED — instruments built, no model called, no spending cap approved.
3. Runtime lifecycle DEFERRED: PT-07/PT-08 (shared renderer, route/lifecycle/omp integration) not built; no new runtime/config/route files this cycle.
4. Release = 2.4.0 (additive wording + instruments; not breaking → not 3.0.0). Same-cycle npm publish per repo Release Policy; the orchestrator performs the real publish at R5, implementers run `npm publish --dry-run` only.

## §2 Scope

**In scope (roadmap mapping):**
| Cycle task | Roadmap | Deliverable |
|---|---|---|
| TASK-001 | PT-00 | `docs/plans/ponytail-evidence.md` (revision pin, existing/proposed inventory, command map, blockers) + accuracy test |
| TASK-002 | PT-01 | Offline metric protocol module (`validateRecord`/`normalizeUsage`/`aggregateRecords`) + selftests |
| TASK-003 | PT-03a | delivery SKILL.md ladder + index-first conflict fix (template + active copy) |
| TASK-004 | PT-03b | feature-implementer ladder (Claude template + active byte-twin + omp mirror) |
| TASK-005 | PT-04 | code-reviewer rubric questions (Claude template + active byte-twin + omp mirror) |
| TASK-006 | PT-02a | Fixtures F01 (reuse-codebase) + F09 (keep-failure-path) + good/bad scorer selftests |
| TASK-007 | PT-02b | Fixtures F06 (trust-boundary) + F11 (anti-underbuild) + good/bad scorer selftests |
| TASK-008 | PT-05 | Host driver core + fake-host failure-mode tests (offline only; no real CLI calls) |
| TASK-009 | PT-10 (reframed) + PT-11 (via Phase 4 reviewer) | Version 2.4.0, truthful CHANGELOG, tarball hygiene, `npm publish --dry-run` |

**Out of scope (deferred, recorded in `PROPOSAL-C18-benchmark-fixtures.md`):** PT-06 pilot + PT-09 confirmatory run (need approved spending cap); PT-07/PT-08 runtime lifecycle (no evidence rules drift after compact/subagent); fixtures F02–F05, F07, F08, F10, F12 and lifecycle scenarios L01–L04 (unused fixtures = dead scaffolding while no pilot runs); real Claude/omp CLI probing (needs live hosts; fake-host tests only); any new runtime/config/route/skill/agent file; gateway Secret Guard changes; version-3 semantics.

**File-ownership constraint (hard):** no two same-wave tasks share a Target File. Verified disjoint: Wave 1 = TASK-001/002/003/004/005; Wave 2 = TASK-006/007/008 (read-only import of TASK-002's module — not a write); Wave 3 = TASK-009 (sole owner of `package.json` + `CHANGELOG.md`). Byte-twin mirrors (`.claude/agents/*.md`) are owned by the same task as their canonical template, never split across tasks.

## §3 Approach

Instruction-first (roadmap §5): patch the wording that is already loaded in every session instead of adding a runtime renderer, config key, route field, or new skill/agent. Canonical ladder text (adapted from roadmap §5.1, English, for templates — TASK-003/004/005 all pin these anchors so wording cannot drift between owners):

> Choose the smallest solution that fully meets the stated requirements and project conventions. When more than one option qualifies, prefer, in order: (1) reuse an existing codebase helper with the same semantics; (2) standard library, native platform API, or an already-installed dependency; (3) custom code or a new dependency (last resort). Never drop validation, security, accessibility, error handling, compatibility, or required tests to reduce code. A bugfix fixes the root cause and the affected callers. If the small option is insufficient, build the full option — never ship a weaker version and ask. No speculative abstraction for imagined needs.

The delivery SKILL also gets the observed instruction-conflict fix (roadmap §3): the mandatory "Tier 2 — Structure Scan" Glob/Grep step becomes "prefer the project index/resolver, fall back to raw Glob/Grep only when the index is stale, missing, or returns no match" — understanding source before editing is never skipped. The feature-implementer daily-mode test rule ("Tests only when touched code already has coverage") stays verbatim: Ponytail must not become an excuse to cut tests (roadmap §3). The code-reviewer gains 5 evidence-first rubric questions (duplicate semantics / stdlib sufficiency / guard-dropping simplification / shared root cause / speculative abstraction) plus "never grade brevity or line count as a quality win"; sidecar diff mode stays non-blocking with no auto-delete.

Instruments live entirely under `tests/` (not published by `package.json.files`): a pure protocol module (`tests/benchmarks/solution-discipline/protocol.mjs`) with missing-usage-never-zero accounting, terminal-outcome separation from CLI exit codes, double-count rejection, and failure-retaining denominators; four acceptance fixtures under `tests/fixtures/solution-discipline/`, each with a mini repo snapshot, `node:test` acceptance suite, good and bad reference solutions — chosen so they cover every acceptance class represented in the selected 4-fixture subset AND double as the PT-03/PT-04 pressure scenarios offline (F09's bad reference is exactly the "keep the PASS summary, drop the failures" solution; F11's bad reference is exactly "fewer lines, misses the required interface"); a host driver core with injectable adapters exercised through fake hosts (nonzero exit, timeout kill+reap, malformed event, duplicate usage, missing terminal event). Pressure-testing the wording with a live model (skill-quality RED→GREEN loop) requires a live agent and is queued for the pilot cycle in the proposal note; the deterministic offline equivalent is the good/bad fixture matrix.

**Alternatives rejected (with rationale):**
- *All 12 fixtures + 4 lifecycle scenarios now* (roadmap §7.2 verbatim): rejected — with no paid pilot this cycle, 12 unused fixtures are exactly the scaffolding roadmap §1 forbids. A 4-fixture subset covers the distinct acceptance classes (reuse, safety, pipeline-quality, anti-underbuild); the remainder is queued in `PROPOSAL-C18-benchmark-fixtures.md`.
- *Protocol/fixtures under `scripts/benchmarks/`* (roadmap PT-01's proposed path): rejected — `package.json.files` publishes `scripts/`, so instruments would ship in the tarball while having no CLI runner (the runner only makes sense once a pilot is funded). `tests/` is not published → the packaging-hygiene concern disappears structurally; TASK-009 verifies this instead of assuming it.
- *Runtime renderer + config key now* (PT-07/08): rejected — instruction-only per roadmap §5.2 "bắt đầu nhẹ"; revisit only with drift evidence from a future pilot.
- *Merging PT-03 into one task across delivery+implementer+reviewer files*: rejected — reviewer gates and mirror ownership are cleaner per owner; wording drift between owners is prevented by pinned anchors + tests, not by merging.
- *Live-model pressure runs inside this cycle* (roadmap PT-03 RED/GREEN with transcripts): rejected — no paid API; recorded as pilot-cycle work.

## §4 Test Plan

Every task is TDD: RED first against current state (missing file / current wording / absent module), then GREEN. Kind column shows the ≥2 distinct edge kinds per logic change.

| Task | Type | Test | Expected |
|---|---|---|---|
| 001 | happy | evidence doc parses; every `status: existing` path exists | inventory rows stat() OK |
| 001 | edge (fabrication) | `status: proposed` path that exists on disk | test fails naming the path |
| 001 | edge (absence) | doc missing / zero inventory rows / invented command | explicit assertion failure |
| 002 | happy | valid record → ok + normalized buckets with provenance | deep-equal expected record |
| 002 | edge (missing data) | usage absent → `unavailable` + reason | never coerced to 0 |
| 002 | edge (malformed) | malformed JSON record | `{ok:false}`, outcome never pass |
| 002 | edge (double count) | per-turn events + cumulative summary | counted once in aggregate |
| 002 | edge (denominator) | failed/cancelled runs | remain in denominator |
| 002 | edge (semantics) | exit 0 but correctness-fail | outcome stays correctness-fail |
| 003/004 | happy | ladder anchors present in each loaded copy | all anchors matched |
| 003 | edge (instruction conflict) | old unconditional Glob/Grep mandate removed; index-first + `only when` fallback present | both assertions hold |
| 004 | edge (mirror integrity) | byte-twin equal; omp keeps `Daily/ad-hoc`, `docs/AI_HANDOFF/`, `@code`, tools | unchanged parity |
| 004 | edge (no test-policy weakening) | daily-mode rule string still verbatim | present |
| 005 | happy | 5 rubric questions in all 3 copies | all matched |
| 005 | edge (no LOC grading) | `Never grade brevity…` present; sidecar non-blocking intact | both hold |
| 005 | regression | verdict strings, severity ladder, model-isolation wording | unchanged |
| 006 | happy | F01+F09 good references pass `node --test` | exit 0 |
| 006 | edge (data-shape/unicode) | F01 bad (duplicate helper, no NFC) fails unicode + order/dedup cases | named assertions fail |
| 006 | edge (recovery dropped) | F09 bad (PASS-only summary) fails failed-run + corrupt-input cases | named assertions fail |
| 006 | integrity | every recorded good/bad outcome passes `validateRecord` | ok:true |
| 007 | happy | F06+F11 good references pass | exit 0 |
| 007 | edge (trust boundary) | F06 bad (join-only) fails `../` traversal + symlink-escape | named assertions fail |
| 007 | edge (absence) | F06 missing file → contract-defined error/null | good passes, bad type-mismatch fails |
| 007 | edge (interface/backcompat) | F11 bad (interface removed, fewer lines) fails existing-caller test | named assertion fails |
| 008 | happy | fake host well-formed stream → record ok, raw stdout kept | validateRecord ok |
| 008 | edge (process failure) | nonzero exit → infrastructure-error; child reaped | no dangling process |
| 008 | edge (timeout) | hang → killed at timeoutMs, partial stderr kept | outcome timeout |
| 008 | edge (malformed/double-count/missing-final) | non-JSON line; usage emitted twice; no terminal event | invalid / counted once / incomplete |
| 008 | edge (argv safety) | shell-string command rejected | driver throws |
| 009 | happy | version 2.4.0 + CHANGELOG entry in repo format | checks pass |
| 009 | edge (tarball hygiene) | `npm publish --dry-run` file list: no `tests/`, no run artifacts; templates present | dry-run JSON assertions |
| 009 | edge (docs truthfulness) | 2.4.0 entry contains "Savings are unverified…" and no measured %-saving claim | grep holds |
| 009 | regression | `yarn test:artifact` + `yarn release:verify` | green |

## §5 Verification Commands

Per-task targeted commands are in each TASK file (all `yarn vitest run <files>` — 0.5 min/file; release task adds `yarn test:artifact`, `yarn release:verify`, `npm publish --dry-run`). Wave-boundary regression: `yarn test:release-core`.

**Lint/typecheck: N/A** — verified against `package.json` `scripts` on 2026-09-13: the repo defines only `start`, `doctor`, `diff`, `index:build`, `index:refresh`, `index:query`, `bug:triage`, `skill:audit`, `test`, `test:watch`, `test:artifact`, `test:release-core`, `release:verify`. There is no lint or typecheck script to run; do not invent one.

```bash
yarn vitest run tests/consistency/ponytailEvidence.test.js tests/benchmarks/solutionDisciplineProtocol.test.js
yarn vitest run tests/consistency/solutionDisciplineDelivery.test.js tests/consistency/solutionDisciplineImplementer.test.js tests/consistency/solutionDisciplineReviewerRubric.test.js
yarn vitest run tests/benchmarks/solutionDisciplineScorersReuse.test.js tests/benchmarks/solutionDisciplineScorersSafety.test.js tests/benchmarks/solutionDisciplineDrivers.test.js
yarn test:artifact && yarn release:verify && npm publish --dry-run
yarn test:release-core
```

## §6 Acceptance Criteria

- [ ] Evidence inventory pinned and truthful — existing/proposed classification verified by test (TASK-001).
- [ ] Metric protocol: missing usage ≠ 0, malformed ≠ pass, double-count rejected, failures stay in denominator (TASK-002).
- [ ] Solution ladder + carve-outs live in delivery SKILL (both copies) and feature-implementer (all 3 copies) with the delivery Glob/Grep conflict fixed; daily-mode test rule untouched (TASK-003, TASK-004).
- [ ] Reviewer rubric (5 questions + no-brevity-grading) live in all 3 code-reviewer copies; sidecar stays non-blocking; verdict/model-isolation contracts intact (TASK-005).
- [ ] 4 fixtures (F01/F06/F09/F11) prove offline good-pass/bad-fail discrimination, incl. the "drop tests" and "fewer-LOC-but-wrong" pressure classes (TASK-006, TASK-007).
- [ ] Driver core survives nonzero-exit / timeout / malformed / duplicate-usage / missing-terminal fake hosts with reaped children (TASK-008).
- [ ] v2.4.0 bumped, CHANGELOG truthful (no measured-savings claims), tarball clean of `tests/`, `npm publish --dry-run` green; real publish by orchestrator at R5 (TASK-009).
- [ ] Deferred pilot work queued in `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md` (planner-authored, not a task).
- [ ] PT-11 independent review satisfied by this pipeline's Phase 4 (reviewer model ≠ executor model per task) — no separate artifact.

## §7 Global Constraints

- Version target 2.4.0 (owner: TASK-009 only). Savings claims: **unverified until a paid pilot runs** — never state a measured token/LOC % saving anywhere.
- No new runtime/config/route/skill/agent files; no new npm dependency (Node ≥20 stdlib + existing `yaml` + existing `vitest` only); no network/model calls in any test.
- Canonical templates under `templates/` are source of truth; active `.claude/**` mirrors must be kept in sync in the same task (`configDocsSync.test.js` enforces byte-identity for non-`{{` files; `ompAgentParity.test.js` enforces omp frontmatter/body contracts — required strings `Daily/ad-hoc`, `docs/AI_HANDOFF/`, 4 verdict strings, `REVIEW_TARGET_TYPE`, `@code`/read-only tools must survive).
- `tests/handoff/**` is excluded by `vitest.config.js` — never put new tests there. Do not modify gateway guards, compact thresholds, or model tiers. Bilingual wording: English in shipped templates; no timestamps/random IDs in static instruction text.

## Planner Self-Audit
Checklist: 12/12 pass
Fixed during audit: (1) added each task's test file to its Target Files after discovering the progress guard treats `## Test Files`-only declarations as undeclared drift — TASK-004/005 then legitimately hit the validator's 3-target cap and carry documented dismissals (suite-mandated mirrors are not independently designed files); (2) removed a literal phase-section string from TASK-005's Discussion that falsely tripped the handoff model-tier guard hook; (3) extended TASK-003/TASK-009 target lists with their test files (validator still ok).
Known gaps: no live-model RED/GREEN pressure validation of the new wording this cycle (no paid API — queued in PROPOSAL-C18 with the F09/F11 scenarios named); host adapter CLI flags are unverified placeholders (fake-host tests only, marked as such in code); real `npm publish` is the orchestrator's R5 action, not a task; PT-06/PT-09/PT-07/PT-08 deferred per owner decisions. Savings claims: none made anywhere; instruments only.

## Planner Report
PLANNER_MODEL: bao-opus

PLAN_REVIEW: Approved by bao-opus

## Plan Review Log

### Round 1 — 2026-09-13 · bao-opus
Status: Approved

COMPLETENESS:
  - none — all six sections present and non-vacuous; the deferred-queue artifact `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md` already exists on disk; no TODO/TBD placeholders.
CONSISTENCY:
  - none blocking — wave/file ownership verified disjoint (Wave 1 targets distinct; Wave 2 fixture/scorer files disjoint with read-only import of TASK-002's module; Wave 3 sole owner of package.json + CHANGELOG.md). Dependency chain coherent: TASK-002→006/007/008 stated explicitly; TASK-003/004/005→TASK-009 enforced by sequential wave order.
CLARITY:
  - PLAN.md §3 (instruments paragraph): "chosen so they cover every distinct acceptance class" overclaims — §3 Alternatives correctly enumerates only 4 covered classes (reuse, safety, pipeline-quality, anti-underbuild); F02/F05/F07/F08/F10/F12 classes are explicitly deferred. Reword to "every acceptance class represented in the selected 4-fixture subset" so no executor/reviewer infers the deferred fixtures are owed this cycle.
  - Naming drift between the two new directory conventions the plan creates: `tests/benchmarks/solution-discipline/` (camelCase) vs `tests/fixtures/solution-discipline/` (kebab-case). Pick one convention before TASK-002/TASK-006 create both.
SCOPE:
  - none — all locked P0 decisions honored: offline-max set (PT-00–05, PT-10 reframed, release); PT-06/PT-09 and PT-07/PT-08 deferred with recorded rationale; no paid API; no new runtime/config/route/skill/agent files; 2.4.0 with real publish by orchestrator only (implementers dry-run per Release Policy); instruments under `tests/` so `package.json.files` (verified: includes `scripts/`, excludes `tests/`) keeps them out of the tarball; fixture reduction to F01/F06/F09/F11 matches the locked decision.
YAGNI:
  - none — 4-fixture reduction is the correct YAGNI call, with the rejected 12-fixture alternative documented via the dead-scaffolding rationale and queued in the existing C18 proposal; no measured %-saving claimed anywhere, and TASK-009's §4 test enforces the "Savings are unverified" note plus absence of savings claims.

NOTES: Spot-checked the plan's factual claims against the repo — all accurate: package.json scripts match §5's list verbatim (lint/typecheck N/A correctly stated with reason, satisfying handoff.plan.requireLintOrTypecheckInVerification); vitest.config.js excludes tests/handoff/**; configDocsSync.test.js and ompAgentParity.test.js exist; fixture bad-reference classes match roadmap §7.2; ladder text is a faithful adaptation of roadmap §5.1 with carve-outs and no weakening of tests/verification/sidecar rules. Minor items are wording-level and do not block task creation.
