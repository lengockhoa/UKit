# TASK-003 — Audit: core hooks/policy/doctor/security

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,c,d), FR-003; §6 row TASK-003
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit the security/policy core — `hookChainDoctor`, `permissionDoctor`,
`permissionPolicy`, `unattendedDoctor`, `repairBrokenHooks`, `sensitiveValueScanner`,
`projectImportant`, `gatewayProbe`, `gatewayResilienceEnv`, `opencodeSteer`,
`skillProfile` (11 files) — for permission bypasses, secret-scanning gaps, unsafe
defaults, network/probe hangs, and doctor misdiagnosis; fix real defects with
regression tests.

## Target Files

- `src/core/{hookChainDoctor,permissionDoctor,permissionPolicy,unattendedDoctor,repairBrokenHooks,sensitiveValueScanner,projectImportant,gatewayProbe,gatewayResilienceEnv,opencodeSteer,skillProfile}.js` — audit scope; edit only files with confirmed defects

## Progress

- 2026-09-24T09:12:00+07:00 · milestone: audit+fixes green · last-green: 184/184 tests pass across all §Verification Commands files · files: src/core/sensitiveValueScanner.js, src/core/permissionPolicy.js, src/core/gatewayProbe.js, src/core/unattendedDoctor.js, src/core/gatewayResilienceEnv.js, src/core/hookChainDoctor.js, tests/audit/hooksPolicy.test.js · drift: tests/audit/hooksPolicy.test.js is the task-designated audit suite (§Test Files), not a Target File

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `permissionPolicy` denies a command matching a deny rule even when an allow rule also matches | deny wins (fail-closed) | policy with overlapping allow+deny |
| 2 | edge (security) | `sensitiveValueScanner` flags a high-entropy/token-shaped value in scanned text and does not leak the secret itself into findings/logs | finding emitted; secret value redacted/absent in output | text containing `sk-...`-style token |
| 3 | edge (boundary/hang) | `gatewayProbe` against an unreachable/blackhole host returns within its timeout budget — no unbounded await | resolves/rejects ≤ configured timeout | probe target `10.255.255.1` or closed port |
| 4 | edge (malformed input) | `projectImportant` parser on a malformed/truncated PROJECT_IMPORTANT.md → degrades (empty allowlist or safe default), no throw | no exception; conservative behavior | truncated markdown fixture |
| 5 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/hooksPolicy.test.js` — new file for cases 1–5.
- Existing coverage: `tests/core/{permissionDoctor,permissionPolicy,unattendedDoctor,repairBrokenHooks,sensitiveValueScanner,projectImportant,gatewayProbe,gatewayResilienceEnv,opencodeSteer,skillProfile}.test.js`, `tests/cli/hookChainDoctor.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/hooksPolicy.test.js tests/core/permissionDoctor.test.js tests/core/permissionPolicy.test.js tests/core/unattendedDoctor.test.js tests/core/repairBrokenHooks.test.js tests/core/sensitiveValueScanner.test.js tests/core/projectImportant.test.js tests/core/gatewayProbe.test.js tests/core/gatewayResilienceEnv.test.js tests/core/opencodeSteer.test.js tests/core/skillProfile.test.js tests/cli/hookChainDoctor.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5).

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan.
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`
- Produces: `scanForSensitiveValues`, permission-decision and doctor-report shapes consumed by `template_project/.claude/hooks/*.sh` and `src/cli/commands/doctor.js` — must remain stable.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Security-sensitive lane: fail-closed is the correct default for every policy decision —
any "allow on error" path is a defect by definition. `projectImportant` was a BUG-C23-04
fix site (import-time exit timer removed) — confirm no residual timer/arming logic.
`sensitiveValueScanner` also had a recent fix; check bound limits on scan input.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:Exec003 (feature-implementer)
- Status: PASS

### Per-file findings (FR-001 — all 11 files read)

| File | Verdict | Notes |
|------|---------|-------|
| `hookChainDoctor.js` | 1 defect fixed (D7) | `inspectHookChainHealth({})` threw `TypeError` on missing `projectRoot` — violates the file's own "never fatal" posture. Bounded reads/rows/files verified sound; hostile-telemetry handling (corrupt lines, malformed script entries) verified. |
| `permissionDoctor.js` | clean | deny-loss correctly restricted to enforced hosts; prompt counting already covers `prompt`+`ask`; compile errors captured per-host; opencode steer advisory-only. `ompPath` param is unused (interface-stable, harmless). |
| `permissionPolicy.js` | 1 defect fixed (D2) | non-array `surfaces.deny/allow/ask/protect` miscompiled (string → per-char rules) or threw bare `TypeError` — now fails closed with `UKIT_EPOLICY`. Tier precedence (deny>allow, hard-deny>all) verified correct. |
| `unattendedDoctor.js` | 1 defect fixed (D5) | `promptPolicyCount` counted only `'prompt'`; `'ask'` dead-ends identically under unattended (bridge converts ask→block) and `permissionDoctor` already counts both — fail-open gap closed. |
| `repairBrokenHooks.js` | clean | detection is deliberately quoted-key-only (prose FP guard); sibling-window + backup-then-write verified; script files never deleted. Known limitation noted: unquoted `hookSpecificOutput:` keys are not detected — accepted design trade-off, not changed. |
| `sensitiveValueScanner.js` | 1 defect fixed (D1) | `SHA256_HEX_RE` accepts uppercase digests but `sha256()` emits lowercase → uppercase config digests silently failed to allowlist. Normalized to lowercase in both `loadSensitiveAllowlist` and `scanText`. Leak-safety contract (labels only) verified. |
| `projectImportant.js` | clean | strict incremental UTF-8 decoder, O_NOFOLLOW open, 6000-cp bound, secret gate on injected body — all verified. `settingsWired` index-0 assertion is deliberate (commit ebbcfbb0, C20). No residual import-time timer (BUG-C23-04 confirmed clean). |
| `gatewayProbe.js` | 2 defects fixed (D3a, D3b) | `probeGateway` threw `TypeError` on non-string `baseUrl` despite "never propagates exceptions" contract → structured failure. `resolveGatewayApiKey` threw on `homeDir: null` despite "never throws" → guarded. Abort-bounded streaming/non-streaming probes verified; error-body read bounded at 4 KiB/300 chars. |
| `gatewayResilienceEnv.js` | 1 defect fixed (D6) | `detectCustomGatewayAsync` was a sync `Promise.resolve` wrapper (dead code — docstring claimed `applyGatewayResilienceEnv` used it, but apply called the sync detector, blocking the event loop). Now truly async via `fs.promises` and actually wired into apply. |
| `opencodeSteer.js` | clean | existsSync detection + verbatim steer message; no defects. |
| `skillProfile.js` | clean | bounded readdir/readFile, graceful skips; no defects. |

### Defects fixed (each has a RED→GREEN regression test in `tests/audit/hooksPolicy.test.js`)

- **D1** `sensitiveValueScanner`: uppercase SHA-256 allowlist digests silently unmatched → normalized lowercase.
- **D2** `permissionPolicy`: non-array surface lists miscompiled/crashed → `UKIT_EPOLICY` fail-closed.
- **D3a** `gatewayProbe.probeGateway`: non-string `baseUrl` → `TypeError` → structured `verdict:'fail'` result.
- **D3b** `gatewayProbe.resolveGatewayApiKey`: `homeDir: null` → `TypeError` → guarded tier skip.
- **D5** `unattendedDoctor`: `'ask'` approvals invisible to zero-prompt check → counted as promptable.
- **D6** `gatewayResilienceEnv`: async detector was sync-blocking dead code → real async impl wired into `applyGatewayResilienceEnv`.
- **D7** `hookChainDoctor`: missing `projectRoot` → `TypeError` → info "unknown" result.

### RED_OUTPUT (pre-fix run, 7 failed / 4 passed)

```text
 × D1 — allowlist digest case mismatch > uppercase SHA-256 digest in config still allowlists the exact value
 × D2 — malformed surface lists fail closed > non-array surfaces.deny/allow/ask throw UKIT_EPOLICY, never miscompile
 × D3 — probe contract: never propagates exceptions > probeGateway with a non-string baseUrl returns a structured failure
   TypeError: baseUrl.replace is not a function (pre-fix: TypeError on .replace)
 × D3 — probe contract: never propagates exceptions > resolveGatewayApiKey with homeDir null does not throw
   TypeError: The "path" argument must be of type string. Received null
 × D5 — unattendedDoctor counts ask as a promptable policy > approval: ask fails the zero-prompt check
   AssertionError: expected true to be false (promptCheck.passed was true)
 × D6 — applyGatewayResilienceEnv does not block the event loop > settings probes run through async fs
   AssertionError: expected false to be true (customGateway false — sync read threw, swallowed)
 × D7 — hookChainDoctor never fatal on malformed input > missing projectRoot resolves an info result
   TypeError: The "path" argument must be of type string. Received undefined
 Test Files  1 failed (1)
      Tests  7 failed | 4 passed (11)
```

### Verification Output (fresh run, post-fix)

```text
command: vitest run tests/audit/hooksPolicy.test.js tests/core/permissionDoctor.test.js
  tests/core/permissionPolicy.test.js tests/core/unattendedDoctor.test.js
  tests/core/repairBrokenHooks.test.js tests/core/sensitiveValueScanner.test.js
  tests/core/projectImportant.test.js tests/core/gatewayProbe.test.js
  tests/core/gatewayResilienceEnv.test.js tests/core/opencodeSteer.test.js
  tests/core/skillProfile.test.js tests/cli/hookChainDoctor.test.js

 ✓ tests/cli/hookChainDoctor.test.js (13 tests)
 ✓ tests/core/unattendedDoctor.test.js (17 tests)
 ✓ tests/core/repairBrokenHooks.test.js (15 tests)
 ✓ tests/core/sensitiveValueScanner.test.js (22 tests)
 ✓ tests/core/permissionPolicy.test.js (9 tests)
 ✓ tests/core/skillProfile.test.js (6 tests)
 ✓ tests/core/permissionDoctor.test.js (7 tests)
 ✓ tests/audit/hooksPolicy.test.js (11 tests)
 ✓ tests/core/opencodeSteer.test.js (4 tests)
 ✓ tests/core/projectImportant.test.js (30 tests)
 ✓ tests/core/gatewayProbe.test.js (18 tests)
 ✓ tests/core/gatewayResilienceEnv.test.js (32 tests)
 Test Files  12 passed (12)
      Tests  184 passed (184)
```

### Note

- Spec cases 1–4 implemented and passing (deny-wins precedence, secret flag+no-leak, probe timeout budget via abort-respecting fetch, malformed PROJECT_IMPORTANT.md → `invalid-utf8` no-throw).
- Engine compatibility (FR-006): no hook/mirror/agent/settings files touched; all fixes are internal to `src/core` library functions. Consumed shapes (`scanForSensitiveValues`-adjacent `scanText` result, doctor report shapes) unchanged.
- `node_modules` symlinked into the worktree for the test run only; removed before handoff.

## Reviewer Verdict

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2 (host limitation — only model available; equals EXECUTOR_MODEL, run proceeds under 'unverified' path per orchestrator ruling)
EXECUTOR_MODEL: devin/swe-2
PANEL_MEMBER: -
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: yarn vitest run tests/audit/hooksPolicy.test.js tests/core/permissionDoctor.test.js tests/core/permissionPolicy.test.js tests/core/unattendedDoctor.test.js tests/core/repairBrokenHooks.test.js tests/core/sensitiveValueScanner.test.js tests/core/projectImportant.test.js tests/core/gatewayProbe.test.js tests/core/gatewayResilienceEnv.test.js tests/core/opencodeSteer.test.js tests/core/skillProfile.test.js tests/cli/hookChainDoctor.test.js
  result: 184 pass / 0 fail (12 files, fresh reviewer run)
TEST_PLAN_COVERAGE: all-followed — spec cases 1–4 implemented with real assertions; D1–D7 regression tests each assert the fixed contract; RED_OUTPUT contains real failure output (TypeErrors + AssertionErrors), not a bare claim
FINDINGS:
  critical:
    - none
  important:
    - none
  minor:
    - executor model unverified — EXECUTOR_MODEL (devin/swe-2) equals REVIEWER_MODEL because the host only offers devin/swe-2; human confirm before merge per orchestrator ruling
    - src/core/gatewayProbe.js:521-533 — the invalid-baseUrl `failure()` object merges streaming fields (eventsReceived/firstEventMs/chunks/buffered) and non-streaming fields (httpOk/isAnthropicMessage/requestIdPresent/bodyBytes) into one shape used for both `streaming` and `nonStreaming`; harmless superset (all consumers only read ok/error/verdict here) but the two result shapes are normally distinct — acceptable, noted for future shape drift
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: All 7 fixes verified against source: D1 lowercase normalization covers both allowlist entry points; D2 validates exactly the 4 iterated surface keys and fails closed via UKIT_EPOLICY; D3a/D3b honor the never-throws contracts; D5 aligns 'ask' counting with permissionDoctor (fail-open gap closed); D6 is genuinely async (fs = node:fs/promises, test makes sync reads fatal); D7 matches the file's never-fatal posture. No regression risk: changed behavior only affects previously-crashing or silently-wrong inputs.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
