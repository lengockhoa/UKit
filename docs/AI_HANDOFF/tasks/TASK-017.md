# TASK-017 — User docs: `docs/OBSERVABILITY.md` + README + CHANGELOG entry

- Status: `ready`
- Size: `S`
- Wave: `9`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF2-FR17, §4 user journeys
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Ship user-facing documentation: `docs/OBSERVABILITY.md` covering stages
(off→shadow→canary→default), what is recorded vs never recorded (privacy
contract), the `Documents/UKit Support` folder + zip-send flow, `ukit
telemetry` commands, config reference; one README feature line; CHANGELOG
entry drafted for 3.1.0 (release task finalizes it).

## Target Files

- `docs/OBSERVABILITY.md` — NEW (~150 lines, follows existing docs tone: contract-first, honest limits).
- `README.md` — one feature bullet + link.
- `CHANGELOG.md` — `## [3.1.0] - Unreleased` section with feature bullets (final version/date stamped by TASK-018).

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `yarn docs:render:check` (if applicable to docs/) passes | render check green | — |
| 2 | unit | every command/field named in docs exists in code | grep-verified names: telemetry subcommands, observability.* config keys, seam stages | manual cross-check listed in Executor Report |
| 3 | edge-honesty | docs contain no invented numbers (no fake latency/overhead claims) | every performance statement cites bench name or says "unknown" | review pass |

## Test Files

- N/A — docs task; verification is render-check + honesty review (documented per plan §5 rules: state N/A with justification).

## Verification Commands

```bash
yarn docs:render:check
npx vitest run tests/consistency/configDocsSync.test.js
```

## Acceptance Criteria

- [ ] Docs build/render checks PASS.
- [ ] Every named config key/command verified against source in Executor Report.
- [ ] CHANGELOG section exists under 3.1.0.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none) — drafts document the SPEC'd contract; final numbers wording reviewed at release.

## Interfaces

- Consumes: SPEC §5 config surface (`observability.stage`, `observability.seams.*`, `observability.sampling.*`, `observability.evaluator.*`), CLI contract (TASK-009).
- Produces: user-facing doc contract; TASK-018 stamps version/date.

---

## Discussion

### 2026-09-26 · planner · devin/swe-2 (single-model host, override per PLAN.md)
Keep the privacy section verbatim-honest: "what is never recorded" list = raw paths, transcripts, tool args/output, secrets — mirror sanitizeForSupport's real denylist names. If docs:render doesn't cover docs/OBSERVABILITY.md, the render check still runs (it's the defined gate); record that in the report.

---

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: Single-model host (devin/swe-2). Standing human-approved override per PLAN.md Model-Tier Guard Override (C52-C79).
