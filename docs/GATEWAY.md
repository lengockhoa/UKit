# Gateway Requirements

Audience: operators of any LLM gateway, proxy, or MITM-style interceptor that sits in front of
Claude Code's `ANTHROPIC_BASE_URL`. UKit applies two resilience env defaults
(`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='0'` and `CLAUDE_STREAM_IDLE_TIMEOUT_MS='120000'`
since 2.4.2) inside the project's `.claude/settings.json` whenever `ANTHROPIC_BASE_URL` is
non-empty — i.e. whenever Claude Code is pointed at anything other than the official Anthropic
endpoint. This document states the contract the gateway must honour so those defaults actually
help and so `ukit doctor --gateway` reports a healthy `pass` verdict.

> **2.4.2 posture flip (2026-09-16).** The 2.3.16–2.4.1 defaults (`fallback='1'`,
> `idle='600000'`) were a "wait it out" strategy: never fall back to non-streaming, wait up
> to 10 minutes for the buffered stream. Live probes of the stall-class gateway on
> 2026-09-16 proved that backwards: the gateway still buffers entire streams (23 SSE events
> delivered in ONE body read), the non-streaming route is healthy (HTTP 200 + valid
> Anthropic Message), and a silent 10-minute hang is exactly the freeze users had to
> interrupt by hand. The managed posture is now **fail fast, recover via non-streaming**:
> abort a silent stream after 2 minutes and let the healthy non-streaming route complete the
> turn. Values equal to the old shipped defaults are migrated on the next `ukit install`.

If you run Claude Code against the **official Anthropic endpoint** directly (no proxy, no
gateway, no `ANTHROPIC_BASE_URL` override), the two managed keys are **safe no-ops** — the
endpoint already satisfies all three requirements below, and `CLAUDE_STREAM_IDLE_TIMEOUT_MS`
just tunes Claude Code's own internal watchdog rather than changing anything the upstream
sees. The keys only matter when an intermediary is in the path.

## 1. Streaming responses must be relayed incrementally (no full-response buffering)

SSE pings and bytes must arrive incrementally as the upstream produces them; the proxy MUST
NOT buffer the full response before forwarding. Buffering is the exact failure mode that
produces the user's reported 300-second stall — Claude Code's internal stream watchdog aborts
the request long before a buffered gateway finishes assembling the response.

Concrete test: a `stream: true` request to `/v1/messages` must produce **more than one
readable chunk** on the client side, with each chunk carrying one or two SSE `data:` frames.
A single chunk that already contains every event the upstream will send is the buffering
signature. UKit's `probeGateway` (see §5) flags this as `streaming.buffered: true`.

**2026-09-16 live reconfirmation:** the stall-class gateway STILL fails this — a tiny
16-token probe came back as 23 SSE events in a single body read (`buffered=true`). Until the
operator fixes this, the client-side pair in §4 is what keeps the session alive: the idle
watchdog bounds the silence and the non-streaming fallback completes the turn.

This applies to all relays — including any "transparent" caching layer, request
coalescing/shaping buffer, or response-size-thresholded flush policy. Tunables like NGINX
`proxy_buffering`, Envoy `buffered_body_timeout`, HAProxy `option httpbuffer`, and similar
must be set to disable buffering on the streaming path.

## 2. Idle streams must stay alive for at least 600 seconds

A long-running stream (Claude Code is interactive; a stream can legitimately sit idle
between tool calls, between assistant turns, or while the upstream model is thinking) must
not be killed by the proxy's idle timeout under 600 seconds. UKit raises Claude Code's
internal watchdog to match; the managed value is now `CLAUDE_STREAM_IDLE_TIMEOUT_MS='120000'` (since 2.4.2, see the posture flip above; `600000` is the migrated legacy value, `src/core/gatewayResilienceEnv.js`). If your proxy kills
the upstream connection sooner than that, the watchdog is irrelevant and the user's turn
ends with a `StreamIdleTimeoutError`.

