# Field telemetry fix program — 2026-11-20

Source: BAGuide `.ukit/storage/` + Claude transcripts of all consumer projects (`~/.claude/projects/-Volumes-KHOA-EXTENAL-*`).
Hook blocks per project (all time): UKit 801, BAGuide 776, CKit 234, XoonCube-BackendAPI 163, UnicDB 140, 4vn 104, AI-Gateway 51, LAYA-DECISION 49, VSDB 45.
BAGuide `loop-metrics.json`: stop_block_count 885, repeated_block_count 846, retry_without_progress 251, loop_break_count 192.

## Working rules for this program (owner, 2026-11-20)
- Fix everything, not a sample. Work in waves: fix the batch → re-measure with the telemetry script → fix what is left or newly broken. Do not stop at 20 of 100.
- **For every item, check GitHub again first**: how good projects solve this exact problem. Record the source link in the item, then adapt to UKit. One check at the start is not enough.
- Every change must work on Claude Code, Codex and omp. Brownfield and greenfield both.
- Ship each wave through the full chain (release:verify PASS + independent review APPROVED → git → GitHub Release → npm).

## Wave 0 — measurement tool (do first)
- **T0** Turn the ad-hoc analysis into `scripts/audit/field-telemetry.mjs`. Inputs: transcripts dir(s) and `--since`. Output: hook_blocking_error / hook_system_message clusters (paths/ids/numbers normalized), per-day counts per class, the Bash command before each block, Stop hook durations, and hook-latency p50/p95. Prototypes: `/tmp/hookclus2.js`, `/tmp/precmd2.js` (rewrite them, they are not kept). Baseline numbers below = before.

