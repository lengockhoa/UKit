# TASK-010 — gatewayProbe: surface HTTP error-body message in probe failures

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2/§3 (TASK-010 row, "Error-body surfacing")

## Goal

When a probe request gets a non-OK HTTP response, capture the response body's error message (live 2026-09-16 evidence: HTTP 404 + `{"error":{"message":"No active credentials for provider: anthropic",...}}` from the UNIC gateway) and surface it through `probeGateway`'s hint lines. Today doctor prints only `error=HTTP 404`, hiding the operator-actionable cause.

## Target Files

- `src/core/gatewayProbe.js` — in `runStreamingProbe` and `runNonStreamingProbe`: on `!response?.ok`, read the body text (bounded), extract `JSON.parse(...).error.message`, add additive `errorDetail` field to the failure result; in `probeGateway`, fold `errorDetail` into the matching streaming/non-streaming hint lines.
- `tests/core/gatewayProbe.test.js` — extend with the cases below (reuse `makeStreamFromChunks`/`makeSingleChunkStream`/`makeHeaders`; failure-response fakes need a `body` stream since the fix reads it).

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format:

  - <ISO-8601 local timestamp> · milestone: <name> · last-green: <what passed> · files: <paths> · drift: none|<reason>
-->

- (executor appends milestone entries here)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | `nonStreaming HTTP 404 + credential-flap body → errorDetail surfaces in hints` | RED before fix. GREEN: `result.nonStreaming.errorDetail === 'No active credentials for provider: anthropic'`; a non-streaming hint contains that string; `verdict === 'fail'`; `nonStreaming.error` stays `'HTTP 404'` | fake fetch: `{ ok:false, status:404, headers, body: makeSingleChunkStream(JSON.stringify({error:{message:'No active credentials for provider: anthropic',type:'invalid_request_error',code:'model_not_found'}})) }` |
| 2 | happy | `streaming 404 + JSON error body → streaming hint carries the message` | `result.streaming.errorDetail` set from the body; the streaming hint contains it; `streaming.error === 'HTTP 404'` | fake fetch: streaming request answered `{ ok:false, status:404 }` with the JSON error body |
| 3 | edge (malformed input) | `502 + non-JSON HTML body → no crash, errorDetail unset` | `errorDetail == null`, hint falls back to today's wording (`HTTP 502`), no exception escapes | fake fetch: `{ ok:false, status:502, body: makeSingleChunkStream('<html>bad gateway</html>') }` |
| 4 | edge (boundary) | `error message longer than 300 chars → errorDetail truncated to 300` | `errorDetail.length === 300` | JSON body whose `error.message` is 500 chars |
| 5 | happy (unchanged) | extend existing `healthy gateway → verdict pass` with `errorDetail` assertions | both probes `errorDetail == null`; existing `hints == []` assertion still passes | existing `makeFetchOk` helper |

## Test Files

- `tests/core/gatewayProbe.test.js` — all cases above.

## Verification Commands

```bash
yarn vitest run tests/core/gatewayProbe.test.js
```

No lint/typecheck script exists in package.json — N/A (see PLAN §5).

## Acceptance Criteria

- [ ] All §Test Cases PASS (case 1 shown RED first, paste output in Executor Report).
- [ ] `error` string format stays exactly `HTTP <status>` — no existing assertion breaks.
- [ ] `errorDetail` present only on failures with a parsable error message; success results unchanged.
- [ ] Hints mention `docs/GATEWAY.md` as before; no doctor.js edit in this task.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `probeGateway` result sub-objects gain optional `errorDetail: string|null` (streaming + nonStreaming); hint lines may contain the gateway error message. TASK-012 documents this output; nothing consumes it programmatically.

---

## Discussion

### 2026-09-16 · planner · bao-opus
Design note: `errorDetail` is additive on purpose — rewriting `error` to embed the body message would mutate a string that existing hints/tests reason about. Bounded read + 300-char cap keeps a giant HTML error page from flooding the doctor output. Do NOT touch `src/cli/commands/doctor.js` (owned by TASK-011) — the existing `error=${...}` labels plus hints already print everything once `errorDetail` exists.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này (gồm EXECUTOR_TOOL/EXECUTOR_MODEL/RED_OUTPUT + verification output).
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
