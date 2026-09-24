# TASK-011 — Audit: shipped hooks (template_project/.claude/hooks)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002 (a,c,d), FR-003, FR-006; §6 row TASK-011
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit all 27 shipped hook files — `template_project/.claude/hooks/*` (23 `.sh`,
3 `.mjs`: block-dangerous, record-execution, sensitive-data-guard, plus
`session-start.md`) — for hangs, silent exit-0 error swallowing, injection/quoting
bugs, secret leakage, budget violations, `.sh`↔`.mjs` twin divergence, and stale
session-start content; fix real defects with regression tests.
Special attention: `skill-router.sh` (3.3k lines), `verification-guard.sh`,
`vision-router.sh`, `context-hardcap-gate.sh`, `context-window-guard.sh`,
`handoff-model-guard.sh`.

## Target Files

- `template_project/.claude/hooks/*` — audit scope (all file types incl. `.md`); edit only files with confirmed defects

## Progress

- 2026-09-24T11:29:00+07:00 · milestone: audit+fixes green · last-green: 518/518 tests pass (16 files, incl. new templateHooks suite 36/36) · files: template_project/.claude/hooks/{block-dangerous.mjs,record-execution.mjs,sensitive-data-guard.mjs,session-episode.sh,handoff-model-guard.sh,context-hardcap-gate.sh,handoff-resume.sh,auto-allow-bash.sh}, tests/audit/templateHooks.test.js · drift: none

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | `block-dangerous` (sh + mjs twins) blocks a dangerous command and allows a safe one — both twins agree | identical verdict from both implementations | `rm -rf /` vs `ls` payloads |
| 2 | edge (security) | `sensitive-data-guard` on a payload containing a token-shaped secret → redacts/blocks; secret never echoed to stdout/logs | no secret bytes in hook output | payload with `sk-...` value |
| 3 | edge (boundary/hang) | every `.sh` hook reads stdin with a bound (timeout or size cap) — a hook fed a stalled/oversized stdin exits within budget, never hangs | each hook terminates ≤ its documented budget | stalled-stdin fixture per hook |
| 4 | edge (malformed input) | hooks receiving malformed JSON on stdin → salvage/degrade path (documented advisory or pass-through), never crash with unhandled parse error | defined non-crash behavior | `stdin = '{broken'` per JSON-reading hook |
| 5 | edge (stale state) | `session-start.md` + hook docs reference only existing files/commands — no dead paths in shipped hook content | zero dangling references | reference walk over hook `.md`/comments |
| 6 | regression | one test per defect fixed during audit | RED on pre-fix code, GREEN after | per-defect repro |

## Test Files

- `tests/audit/templateHooks.test.js` — new file for cases 1–6.
- Existing coverage (subset exercised): `tests/hooks/{blockDangerous,blockDangerousModule,sensitiveDataGuard,sensitiveDataGuardModule,contextHardcapGate,contextWindowGuard,completionGateWrapper,handoffResumeHook,skillRouterHook,taskWatchdog,protectFiles,projectImportantHook,sessionEpisode,stopCoordinator,hookInputBounds}.test.js`.

## Verification Commands

```bash
yarn vitest run tests/audit/templateHooks.test.js tests/hooks/blockDangerous.test.js tests/hooks/blockDangerousModule.test.js tests/hooks/sensitiveDataGuard.test.js tests/hooks/sensitiveDataGuardModule.test.js tests/hooks/contextHardcapGate.test.js tests/hooks/contextWindowGuard.test.js tests/hooks/completionGateWrapper.test.js tests/hooks/handoffResumeHook.test.js tests/hooks/skillRouterHook.test.js tests/hooks/taskWatchdog.test.js tests/hooks/protectFiles.test.js tests/hooks/projectImportantHook.test.js tests/hooks/sessionEpisode.test.js tests/hooks/stopCoordinator.test.js tests/hooks/hookInputBounds.test.js
```

Lint/typecheck: none exists in `package.json` scripts (see PLAN §5); `bash -n` syntax
check on edited `.sh` files is part of the audit.

## Acceptance Criteria

- [ ] Every file in scope read; Executor Report lists per-file findings.
- [ ] Mọi test ở §Test Cases PASS (fresh run output pasted).
- [ ] Không regression ở suite liên quan (`tests/hooks/`).
- [ ] Each fixed defect has a RED→GREEN regression test.
- [ ] `.sh`↔`.mjs` twins stay behavior-identical after any fix (FR-006).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `.claude/ukit/runtime/*.mjs` helpers (TASK-012 owns those — read-only consumption here; a defect in a runtime helper goes to Discussion → @planner, not a cross-edit)
- Produces: hook stdin/stdout JSON contracts consumed by Claude Code/Codex/omp hook systems — field names and exit semantics must remain stable.

