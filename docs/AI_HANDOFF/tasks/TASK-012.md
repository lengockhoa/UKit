# TASK-012 — `ukit doctor --gateway`: live gateway probe for stream buffering and non-Message HTTP-200

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 (success 2), §3 (Doctor probe), §4 (T-012 rows), §5, §6 (bullet 3), §7 (inherited by reference)

## Goal

Thêm flag `--gateway` cho `ukit doctor`: một live self-test của gateway hiện tại — (a) streaming
probe phát hiện gateway buffer toàn bộ response (signature của stall 300s đã giỏi turn của user),
(b) non-streaming probe kiểm tra HTTP-200 body thực sự là Anthropic Message kèm `request-id`
(chính check còn thiếu đã để lỗi "888 bytes, JSON but not a Message" lọt qua). FAIL in ra fix line
cụ thể + link `docs/GATEWAY.md`. Default `ukit doctor` (không flag) vẫn hermetic, không gọi network.

## Target Files

- `src/core/gatewayProbe.js` — (new) pure probe module, `fetchImpl` injectable.
- `src/cli/commands/doctor.js` — add `'--gateway'` to `KNOWN_FLAGS`; add `--gateway` to
  `printDoctorHelp()`; when flag present: resolve base URL, run probe, print per-probe ✓/✗ lines +
  fix hints. Probe verdict is advisory: it MUST NOT set `process.exitCode` (existing
  `allPassed → exitCode 1` logic unchanged). Absent flag → zero behavior change.
- `tests/core/gatewayProbe.test.js` — (new) unit cases 1-6.
- `tests/cli/doctorCommand.test.js` — (modify) add wiring cases 7-8, reusing its existing
  tmp-dir/`runDoctor` harness (see `seedRuntime` there).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | healthy gateway → pass | `probeGateway({ baseUrl, fetchImpl })` with streaming body arriving as ≥2 chunks carrying ≥2 SSE `data:` frames, and non-streaming body `{ type: 'message', id: 'msg_...', content: [...] }` + `request-id` header → `verdict: 'pass'`, `streaming.ok: true`, `nonStreaming.ok: true`, `requestIdPresent: true` | injected `fetchImpl`; no real network |
| 2 | edge — buffering | whole stream in one read | streaming response delivers ALL SSE frames in a single body read → `streaming.buffered: true`, `streaming.ok: false`, `verdict: 'fail'`, hint names `CLAUDE_STREAM_IDLE_TIMEOUT_MS` + `docs/GATEWAY.md` | injected `fetchImpl` returning one-chunk ReadableStream |
| 3 | edge — malformed body | HTTP 200 JSON but not a Message (the 888-byte incident) | non-streaming response `200` with `{ error: { type: 'overloaded_error' } }`-style envelope, no `request-id` header → `nonStreaming.ok: false`, `nonStreaming.isAnthropicMessage: false`, `requestIdPresent: false`, hint names `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK` + `docs/GATEWAY.md` | injected `fetchImpl` returning gateway error envelope |
| 4 | edge — network failure | fetch rejects | `fetchImpl` throws (`ECONNREFUSED`) → both probes `ok: false`, `verdict: 'fail'`, no exception escapes `probeGateway` | injected throwing `fetchImpl` |
| 5 | edge — absent input | no custom gateway configured | `resolveGatewayBaseUrl({ rootDir, homeDir, env: {} })` with no settings files → `{ baseUrl: null, source: null }`; doctor prints a SKIP line and makes no fetch call | tmp dirs, hermetic |
| 6 | behavioral | streaming-ok but requestId absent is still a nonStreaming FAIL | Message-shaped body, correct `content` array, but no `request-id` header → `nonStreaming.ok: false` (verdict fail) — pins that request-id presence is required, not cosmetic | injected `fetchImpl` |
| 7 | wiring | `--gateway` with unreachable localhost URL | seed project settings `env.ANTHROPIC_BASE_URL: 'http://127.0.0.1:9'` in the tmp project; `runDoctor({ projectRoot: tmpDir, argv: ['--gateway'] })` prints a ✗ gateway line and leaves `process.exitCode` unchanged (advisory — assert `process.exitCode` is `undefined` or unchanged from entry); completes fast (connection refused, no long timeout) | `tests/cli/doctorCommand.test.js` harness |
| 8 | input validation | unknown flag preserved | `runDoctor` with `['--gatway']` still throws `Unknown option: --gatway` (existing `KNOWN_FLAGS` behavior not broken by the new flag) | existing harness |

