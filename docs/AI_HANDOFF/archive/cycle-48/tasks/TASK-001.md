# TASK-001 — Engine conformance contract (M05.2 rescope): manifest + doc + consistency test

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002; §7; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create the machine-readable + human-readable conformance contract for the rescoped
M05.2 gate (same logical route on all 3 engines; same completion semantics where the
host supports blocking; documented degradation elsewhere), pin it with a consistency
test, and fix the stale `omp stop-gate: unknown` cell in the existing capability
matrix while touching the same manifest/doc pair.

## Target Files

- `manifests/engineConformance.yaml` (new) + `manifests/hostCapabilities.yaml` (one cell: omp `stop-gate` → `tested`, evidence `tests/hooks/ompHookBridge.test.js`) — conformance manifest per SPEC FR-001 schema; capability-matrix cell fix.
- `docs/ENGINE_CONFORMANCE.md` (new) + `docs/HOST_CAPABILITY_MATRIX.md` (matching omp stop-gate row) — human mirror per SPEC FR-002.
- `tests/consistency/engineConformance.test.js` (new) — schema + doc-sync + route-parity-mechanism assertions.

## Progress

<!-- Executor appends milestone entries here per tasks/_TEMPLATE.md contract. -->
- 2026-09-23T17:10:29+0700 · milestone: green — conformance contract landed · last-green: vitest run tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js → 14/14 pass · files: manifests/engineConformance.yaml, manifests/hostCapabilities.yaml, docs/ENGINE_CONFORMANCE.md, docs/HOST_CAPABILITY_MATRIX.md, tests/consistency/engineConformance.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | manifest parses: version 1, exactly classes {host-enforced, state-checked, advisory} × hosts {claude-code, codex, omp} | validation returns zero problems | real `manifests/engineConformance.yaml` |
| 2 | happy | every `enforced` cell names an existing test file | each `evidence` path resolves under repo root | real manifest |
| 3 | happy | doc table agrees with YAML | every host×class `support` cell in `docs/ENGINE_CONFORMANCE.md` equals the YAML value | real manifest + doc |
| 4 | happy | route-parity mechanism holds | `manifests/platform.full.yaml` contains `multi-codex-ukit-link` (`.claude/ukit` → `.codex/ukit`) and `ukit-index-route-task-script` (target `.claude/ukit/index/route-task.mjs`); `template_project/.omp/hooks/pre/ukit-bridge.js` imports `../../../.claude/ukit/runtime/execution-ledger.mjs` | real files |
| 5 | edge (schema) | `enforced` cell without `evidence`, or evidence path that does not exist | validator reports a problem (mutated in-memory doc, not the real file) | mutated manifest object |
| 6 | edge (schema) | `degraded` cell without `note`; unknown host/class/support value | validator reports a problem for each | mutated manifest object |
| 7 | edge (doc-sync) | doc cell disagrees with YAML (`enforced` vs `degraded`) | comparison fails on that cell | mutated doc text |
| 8 | happy | omp stop-gate cell corrected | `hostCapabilities.yaml` omp `stop-gate.state === 'tested'` with evidence `tests/hooks/ompHookBridge.test.js`; `docs/HOST_CAPABILITY_MATRIX.md` row matches; existing `hostCapabilityMatrix.test.js` stays green | real files |

## Test Files

- `tests/consistency/engineConformance.test.js` — cases 1–8 (new file; follow `tests/consistency/hostCapabilityMatrix.test.js` structure: `yaml.parse`, `abs()` helper, validateManifest-style validator, parseDocTable-style parser).

## Verification Commands

```bash
yarn vitest run tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js
```

## Acceptance Criteria

- [ ] All tests in §Test Cases PASS.
- [ ] `manifests/engineConformance.yaml` matches SPEC FR-001 schema exactly (3 classes, 3 hosts, support enum, evidence/note rules).
- [ ] `docs/ENGINE_CONFORMANCE.md` states the rescope gate + route-parity mechanism and its tables agree with the YAML.
- [ ] omp `stop-gate` is `tested` in both `hostCapabilities.yaml` and `docs/HOST_CAPABILITY_MATRIX.md`.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `manifests/engineConformance.yaml` schema consumed by TASK-002 (`ukit doctor --conformance` loads this file with `yaml.parse` and prints one line per host×class: `[UKit]   <host> · <class>: <support> (<evidence|note>)`).

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
OVERRIDE_REASON: gateway binds all tiers to devin/swe-2; no smart-tier model available on this host

