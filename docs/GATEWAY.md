# Gateway Requirements

Audience: operators of any LLM gateway, proxy, or MITM-style interceptor that sits in front of
Claude Code's `ANTHROPIC_BASE_URL`. UKit applies two resilience env defaults
(`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'` and `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'`)
inside the project's `.claude/settings.json` whenever `ANTHROPIC_BASE_URL` is non-empty —
i.e. whenever Claude Code is pointed at anything other than the official Anthropic endpoint.
This document states the contract the gateway must honour so those defaults actually help and
so `ukit doctor --gateway` reports a healthy `pass` verdict.

If you run Claude Code against the **official Anthropic endpoint** directly (no proxy, no
gateway, no `ANTHROPIC_BASE_URL` override), the two managed keys are **safe no-ops** — the
endpoint already satisfies all three requirements below, and `CLAUDE_STREAM_IDLE_TIMEOUT_MS`
just relaxes Claude Code's own internal watchdog rather than changing anything the upstream
sees. The keys only matter when an intermediary is in the path.

## 1. Streaming responses must be relayed incrementally (no full-response buffering)

SSE pings and bytes must arrive incrementally as the upstream produces them; the proxy MUST
NOT buffer the full response before forwarding. Buffering is the exact failure mode that
produces the user's reported 300-second stall — Claude Code's internal stream watchdog aborts
the request long before a buffered gateway finishes assembling the response.

Concrete test: a `stream: true` request to `/v1/messages` must produce **more than one
readable chunk** on the client side, with each chunk carrying one or two SSE `data:` frames.
A single chunk that already contains every event the upstream will send is the buffering
signature. UKit's `probeGateway` (see §5) flags this as `streaming.buffered: true` and prints
a ✗ line naming `CLAUDE_STREAM_IDLE_TIMEOUT_MS` as the client-side fallback.

This applies to all relays — including any "transparent" caching layer, request
coalescing/shaping buffer, or response-size-thresholded flush policy. Tunables like NGINX
`proxy_buffering`, Envoy `buffered_body_timeout`, HAProxy `option httpbuffer`, and similar
must be set to disable buffering on the streaming path.

## 2. Idle streams must stay alive for at least 600 seconds

A long-running stream (Claude Code is interactive; a stream can legitimately sit idle
between tool calls, between assistant turns, or while the upstream model is thinking) must
not be killed by the proxy's idle timeout under 600 seconds. UKit raises Claude Code's
internal watchdog to match via `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'`; if your proxy kills
the upstream connection sooner than that, the watchdog is irrelevant and the user's turn
ends with a `StreamIdleTimeoutError`.

Concrete test: a stream that emits no bytes for 590 seconds (well under the watchdog, well
over a typical 60-120 second proxy idle default) must still be deliverable when the next
event arrives. Idle timers at 30, 60, 120, or 300 seconds are too short.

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
- **Request identifier**: the response must carry a `request-id` header (or the alias
  `anthropic-request-id`). This is how Claude Code correlates the response with the
  request that produced it, and how `ukit doctor --gateway` detects the malformed-body
  failure mode above.

UKit disables the non-streaming fallback by default via
`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'` so this path is rarely used on a healthy
gateway, but a gateway that gets it wrong will silently break the fallback when streaming
ever does time out.

## 4. Client-side knobs

| Knob | Where | Purpose | When it matters |
|------|-------|---------|-----------------|
| `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'` | Project `.claude/settings.json` `env` | Disable Claude Code's non-streaming fallback so the client stays on the streaming path even when the gateway returns a malformed non-streaming response. Safe no-op on the official Anthropic endpoint (no fallback would have triggered there). | Whenever `ANTHROPIC_BASE_URL` is set. |
| `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'` | Project `.claude/settings.json` `env` | Raise Claude Code's internal stream-idle watchdog from its default to 10 minutes so long pauses between events don't trip the watchdog. Safe no-op on the official Anthropic endpoint (the endpoint already satisfies §2). | Whenever `ANTHROPIC_BASE_URL` is set. |
| `ukit doctor --gateway` | CLI | Live self-test of the three requirements above against the gateway currently configured for the project. Resolves `ANTHROPIC_BASE_URL` in the same order `ukit install` uses (env → project `.claude/settings.json` → home `~/.claude/settings.json`), then posts one tiny streaming and one tiny non-streaming probe. Prints `✓`/`✗` per requirement with the offending env key + this doc on failure. **Advisory only** — does NOT change `process.exitCode`, so scripted `ukit doctor` runs (CI, `yarn doctor`) stay hermetic. | Whenever you want to confirm a gateway satisfies the three requirements above. |

The two env keys are written only when no user-set value already lives in the project's
`.claude/settings.json` env block (`applied` = UKit wrote them; `unchanged` = UKit found them
already at the managed value; `skipped` = the user owns a non-default value and UKit left it
alone). Re-running `ukit install` is a no-op once the keys are in place. `ukit uninstall`
deliberately leaves these inert defaults in place — restoring a non-gateway project does
not require cleaning them up, because they are safe no-ops on the official Anthropic endpoint.

## 5. Verifying your gateway

```bash
ukit doctor --gateway
```

The probe is live-network and advisory. It prints one line per requirement:

- `✓ streaming: ...` — incrementing chunks, ≥1 SSE event, first event ≤ budget. The watchdog
  in §2 is exercised implicitly by the probe timeout (30 s default).
- `✓ non-streaming: real Anthropic Message with request-id` — body shape + header both pass.
- `✗ ...` with a fix line naming the offending env key and this doc — see §1–§3 above for
  the underlying requirement.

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
path `templates/docs/PROMPT_CACHING` (reported as `temp...NG(len=29)`). A second block the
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