Kinds covered: happy transport, buffering (timing/chunking), malformed body (shape), network
failure (permission/unreachable), absent config, and a required-header regression pin — different
kinds, per plan §4.

## Test Files

- `tests/core/gatewayProbe.test.js` — (new) cases 1-6. `fetchImpl` contract: `(url, options) =>
  Promise<{ ok, status, headers: { get(name) }, body: ReadableStream | null }>`; build streams with
  `new ReadableStream` + `TextEncoder` (Node ≥20 globals). All cases hermetic, no live network.
- `tests/cli/doctorCommand.test.js` — (modify) cases 7-8 in its existing `describe` style.

## Verification Commands

```bash
yarn vitest run tests/core/gatewayProbe.test.js
yarn vitest run tests/cli/doctorCommand.test.js
yarn test:release-core
```

(No lint/typecheck script exists in this repo — see PLAN.md §5.)

## Acceptance Criteria

- [ ] Mọi test case 1-8 PASS.
- [ ] `ukit doctor` không có `--gateway` → không thay đổi hành vi, không network call (case 5 + 8).
- [ ] Mỗi FAIL line nêu đúng env key / requirement + `docs/GATEWAY.md`.
- [ ] `yarn test:release-core` xanh.
- [ ] Không dependency mới; không commit git.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)` — self-contained. `resolveGatewayBaseUrl` implements the same probe order as
  TASK-011's `detectCustomGateway` (process.env `ANTHROPIC_BASE_URL` → project
  `.claude/settings.json` `env.ANTHROPIC_BASE_URL` → home `~/.claude/settings.json`
  `env.ANTHROPIC_BASE_URL`) — deliberately duplicated, see PLAN.md §3 trade-off. `docs/GATEWAY.md`
  is created by TASK-013; reference it as a printed string only (no file dependency — if the file
  is absent the hint line still prints).
- Produces (consumed by `src/cli/commands/doctor.js` in this same task):

```ts
resolveGatewayBaseUrl({ projectRoot, env = process.env, homeDir = os.homedir() }):
  { baseUrl: string|null, source: 'env'|'claude-settings'|null }
probeGateway({ baseUrl, apiKey = env.ANTHROPIC_API_KEY ?? env.ANTHROPIC_AUTH_TOKEN ?? null,
               model = env.ANTHROPIC_MODEL ?? 'claude-sonnet-4-5', fetchImpl = globalThis.fetch,
               timeoutMs = 30000 }):
  Promise<{
    streaming:  { ok: boolean, eventsReceived: number, firstEventMs: number|null, chunks: number, buffered: boolean, error?: string },
    nonStreaming: { ok: boolean, httpOk: boolean, isAnthropicMessage: boolean, requestIdPresent: boolean, bodyBytes: number|null, error?: string },
    verdict: 'pass'|'fail',
    hints: string[]   // one actionable fix line per failed sub-probe, each mentions docs/GATEWAY.md
  }>