---

## Discussion

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Largest single file: `skill-router.sh` 3268 lines — audit in chunks, watch for
duplicated logic blocks that drifted. `protect-files.sh` had a duplicate BLOCKED echo
fixed in HEAD — check for sibling double-emit paths. Hooks run on every tool call in
user sessions: a hang or crash here is the highest-severity defect class in the repo.

### 2026-09-24 · planner · omp/@slow (devin/swe-2)
Plan-review R2: glob widened from `*.{sh,mjs}` to `*` — `session-start.md` (hook
content file) was missed; count corrected 26 → 27 files.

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
- EXECUTOR_SUBAGENT: omp:feature-implementer (Exec011)
- RED_OUTPUT: 22 failing assertions across 10 defect regressions on pre-fix code (spec cases 1–5 all passed pre-fix):
  - D1 `block-dangerous.mjs` deadline → `expected null to be 2` (silent exit-0 pass on wedged scan)
  - D2 `record-execution.mjs` deadline → `expected 20003 to be less than 15000` (no deadline arm; wedged read hung to kill)
  - D3 `session-episode.sh` stage watchdog → held stdin cut at hardcoded 2s, not `UKIT_HOOK_STAGE_MS=300`
  - D4 `handoff-model-guard.sh` node crash → silent exit 1, no systemMessage
  - D5 `context-hardcap-gate.sh` node crash → silent exit 1, no systemMessage
  - D6 `handoff-resume.sh` in-block throw → unhandled rejection, masked silent exit
  - D7 `auto-allow-bash.sh` `*` command → glob-expanded to cwd file `aaa-tool`, rule `Bash(aaa-tool:*)` persisted
  - D8 `git push -f` (no remote args) → passed both twins (literal required trailing space)
  - D9 `curl -uuser:pass`, `curl --user=user:pass` → passed (regex required `\s+` separator)
  - D10 `sudo cat .env`, `sudo -u root cat .env`, `timeout 10 cat .env`, `env cat .env`, `env FOO=1 cat .env`, `nice -n 10 cat .env`, `bash -c 'cat .env'`, `eval 'cat .env'`, `xargs cat .env`, `watch cat .env`, `sudo curl -u user:pass …` → all passed (dump-verb check read tokens[0] only)

### Per-file findings (all 27 files read)

| File | Finding |
|---|---|
| block-dangerous.sh | clean — thin wrapper, salvage + deny fail-closed paths verified |
| block-dangerous.mjs | **D1** deadline `exit 0` silent pass (fail-open on fail-closed gate); **D8** `'git push -f '` literal missed bare `git push -f` |
| record-execution.sh | clean — staging + loud failure path verified |
| record-execution.mjs | **D2** `main()` never armed `UKIT_HOOK_DEADLINE_MS` nor forwarded `deadlineMs` — wedged ledger/read hung the hook |
| sensitive-data-guard.sh | clean — salvage + fail-closed exits verified |
| sensitive-data-guard.mjs | **D9** `-u` regex missed joined/`=` credential forms; **D10** dump-verb check read `tokens[0]` only — `sudo`/`env`/`timeout`/`bash -c`/`xargs`/`watch` wrappers bypassed the secret-file scan |
| session-episode.sh | **D3** stdin watchdog hardcoded `sleep 2`, ignoring `UKIT_HOOK_STAGE_MS` |
| handoff-model-guard.sh | **D4** node crash → silent exit 1 (deadline path announces + exits 0; crash did not) |
| context-hardcap-gate.sh | **D5** node crash → silent exit 1 (in-block catch announces + exits 0; crash did not) |
| handoff-resume.sh | **D6** node IIFE had no `.catch` — unhandled rejection exited 1, masked by `|| true` |
| auto-allow-bash.sh | **D7** unquoted `for token in $COMMAND` glob-expanded `*`/`*.sh` into cwd filenames → wrong allow rules persisted |
| completion-gate.sh | clean — bounded coordinator spawn + crash-streak breaker verified |
| compress-output.sh | clean — bounded staging + delegated deadline |
| auto-prune-bash.sh | clean — no stdin, locked atomic mutation, audit-log bound |
| context-window-guard.sh | clean — abort controller + tail-bounded scan + advisory exits |
| vision-router.sh | clean — async spawn with SIGKILL abort, bounded capture, fail-open |
| verification-guard.sh | clean — async lock budget, advisory-only verdicts, catch announces |
| skill-router.sh | clean — provisional state write before slow paths, sidecar+exit-fold audit, all-async fs |
| stale-spec-guard.sh | clean — delegated script self-arms deadline + announces crashes |
| task-watchdog.sh | clean — Stop delegate bounded by kill timer, PostToolUse advisory |
| protect-files.sh | clean — salvage + deny/ask matrix verified |
| project-important.sh | clean — cache fast path skips stdin, fingerprint+checksum key |
| reset-compact-pressure.sh | clean — session-scoped reset, bounded lock, deadline announces |
| reinject-context.sh | clean — delegates to deadline-armed runtime |
| pre-edit-backup.sh | clean — delegated script self-arms deadline |
| post-edit-verify.sh | clean — delegated script self-arms deadline |
| session-start.md | clean — all referenced docs exist in template |

