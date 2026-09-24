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

<!-- milestone entries per template format -->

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