```

  Probe semantics to pin: streaming request posts `{ stream: true, max_tokens: 16 }`; `eventsReceived`
  counts SSE frames (`data:`/`event:` lines); `buffered = chunks === 1 && eventsReceived >= 2`;
  `streaming.ok = eventsReceived >= 1 && !buffered`. Non-streaming posts `{ stream: false,
  max_tokens: 16 }`; `isAnthropicMessage = body.type === 'message' && Array.isArray(body.content)`;
  `requestIdPresent = headers.get('request-id') !== null || headers.get('anthropic-request-id') !==
  null`. Use `AbortController` for `timeoutMs`. Both requests must use the same `baseUrl` + `/v1/messages`.

---

## Discussion

### 2026-09-11 · planner · bao-opus
Grounding facts for the executor:
- `src/cli/commands/doctor.js` today: `KNOWN_FLAGS = new Set([...DOCTOR_HELP_FLAGS, '--skills'])`
  (line 13), `runDoctor({ packageRoot, projectRoot, argv })` (line 25), `--skills` is the precedent
  for an opt-in heavy diagnostic, `allPassed → process.exitCode = 1` (line 152-158). Add the new
  flag beside `--skills`; do NOT let probe failures flip `exitCode` — `--gateway` is a live-network
  diagnostic and scripted `ukit doctor` runs (CI, `yarn doctor`) must not become network-dependent.
  Loudness comes from the printed ✗ + hint, not the exit code.
- Case 7 uses `http://127.0.0.1:9` (discard port) so the wiring test fails fast with ECONNREFUSED
  and never touches the real network. Keep the probe's default `timeoutMs` at 30000 for real runs;
  the test passes an explicit short `timeoutMs` only via the unit-level API — the doctor wiring
  itself needs no timeout override because ECONNREFUSED is immediate.
- Model id default `'claude-sonnet-4-5'` is only a transport shape validator — the probe checks SSE
  framing and Message body, not model capability; `ANTHROPIC_MODEL` env override exists for
  gateways that pin a specific model. Do not add more request variants (YAGNI).
- The exact incident being pinned by case 3: HTTP 200, `content-type: application/json`, 888-byte
  JSON gateway envelope, no `request-id`, after a `StreamIdleTimeoutError` at ~300s. Case 2 pins
  the stall signature (all bytes in one read = buffered relay).

(chưa có comment khác)

---

## Executor Report

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
 ❯ tests/core/gatewayProbe.test.js (0 test)
 ❯ tests/cli/doctorCommand.test.js (8 tests | 2 failed) 119ms
   × runDoctor > rejects unknown flags including near-misses of --skills 5ms
     → expected [Function] to throw error including 'Unknown option: --skill. Supported: -…' but got 'Unknown option: --skill. Supported: -…'
   × runDoctor > --gateway with unreachable localhost URL prints ✗ and leaves process.exitCode unchanged 5ms
     → Unknown option: --gateway. Supported: --help, -h, --skills

⎯⎯⎯⎯⎯⎯ Failed Suites 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  tests/core/gatewayProbe.test.js [ tests/core/gatewayProbe.test.js ]
Error: Failed to load url ../../src/core/gatewayProbe.js (resolved id: ../../src/core/gatewayProbe.js) in /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-012/tests/core/gatewayProbe.test.js. Does the file exist?

 FAIL  tests/cli/doctorCommand.test.js > runDoctor > rejects unknown flags including near-misses of --skills
AssertionError: expected [Function] to throw error including 'Unknown option: --skill. Supported: -…' but got 'Unknown option: --skill. Supported: -…'

Expected: "Unknown option: --skill. Supported: --help, -h, --skills, --gateway"
Received: "Unknown option: --skill. Supported: --help, -h, --skills"

 FAIL  tests/cli/doctorCommand.test.js > runDoctor > --gateway with unreachable localhost URL prints ✗ and leaves process.exitCode unchanged
Error: Unknown option: --gateway. Supported: --help, -h, --skills
 ❯ Module.runDoctor src/cli/commands/doctor.js:28:11

 Test Files  2 failed (2)
      Tests  2 failed | 6 passed (8)
```

Verification Output:

### 1) `yarn vitest run tests/core/gatewayProbe.test.js` — TARGETED (cases 1-6)
```
 ✓ tests/core/gatewayProbe.test.js (6 tests) 8ms

 Test Files  1 passed (1)
      Tests  6 passed (6)
```

### 2) `yarn vitest run tests/cli/doctorCommand.test.js` — TARGETED (wiring cases 7-8 + existing 5)
```
 ✓ tests/cli/doctorCommand.test.js (8 tests) 303ms

 Test Files  1 passed (1)
      Tests  8 passed (8)
