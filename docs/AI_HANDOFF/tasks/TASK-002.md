# TASK-002 — M07 decision protocol, state packet, and typed client

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (M07 layering, step 1)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002, FR-003, FR-004; §6 API contract; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Build the pure, offline-testable typed-decision core: question encoders, bounded/redacted state packet, checkpoint+language routing, and the OpenAI-compatible `/v1/chat/completions` client with typed outcomes, timeout, and circuit breaker. No route wiring yet.

## Target Files

- `src/decision/protocol.js` (new) — `encodeQuestion`, `encodeBatch`, `parseBatchResponse`, `classifyLanguage`; `tool_calls` are data only — never dispatched.
- `src/decision/statePacket.js` (new) — `buildStatePacket`, `estimateTokens`, `assertStateBudget`, `redactStatePacket` (sensitive-value gate before serialization).
- `src/decision/client.js` (new) — `createDecisionClient({config, transport, now})` → `{requestBatch, healthProbe, circuitState}`; endpoint via `resolveGatewayBaseUrl`/`resolveGatewayApiKey`; auth header by key source; checkpoint resolution; typed outcomes; bounded retry; circuit breaker.

## Progress

<!-- milestone entries appended by executor -->
- 2026-09-24T00:42:07+0700 · milestone: green — protocol/statePacket/client implemented · last-green: yarn test tests/decision/{protocol,statePacket,client}.test.js → 39/39 pass · files: src/decision/protocol.js, src/decision/statePacket.js, src/decision/client.js, tests/decision/protocol.test.js, tests/decision/statePacket.test.js, tests/decision/client.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | encode 3-question batch → fake transport → parse | `status:'accepted'`, normalized answers `{decisionKey,kind,value,probabilities,calibration,validationStatus:'valid'}` | fixture response with `tool_calls` |
| 2 | edge (malformed) | response with bad-JSON args, duplicate name, out-of-enum label | those answers `validationStatus:'invalid'` w/ `fallbackCode`, batch `status:'partial'`; zero dispatch | malformed fixture |
| 3 | edge (boundary) | state packet at exactly 1024 vs 1025 tokens (multilingual) | 1024 passes; 1025 → `state-too-large` | sized fixture |
| 4 | edge (language) | Vietnamese diacritics / mixed / all-English / unclassifiable state | VI/mixed→`laya-multilingual`; proven-English→`laya`; unclassifiable→`auto`; English checkpoint NEVER gets VI | 4 state fixtures |
| 5 | edge (fault) | transport timeout then repeated failures | `timeout` outcome; after bounded failures circuit opens → `unavailable` without new calls | fake transport failing |
| 6 | edge (security) | secret-shaped value in state | `blocked-sensitive`, no request emitted | state with `sk-…`-like field |
| 7 | edge (auth) | key source `ANTHROPIC_AUTH_TOKEN` vs `ANTHROPIC_API_KEY` | `Authorization: Bearer` vs `x-api-key` header | env fixture |

## Test Files

- `tests/decision/protocol.test.js` (new)
- `tests/decision/statePacket.test.js` (new)
- `tests/decision/client.test.js` (new)

## Verification Commands

