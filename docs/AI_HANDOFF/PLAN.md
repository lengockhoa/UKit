# PLAN — Cycle C11: gateway stall resilience (env defaults + doctor probe + requirements doc)

## §1 Intent

The user hit, on a GitHub PR view inside Claude Code, this exact failure: a streaming request
stalled with no bytes/SSE pings for ~300s (watchdog `StreamIdleTimeoutError`), and the one
non-streaming retry came back **HTTP 200 with an 888-byte body that was JSON but not an Anthropic
Message** (gateway error envelope, no `request-id`) — Claude Code raised
"API returned an empty or malformed response (HTTP 200)" and the turn died with no further retry.
The session's outbound endpoint is the UNIC gateway via `ANTHROPIC_BASE_URL` (unicjsc.com), which
UKit's ecosystem manages, so the user blames UKit — "Đừng để mấy lỗi kiểu này xảy ra nữa".

UKit cannot fix the remote gateway, but it owns client config and diagnostics. Success looks like:

1. UKit-managed installs that point at a custom gateway get the doc-backed resilience env keys
   written into `.claude/settings.json` automatically — without ever clobbering a user-set value
   and idempotently across reruns.
2. `ukit doctor --gateway` gives a live, actionable gateway self-test that would have flagged both
   failure modes (stream buffering/stall, non-Message HTTP-200 body) **before** work starts.
3. The gateway contract is written down (`docs/GATEWAY.md`) and the cycle is recorded as release
   2.3.16, so the next "lỗi kiểu này" has a doc to hand the gateway operator.

## §2 Scope

**In-scope**
- New `src/core/gatewayResilienceEnv.js`: custom-gateway detection (env → project settings → home
  settings probe order, same as `templates/.claude/ukit/index/unic-gateway.mjs` but generalized to
  any non-empty `ANTHROPIC_BASE_URL`, not only `unicjsc.com`) + managed-key merge with
  never-clobber ownership semantics + report formatter.
- Wiring in `src/core/runInstallPipeline.js` (post-apply step next to `repairBrokenHooks`) and one
  honest summary line in `src/cli/commands/install.js`.
- New `src/core/gatewayProbe.js` (streaming-buffering probe + non-streaming Message-shape probe,
  hermetic via injected `fetchImpl`) and `--gateway` opt-in flag in `src/cli/commands/doctor.js`.
- `docs/GATEWAY.md` (new) + release record 2.3.16 (CHANGELOG, version, worklog, status).

**Out-of-scope (this cycle)**
- `API_TIMEOUT_MS` as a third managed key — the two chosen keys address both observed failure
  modes; a third key widens the clobber surface without evidence. Recorded in GATEWAY.md as a
  manual option instead.
- Fixing the gateway itself; `ukit uninstall` cleanup of the managed env keys (install merge is
  additive and never overwrites, so leftover keys are inert defaults — noted in GATEWAY.md).
- Codex/OpenCode/omp adapters' settings files: the observed failure is a Claude Code transport
  behavior; those adapters have no equivalent env knobs verified in this cycle's research.
- Non-streaming request retry policy inside UKit (Claude Code internal, not configurable beyond
  the disable-fallback key already managed).

**CONSTRAINT honored:** all three tasks are file-disjoint → single wave (see §3).

## §3 Approach

