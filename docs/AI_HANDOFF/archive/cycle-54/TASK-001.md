# TASK-001 — unic-decision first-class documentation guide

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W0)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 UD-FR01, §9, §12
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Write `docs/pstack/UNIC_DECISION_GUIDE.md` so any future AI session (or maintainer) can discover, bind, and call `unic-decision` — the user's LOCAL JEV/Lava model (NOT an LLM) on the UNIC provider, OpenAI-compatible, extremely fast, near-zero cost — without reading implementation history.

## Target Files

- `docs/pstack/UNIC_DECISION_GUIDE.md` (new) — the guide
- `docs/GATEWAY.md` — add a short cross-reference section pointing to the guide

## Progress

- 2026-09-24T16:43:30 · milestone: green — guide + gateway pointer + consistency test · last-green: unicDecisionGuide 18/18, docRegistry 14/14, docs:render:check exit 0 · files: docs/pstack/UNIC_DECISION_GUIDE.md, docs/GATEWAY.md, tests/consistency/unicDecisionGuide.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | guide cites real exported signatures | guide quotes `createDecisionClient`, `resolveCheckpoint`, `encodeBatch`, `parseBatchResponse`, `classifyLanguage`, `buildPreflightBatch` with signatures matching `src/decision/*.js` exports | text scan of guide vs grep of src |
| 2 | edge | guide missing a documented checkpoint | test fails if any of `unic-decision/laya-multilingual`, `unic-decision/laya`, `unic-decision/auto` absent from guide | grep fixture |
| 3 | edge | guide must not contain literal API keys | no string matching `sk-[A-Za-z0-9]{8,}` or `Bearer <literal>`; only `ANTHROPIC_AUTH_TOKEN`/`ANTHROPIC_API_KEY` env indirection mentioned | regex scan |
| 4 | regression | docRegistry coverage intact | `tests/consistency/docRegistry.test.js` stays green with the new file under the existing `docs-pstack` dir entry (no registry edit needed — dir entry already covers) | current registry |

## Test Files

- `tests/consistency/unicDecisionGuide.test.js` (new) — checks 1-3 above plus: file exists, has Usage examples (curl + Node), states "NOT an LLM / JEV-Lava typed-decision model", links `docs/pstack/UNIC_DECISION_SPEC.md` and `src/decision/client.js`.

## Verification Commands