---

## Discussion

### 2026-09-23 · planner · devin/swe-2
Codex cells are `degraded` by design (no hook surface — rescope documents the gap,
does not close it). omp `stop-gate` was `unknown` in hostCapabilities.yaml although
`runSessionStop` → `evaluateCompletion` is implemented and tested — fixed here as
part of the same manifest/doc pair. Evidence paths are asserted to exist, so a
renamed test file fails the guard — intended.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:task (ExT001)
- RED_OUTPUT: |
    FAIL tests/consistency/engineConformance.test.js — 7 failed | 1 passed (8)
    manifest/doc missing (ENOENT on manifests/engineConformance.yaml, docs/ENGINE_CONFORMANCE.md);
    omp stop-gate cell: expected { state: 'tested', evidence: 'tests/hooks/ompHookBridge.test.js' },
    received { state: 'unknown' }. Route-parity test passed pre-implementation (asserts existing files).

STATUS: DONE
SUMMARY: Created manifests/engineConformance.yaml (FR-001 schema: version 1, routeParity, 3 classes x 3 hosts) + docs/ENGINE_CONFORMANCE.md mirror (FR-002), pinned both with tests/consistency/engineConformance.test.js (8 cases), and corrected the stale omp stop-gate cell to tested in hostCapabilities.yaml + HOST_CAPABILITY_MATRIX.md.
TEST_PLAN_FOLLOWED: task §Test Cases — all 8 cases implemented in tests/consistency/engineConformance.test.js
FILES_CHANGED:
  - manifests/engineConformance.yaml: new — FR-001 schema (routeParity + classes{host-enforced,state-checked,advisory} x hosts{claude-code,codex,omp})
  - docs/ENGINE_CONFORMANCE.md: new — FR-002 human mirror; rescope gate statement + route-parity mechanism + per-class tables
  - tests/consistency/engineConformance.test.js: new — schema validator, doc-table parser, route-parity + omp stop-gate assertions
  - manifests/hostCapabilities.yaml: omp stop-gate unknown → tested (evidence tests/hooks/ompHookBridge.test.js)
  - docs/HOST_CAPABILITY_MATRIX.md: omp stop-gate row unknown → tested
TESTS_ADDED:
  - tests/consistency/engineConformance.test.js: 8 tests (schema happy, evidence-exists, doc-sync, route-parity, enforced-without-evidence, degraded-without-note + unknown host/class/support, doc-cell-mismatch, omp stop-gate cell)
VERIFICATION:
  command: ../../node_modules/.bin/vitest run tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js
  result: 14 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/consistency/hostCapabilityMatrix.test.js (6 tests) 21ms
    ✓ tests/consistency/engineConformance.test.js (8 tests) 47ms
    Test Files  2 passed (2)
    Tests  14 passed (14)
ISSUES: none — route-parity test passed at RED because it asserts pre-existing repo files (platform.full.yaml entries + omp bridge import); all other cases failed RED for the expected reasons.
HANDOFF_TO_REVIEWER: yes — task status set to pending_review; reviewer must run on a different model per handoff.reviewer config.
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; same-model gateway — see NOTES)
VERIFICATION_RERUN:
  command: yarn vitest run tests/consistency/engineConformance.test.js tests/consistency/hostCapabilityMatrix.test.js
  result: 14 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 8/8 cases implemented with real assertions; RED_OUTPUT contains genuine failing output (ENOENT + wrong stop-gate state); case 4 passing at RED is honest (asserts pre-existing files)
FINDINGS:
  critical: none
  important: none
  minor:
    - tests/consistency/engineConformance.test.js:96 — parseDocTables heading regex only matches lowercase single-word headings; fails safe (missing cells → mismatch), so acceptable
NEXT_STATUS_FOR_INDEX: approved
NOTES: Executor model equals reviewer model — gateway binds all tiers to devin/swe-2 (human-approved Model-Tier Guard Override on file); executor model self-report unverified, human please confirm before merge. Manifest matches SPEC FR-001 verbatim; doc satisfies FR-002; omp stop-gate cell corrected in both yaml + matrix doc.
