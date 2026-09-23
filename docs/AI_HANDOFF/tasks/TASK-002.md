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