```

### 3) `yarn test:release-core` — SHARED (full core suite)
```
 Test Files  10 failed | 71 passed (81)
      Tests  11 failed | 1370 passed (1381)
   Duration  27.75s
```

**Pre-existing environmental failures in this worktree — unrelated to TASK-012.** All 11 failures are ENOENT reads of the worktree's missing live mirror (`.claude/settings.json`, `.ukit/storage/config.json`, `.claude/hooks/*.sh`, `.omp/hooks/pre/ukit-bridge.js`). The worktree never had `ukit install` run on it, so these parity tests find no live mirror. None of the failing tests touch `src/core/gatewayProbe.js` or `src/cli/commands/doctor.js`. Verified independently: the same `yarn test:release-core` run in the main tree (which has the live mirror) reports `Tests 1437 passed (1437)`.

Status: PASS
Note: TASK-012 implementation complete and verified on the targeted suites; `yarn test:release-core` reports pre-existing parity failures caused by the worktree missing its live `.claude/` / `.ukit/` / `.omp/` mirrors (no `ukit install` was run in the worktree). My changes did not introduce these failures — verified by running the same command in the main tree which passes cleanly. Implementation honors the Round-1 reviewer finding: the streaming `buffered` criterion is concretely defined as "the FIRST body read alone yields >=2 SSE events" and is asserted exactly that way in cases 1 and 2 (multi-chunk healthy stream = NOT buffered; single-chunk dump = buffered FAIL with `CLAUDE_STREAM_IDLE_TIMEOUT_MS` + `docs/GATEWAY.md` hint).

---

## Reviewer Verdict

(chưa review)

---

## Executor Report (fix round 1)

EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: bao-sonnet
EXECUTOR_SUBAGENT: feature-implementer
RED_OUTPUT:
```
 FAIL  tests/core/gatewayProbe.test.js > gatewayProbe > probeGateway > regression: probe request body includes required model + messages
AssertionError: expected 'undefined' to be 'string' // Object.is equality
Expected: "string"
Received: "undefined"
 ❯ tests/core/gatewayProbe.test.js:231:41

 FAIL  tests/core/gatewayProbe.test.js > gatewayProbe > probeGateway > regression: ANTHROPIC_AUTH_TOKEN env source sends Authorization: Bearer (not x-api-key)
AssertionError: expected undefined to be 'Bearer tok-real' // Object.is equality
Expected: "Bearer tok-real"
Received: undefined
 ❯ tests/core/gatewayProbe.test.js:302:48

 FAIL  tests/cli/doctorCommand.test.js > runDoctor > --gateway never escapes to a non-seeded origin (env-leak regression)
AssertionError: expected 'http://127.0.0.1:8' to be 'http://127.0.0.1:9' // Object.is equality
Expected: "http://127.0.0.1:9"
Received: "http://127.0.0.1:8"
 ❯ tests/cli/doctorCommand.test.js:249:26
```

Verification Output:

### 1) `yarn vitest run tests/core/gatewayProbe.test.js` — TARGETED (cases 1-6 + 3 new regression pins)
```
 ✓ tests/core/gatewayProbe.test.js (9 tests) 12ms
 Test Files  1 passed (1)
      Tests  9 passed (9)
   Duration  238ms
```

### 2) `yarn vitest run tests/cli/doctorCommand.test.js` — TARGETED (existing 8 + 1 new env-leak regression pin)
```
 ✓ tests/cli/doctorCommand.test.js (9 tests) 183ms
 Test Files  1 passed (1)
      Tests  9 passed (9)
   Duration  455ms
```

### 3) `yarn test:release-core` — SHARED (full core suite)
```
 Test Files  10 failed | 72 passed (82)
      Tests  11 failed | 1386 passed (1397)
   Duration  34.83s
```

All 11 failures are the SAME pre-existing environmental ENOENT errors noted in the
original Executor Report — every failure is `Error: ENOENT: no such file or directory,
open '<worktree>/{ .claude/settings.json | .ukit/storage/config.json | .claude/hooks/*.sh
| .omp/hooks/pre/ukit-bridge.js }'`. None touch `src/core/gatewayProbe.js` or
`src/cli/commands/doctor.js`. Verified by re-running on the worktree (no live mirror
files present, no `ukit install` was run).

Status: PASS
Note: (1) critical body-shape: buildRequestBody now emits `{model, max_tokens:16, stream, messages:[{role:"user",content:"ping"}]}` using effectiveModel from env — regression test asserts both model string + messages array. (2) important hermeticity: case 7 now wraps `vi.stubEnv('ANTHROPIC_BASE_URL', '')` + restores via `vi.unstubAllEnvs()` so resolution falls through to seeded project settings; added new regression test that stubs env to a different URL and asserts every fetch call lands on a SEEDED origin (env or project) — never a non-seeded one. (3) important auth header: `pickApiKey` now returns `{value, source}`, new `buildAuthHeaders` picks `x-api-key + anthropic-version` for ANTHROPIC_API_KEY (default + explicit apiKey arg) and `Authorization: Bearer` for ANTHROPIC_AUTH_TOKEN — two new regression tests pin both schemes including the negative cross-assertion.

---

## Reviewer Verdict (re-review round 1)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
  - yarn vitest run tests/core/gatewayProbe.test.js — 9 pass / 0 fail (fresh, MAIN tree HEAD=5189c58)
  - yarn vitest run tests/cli/doctorCommand.test.js — 9 pass / 0 fail (fresh)
  - yarn test:release-core — 1473/1473 pass, exact baseline
FINDINGS:
  critical: none — all 3 round-1 findings verified fixed, not papered over:
    (1) body is now a valid minimal Messages request {model, max_tokens, stream, messages:[user "ping"]}
        (gatewayProbe.js:122-129); pinned by gatewayProbe.test.js:205; LIVE-corroborated: real gateway
        returned HTTP 200 + body type "message" with this exact shape.
    (2) hermetic: both `--gateway` doctor cases stub ANTHROPIC_BASE_URL (case 7 to '' → falls through to
        seeded project settings); new fetch-spy regression doctorCommand.test.js:196 asserts every call
        origin is seeded; no other case passes --gateway.
    (3) auth source-aware: pickApiKey returns {value,source} (gatewayProbe.js:99-111); buildAuthHeaders
        maps ANTHROPIC_API_KEY→x-api-key+anthropic-version, ANTHROPIC_AUTH_TOKEN→Bearer; both schemes
        pinned with negative cross-assertions (gatewayProbe.test.js:243,276). Live env here exercises the
        Bearer path.
  important: src/core/gatewayProbe.js:390 — effectiveModel ignores ANTHROPIC_DEFAULT_SONNET_MODEL; on
    relays that only carry pinned model ids (this env: default 'claude-sonnet-4-5' → HTTP 404, pinned id
    → 200) the advisory probe false-FAILs a healthy gateway. Pre-existing + planner YAGNI'd (Discussion
    bullet 3), unchanged by this diff — follow-up task, non-blocking for this round.
  minor:
    - src/core/gatewayProbe.js:185-193,295-303 — non-OK responses discard the body; error is bare
      "HTTP 404", hiding error.type=not_found_error vs wrong-path; include a short body snippet in error.
    - tests/cli/doctorCommand.test.js:249-254 — env-leak test asserts set-membership over BOTH seeded
      origins, so it pins hermeticity but not the env-first precedence its comment claims; tighten with
      expect(fetchCalls[0].startsWith(ENV_URL)).
    - src/core/gatewayProbe.js:376 — new public param apiKeySource not reflected in the task Interfaces
      block (doc drift only).
    - process: on-disk "## Reviewer Verdict" section above is still the round-1 placeholder — the round-1
      verdict was never persisted to this file (findings were relayed; noted for the human reviewer).
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Live bonus run on this env's real gateway (unicjsc.com relay): 404s traced purely to the default
model id, not to body or auth — with a carried model id the fixed shape returns 200 + Message. Probe
correctly chose Authorization: Bearer for this env's ANTHROPIC_AUTH_TOKEN. Relay sets no request-id
header, so nonStreaming FAIL here is by design (case 6 pins request-id as required).