Concrete test: a stream that emits no bytes for 590 seconds must still be deliverable when
the next event arrives — do NOT kill an in-flight request server-side while the client is
still listening. Since 2.4.2 the CLIENT aborts a silent stream after
`CLAUDE_STREAM_IDLE_TIMEOUT_MS='120000'` (2 minutes) and retries via the non-streaming
route, so a proxy-side idle cut under ~2 minutes is now the failure mode that produces
duplicated generation: the client's retry re-runs the whole request after your cut.

## 3. Non-streaming responses must be real Anthropic Messages with a `request-id` header

The non-streaming code path (`stream: false` POST to `/v1/messages`) is Claude Code's
fallback when streaming fails. It is also the path that produced the user's reported 888-byte
JSON-but-not-a-Message incident: the gateway returned HTTP 200 with a JSON error envelope
(`{ error: { type: 'overloaded_error' } }`-style), no `request-id`, and Claude Code treated
it as a successful fallback. To prevent this, the gateway MUST satisfy both:

- **Body shape**: the response body must be a real Anthropic Message — i.e.
  `type === 'message'` AND `Array.isArray(content)`. A JSON error envelope, a different
  provider's shape, an HTML error page, or any other 200-OK non-Message is not acceptable
  here.
- **Request identifier** (advisory since 2026-09-16): the response SHOULD carry a
  `request-id` header (or the alias `anthropic-request-id`) so failures are correlatable.
  Live evidence: the stall-class gateway sets no request-id even on 200 + valid Message
  responses, and sessions complete fine — so `ukit doctor --gateway` reports its absence as
  an advisory hint, not a FAIL. The body-shape requirement above remains the hard gate: it
  is what catches the 888-byte error-envelope class.

The non-streaming fallback stays ENABLED by default since 2.4.2
(`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='0'`) — on a buffering gateway it is the one
request shape that reliably completes a long generation, because non-streaming POSTs have no
idle watchdog. Disable it only when your gateway's non-streaming route returns non-Message
bodies on the success path (the probe's `non-streaming` line detects exactly that).

## 4. Client-side knobs

| Knob | Where | Purpose | When it matters |
|------|-------|---------|-----------------|
| `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='0'` | Project `.claude/settings.json` `env` | Keep Claude Code's non-streaming fallback ENABLED — on a buffering gateway it is the only request shape that survives a long generation. Set it to `'1'` ONLY when the probe's non-streaming line reports a non-Message success body (the 888-byte class). Safe no-op on the official Anthropic endpoint (no fallback would have triggered there). | Whenever `ANTHROPIC_BASE_URL` is set. |
| `CLAUDE_STREAM_IDLE_TIMEOUT_MS='120000'` | Project `.claude/settings.json` `env` | Abort a silent stream after 2 minutes so the fallback retry starts while the user is still present. With the fallback enabled this turns a 10-minute silent freeze into a ≤2-minute pause plus a completing retry. Safe no-op on the official Anthropic endpoint (the endpoint already satisfies §2). | Whenever `ANTHROPIC_BASE_URL` is set. |
| `ukit doctor --gateway` | CLI | Live self-test of the requirements above against the gateway currently configured for the project. Resolves `ANTHROPIC_BASE_URL` in the same order `ukit install` uses (env → project `.claude/settings.json` → home `~/.claude/settings.json`), resolves the API key through the same order (so plain terminals probe authenticated), probes the REAL model (`ANTHROPIC_MODEL`, then the `ANTHROPIC_DEFAULT_*_MODEL` lane aliases — probing an unprovisioned default 404s with `model_not_found` on alias-based gateways), then posts one tiny streaming and one tiny non-streaming probe. Prints `✓`/`✗` per requirement with the offending env key + this doc on failure. **Advisory only** — does NOT change `process.exitCode`, so scripted `ukit doctor` runs (CI, `yarn doctor`) stay hermetic. | Whenever you want to confirm a gateway satisfies the requirements above. |

The two env keys are written only when no user-set value already lives in the project's
`.claude/settings.json` env block (`applied` = UKit wrote them; `unchanged` = UKit found them
already at the managed value; `skipped` = the user owns a non-default value and UKit left it
alone). Values equal to the 2.3.16–2.4.1 shipped defaults (`'1'` / `'600000'`) are UKit's own
earlier writes and are migrated to the current defaults on the next `ukit install` (reported
as `migrated`, backup written as usual). Re-running `ukit install` is a no-op once the keys
are in place. `ukit uninstall` deliberately leaves these inert defaults in place — restoring
a non-gateway project does not require cleaning them up, because they are safe no-ops on the
official Anthropic endpoint.

## 5. Verifying your gateway

```bash
ukit doctor --gateway
```

The probe is live-network and advisory. It prints one line per requirement:

- `✓ streaming: ...` — incrementing chunks, ≥1 SSE event, first event ≤ budget. The watchdog
  in §2 is exercised implicitly by the probe timeout (30 s default).
- `✓ non-streaming: ...` — HTTP 200 + real Anthropic Message shape. A missing `request-id`
  prints an advisory hint but still passes (§3).
- `✗ ...` with a fix line naming the offending env key and this doc — see §1–§3 above for
  the underlying requirement. Failure lines include the probed model name: a 404
  `model_not_found` / "No active credentials for provider" there means the probed model is
  not provisioned on the gateway (§4 alias resolution normally prevents this).

A `✗` is informational, not a release-blocker: it tells you exactly which requirement is
failing and what to fix, but does not flip `ukit doctor`'s exit code (so existing scripts
that run `ukit doctor` in CI keep their current contract).