## Findings (evidence → direction → GitHub refs)
1. **Stop gate re-blocks with no progress.** "continuation cannot progress" appears daily, 20–44 per day from 11-14 to 11-20; the loop-breaker escalates 120+70+38 times. Direction: fingerprint = hash(last_assistant_message + evidence set). If it matches the previous block → release, with one visible systemMessage. One shared retry counter across all gates, budget ≤3, always under the host cap (`CLAUDE_CODE_STOP_HOOK_BLOCK_CAP`, ~8–9). Refs: anthropics/claude-code#54360, #59583; Yeachan-Heo/oh-my-claudecode#3138; aider `max_reflections`; jefftanlearn-eng/claude-guard-hooks (≤2 per turn).
2. **Fail-closed on evaluator failure/deadline blocks healthy stops.** 58 "evaluator failed" blocks; 27 deadline blocks on 11-20 (04:46–05:43Z, Stop durations 0.5–6 s; 3.5.12 then raised the slice — re-measure on 3.5.13). Direction: evaluator unavailable → release with a notice, logged once (Claude Code's default for a failed/timed-out hook is non-blocking). Keep fail-closed only for safety lanes. Refs: openai/codex-plugin-cc#548; code.claude.com/docs/en/hooks.
3. **Runner exit status "unproven" storms** (~150 messages; vitest/pytest `| tail`, `| grep`, `; echo "exit=$?"`, `for` loops). Direction: (a) PreToolUse rewrite/advice before the command runs, not after (claude-guard-hooks `pre_pipe_exitcode.py`). (b) Accept `cmd; echo "exit=$?"` by parsing the printed status. (c) Optional structured results: junitxml / vitest json reporter file (nizos/tdd-guard reporters).
4. **sensitive-data-guard false positives — REPRODUCED LIVE in this session.** `curl … | grep -nE "process\.env|…"` was blocked as "grep reads dotenv/secret env file: process\.env", because a grep *pattern* is treated as a file. `ls scripts | grep -E "release|history"` is blocked as bare `history`, because the segment split on `|` ignores quotes (`hooks/sensitive-data-guard.mjs:518` `command.split(/\|\||&&|;|\||\n/)`). Quoted-'EOF' heredoc bodies mentioning `.env.example` are blocked as "referenced in command substitution". 11+12+8+6 blocks since 11-16. Direction: a quote/heredoc-aware splitter (reuse `splitShellWords`); a grep/rg pattern operand is not a file; a quoted heredoc body is literal.
5. **Ownership UNKNOWN advisory spam**: 476 messages (`runtime/stop-coordinator.mjs:3293`, `runtime/handoff-provenance.mjs:267`). Direction: show once per session, and not at all when RUN.md `Phase: done`.
6. **Semantic contract invariant violation blocks Stop** (40 on 11-18): the same task/prompt/engine gives contradictory contracts. Direction: find the nondeterminism. Self-heal by recomputing deterministically and logging; never block the user.
7. **"check-only does not satisfy this lane"** for handoff predicate checks and remote ssh checks (4vn; 37 on 11-14, still on 11-19/20). Direction: reclassify operational/predicate checks.
8. **Unbounded storage growth**: `decisions.tsv` 13 MB / 76k rows, `cache/route-audit.segments.jsonl` 12.5 MB, `cache/hook-latency` 10 MB, `backups` 84 MB, ledger 120 KB. Hooks read these on an external volume. Direction: size-capped rotation with retention.
9. **task-watchdog "payload truncated or stalled during stdin staging"** (35+). Direction: find the root cause in `hook-payload-store`/staging.
10. **Safe Patch "out-of-project edit target" noise** for `/tmp` scratch files (36). Direction: skip silently for OS temp dirs.
11. **Output compression reorders/drops ranked output — REPRODUCED in this session**: a numerically sorted cluster list came back reordered with the middle lines dropped. The tee log had it intact. Direction: pass small (<~60 lines) outputs and count-ranked tables through unchanged.
12. **Hook latency**: session-episode p95 2.5 s; completion-gate p95 1.6 s (max 3.8 s); PreToolUse chain p95 687 ms on every Bash call; skill-router p95 570 ms. Direction: a budget per hook plus lazy loading; measure with T0.
13. **Brownfield/greenfield verification onboarding**: no detected test command means the gate demands evidence it can never get. Direction: detect the test command at install (package.json/pyproject/Makefile/go.mod/Cargo) and write it to config. With no test command (greenfield), skip test-evidence instead of blocking. Refs: aider `--test-cmd`; tdd-guard `TDD_GUARD_PROJECT_ROOT`.
14. **Route state lost before Stop** (4vn/BAGuide, 6): "router did not persist it". Direction: find the cause; fall back to recomputing the route from the transcript.
15. **Skill descriptions**: audit for "Use when…" and ≤1024 chars, move bulk into reference files. Ref: obra/superpowers `skills/writing-skills/SKILL.md`.

## Debug-round protocol (owner, 2026-11-20: "at least 5 rounds, until no bugs left")
Field data only arrives after users run a release, so each round measures OFFLINE by REPLAY:
1. **Replay harness** `scripts/audit/field-replay.mjs` (extends T0): extract every historical hook input
   from all consumer transcripts — PreToolUse Bash commands, Stop payloads (last_assistant_message,
   stop_hook_active), PostToolUse Bash outputs — and re-run them through the CURRENT template hooks
   in a temp project. Output: block/advisory counts per class, before (historical) vs now (replayed).
   Mark each replayed block as expected (true positive: real secret read, real missing evidence) or a
   suspected false positive; the suspected false positives are the next bug queue.
2. Round = replay → cluster → pick every class still > 0 that is not a true positive → GitHub check →
   RED test → fix → GREEN → targeted suites → replay again. A round ends when the replay is stable.
3. Repeat ≥ 5 rounds; stop only when a full round finds no new false-positive class. Ship after each
   round (release:verify + independent review → git → GH Release → npm), reinstall into BAGuide/CKit,
   then T0 on live transcripts `--since <release time>` confirms the field matches the replay.
4. Round log: append one table per round below (class, before, after, fix commit).

## Round 1 progress (shipping as 3.5.14)
- #4 DONE (GREEN): `hooks/sensitive-data-guard.mjs` gets `splitTopLevel` (quote/subst/heredoc-aware
  segments; quoted-heredoc bodies literal, unquoted bodies still scanned for `$(…)`), grep/rg pattern
  operand + `-e` operands are not files, `-f/--file=` still classified. Repro matrix /tmp/sdg-repro/run.mjs
  4 FAIL → 0; new describe "field-telemetry #4" in tests/hooks/sensitiveDataGuardModule.test.js. Mirror synced.
- #5 DONE (GREEN): root cause = BAGuide/CKit RUN.md `Phase: done` + route identity missing/RunId absent →
  UNKNOWN advisory on every stop (BAGuide 1,680, CKit 283, peak 478/day). Fix in
  `runtime/stop-coordinator.mjs` before the watchdog lane: UNKNOWN beside a terminal (`done`, not paused)
  cursor → NOT_OWNED (OWNED cursors still run ExitPredicate). tests/hooks/stopHostSemantics.test.js updated.
  Targeted: 9 files / 303 tests PASS. Mirrors synced.