```bash
yarn test tests/decision/protocol.test.js tests/decision/statePacket.test.js tests/decision/client.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS offline (fake transport; no network).
- [ ] `tool_calls` never executed/fed back (asserted).
- [ ] No literal credentials; auth via env indirection only.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (consumes `decisionPlane` config block)

## Interfaces

- Consumes: `resolveGatewayBaseUrl({projectRoot,homeDir,env})`, `resolveGatewayApiKey({projectRoot,homeDir,env})` from `src/core/gatewayProbe.js`; `config.decisionPlane` from TASK-001.
- Produces: `encodeQuestion({decisionKey,kind,instruction,candidates})`, `encodeBatch({model,statePacket,questions})`, `parseBatchResponse(response,questions)→DecisionBatchResult`, `classifyLanguage(text)→'english'|'multilingual'|'unknown'`, `buildStatePacket(fields)`, `assertStateBudget(packet,languageClass)`, `createDecisionClient({config,transport,now})→{requestBatch(batch),healthProbe(),circuitState()}`, `resolveCheckpoint(languageClass,config)`.

---

## Discussion

(chưa có comment)

---

## Executor Report

EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:W2T002 (feature-implementer)
SUMMARY: Implemented the M07 typed-decision core: `src/decision/protocol.js` (encodeQuestion/encodeBatch/parseBatchResponse/classifyLanguage — tool_calls parsed as data, never dispatched), `src/decision/statePacket.js` (C13 packet builder, deterministic estimator + byte backstop, 1024/512 budget gate, pre-serialization sensitive-value gate via `sensitiveValueScanner`), `src/decision/client.js` (`createDecisionClient` + `resolveCheckpoint`; gatewayProbe env-indirection endpoint/auth, Bearer vs x-api-key by key source, deadline abort, one bounded transient retry, failureThreshold/cooldownMs circuit breaker, healthProbe).
TEST_PLAN_FOLLOWED: task §Test Cases — all 7 rows covered across the 3 test files.
FILES_CHANGED:
  - src/decision/protocol.js: new — question encoders, batch encoder, response parser, language classifier
  - src/decision/statePacket.js: new — buildStatePacket/serializeStatePacket/estimateTokens/assertStateBudget/redactStatePacket
  - src/decision/client.js: new — createDecisionClient/resolveCheckpoint
  - tests/decision/protocol.test.js: new (14 tests)
  - tests/decision/statePacket.test.js: new (11 tests)
  - tests/decision/client.test.js: new (14 tests)
TESTS_ADDED:
  - tests/decision/protocol.test.js: encode choice/noul/score, encodeBatch body, accepted parse, malformed/duplicate/out-of-enum partial, missing-answer, abstained, malformed envelope, hostile-name no-dispatch, classifyLanguage VI/mixed/EN/unknown
  - tests/decision/statePacket.test.js: whitelist build, deterministic serialization, 1024/1025-token boundary, 512 English budget, unknown→multilingual budget, blocked-sensitive, gate-disable
  - tests/decision/client.test.js: accepted batch POST shape, VI→multilingual checkpoint, timeout, circuit open/half-open, blocked-sensitive pre-transport, state-too-large pre-transport, transient retry, endpoint-unconfigured, disabled plane, Bearer vs x-api-key, healthProbe
RED_OUTPUT: |
   FAIL  tests/decision/protocol.test.js [ tests/decision/protocol.test.js ]
   FAIL  tests/decision/statePacket.test.js [ tests/decision/statePacket.test.js ]
   FAIL  tests/decision/client.test.js [ tests/decision/client.test.js ]
  Error: Failed to load url ../../src/decision/protocol.js ... Does the file exist?
   Test Files  3 failed (3)
        Tests  no tests
VERIFICATION:
  command: yarn test tests/decision/protocol.test.js tests/decision/statePacket.test.js tests/decision/client.test.js
  result: 39 pass / 0 fail / exit 0
  output_excerpt: |
     ✓ tests/decision/protocol.test.js (14 tests) 5ms
     ✓ tests/decision/statePacket.test.js (11 tests) 5ms
     ✓ tests/decision/client.test.js (14 tests) 43ms
     Test Files  3 passed (3)
          Tests  39 passed (39)
  Done in 0.63s.
ISSUES: none — note: worktree needed `node_modules` symlink to repo root for `yarn test` (vitest binary); untracked, not committed.
STATUS: PASS
HANDOFF_TO_REVIEWER: yes — per wave-2 pipeline
NEXT: ready for review

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn test tests/decision/protocol.test.js tests/decision/statePacket.test.js tests/decision/client.test.js
  result: 39 pass / 0 fail
TEST_PLAN_COVERAGE: all-followed — 7/7 rows: happy batch parse, malformed/duplicate/out-of-enum partial, 1024/1025 boundary, VI/mixed/EN/unknown language routing, timeout+circuit-open, blocked-sensitive, Bearer vs x-api-key. RED_OUTPUT is real (module-not-found failures pre-implementation).
FINDINGS:
  critical: none
  important: none
  minor:
    - file: src/decision/client.js:~270 — `deadlineMs` is applied per-attempt (each `postWithDeadline` gets a fresh full deadline), so a retried transient failure can spend up to 2×deadlineMs total. Spec FR-003 "within deadlineMs" arguably means a total budget; bounded so not a hang risk, but tighten to a shared deadline if the spec is read strictly.
    - file: src/decision/statePacket.js:~33 — `sanitizeValue` truncates strings (64/280 chars) before `redactStatePacket` scans; a secret split by truncation could evade pattern detection. Fail-safe direction (less data leaves), and whitelisted-field drop already removes non-C13 keys, but worth noting for the wiring task.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: tool_calls are data-only (hostile-name test proves no dispatch); auth via env indirection only; sensitive gate runs pre-transport (0 transport calls asserted). Executor model equals reviewer model — covered by Model-Tier Guard Override below.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
REASON: single-model harness (devin/swe-2 only); override approved by human 2026-09-23 for cycle C52