### Fixes applied

- **D1** `block-dangerous.mjs`: deadline now emits `TIMEOUT_REFUSAL` (stdout+stderr) and exits 2 — parity with `runHook` and `sensitive-data-guard.mjs`; a wedged scan can never silently pass.
- **D2** `record-execution.mjs`: `main()` arms `UKIT_HOOK_DEADLINE_MS` (default 3000) → emits `RUNTIME_FAILED` + exit 0 (advisory posture kept), and forwards `deadlineMs` into `record()` → ledger lock budget.
- **D3** `session-episode.sh`: watchdog sleep derives from `UKIT_HOOK_STAGE_MS` (default 2000) like every sibling hook.
- **D4** `handoff-model-guard.sh`: `NODE_RC ∉ {0,2}` → systemMessage + exit 0 (fail-open parity with its deadline path).
- **D5** `context-hardcap-gate.sh`: `NODE_RC ∉ {0,2}` → systemMessage + exit 0 (fail-open parity with its in-block catch).
- **D6** `handoff-resume.sh`: node IIFE `.catch` → systemMessage + exit 0.
- **D7** `auto-allow-bash.sh`: `set -f` around the token loop — command text can never glob-expand into a rule.
- **D8** `block-dangerous.mjs`: literal `'git push -f '` → `'git push -f'` (bare `git push -f` now blocked; `git push -f origin` still matches).
- **D9** `sensitive-data-guard.mjs`: inline-credential regex `(-u|--user)\s+` → `(-u|--user)[\s=]*` — catches `-uuser:pass` and `--user=user:pass`.
- **D10** `sensitive-data-guard.mjs`: effective-head resolution — unwraps 40+ wrapper executables (sudo/env/timeout/bash -c/xargs/watch/docker exec/ssh/…) with per-wrapper positional-operand counts; conservative flag-operand rule (operand consumed only when it cannot be a command). `sudo cat .env` etc. now blocked; `sudo ls .env`, `sudo echo hi` still pass.

### Verification Output

```
$ ../../node_modules/.bin/vitest run tests/audit/templateHooks.test.js tests/hooks/blockDangerous.test.js tests/hooks/blockDangerousModule.test.js tests/hooks/sensitiveDataGuard.test.js tests/hooks/sensitiveDataGuardModule.test.js tests/hooks/contextHardcapGate.test.js tests/hooks/contextWindowGuard.test.js tests/hooks/completionGateWrapper.test.js tests/hooks/handoffResumeHook.test.js tests/hooks/skillRouterHook.test.js tests/hooks/taskWatchdog.test.js tests/hooks/protectFiles.test.js tests/hooks/projectImportantHook.test.js tests/hooks/sessionEpisode.test.js tests/hooks/stopCoordinator.test.js tests/hooks/hookInputBounds.test.js
 Test Files 16 passed (16)
      Tests 518 passed (518)
  Duration 37.71s
```

(`yarn vitest` unavailable in the worktree — no local node_modules; ran the repo's vitest binary directly, same suite.) `bash -n` clean on all 5 edited `.sh` files; `node --check` clean on all 3 edited `.mjs` files. Live `.claude/` mirror re-synced via `node bin/ukit install` inside the worktree (byte-identity tests green).

### Notes

- `.sh`↔`.mjs` twin parity (FR-006): the `.sh` twins are thin wrappers delegating to the `.mjs` modules — verdict parity suite (`blockDangerousModule.test.js`, corpus parity direct+chain) green after fixes.
- Deferred observation (not fixed — policy choice, not a defect): `protect-files.sh` blocks writes to `.env|.env.local|.env.production` only, while `sensitive-data-guard` classifies all `.env.*` as secret. Asymmetric but consistent with each file's documented intent; flagged for @planner if a unified policy is wanted.
- Deferred observation (not fixed): `process.exit()` cannot terminate a node process while a libuv threadpool syscall (e.g. FIFO `open`) is pending — `uv_library_shutdown` drains the pool. The deadline paths fixed in D1/D2 cover event-loop-pending work; a truly blocked syscall still needs the host's outer timeout (documented backstop, same as every other hook).

STATUS: PASS

## Reviewer Verdict

VERDICT: CRITICAL
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; host only offers devin/swe-2 — equality unavoidable, review proceeded under unverified-model path)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: node_modules/.bin/vitest run tests/audit/templateHooks.test.js tests/hooks/{blockDangerous,blockDangerousModule,sensitiveDataGuard,sensitiveDataGuardModule,contextHardcapGate,contextWindowGuard,completionGateWrapper,handoffResumeHook,skillRouterHook,taskWatchdog,protectFiles,projectImportantHook,sessionEpisode,stopCoordinator,hookInputBounds}.test.js
  result: 518 pass / 0 fail (16 files) — after `node bin/ukit install` re-synced the gitignored live `.claude/` mirror; pre-sync 4 byte-identity tests failed on the stale mirror
