# TASK-031 — Remove OMP payload maintenance from critical path

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 H24

## Goal
Keep `@temp-file` payload transport but eliminate synchronous stale-file sweeping and unbounded payload file work before the hook chain starts.

## Target Files
- `.omp/hooks/pre/ukit-bridge.js`, template mirror — bounded create/read and sampled cleanup.
- `.claude/ukit/runtime/hook-payload-store.mjs`, template mirror — atomic payload lifecycle.
- `tests/hooks/ompHookBridge.test.js` — slow-store/cleanup regressions.

## Test Cases (TDD)
| Type | Test | Expected |
|---|---|---|
| regression | thousands of stale temp files | request does not synchronously scan all entries |
| happy | normal inline payload | chain receives byte-equivalent JSON and cleanup is O(1) |
| edge | payload exceeds inline/arg limit | temp file transport succeeds within cap |
| edge | payload file missing/partial | classified transport failure with policy-correct response |
| security | fail-closed hook cannot read payload | block; no payload excerpt echoed |

## Test Files
- `tests/hooks/ompHookBridge.test.js`
- `tests/hooks/sensitiveDataGuard.test.js`

## Verification Commands
```bash
yarn vitest run tests/hooks/ompHookBridge.test.js tests/hooks/sensitiveDataGuard.test.js
```
Lint/typecheck: N/A.

## Acceptance Criteria
- [x] Critical path performs O(1) payload-file operations.
- [x] Cleanup is sampled/bounded and outside the active chain budget.
- [x] Files are owner-only and removed after use where safe.

## Dependencies
- TASK-014, TASK-016, TASK-018

## Interfaces
- Consumes: `createPayloadReference(text,{maxBytes,deadlineMs})`.
- Produces: inline text or `@<safe-temp-path>` plus cleanup handle.

## Discussion
Do not remove temp transport: it protects macOS `ARG_MAX`; improve its lifecycle instead.

## Progress
- 2026-09-17T12:06:51+0700 · milestone: red-payload-store-tests · last-green: none (13 tests fail as designed: 12 TASK-031 behavior/store tests + parity test failing on absent gitignored live mirror) · files: tests/hooks/ompHookBridge.test.js · drift: none
- 2026-09-17T12:10:07+0700 · milestone: green-omp-payload-store · last-green: ompHookBridge 84/84 + sensitiveDataGuard (verification total 125/125) + sibling hookInputBounds/hookProcessTree 19/19 · files: templates/.claude/ukit/runtime/hook-payload-store.mjs, templates/.omp/hooks/pre/ukit-bridge.js, tests/hooks/ompHookBridge.test.js · drift: gitignored live mirrors (.omp/hooks/pre/ukit-bridge.js, .claude/ukit/runtime/hook-payload-store.mjs) byte-copied inside worktree for the parity test; env-only, never committed

## Executor Report
- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: bao-sonnet
- EXECUTOR_SUBAGENT: Claude:feature-implementer

### RED_OUTPUT
```
$ yarn vitest run tests/hooks/ompHookBridge.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-031
 ❯ tests/hooks/ompHookBridge.test.js (84 tests | 13 failed | 71 passed)
   × case 6: ... > routes an over-cap payload through an owner-only temp file, removes it after the chain, and keeps stale sweeping off the request path
     → expected true to be false  (old synchronous sweep still deleted the planted stale file)
   × live/template bridge parity > keeps the ignored live OMP bridge byte-identical to its template
     → ENOENT: fresh worktree has no gitignored .omp/hooks/pre/ukit-bridge.js mirror yet
   × TASK-031: OMP bridge payload transport > regression: a request with thousands of stale payload files never synchronously scans the payloads directory
     → old bridge called readdirSync on the payloads dir during the request (sweep before write)
   × TASK-031: OMP bridge payload transport > happy: a normal small payload stays inline — byte-equivalent JSON reaches the runner and cleanup is O(1)
     → payloadArg started with '@' (old bridge staged every payload through a temp file)
   × TASK-031: OMP bridge payload transport > edge: a payload above the inline cap stages through an owner-only temp file and is removed after use
     → modeAtExec was 0o644, expected 0o600 (owner-only)
   × TASK-031: OMP bridge payload transport > edge: a payload file that disappears mid-chain is a classified transport failure with policy-correct responses
     → expected editResult.block to be true (old bridge had no post-exec integrity probe)
   × TASK-031: OMP bridge payload transport > security: a truncated (partial) payload on a fail-closed chain blocks without echoing any payload excerpt
     → expected result.block to be true (no partial-payload classification existed)
   × TASK-031: hook-payload-store.mjs — atomic payload lifecycle unit contracts (6 tests)
Error: Failed to load url ../../templates/.claude/ukit/runtime/hook-payload-store.mjs (resolved id: ...). Does the file exist?
 ❯ loadAndTransform ../../node_modules/vite/dist/node/chunks/dep-BK3b2jBa.js:51969:17

 Test Files  1 failed (1)
      Tests  14 failed | 70 passed (84)   (first RED run; second RED run 13 failed | 71 passed)
```