- **Env defaults (TASK-011).** `applyGatewayResilienceEnv({ projectRoot, homeDir, env })` runs
  after `repairBrokenHooks` in `runInstallPipeline.js` (same lifecycle: post-apply, backup-first,
  never throws). Managed defaults: `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK: '1'` (routes a
  failed-stream HTTP-200-non-Message retry into the normal retry path instead of a dead end) and
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS: '600000'` (raises the event/byte idle watchdogs; CC floors
  values at 300000, so 600000 is a legal raise from the default that killed the user's turn).
  Ownership rule per key: absent → set; equal to the managed default → unchanged (idempotent);
  any other value → user-owned, skip and report. Detection probe order mirrors
  `detectUnicGateway()` (process.env → project `.claude/settings.json` env → home
  `~/.claude/settings.json` env) but fires on **any** non-empty base URL: the env keys are correct
  for every custom gateway, not just UNIC. Fail-safe: malformed settings JSON → skip with reason,
  never throw (same contract as `unic-gateway.mjs`).
- **Doctor probe (TASK-012).** `--gateway` joins `KNOWN_FLAGS` beside `--skills` (precedent for
  opt-in heavyweight diagnostics; default `ukit doctor` stays hermetic and network-free). The
  probe is a pure, testable module taking an injected `fetchImpl`: (a) streaming request with
  `stream: true` — count SSE frames and distinct body reads; all frames arriving in a single read
  = buffered (the stall signature); (b) non-streaming request — PASS only if HTTP 200 body is an
  Anthropic Message (`type === 'message'`, array `content`) **and** a `request-id` header is
  present — exactly the check whose absence produced the user's 888-byte dead end. Each FAIL
  prints an actionable fix line (which env key / which GATEWAY.md requirement). Probe verdict is
  advisory: it never flips `doctor`'s exit code (live-network diagnostic, must not break scripted
  doctor runs); it prints ✓/✗ lines like existing checks.
- **Docs + release (TASK-013).** `docs/GATEWAY.md` states the three requirements in operator
  language: relay SSE bytes/pings unmodified (no full-response buffering), keep the stream alive
  ≥600s, non-streaming route must return real Messages with `request-id`. Release 2.3.16 follows
  the C9/C10 release-task pattern (version bump + `packageVersion.test.js` assertion + changelog +
  worklog + status).
- **Trade-off — duplicated detection probe order.** TASK-011 (`detectCustomGateway`) and TASK-012
  (`resolveGatewayBaseUrl`) each implement the 3-probe read order (~25 pure lines) instead of
  sharing one module. A shared `src/core/gatewayEnv.js` would create a real cross-task dependency
  (B imports a file A creates) and force a 2-wave chain for one wave's benefit; the handoff rules
  make wave width the expensive resource. Both implementations are pure, individually tested, and
  pinned by the Interfaces blocks below; extracting the shared helper is a cheap follow-up if a
  third consumer appears. Rejected: conditioning on `unicjsc.com` only (env keys are valid for any
  gateway), and unconditional template keys in `templates/.claude/settings.json` (that file installs
  via `overwrite_with_backup`, which would clobber user-set values — precisely what this cycle must
  not do).

## §4 Test Plan

| Type | Test Name | Expected |
|------|-----------|----------|
| happy (T-011) | gateway via env → keys applied | both managed keys written into project settings `env`; pre-existing unrelated env keys preserved |
| happy (T-011) | gateway via project settings | detection fires with `source: 'claude-settings'` when env var is unset |
| edge — ownership conflict (T-011) | user-set value never clobbered | pre-set `CLAUDE_STREAM_IDLE_TIMEOUT_MS: '900000'` stays, reported in `skipped`; other key still applied |
| edge — idempotency (T-011) | second run is a no-op | rerun returns `changed: false`; file bytes identical to first run |
| edge — absent input (T-011) | no gateway → no write | report `customGateway: false`, settings file untouched |
| edge — malformed input (T-011) | corrupt settings JSON | no throw, no write, `reason` names the parse failure |
| happy (T-012) | healthy gateway passes both probes | multi-chunk SSE stream + real Message body + `request-id` → `verdict: 'pass'` |
| edge — buffering (T-012) | whole stream in one read | `streaming.buffered: true`, streaming FAIL, hint names idle-timeout key + GATEWAY.md |
| edge — malformed body (T-012) | HTTP 200 JSON but not a Message, no request-id | nonStreaming FAIL (mirrors the 888-byte incident), hint names `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK` |
| edge — network failure (T-012) | fetchImpl rejects | both probes FAIL, no exception escapes, `verdict: 'fail'` |
| behavioral (T-012) | `--gateway` with unreachable localhost URL | doctor prints ✗ gateway line, exit code unchanged (advisory) |
| input validation (T-012) | unknown flag `--gatway` | throws `Unknown option` (existing behavior preserved) |
| regression (T-013) | version gate | `tests/core/packageVersion.test.js` asserts `2.3.16`; RED before the bump |
| content (T-013) | changelog covers the cycle | `## 2.3.16` section mentions resilience env keys, `doctor --gateway`, and GATEWAY.md |
| gate (T-013) | release gate | `yarn release:verify` exits 0 |

Regression note: the incident itself is reproduced as the T-012 malformed-body edge case (HTTP 200,
JSON non-Message, no request-id) — against today's code this exact response kills the turn; the
managed `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK=1` default is the fix, and the probe test pins
the detection so a future regression in shape-checking fails loudly.

## §5 Verification

No `lint` or `typecheck` script exists in this repo's `package.json` `scripts` (verified: scripts
are `start, doctor, diff, index:*, bug:triage, skill:audit, test:artifact, test:release-core,
release:verify, test, test:watch`) — stated explicitly per plan rules; none is omitted silently.
Test stack is vitest. Per-task commands (targeted first, `test:release-core` as shared-scope
fallback — never the full suite by default):

