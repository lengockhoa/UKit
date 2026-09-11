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

(chưa thực hiện)

---

## Reviewer Verdict

(chưa review)