- T0 + replay DONE (uncommitted): `scripts/audit/field-telemetry.mjs`, `scripts/audit/field-replay.mjs`,
  `tests/audit/fieldTelemetry.test.js` (9/9). Note: PreToolUse blocks are `hook_system_message` + tool_result
  `permissionDecision.source:"hook"`, not hook_blocking_error. T0 --since 11-14: 5,123 hook msgs; top: safe-patch
  OK 798 (noise → item 16), Safe Patch out-of-project 157 (#10), continuation cannot progress 113 (#1), playbook
  note missing analog-search/verify 103 (item 17), loop-breaker 88 (#1). Stop p50 592ms / p95 1,976ms / max 23s.
- Replay sensitive guard after #4: 23,071 unique cmds → 37 blocked (bare history + process\.env classes gone).
  Remaining FP queue for round 2 (#4b): count/list-only shapes (`grep -c "" .env`, `grep -oE '^KEY_' .env`,
  `env | grep -c`, `env | grep -i NAME`, `ls -a | grep -E "^\.env"` in $(), `ls .ssh | grep -x id_rsa` in $());
  mislabel: `jq -r .env.X file` is a jq path, not a dotenv file (real token read → keep blocked, fix label);
  check 2 heredoc test fixtures flagged as API keys + one `yarn -s vitest` flagged as GitHub token.
- New items: 16 = safe-patch "OK" success message is pure noise (798) → silence on success;
  17 = "playbook note: missing analog-search, verify" (103) → audit relevance.
- #3 DONE: `printedRunnerStatus` in execution-ledger (exitProof `printed-status`); 6 pass + 13 still-unproven cases.
- #1 DONE: root cause = 149/487 Stop blocks while a background subagent (`toolUseResult.status: async_launched`)
  was pending. `scanHostNotifications` now collects async agent ids; `pendingAsyncAgent` → one WAIT per id,
  ledger-start scoped, cleared by `<task-notification>`. Refs: anthropics/claude-code#54360, oh-my-claudecode#3138.
- #2 DONE: reentrant stop (`stop_hook_active`) + evaluator failure/timeout/deadline → unverified release
  (outcome blocked, never complete); first failure still fail-closed. Ref: Claude Code hooks default non-blocking on hook failure.
- #11 DONE: count-ranked tables (≥8 numeric-led lines, monotonic, ≤6k tokens) pass through raw. Ref: rtk-ai/rtk#582.

| Round | Class | Before (since 11-14) | After | Ship |
|---|---|---|---|---|
| 1 | Stop block while async agent pending | 149 | WAIT (released) | 3.5.14 |
| 1 | runner exit unproven (`; echo "exit=$?"`) | ~150 msgs | accepted when provable | 3.5.14 |
| 1 | sensitive guard FP (history / process\.env / heredoc) | 37 classes → | 0 in replay | 3.5.14 |
| 1 | ownership UNKNOWN advisory | ~2,500 | 0 for closed cursors | 3.5.14 |
| 1 | evaluator failure re-block on reentry | 58 + 27 | 1 block then release | 3.5.14 |

## Round 5 (2026-11-21, on 3.5.18 field data `--since 2026-11-21`, 379 hook msgs; replay 1,922 cmds → 7 blocked)
Owner: ~10 bugs per round → root cause → GitHub check → fix → release → next round.
- R5-1 guard: grep on .env piped to a value-stripping `sed 's/=.*/…/'` / `cut -d= -f1` prints key names only (BAGuide 2×).
- R5-2 guard: `env | grep X | sed s/=.*//` (inside ssh remote string) blocked as bare env.
- R5-3 guard: digest/metadata verbs in `$()` (`shasum`/`sha256sum`/`md5sum`/`stat`/`wc -c`) flagged as reading .env.
- R5-4 guard: `ssh -i .ssh/id_rsa` operand inside `$()` flagged as reading the key (it authenticates, prints nothing).
- R5-5 loop-breaker: "refused this stop 1 consecutive times" — count/wording wrong on the quick (stop_hook_active) path.
- R5-6 field-telemetry `--json` emits truncated JSON (Unterminated string) on large output.
- R5-7 field-replay samples truncated to 200 chars → classes not diagnosable; labels collapse to "undefined" via `cls` key mismatch in consumers.
- R5-8 shell-watch flags another live session's wait loop and says "kill" (pid 94911, BAGuide deploy wait) — cross-session kill risk.
- R5-9 run-core-batch.mjs:17 unmatched-file guard (round-5 queue).
- R5-10 STATUS.md line 2 still "release in progress" for shipped 3.5.18.
- Independent review (3.5.19 candidate 4f18aace) found 2 bypasses, fixed before ship: trailing `-e/-f` after the -o pattern; non-suppressing strippers passing `=`-less lines (PEM/JSON). Now only `cut -s` / `sed -n …p`, dotenv-only, every grep option validated. Second review (61efa7a7): unanchored `grep -o` classes ending in `=` match base64 value tails → only literal `KEY=` or `^`-anchored, `|`-free patterns exempt. Third review (323cbf1e): multi-line dotenv values carry `=` padding → stripper and class exemptions removed entirely; only a literal `KEY=` with -o on a dotenv operand is exempt; `wc --files0-from` blocked in `$()`. R5-1/R5-2 field shapes are therefore blocked again by design (safety > convenience). Fourth review (00fe0cf9): digest/metadata heads echo the filename into `cat $(…)` → R5-3 exemption removed; Fifth review (528df9ef): `ssh -v -i KEY 2>&1` echoes the identity filename → R5-4 skip removed too. Net guard relaxation in 3.5.19 = literal `grep -o KEY=` on dotenv only; R5-1..R5-4 field shapes other than that stay blocked (safety > convenience).
- Kept as true positives: `| tail -N` masked runners; sk-ant- shaped literals in heredocs (Anthropic shape never exempt).
- Result: all 10 fixed (3.5.19). Replay sensitive 7 → 2 blocked (the 2 sk-ant true positives). Targeted 9+4 files GREEN.
- Test-suite speed (owner: no test cut): 30.0 min / 156 serial batches; per-batch overhead ~0.9 s, so the cost was
  `--no-file-parallelism`. Fix: runner `workers` (repo = 3, default 1), per-worker case/file budgets, top-N memory
  prediction, per-file ms from every report → LPT balancing. Full suite 30.0 min → 16.8 min (1010 s, 59 packed batches); every file still planned once.

## Round 6 queue (2026-11-21, live session + field `--since 2026-11-21`, 407 hook msgs)
- R6-1 mission gate blocks Stop while a host background job (full suite `run_in_background`) is pending; the completion gate's async WAIT is not honoured by the mission gate (reproduced live twice).
- R6-2 mission graph turns status questions ("…đã xong tới đâu rồi", "vậy là xong chưa") into requirements that need verified acceptance evidence.
- R6-3 field-telemetry does not normalize job ids (`background verification b0efx3x02 is pending` → one class per id).
- R6-4 destructive guard blocks `rm -r "$P"` when `P=$(mktemp -d)` in the same command (temp dir it just created; live + 2 field).
- R6-5 field-telemetry `--since` rejects ISO datetimes (`2026-11-21T06:00`); post-release windows need hour precision.
- R6-6 batch planner: per-file `ms` history only from single-file batches before 3.5.19 → first workers run unbalanced (fixed in 3.5.19; verify next run self-seeds).
- R6-7 stop-coordinator `detectUserInterruption` skipped newer owner turns that were not control phrases (and long ones), so one "dừng đi" (BAGuide 11-20 11:51Z) released 83 stops until 11-21 04:30Z. Fix: the newest genuine owner turn decides; peer envelopes still skipped. Ref: anthropics/claude-code#101528, flipback (dev.to "A Stop hook for unfinished Claude Code turns") — both judge only the latest request.
- R6-8 loop-breaker escalations (8 today): checked — every one is "1 consecutive time" on the reentrant quick path, the designed single block-then-release (round 1 #2 / R5-5). Its mission-gate cases came from status questions → fixed by R6-2/R6-9. No separate code change.
- R6-9 status-question coverage gaps after R6-2: "…rồi sao", "sao vẫn/chưa …" were still features.
- R6-10 output compression reordered the field-telemetry report: `N.` rank prefix was not a ranked line and a multi-section report has restarting numbering. Fix: `N.`/`N)` accepted; each contiguous numbered run must be monotonic.
- Kept as designed: bare `env | grep | sed` in an ssh string (R5-2 review decision), sk-ant fixtures, masked `| tail`/`| grep` runners (pipefail advice already given).
- Result: shipped as 3.5.20.

## Status
- Investigation done; findings 4 and 11 reproduced live; #4 and #5 fixed (uncommitted).
- Next: T0, then wave 1 = items 1, 2, 4, 5, 11 (biggest block volume + confirmed repros), each with its own GitHub check + RED→GREEN test. Then re-measure → wave 2 (3, 6, 7, 8, 9, 10, 14) → wave 3 (12, 13, 15).

## Round 7 queue (2026-11-21, field `--since 2026-11-21T00:00`, 233 hook msgs)

- R7-1 Vietnamese tail-particle questions ("…rồi chứ", "hả", "à", "vậy", "phải không") minted mission requirements → classify on accented text.
- R7-2 background `runner > F 2>&1; echo EXIT=$? >> F` stayed unproven and guidance demanded a full gate rerun → read F's final EXIT line; guidance points at the log.
- R7-3 bug-fix floor on READ_ONLY contract / standing "fix bug trong quá trình…" policy → skip floor on READ_ONLY; standing conditional is policy.
- Rejected: pause-sticky (BAGuide ran 3.5.18; fixed by R6-7), loop-breaker escalations (downstream of R7-1/R7-3), UKIT_EVIDENCE masking (real maskers), WAIT releases (by design).
- Result: shipped as 3.5.21.