## 6. Secret scanning must not false-positive on ordinary request content

Gateways that pre-screen request bodies for credentials (a "secret guard" that refuses to
forward the request when it thinks it sees a key/password) MUST NOT block on content that is
not a secret. A false positive here is worse than a missed detection of a real secret in
practice: the entire request is dropped before the provider, and because the next retry
re-sends the same conversation context, the same non-secret string re-trips the same rule —
from the user's side the session simply looks dead, with no recovery path except rewriting
unrelated content.

Observed live on 2026-09-13 (UNIC gateway, Claude Code session): a request was blocked under
the `high-entropy-string` rule, and the guard's own diagnostic — echoed back to the client as
`matched value: ...` — revealed that the offending "secret" was the ordinary repo-relative
path `docs/PROMPT_CACHING` under the pre-rename template root (reported as `temp...NG(len=29)`). A second block the
same session matched `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime`. Both are kebab/snake-case
paths with digits: high character variety, zero secret content. (An additional
`credential-assignment` match of 21 characters was reported in the same window; its exact
string was not re-verified after the session compacted, but the two proven path matches
establish the class.) The verdict was also not stable: identical context that was blocked
repeatedly passed on a later attempt with no content change on the client side.

Requirements for a gateway-side secret scanner:

- **Path-shaped strings are exempt.** A candidate containing `/` (or `\`), or matching a
  repo-relative path grammar (segment`/`segment with a known extension), is not a credential.
  Entropy scoring alone — character variety over a fixed window — misclassifies
  kebab/snake-case identifiers with digits and blocks on them.
- **Blocking is fail-visible.** The refusal must name the matched rule AND the matched value
  (the observed guard already does this — it is how the false positive above was proven and
  diagnosed; keep that behavior).
- **An allowlist exists and is honored.** Known-safe strings must be registrable (the
  observed guard advertises `SECRET_GUARD_ALLOWLIST`) so a proven false positive has a
  remedy short of editing unrelated content.
- **Verdicts are deterministic.** The same request bytes must produce the same verdict; a
  scanner that flaps makes client retries indistinguishable from real blocks and defeats
  any allowlist-based remedy.

Client-side, UKit has no knob for this and deliberately adds none: the scanner runs before
the provider boundary, so the remedy (path-shaped exemption, allowlist entry) is gateway-side
work. `ukit doctor --gateway` does not probe this requirement — doing so would require
sending a deliberately secret-shaped payload through the gateway, which is its own incident —
so §6 is contract documentation only.

## 7. Delivery-gap class: `--settings` profile files

Claude Code can be launched with an explicit settings file (`claude --settings <file>`), and
wrapper apps / profile switchers do exactly that with files under `~/.claude/profile/`. A
settings file passed via `--settings` replaces the normal settings chain for that session:
env keys that live in `~/.claude/settings.json` are NOT inherited. The delivery gap: the two
managed resilience keys (§4) are present in `~/.claude/settings.json` — so any check of that
one file looks healthy — yet are absent from the frozen process's actual environment, because
the session was launched from a profile file that predates the keys.

Observed 2026-09-16: a wrapper-app session froze mid-turn on the §1 buffering gateway even
though the resilience keys were "installed machine-wide". Two blind spots hid the gap:

- **Profile files are not `~/.claude/settings.json`.** Every profile file under
  `~/.claude/profile/` needs BOTH `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK` and
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS` in its own `env` block, or sessions launched through it run
  without the client-side defenses entirely.
- **Wrapper-app sessions are invisible to transcript-side tooling.** Sessions launched by a
  wrapper app are stored outside `~/.claude/projects`, so tooling that discovers session
  transcripts there cannot see them at all.

**Remedy:** ensure both managed keys exist, at the §4 values, in the `env` block of EVERY
profile file that can be passed via `--settings`. Since the 2026-09-16 doctor work
(TASK-011), `ukit doctor --gateway` runs a per-file **profile resilience scan** before the
live probe: `scanProfileResilienceEnv` reads every `*.json` file in `~/.claude/profile/`
(sorted, non-recursive) and reports each one in its `scanned` array as
`{ file, validJson, hasEnvBlock, missing }`; doctor prints one line per scanned file
(`✓ <path>` compliant, or `✗ <path> — missing <keys>`, with invalid JSON counted as
all-missing) plus a remedy line pointing at this document. The scan is advisory: it never
enters the doctor's pass/fail `checks` and never changes the exit code. The machine fix
applied 2026-09-16 wrote both keys into the profile files (pre-fix backup:
`~/.claude/profile/bao.json.bak-before-resilience-keys-20260916`).

### 7.1 Failure signature: HTTP 404 `model_not_found` — "No active credentials for provider: anthropic"

Verbatim gateway error body observed live on 2026-09-16 during a credential flap — HTTP 404
with an error envelope whose message line reads verbatim as below and whose code is
`model_not_found`:

```
HTTP 404 — {"error":{"message":"No active credentials for provider: anthropic","code":"model_not_found"}}
```

- **What it means:** the gateway currently has NO active upstream credential for the
  `anthropic` provider — a provider credential flap (expired/rotated/exhausted credentials on
  the operator side). It is not a client bug, and it is distinct from the §4 alias case
  (where only an unprovisioned default model name 404s while the real lane models work):
  here ANY request 404s the same way regardless of model.
- **Client-visible shape:** Claude Code surfaces it as a failed API request for the turn.
  Through `ukit doctor --gateway` (since the TASK-010 probe work), the gateway's own message
  is captured as `errorDetail` on the failed probe result and folded into the doctor hint
  line, e.g. `Non-streaming probe failed: HTTP 404 — No active credentials for provider:
  anthropic (probed model: ...) — see docs/GATEWAY.md.` The detail is truncated to 300
  characters (`ERROR_DETAIL_MAX_CHARS = 300`) so a giant HTML error page can never flood the
  output; a non-JSON error body leaves `errorDetail` unset and the hint falls back to plain
  `HTTP <status>` wording.
- **Operator action:** restore the gateway's provider credentials (re-authenticate, renew or
  top up the upstream key). Nothing client-side fixes a credential-less gateway — retrying is
  correct only after the operator restores service. Restarting the client alone is NOT the
  fix, though a session that died mid-turn still needs to be restarted (through a §7-compliant
  profile file) for its next turn.
