# PLAN — C48: v3 reshape remainder — M05.2 conformance rescope, shadow rollout, rename aftermath

Cycle C48 · Base: `main` · Spec: `docs/AI_HANDOFF/SPEC.md`

## §1 Intent

Ship the remaining v3 reshape work per `docs/pstack/V3_RESHAPE.md` §8: implement the
M05.2 rescope (cross-engine conformance = same logical route + same completion
semantics where the host supports blocking + documented degradation), roll the three
stage keys (`routing.rigor`/`fastPath`/`escalation`) from `off` to `shadow` — which
first requires making `shadow` a real stage that suppresses state-checked
enforcement — and sweep `templates/` leftovers out of live docs after the
`template_project/` + `template_user/` rename.

Success = conformance contract exists as manifest+doc+test and is inspectable via
`ukit doctor --conformance`; `shadow` computes/advises but does not enforce;
shipped config rolls to `shadow` with code defaults still `off`; no live doc names
a dead `templates/` path and a guard test keeps it that way.

## §2 Scope

**In scope:**
- TASK-001: `manifests/engineConformance.yaml` (new) + `docs/ENGINE_CONFORMANCE.md`
  (new) + `tests/consistency/engineConformance.test.js` (new); one-cell fix to
  `manifests/hostCapabilities.yaml` + `docs/HOST_CAPABILITY_MATRIX.md`
  (omp stop-gate `unknown` → `tested`, evidence `tests/hooks/ompHookBridge.test.js`).
- TASK-002: `ukit doctor --conformance` flag in `src/cli/commands/doctor.js` +
  `tests/cli/doctorCommand.test.js` extension.
- TASK-003: shadow semantics — `computeRiskEscalation` stamps `stage`;
  `requiredEvidence` skips `verification-evidence` when `stage === 'shadow'`.
  Mirror pairs: `.claude/ukit/index/route-task.mjs` + `template_project/…` and
  `.claude/ukit/runtime/execution-ledger.mjs` + `template_project/…`.
- TASK-004: config flip — `template_project/ukit/storage/config.json` +
  `.ukit/storage/config.json` → three keys `shadow`; `docs/pstack/MIGRATION_ROLLBACK.md`
  named-keys table updated; `tests/manifest/stageRollout.test.js` (new).
- TASK-005: rename sweep — fix `templates/` refs in live docs (list in SPEC FR-006)
  + `tests/consistency/templatePathStaleness.test.js` (new guard).

**Out of scope (recorded, not silently dropped):**
- M04.1 compact resumable state, M04.2 delta overlays — DEFER per V3_RESHAPE §8
  (existing continuation machinery + memoryV2 cover them; re-decide on measured delta).