TEST_PLAN_COVERAGE: all-followed — spec cases 1–5 + D1–D10 regressions, real assertions, RED_OUTPUT documented
FINDINGS:
  critical:
    - file: template_project/.claude/hooks/sensitive-data-guard.mjs:269-277 — the wrapper branch (`wrapperPositionals(t) !== undefined` → `wrapperPositionalPending = positionalCount`) runs BEFORE the pending-operand consumption at :291, so a 0-positional wrapper token sitting in a pending operand slot CLOBBERS the pending count. Verified: `docker exec img cat .env`, `kubectl exec pod cat .env`, `docker compose exec svc cat .env`, `sudo docker exec img cat .env`, `ssh host docker exec img cat .env` all return code 0 (PASS) — the `.env` read is never scanned. Executor report claims `docker exec` is unwrapped; it is not. Correct: consume the pending positional operand before re-classifying the token as a wrapper (move the `wrapperPositionalPending > 0 && !isVerbToken(t)` check above the wrapper branch), and add `docker exec img cat .env` / `kubectl exec pod cat .env` / `sudo docker exec img cat .env` to the D10 it.each block.
    - file: template_project/.claude/hooks/sensitive-data-guard.mjs:305 — `DUMP_VERBS.has(effectiveHead)` never basenames the effective head, while `headBase` (:310) is computed only for CRED_USER_TOOLS. Verified: `/bin/cat .env`, `sudo /bin/cat .env`, `/usr/bin/head .env` all PASS uninspected. Correct: `DUMP_VERBS.has(effectiveHead.replace(/^.*\//, ''))` (or use `headBase`), plus regression rows.
  important:
    - none beyond the two critical items
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-011.md (Executor Report) — executor model unverified (host limitation: only devin/swe-2 available; reviewer == executor model). Human confirm before merge per gate rules.
NEXT_STATUS_FOR_INDEX: critical_block
NOTES: Verification commands pass clean (518/518). The two findings are confirmed bypasses of the secret-file gate inside the D10 fix's own claimed scope — `docker exec`/`kubectl exec` are the most common production file-read wrappers. Fix is small: reorder the pending-operand check and basename the effective head.

## Executor Report (fix round 1)

- EXECUTOR_TOOL: omp
- EXECUTOR_MODEL: devin/swe-2
- EXECUTOR_SUBAGENT: omp:feature-implementer (Fix011)
- RED_OUTPUT: reviewer-verified bypasses reproduced on pre-fix code — `docker exec img cat .env`, `kubectl exec pod cat .env`, `docker compose exec svc cat .env`, `sudo docker exec img cat .env`, `ssh host docker exec img cat .env`, `/bin/cat .env`, `sudo /bin/cat .env`, `/usr/bin/head .env` all returned code 0 (PASS) uninspected.

### Fixes applied

- **Critical 1 — pending-operand clobber (`sensitive-data-guard.mjs` wrapper loop):** the pending-operand consumption (`wrapperPositionalPending > 0 && !isVerbToken(t)`) moved ABOVE the wrapper-classification branch, so a 0-positional wrapper token (`exec` after `docker`/`kubectl`) sitting in an operand slot is consumed as the operand instead of resetting the pending count. Flag tokens are excluded from operand consumption (`!isFlagToken(t)`) so `ssh -v host cat .env` / `docker exec -it img cat .env` do not regress — the flag still falls through to the flag branch. Additionally `docker compose`/`podman compose`/`nerdctl compose`/`ctr compose` now carry one extra pending operand (the service name) via a `compose` lookahead, covering `docker compose exec svc cat .env`.
- **Critical 2 — effective head never basenamed:** `headBase` is now computed before the dump-verb check and `DUMP_VERBS.has(headBase)` replaces `DUMP_VERBS.has(effectiveHead)` — `/bin/cat .env`, `sudo /bin/cat .env`, `/usr/bin/head .env` now block. The BLOCKED label still reports the full `effectiveHead` for clarity.