```bash
yarn vitest run tests/consistency/unicDecisionGuide.test.js
yarn vitest run tests/consistency/docRegistry.test.js
yarn docs:render:check
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] Guide exists at `docs/pstack/UNIC_DECISION_GUIDE.md` covering: what the model is (LOCAL JEV/Lava, not an LLM, fast/near-zero cost), checkpoint table + language routing rules, typed `tool_calls` data-only contract, `decisionPlane` config block, auth env indirection, curl + Node usage examples, cross-engine binding notes (omp `modelRoles`, Claude Code programmatic/CLI).
- [ ] `docs/GATEWAY.md` has a short "Decision plane" pointer section.
- [ ] All listed tests PASS (RED first for new test file).
- [ ] No literal secrets anywhere in the new content.

## Dependencies

- (none)

## Interfaces

- Consumes: (none — docs task; reads existing `src/decision/*` exports and `docs/pstack/UNIC_DECISION_SPEC.md` as source material)
- Produces: `docs/pstack/UNIC_DECISION_GUIDE.md` referenced by TASK-005's config comments and consistency tests.

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: facts about the model come from the user (LOCAL, JEV/Lava tech, NOT an LLM, OpenAI-compatible, extremely fast, near-zero cost). Protocol/checkpoint facts come from `docs/pstack/UNIC_DECISION_SPEC.md` + `src/decision/client.js` DEFAULT_CHECKPOINTS. Do NOT invent latency numbers or cost figures — describe qualitatively or mark unmeasured.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec001-2
SUMMARY: Wrote docs/pstack/UNIC_DECISION_GUIDE.md — a first-class guide covering the local Lava/JEV (not-an-LLM) identity, checkpoint table + deterministic language routing, the data-only typed tool_calls contract, the decisionPlane config block, env-only auth indirection, curl/Node/installed-adapter usage, and cross-engine binding notes — plus a "Decision plane" pointer section in docs/GATEWAY.md and a new consistency test locking signatures, checkpoints, and secret-free content.
TEST_PLAN_FOLLOWED: task §Test Cases — all 4 cases implemented in tests/consistency/unicDecisionGuide.test.js (case 4 verified by re-running docRegistry.test.js)
FILES_CHANGED:
  - docs/pstack/UNIC_DECISION_GUIDE.md: new guide (284 lines)
  - docs/GATEWAY.md: new §8 "Decision plane (unic-decision)" pointer section
  - tests/consistency/unicDecisionGuide.test.js: new — 18 tests across existence/identity, verbatim exported signatures (balanced-paren extraction vs src/decision/*), all three checkpoints, no-literal-secret regexes, curl+Node examples, cross-engine binding
TESTS_ADDED:
  - tests/consistency/unicDecisionGuide.test.js: guide exists; NOT-an-LLM/JEV/Lava/typed-decision identity; spec+client links; 6 signature-parity tests; 3 checkpoint tests; 3 secret-scan tests; curl/Node/cross-engine example tests
RED_OUTPUT: |
  FAIL tests/consistency/unicDecisionGuide.test.js (18 failed)
  Error: ENOENT: no such file or directory, open '.../docs/pstack/UNIC_DECISION_GUIDE.md'
  Test Files 1 failed (1) — Tests 18 failed (18)
VERIFICATION:
  command: vitest run tests/consistency/unicDecisionGuide.test.js tests/consistency/docRegistry.test.js && node scripts/docs/render-instructions.mjs --check
  result: 32 pass / 0 fail / render-check exit 0
  output_excerpt: |
    ✓ tests/consistency/unicDecisionGuide.test.js (18 tests) 3ms
    ✓ tests/consistency/docRegistry.test.js (14 tests) 112ms
    Test Files  2 passed (2)
    Tests  32 passed (32)
    RENDER_EXIT=0
ISSUES: Worktree lacked gitignored install-time artifacts (CLAUDE.md, AGENTS.md, .omp/, .ukit/, .codex/, docs/WORKLOG_ARCHIVE.md) so docRegistry + render:check initially failed environmentally; resolved by running render-instructions.mjs and copying install artifacts from main — all gitignored, zero diff impact. Note: worktree has no node_modules; vitest ran via main repo binary (../../node_modules/.bin/vitest).
HANDOFF_TO_REVIEWER: yes — handoff mode, STATUS DONE
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: unic/unic-smart
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/consistency/unicDecisionGuide.test.js tests/consistency/docRegistry.test.js && yarn docs:render:check
  result: 32 pass / 0 fail; render:check exit 0 — first rerun failed with "DRIFT AGENTS.md/CLAUDE.md" on gitignored install artifacts (environmental, executor documented same pattern in ISSUES); re-rendered via scripts/docs/render-instructions.mjs --write, recheck exit 0, git status clean
TEST_PLAN_COVERAGE: all-followed — cases 1-4 implemented with real assertions; RED_OUTPUT contains genuine pre-implementation failure (ENOENT + 18 failed), not a bare claim
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - scripts/docs/render-instructions.mjs --check (task verification command) fails on stale gitignored CLAUDE.md/AGENTS.md in any checkout — pre-existing environmental sensitivity, not introduced by this diff; consider making --check print "run yarn docs:render to fix" alongside DRIFT lines
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Model isolation — executor self-reports devin/swe-2, reviewer unic/unic-smart; single-model host covered by human-approved Model-Tier Guard Override (PLAN.md 2026-09-24): executor model unverified — human, please confirm before merge. Content audit passed: all 6 cited signatures verified against src/decision/{client,protocol,preflight}.js; language-routing rules match classifyLanguage implementation exactly (non-ASCII→multilingual, no-letters→unknown); config defaults match source (timeoutMs 5000, breaker 3/30000, maxEnumLabels 11, preflightRequired true); adapter flags --health-probe/--fixture/--root exist; resolveGatewayBaseUrl/ApiKey exist in gatewayProbe.js; no literal secrets in diff.

OVERRIDE_APPROVED_BY: human (2026-09-24) — single-model host; reviewer==executor unavoidable; see PLAN.md ## Model-Tier Guard Override