- M06 experiments — stays deferred/disabled-by-default.
- `routing.routeSchema.stage` rollout — stays `off` (not a named C48 key).
- `canary`/`default` promotion — needs measured shadow evidence first.
- Historical docs (WORKLOG*, docs/archive/, docs/research/, docs/plans/,
  docs/AI_REPORT/**, docs/AI_HANDOFF/archive/**, dated decision-log rows) keep
  `templates/` references — they are records, not current guidance.
- Phase 0 sweep: INDEX empty (C47 archived), no stale task files, no
  `docs/TASKS.md`, `git status` clean except RUN.md cursor — nothing to fold in.

**File-collision constraint:** none — all five tasks own disjoint file sets.
TASK-004 depends on TASK-003 (flipping to shadow before shadow suppresses
enforcement would silently activate the Stop-gate re-check = accidental canary).

## §3 Approach

- **Shadow = advisory-on, enforcement-off.** `computeRiskEscalation` stamps the
  resolved stage onto `riskEscalation.stage`; the ledger's `requiredEvidence`
  enforces only when `level === 'high' && stage !== 'shadow'`. Advisory segments
  (`escalate=`, `escalatedTier`/`tierLane`) still emit under shadow — per
  MIGRATION_ROLLBACK, shadow changes no *execution*; route text is advisory, and
  suppressing it would blind the M05.1 ceremony measurement. Missing/malformed
  persisted `stage` enforces (fail-closed; pre-C48 records have no field).
- **Rollout lever = shipped config, not code defaults.** `buildDefaultRuntimeConfig`
  stays `off`; `template_project/ukit/storage/config.json` (and this repo's own
  `.ukit/storage/config.json`) carry `shadow`. Delete-the-key rollback stays free.
- **Conformance is artifact-level.** Real cross-engine execution can't run in CI;
  the rescoped gate is a manifest + doc + consistency test asserting the mechanism
  (single `route-task.mjs` mirror reached by all three engines: claude direct
  install, codex `.codex/ukit` symlink, omp bridge import) and the enforcement-class
  matrix with evidence paths that must exist. `ukit doctor --conformance` makes it
  inspectable.
- **Rename sweep is live-docs-only** with an explicit exclusion list encoded in the
  guard test — historical records stay untouched.
- **Alternatives rejected:** separate `scripts/check/conformance.mjs` (doctor flag
  is the established diagnostic surface — `--permissions` precedent); flipping code
  defaults to shadow (removes the free rollback and changes behavior for configs
  that never opted in); suppressing advisory segments under shadow (breaks
  measurement, diverges shadow/canary text); editing historical docs (falsifies
  the record); folding hostCapabilities fix into TASK-005 (unrelated concern —
  belongs with the conformance contract).

## §4 Test Plan

| Type | Test Name | Expected |
|---|---|---|
| happy | conformance manifest validates + doc agrees | 3 classes × 3 hosts; every `enforced` cell names an existing test file; doc table cells equal YAML cells |
| happy | `doctor --conformance` prints matrix | 9 host×class lines; exit 0; `--help` lists flag |
| happy | shadow escalation stamps + suppresses enforcement | `computeRiskEscalation` under `shadow` → `{level:'high',sources,stage:'shadow'}`; `evaluateCompletion` on that state does NOT demand `verification-evidence` |
| happy | canary/default enforce | same state with `stage:'canary'` → `missingEvidence` contains `verification-evidence` |
| happy | shipped config at shadow | template + repo config: `rigor/fastPath/escalation.stage === 'shadow'`, `routeSchema.stage === 'off'`; `validateRuntimeConfig` clean |
| happy | live docs clean | guard test passes; `templates/` absent from live-doc set |
| edge (backward compat) | pre-C48 persisted state (no `stage`) | `level:'high'` without `stage` → still enforces (fail-closed) |
| edge (malformed) | `stage: 'loud'` / `42` persisted | treated as enforcing; no throw |
| edge (boundary) | stage `off` mid-run | `computeRiskEscalation` → `null`, field dropped (C47 contract unchanged) |
| edge (missing data) | conformance manifest absent | doctor prints `conformance: unavailable`, exit 0, no throw |
| edge (guard scope) | historical docs keep `templates/` | guard test does not scan excluded dirs; a fixture live-doc with `templates/` fails |
| regression | C47 suites stay green | `routeTaskRiskEscalation`, `executionLedgerRiskGate`, `runtimeConfig*`, `hostCapabilityMatrix` pass with new cases added |

## §5 Verification

```bash
# Per-task narrowed selections live in each TASK file. Cycle-level:
yarn vitest run tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js
yarn vitest run tests/cli/doctorCommand.test.js
yarn vitest run tests/index/routeTaskRiskEscalation.test.js tests/hooks/executionLedgerRiskGate.test.js
yarn vitest run tests/manifest/stageRollout.test.js tests/core/runtimeConfig.test.js tests/consistency/runtimeConfigParity.test.js tests/consistency/configDocsSync.test.js
yarn vitest run tests/consistency/templatePathStaleness.test.js
node bin/ukit doctor --conformance
diff .claude/ukit/index/route-task.mjs template_project/.claude/ukit/index/route-task.mjs
diff .claude/ukit/runtime/execution-ledger.mjs template_project/.claude/ukit/runtime/execution-ledger.mjs
yarn test   # wave-boundary full-suite regression net (RULES.md §Test selection)
```

Lint/typecheck: **none exist** — `package.json` scripts are `test`,
`test:liveness`, `test:release-core`, `test:artifact`, `docs:render*`, `index:*`,
`release:verify`, etc.; no `lint`/`typecheck` script is defined, so none is listed
(explicit N/A per §5 rule).

## §6 Acceptance

- [ ] `manifests/engineConformance.yaml` + `docs/ENGINE_CONFORMANCE.md` exist, agree cell-for-cell, and pass `tests/consistency/engineConformance.test.js`.
- [ ] `manifests/hostCapabilities.yaml` omp `stop-gate` = `tested` with evidence; `docs/HOST_CAPABILITY_MATRIX.md` matches.
- [ ] `node bin/ukit doctor --conformance` prints the matrix; missing manifest → `unavailable` line, exit 0.
- [ ] `riskEscalation.stage` stamped on every non-off escalation; `requiredEvidence` adds `verification-evidence` iff `level==='high' && stage!=='shadow'`; absent/malformed stage enforces.
- [ ] Both mirror pairs byte-identical after edits.
- [ ] `template_project/ukit/storage/config.json` + `.ukit/storage/config.json`: three keys `shadow`, `routeSchema` `off`; `buildDefaultRuntimeConfig` still `off`.
- [ ] `docs/pstack/MIGRATION_ROLLBACK.md` named-keys table reflects shipped `shadow`.
- [ ] No `templates/` token in the live-doc set; `tests/consistency/templatePathStaleness.test.js` guards it.
- [ ] `yarn test` green at cycle end.

## §7 Global Constraints

- Multi-engine: every change works on Claude Code / Codex / omp; mirror files
  (`template_project/.claude/ukit/**` ↔ `.claude/ukit/**`) stay byte-identical.
- Stage keys: absence = `off`; malformed = `off`; never repurpose existing keys;
  `routeSchema` stays `off` this cycle.
- Route telemetry carries enum codes only — no prompt text, paths, or secrets.
- No new hooks, stores, network calls, dependencies, or engine-specific paths.
- Mode selection unchanged — all fields additive/advisory except the Stop-gate
  re-check, which shadow suppresses rather than extends.
- Node ESM; tests are Vitest under `tests/`; `yaml` package already a dependency.
- Historical docs are records — never rewrite `templates/` inside excluded paths.
- Every task inherits this section; do not restate inside task files.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

## Planner Report
PLANNER_MODEL: devin/swe-2
PLAN_REVIEW: Approved by devin/swe-2 (round 2)

## Planner Self-Audit
Checklist: 14/14 pass
Fixed during audit: split doctor flag (TASK-002) from conformance contract
(TASK-001) to keep target-file counts under the validator cap; paired the
hostCapabilities one-cell fix into TASK-001's manifest/doc bullets instead of a
sixth file; made TASK-004 depend on TASK-003 after verifying the ledger enforces
on any persisted `high` regardless of stage today (flip-without-semantics =
accidental canary); verified `compactRouteSummary` spreads `riskEscalation`
wholesale so `stage` persists with no whitelist change; confirmed no existing
test asserts shipped `routing.*` values (parity tests cover subagents/codeIntel/
compact/handoff only).
Known gaps: conformance is artifact-level — no CI spawns real Claude/Codex/omp
sessions, so "same logical route" is asserted via the shared-mirror mechanism and
manifest entries, not live cross-engine runs (structural, per rescope); codex
cells are `degraded`/`observed` by design — the matrix documents the gap rather
than closing it; the stale-path guard scans an explicit live-doc allowlist, so a
brand-new doc dir would need adding to the test (recorded in the test's comment).

## Plan Review Log

### Round 1 — 2026-09-23 · devin/swe-2
Status: Issues Found

COMPLETENESS:
  - none — all FRs trace to tasks; every task has ≥2 edge cases; Phase 0 sweep recorded; lint/typecheck N/A correctly justified (no such scripts in package.json).
CONSISTENCY:
  - SPEC §15 checklist says "TASK-004 ← TASK-002" — PLAN §2, INDEX.md, and TASK-004's own Dependencies field all correctly say TASK-004 ← TASK-003 (shadow semantics must land before the config flip). Cosmetic typo in the spec's self-audit prose; normative dependency is unambiguous.
  - SPEC §4 user journey claims "`--json` includes the same object" — but SPEC §8 pins only the human-readable surface and TASK-002 explicitly scopes `--json` out (doctor.js `--json` currently emits only the permission report). Stale sentence; executor should ignore it or the spec should drop it.
CLARITY:
  - none blocking — manifest schema, stage semantics, file lists, and exclusion lists are literal; verified against repo (omp stop-gate `unknown` at hostCapabilities.yaml:35, requiredEvidence unconditional `verification-evidence` at execution-ledger.mjs:1637, repo `.ukit/storage/config.json` has no `routing` block, all referenced test files exist).
SCOPE:
  - none — five tasks, disjoint file sets, deferrals (M04.1/M04.2/M06, routeSchema, canary promotion) explicitly recorded.
YAGNI:
  - none — doctor flag chosen over a new script per `--permissions` precedent; guard test uses an allowlist rather than a new scanning framework.

NOTES: Both findings are prose-level contradictions inside SPEC.md; the plan itself is internally consistent and every load-bearing claim was verified against source. Safe to proceed to execution — fix the two spec sentences opportunistically.

### Round 2 — 2026-09-23 · devin/swe-2
Status: Approved

COMPLETENESS:
  - none — all FRs trace to tasks; every task carries ≥2 edge cases; Phase 0 sweep recorded; lint/typecheck N/A correctly justified.
CONSISTENCY:
  - none — Round 1 findings resolved: SPEC §15 now reads "TASK-004 ← TASK-003" (matches PLAN §2, INDEX.md, TASK-004 Dependencies); SPEC §4 no longer claims `--json` output and §8 explicitly scopes it out, matching TASK-002's Discussion.
CLARITY:
  - none — manifest schema, stage semantics, file lists, and the guard-test allowlist remain literal and verified against repo state.
SCOPE:
  - none — five tasks, disjoint file sets, deferrals (M04.1/M04.2/M06, routeSchema, canary promotion) explicitly recorded.
YAGNI:
  - none — no new constructs since Round 1; doctor flag and allowlist guard remain the minimal surfaces.

NOTES: Both Round 1 spec-prose fixes verified in place; task files, INDEX dependencies, and the 2-wave split are internally consistent. Plan is ready for execution.