- **Why the probe verdict `fail` is correct:** both probes receive HTTP 404, so
  `verdict: 'fail'` truthfully reports "this gateway cannot serve requests right now". The
  verdict stays advisory (§5 — no exit-code change, so scripted doctor runs keep their
  contract), but it is a real outage signal, not a false alarm.

## 8. Decision plane (`unic-decision`)

`unic-decision` is an LLM-based typed-decision service (observed model
`gpt-6-luna` on 2026-12-05; older local Lava/JEV notes are historical) served through the OpenAI-compatible `/v1/chat/completions` transport on the
UNIC provider. The decision lane resolves its own endpoint, independent of the
engine's LLM endpoint, in this order:

1. Env `UKIT_DECISION_BASE_URL` / `UKIT_DECISION_API_KEY`
   (`UKIT_DECISION_SCHEME` = `auth-token` Bearer or `api-key` x-api-key).
2. `~/.ukit/storage/gatewayDecision.json` → `{"UKIT_DECISION_BASE_URL",
   "UKIT_DECISION_API_KEY", "UKIT_DECISION_SCHEME"}` — user-level lane file
   (one `gateway<Lane>.json` per lane; field names mirror the env vars);
   seeded by `ukit install` with the full key set, edited via `ukit
   decision`, and `ukit update` never overwrites user values.