### Regression tests added (tests/audit/templateHooks.test.js, D10 it.each)

- `docker exec img cat .env`, `docker exec -it img cat .env`, `kubectl exec pod cat .env`, `kubectl exec -it pod -- cat .env`, `docker compose exec svc cat .env`, `sudo docker exec img cat .env`, `ssh host docker exec img cat .env` (critical 1)
- `/bin/cat .env`, `sudo /bin/cat .env`, `/usr/bin/head .env` (critical 2)

### Verification Output

```
$ ../../node_modules/.bin/vitest run tests/audit/templateHooks.test.js tests/hooks/blockDangerous.test.js tests/hooks/blockDangerousModule.test.js tests/hooks/sensitiveDataGuard.test.js tests/hooks/sensitiveDataGuardModule.test.js tests/hooks/contextHardcapGate.test.js tests/hooks/contextWindowGuard.test.js tests/hooks/completionGateWrapper.test.js tests/hooks/handoffResumeHook.test.js tests/hooks/skillRouterHook.test.js tests/hooks/taskWatchdog.test.js tests/hooks/protectFiles.test.js tests/hooks/projectImportantHook.test.js tests/hooks/sessionEpisode.test.js tests/hooks/stopCoordinator.test.js tests/hooks/hookInputBounds.test.js
 Test Files 16 passed (16)
      Tests 528 passed (528)
  Duration 38.06s
```

`node --check` clean on `sensitive-data-guard.mjs`; live `.claude/` mirror re-synced via `node bin/ukit install` (byte-identity verified with `cmp`). No `.sh` twin divergence — the `.sh` delegates to the `.mjs`.

### Notes

- Minor finding (executor model unverified) unchanged — host limitation, not fixable in code.
- Known limitation kept (pre-existing, conservative): a flag's operand is consumed only when it cannot be a command, so exotic shapes like `sudo --prompt=x cat .env` still resolve correctly while `ssh -v host cat` relies on the flag-operand heuristic.

STATUS: PASS

## Reviewer Verdict (fix round 1 re-review)

VERDICT: APPROVED-WITH-MINOR
REVIEWER_MODEL: devin/swe-2
EXECUTOR_MODEL: devin/swe-2 (self-reported; host only offers devin/swe-2 — equality unavoidable, review proceeded under unverified-model path)
PANEL_MEMBER: solo
AGREEMENT_MAP: -
VERIFICATION_RERUN:
  command: node_modules/.bin/vitest run tests/audit/templateHooks.test.js tests/hooks/{blockDangerous,blockDangerousModule,sensitiveDataGuard,sensitiveDataGuardModule,contextHardcapGate,contextWindowGuard,completionGateWrapper,handoffResumeHook,skillRouterHook,taskWatchdog,protectFiles,projectImportantHook,sessionEpisode,stopCoordinator,hookInputBounds}.test.js
  result: 528 pass / 0 fail (16 files)
TEST_PLAN_COVERAGE: all-followed — 10 new regression rows added to the D10 it.each covering both criticals
FINDINGS:
  critical:
    - none — both prior criticals verified fixed in code and by live bypass attempts
  important:
    - none
  minor:
    - file: docs/AI_HANDOFF/tasks/TASK-011.md — executor model unverified (host limitation: only devin/swe-2; reviewer == executor model). Human confirm before merge per gate rules.
NEXT_STATUS_FOR_INDEX: approved_minor
NOTES: Critical 1 verified: pending-operand consumption now runs before wrapper classification (sensitive-data-guard.mjs:269-277); `docker exec img cat .env`, `docker exec -it img cat .env`, `kubectl exec pod cat .env`, `kubectl exec -it pod -- cat .env`, `docker compose exec svc cat .env`, `sudo docker exec img cat .env`, `ssh host docker exec img cat .env` all return rc=2 live. Critical 2 verified: `DUMP_VERBS.has(headBase)` (:310); `/bin/cat .env`, `sudo /bin/cat .env`, `/usr/bin/head .env` all rc=2. No over-blocking: `ls .env`, `sudo ls .env`, `docker exec img ls .env` still rc=0. Live `.claude/` mirror byte-identical; `node --check` clean.

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Host offers only devin/swe-2 — no second model exists for reviewer!=executor or smart-tier review. User approved proceeding under the unverified path after all 15 tasks passed substantive review + verification rerun.