### Implementation Note
- New `templates/.claude/ukit/runtime/hook-payload-store.mjs`: `createPayloadReference(text,{maxBytes,deadlineMs,dir})` → inline at/under 64KB (`PAYLOAD_INLINE_MAX_BYTES`, zero fs work, noop cleanup) or `@<path>` staged atomically (single write into a `.name.tmp` sibling at mode 0600 inside a 0700 dir, then rename — readers never see a partial file; single attempt, any staging failure or exhausted `deadlineMs` degrades to inline transport). `probePayloadIntegrity(reference)` → null|'missing'|'partial' via one stat. `sweepStalePayloads(dir,{maxEntries=128,maxAgeMs=1h})` processes at most 128 entries per call; `maybeSweepStalePayloads` gates on probability (default 1/16, env `UKIT_HOOK_SWEEP_PROBABILITY` clamped to [0,1]). Runner (`hook-chain-runner.mjs`) untouched — it still accepts the unchanged `@path` argv form.
- Bridge (`templates/.omp/hooks/pre/ukit-bridge.js`): the synchronous per-request stale sweep and always-file staging are gone. `runScriptChain` now: inline payload for ≤64KB (byte-equivalent JSON in argv, no fs work), `@file` for over-cap; after exec it probes the staged file BEFORE cleanup (missing/truncated ⇒ classified transport failure); `block-dangerous.sh` chains and Edit|Write transport policy stay closed on an integrity failure (reason carries only the classification + expected byte count — never payload content); other lanes fail open with a loud warning; the diagnostic records `payloadProbe` + `payloadBytes` only; a sampled bounded sweep is deferred via a `setTimeout(0).unref()` after the chain, never inside the request.
- Two GREEN-round fixes: (1) dropped `let execResult;` declaration in the first bridge edit (46 failures, caught immediately); (2) one store unit test asserted the staging root "does not exist" although `beforeEach` creates it as a mkdtemp root — corrected to assert the root stays empty for inline payloads. No implementation-behavior changes were driven by tests in the GREEN round.

### Verification Output
```
$ yarn vitest run tests/hooks/ompHookBridge.test.js tests/hooks/sensitiveDataGuard.test.js
 RUN  v2.1.9 /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-031
 ✓ tests/hooks/sensitiveDataGuard.test.js (41 tests) 1935ms
 ✓ tests/hooks/ompHookBridge.test.js (84 tests) 2864ms
 Test Files  2 passed (2)
      Tests  125 passed (125)
 Done in 3.48s.

safety net (untouched siblings sharing the hook runtime domain):
$ yarn vitest run tests/hooks/hookInputBounds.test.js tests/hooks/hookProcessTree.test.js
      Tests  19 passed (19)
```

- Status: PASS
- Note: Lint/typecheck N/A per task. INDEX.md untouched. `hook-chain-runner.mjs` untouched (TASK-019 telemetry lane serialization). Gitignored live mirrors copied in-worktree only: `.omp/hooks/pre/ukit-bridge.js`, `.claude/ukit/runtime/hook-payload-store.mjs`.

## Reviewer Verdict

VERDICT: approved_minor
REVIEWER_MODEL: bao-opus
EXECUTOR_MODEL: bao-sonnet
VERIFICATION_RERUN: PASS
FINDINGS:
  critical: none
  important: none
  minor:
    - templates/.claude/ukit/runtime/hook-payload-store.mjs:65-68 — prior finding :64-76 partially confirmed, partially refuted. Confirmed kernel: `deadlineMs` is decorative — it is checked once at line 66 before any fs op with `Date.now() - startedAt` ≈ 0, so it can only trip on `deadlineMs <= 0` and cannot abort `mkdirSync`/`writeFileSync`/`renameSync` (lines 70-77) mid-flight; the unit test (ompHookBridge.test.js:2141) only exercises the `deadlineMs: 0` path. Refuted: no "unbounded pre-chain wait" was reintroduced — the genuinely unbounded part (readdir + statSync per stale entry on every request) is gone from the request path, and residual staging is one bounded mkdir+write+rename of a single file, strictly less synchronous work than the pre-change code. Rename the parameter or document it as a best-effort pre-check.
    - templates/.claude/ukit/runtime/hook-payload-store.mjs:99-107 — prior finding :98-105 confirmed as behavior: `stats.size === reference.bytes` accepts a same-size content replacement as intact. Severity stays minor, not blocking: the probe detects accidental loss/truncation and post-chain races, while a same-size tamper requires local write access to `.ukit/storage/cache/hook-payloads/` — an actor that already outranks this check (it can edit `.claude/hooks/*.sh` or the runner directly); the old code had no probe at all, so the diff strictly strengthens fail-closed posture. Fix options: scope the header comment (lines 14-15, 93-98) to corruption-detection, or store a sha256 at staging and compare at probe time (one post-chain read, off the pre-chain critical path).
    - tests/hooks/ompHookBridge.test.js:1644,1678 — flake surfaced by the verification rerun, not by TASK-031's diff: "edge: six children near the per-child limit" (TASK-018 real-exec test) failed once under two-file parallel load (`results.length >= 2` assertion), passed 125/125 on rerun and 3/3 in isolation. Load-sensitive timing under concurrent node spawns; consider retry-tolerance or reduced parallelism for real-exec tests, per the C19 intermittent-failure theme.
NEXT_STATUS_FOR_INDEX: approved_minor