3. `~/.ukit/storage/config.json` → `{"decisionGateway": {...}}` — same
   env-style fields, second source (the lane file wins field-by-field).
4. Default `https://openai.unicjsc.com` (endpoint only). The credential has
   **no fallback**: Claude/engine credentials (`ANTHROPIC_API_KEY`/
   `ANTHROPIC_AUTH_TOKEN`) are never reused for the decision lane (3.5.40). A
   machine configured only for Claude sends zero decision requests; set
   `UKIT_DECISION_API_KEY` (or `ukit decision --key`) for the lane's gateway.

Decision requests are non-streaming single POSTs; each `tools[]` item is a
question schema (never a callable) and `choices[0].message.tool_calls` is data
only — parsed once, never dispatched. Live quirks the client handles: the
response carries an SSE `data: [DONE]` trailer (sometimes glued to the JSON
with no newline) and model answers use native arg names (`choice`/`noul`/
`score`); a `model_not_found` variant checkpoint retries once on the bare
`unic-decision` alias. See
[pstack/UNIC_DECISION_GUIDE.md](pstack/UNIC_DECISION_GUIDE.md) for checkpoints,
language routing, the typed contract, and usage examples.

Two family adapters ride the same transport: `review-verdict.mjs` (family
stage key `decisionPlane.families.review.stage` — review verdicts and
finding buckets) and `sidecar-decision.mjs`
(`decisionPlane.families.workflow.stage` — the six bounded sidecar workflow
decisions). Both inherit the global `decisionPlane.stage` (shipped `default`;
`off` is the kill switch and the absent/malformed-config fallback) unless
`decisionPlane.families.<f>.stage` overrides it. Review: verdict/bucket calls
do run (inheriting the global stage; the model answer is floor-clamped by
deterministic rules). Sidecar: `sidecar-decision.mjs` always returns the
deterministic answer at every stage, with zero transport. A gateway that
carries `unic-decision` batches needs no additional surface for either.

## 9. Owned-runner host lanes (multi-engine parity)

The agent runtime's owned runner (`src/core/agentRuntime/supervisor.js`)
executes UKit-owned child processes only — it never hijacks a host engine's
own lifecycle. The contract is primitive-level identical on all three
supported engines: Node `child_process.spawn` (detached), `kill(-pgid)` group
reaping, `kill(pid, 0)` liveness, and the durable `eventStore` journal as the
completion channel. No engine exposes a host-owned durable completion API, so
every lane reports `completionApi: 'eventStore-journal'`.

Per-host capability is reported honestly via
`runtimeSupport.buildHostCapabilityMap()` / `probeHostAdapter` in
`adapters.js`:

- `supported` — primitives present AND live host E2E evidence was explicitly
  declared (`liveHostE2E`). Never inferred from primitive presence (G-V2).
- `unsupported-probe` — the lane contract runs but live host E2E is unproven
  in this environment. The runner may launch; capability reports keep the
  evidence gap visible.
- `unsupported` — a required primitive is absent: `unknown_host`,
  `host_spawn_unavailable`, or `process_group_kill_unavailable` (win32 — the
  detached process-group kill contract is POSIX-only).

Lane selection: `spec.host` per launch → `opts.host` at supervisor creation →
ambient `detectHost()` (`UKIT_HOST`, `UKIT_AGENT_ID`, documented engine env
markers; ambiguous/absent → no lane). A lane probed `unsupported` refuses
`start()` typed with zero journal writes; the `no-lane` legacy contract is
byte-identical.