```bash
# TASK-011
yarn vitest run tests/core/gatewayResilienceEnv.test.js
yarn vitest run tests/cli/installCommand.test.js        # wiring regression
yarn test:release-core

# TASK-012
yarn vitest run tests/core/gatewayProbe.test.js
yarn vitest run tests/cli/doctorCommand.test.js         # flag wiring + --help
yarn test:release-core

# TASK-013
yarn vitest run tests/core/packageVersion.test.js
yarn release:verify                                     # runs artifact test + core suite + pack dry-run
```

## §6 Acceptance

- [ ] `ukit install` on a custom-gateway project writes the two managed env keys, preserves
      user-set values, and is a no-op on rerun — TASK-011 (`gatewayResilienceEnv` suite green +
      `installCommand` suite green).
- [ ] Non-gateway installs write nothing — TASK-011.
- [ ] `ukit doctor --gateway` reports PASS/FAIL per probe with actionable hints and makes no
      network call unless the flag is present — TASK-012 (`gatewayProbe` + `doctorCommand` suites
      green).
- [ ] `docs/GATEWAY.md` states the three gateway requirements and links the client-side knobs —
      TASK-013 (content check).
- [ ] Release 2.3.16 recorded: version bump + changelog + worklog + status, `yarn release:verify`
      exit 0 — TASK-013.
- [ ] Full core suite green after all three tasks — each task's `yarn test:release-core` run.

## §7 Global Constraints

- Inherited by every TASK-xxx.md by reference; do not repeat inside tasks.
- Node `>=20`, ESM (`"type": "module"`); deps: runtime `yaml@^2.9` only — no new runtime deps.
- Env values written to settings.json must be strings (`'1'`, `'600000'`).
- Managed env keys are exactly: `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'`,
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'`.
- Never clobber user-set values; every rerun of install must be idempotent (byte-identical when
  nothing changed).
- Modules that read user dotfiles must never throw on malformed input (fail-safe, per
  `unic-gateway.mjs` contract).
- `ukit doctor` default run stays hermetic (no network); live probing only under `--gateway`.
- Version target this cycle: `2.3.16`; keep `package.json` + `tests/core/packageVersion.test.js` +
  `CHANGELOG.md` in sync.
- No git commits by executors (orchestrator commits in P3). Use `yarn`, not npm, for scripts.

## Planner Report
PLANNER_MODEL: bao-opus

## Planner Self-Audit
Checklist: 12/12 pass
Fixed during audit: replaced a shared-module design (which chained all tasks into 2 waves) with
file-disjoint self-contained tasks per §3 trade-off; added the malformed-settings fail-safe edge
case to TASK-011; pinned TASK-012's exit-code-advisory behavior as an explicit test case so the
expectation can fail.
Known gaps: no live round-trip against the real unicjsc.com gateway in the suite (hermetic
`fetchImpl` only) — live verification is a manual `ukit doctor --gateway` run post-release,
recorded in docs/STATUS.md by TASK-013; `API_TIMEOUT_MS` deliberately excluded (§2).

## Plan Review Log

### Round 1 — 2026-09-11 · bao-opus
REVIEWER_MODEL: bao-opus (bound to handoff.reviewer.model "unic-smart" / opus smart tier)
VERDICT: Approved
FINDINGS:
  1. [CLARITY] PLAN.md:94 + §3:59 — T-011 has no happy-path case for the 3rd detection source (gateway via home `~/.claude/settings.json` env); probe order has 3 tiers but tests cover env + project settings only. `homeDir` is injected, so this is one cheap extra row — add it when drafting TASK-011.
  2. [CLARITY] PLAN.md:66-67 — TASK-012 probe (a) criterion "all frames arriving in a single read = buffered" is ambiguous for a fake `fetchImpl`; state it concretely in the task (e.g., buffered = the first body read alone already yields >=2 SSE events) so the executor's fake stream matches the assertion.
  3. [MINOR] PLAN.md:60-61 — "any non-empty ANTHROPIC_BASE_URL" includes the official endpoint; have GATEWAY.md (TASK-013) state once that both managed keys are safe no-ops there, pre-empting the obvious operator question.
NOTES: All §5 scripts/paths verified real; §5's declared lint/typecheck absence matches package.json (scripts: start, doctor, diff, index:build/refresh/query, bug:triage, skill:audit, test:artifact, test:release-core, release:verify, test, test:watch). 15-case test plan exceeds minTestsEdgeCase=2; three tasks are file-disjoint, single-wave claim holds; API_TIMEOUT_MS exclusion is reasoned and recorded, not silent. Planner self-reports bao-opus — same model as this reviewer, which is permitted for plan review (the mustDifferFromExecutor rule binds executor↔reviewer, and no executor exists yet at this phase).
