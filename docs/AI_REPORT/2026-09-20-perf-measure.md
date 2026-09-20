# perf-measure.md — raw measurement notes (TASK-233)

Generated: 2026-09-20T07:42:56.112Z

Appendix source for `docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md`. Every number in
`perf-findings.json` comes from one of the four sources below. TASK-236 re-runs
the identical command for the before/after table (SPEC §5).

## 1. Reproduce

```bash
node scripts/perf/audit-perf.mjs \
  --telemetry-dir "/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.ukit/storage/cache/hook-latency" \
  --out "/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-233/docs/AI_REPORT/perf-findings.json"
node --test tests/handoff/c33/perfFindings.test.js
```

- root: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-233`
- settings.json: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-233/templates/.claude/settings.json`
- hooks resolved from: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-233/templates/.claude/hooks`
- telemetry: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.ukit/storage/cache/hook-latency` — 34629 rows in 55 files
- benchmark iterations per subject: 10

## 2. Process floor (live spawnSync, ms)

| subject | p50 | p95 | max |
|---|---|---|---|
| `bash -c true` | 3.76 | 7.63 | 7.63 |
| `node -e 0` | 16.94 | 17.09 | 17.09 |
| `node hook-telemetry.mjs --finish` | 19.53 | 20.83 | 20.83 |

A hook row = wrapper bash + node runtime + advisory telemetry child = **3 processes**.

## 3. Per-hook standalone re-run (`/bin/bash <script>` with `{}` on stdin, ms)

| hook | p50 | p95 | max |
|---|---|---|---|
| `skill-router.sh` | 89.6 | 92.1 | 92.1 |
| `compress-output.sh` | 61.4 | 63.5 | 63.5 |
| `verification-guard.sh` | 55.8 | 58.6 | 58.6 |
| `sensitive-data-guard.sh` | 54.7 | 61.0 | 61.0 |
| `vision-router.sh` | 54.4 | 55.2 | 55.2 |
| `context-window-guard.sh` | 54.1 | 54.5 | 54.5 |
| `context-hardcap-gate.sh` | 53.9 | 54.7 | 54.7 |
| `task-watchdog.sh` | 53.8 | 54.4 | 54.4 |
| `handoff-resume.sh` | 53.6 | 54.4 | 54.4 |
| `block-dangerous.sh` | 44.3 | 45.6 | 45.6 |
| `auto-allow-bash.sh` | 39.7 | 44.1 | 44.1 |
| `protect-files.sh` | 38.5 | 39.5 | 39.5 |
| `record-execution.sh` | 38.2 | 63.2 | 63.2 |
| `handoff-model-guard.sh` | 36.9 | 38.4 | 38.4 |
| `stale-spec-guard.sh` | 36.0 | 37.4 | 37.4 |
| `pre-edit-backup.sh` | 36.0 | 37.1 | 37.1 |
| `post-edit-verify.sh` | 35.9 | 37.0 | 37.0 |
| `completion-gate.sh` | 35.8 | 36.2 | 36.2 |
| `project-important.sh` | 35.0 | 35.7 | 35.7 |
| `reinject-context.sh` | 32.9 | 33.4 | 33.4 |
| `session-episode.sh` | 23.1 | 23.3 | 23.3 |
| `reset-compact-pressure.sh` | 1.5 | 23.4 | 23.4 |
| `auto-prune-bash.sh` | 1.5 | 2.0 | 2.0 |

## 4. Router/index helper cold start (ms)

| helper | p50 | p95 | max |
|---|---|---|---|
| `query-index.mjs` | 24.1 | 25.4 | 25.4 |

## 5. Per-hook telemetry (every hook with rows)

| hook | n | p50 | p95 | max | total |
|---|---|---|---|---|---|
| `block-dangerous.sh` | 4263 | 89 | 190 | 400 | 392109 |
| `hook-chain-runner` | 1753 | 106 | 409 | 877 | 283464 |
| `context-hardcap-gate.sh` | 3571 | 67 | 93 | 291 | 241749 |
| `sensitive-data-guard.sh` | 4199 | 46 | 67 | 538 | 198715 |
| `auto-allow-bash.sh` | 2994 | 64 | 96 | 285 | 196059 |
| `record-execution.sh` | 4360 | 39 | 64 | 178 | 186663 |
| `compress-output.sh` | 2860 | 50 | 70 | 207 | 150883 |
| `project-important.sh` | 249 | 43 | 1551 | 2068 | 115792 |
| `handoff-model-guard.sh` | 3560 | 24 | 58 | 189 | 107204 |
| `verification-guard.sh` | 1673 | 49 | 67 | 110 | 82110 |
| `skill-router.sh` | 770 | 55 | 130 | 311 | 50744 |
| `protect-files.sh` | 1104 | 27 | 215 | 344 | 48255 |
| `task-watchdog.sh` | 760 | 40 | 222 | 247 | 40061 |
| `pre-edit-backup.sh` | 535 | 55 | 74 | 216 | 29992 |
| `stale-spec-guard.sh` | 544 | 53 | 74 | 169 | 28844 |
| `post-edit-verify.sh` | 530 | 43 | 64 | 145 | 24712 |
| `vision-router.sh` | 215 | 82 | 232 | 395 | 22275 |
| `context-window-guard.sh` | 215 | 55 | 90 | 109 | 12101 |
| `completion-gate.sh` | 116 | 81 | 108 | 174 | 9659 |
| `handoff-resume.sh` | 61 | 37 | 67 | 97 | 2494 |
| `probe-source-only.sh` | 20 | 10 | 22 | 22 | 216 |
| `probe-s2.sh` | 15 | 10 | 25 | 25 | 164 |
| `(unattributed)` | 0 | n/a | n/a | n/a | n/a |
| `probe.sh` | 0 | n/a | n/a | n/a | n/a |

## 6. Per tool / per event cost (chain-runner total where present, else direct sum)

| scope | calls | cost p50 | cost p95 | hook rows/call p50 | direct / chain-runner calls |
|---|---|---|---|---|---|
| PostToolUse Bash | 2852 | 90 | 145 | 2 | 2591 / 261 |
| PostToolUse Edit | 442 | 125 | 222 | 3 | 391 / 51 |
| PostToolUse Glob | 35 | 85 | 124 | 2 | 1 / 34 |
| PostToolUse Grep | 56 | 78 | 138 | 2 | 2 / 54 |
| PostToolUse Read | 872 | 62 | 150 | 1 | 451 / 421 |
| PostToolUse Write | 81 | 127 | 214 | 3 | 60 / 21 |
| PreToolUse Bash | 2973 | 349 | 505 | 6 | 2711 / 262 |
| PreToolUse Edit | 447 | 314 | 436 | 6 | 396 / 51 |
| PreToolUse Glob | 35 | 59 | 76 | 2 | 1 / 34 |
| PreToolUse Grep | 56 | 64 | 81 | 2 | 2 / 54 |
| PreToolUse Read | 883 | 54 | 75 | 1 | 462 / 421 |
| PreToolUse Write | 86 | 331 | 415 | 6 | 62 / 24 |
| event (unattributed) (clustered, gap ≤ 1500ms) | 646 | 54 | 1525 | 1 | 646 / 0 |
| event PostToolUse (clustered, gap ≤ 1500ms) | 4440 | 89 | 154 | 2 | 3598 / 842 |
| event PreCompact (clustered, gap ≤ 1500ms) | 2 | 49 | 49 | 1 | 0 / 2 |
| event PreToolUse (clustered, gap ≤ 1500ms) | 4487 | 321 | 480 | 5 | 3641 / 846 |
| event SessionStart (clustered, gap ≤ 1500ms) | 58 | 96 | 191 | 2 | 37 / 21 |
| event Stop (clustered, gap ≤ 1500ms) | 113 | 81 | 108 | 1 | 113 / 0 |
| event UserPromptSubmit (clustered, gap ≤ 1500ms) | 193 | 319 | 585 | 4 | 157 / 36 |

## 7. Hook multiplicity proof (repeat-fire check)

| hook | max fires in one tool call | calls observed | fire-count distribution |
|---|---|---|---|
| `(unattributed)` | 10 | 2 | {"10":2} |
| `auto-allow-bash.sh` | 12 | 2978 | {"1":2976,"6":1,"12":1} |
| `block-dangerous.sh` | 21 | 3105 | {"1":3032,"2":8,"3":7,"6":1,"12":1,"21":56} |
| `completion-gate.sh` | 3 | 114 | {"1":113,"3":1} |
| `compress-output.sh` | 3 | 2858 | {"1":2857,"3":1} |
| `context-hardcap-gate.sh` | 46 | 3511 | {"1":3508,"5":1,"12":1,"46":1} |
| `context-window-guard.sh` | 4 | 193 | {"1":177,"2":11,"3":4,"4":1} |
| `handoff-model-guard.sh` | 46 | 3500 | {"1":3497,"5":1,"12":1,"46":1} |
| `handoff-resume.sh` | 4 | 57 | {"1":55,"2":1,"4":1} |
| `post-edit-verify.sh` | 4 | 527 | {"1":526,"4":1} |
| `pre-edit-backup.sh` | 6 | 530 | {"1":529,"6":1} |
| `probe-s2.sh` | 15 | 1 | {"15":1} |
| `probe-source-only.sh` | 20 | 1 | {"20":1} |
| `probe.sh` | 12 | 1 | {"12":1} |
| `project-important.sh` | 12 | 218 | {"1":207,"2":5,"3":2,"4":1,"5":2,"12":1} |
| `protect-files.sh` | 26 | 654 | {"1":587,"2":8,"8":50,"9":7,"12":1,"26":1} |
| `record-execution.sh` | 12 | 4344 | {"1":4341,"3":1,"4":1,"12":1} |
| `sensitive-data-guard.sh` | 21 | 4362 | {"1":4337,"2":16,"3":3,"4":2,"5":2,"12":1,"21":1} |
| `skill-router.sh` | 26 | 724 | {"1":708,"2":10,"3":4,"4":1,"26":1} |
| `stale-spec-guard.sh` | 6 | 539 | {"1":538,"6":1} |
| `task-watchdog.sh` | 4 | 747 | {"1":736,"2":10,"4":1} |
| `verification-guard.sh` | 6 | 1668 | {"1":1667,"6":1} |
| `vision-router.sh` | 4 | 193 | {"1":177,"2":11,"3":4,"4":1} |

## 8. hook-chain-runner nested per-script (already-consolidated omp path)

| script | n | p50 | p95 | max |
|---|---|---|---|---|
| `record-execution.sh` | 842 | 71 | 149 | 253 |
| `sensitive-data-guard.sh` | 810 | 60 | 76 | 146 |
| `handoff-model-guard.sh` | 333 | 41 | 61 | 78 |
| `context-hardcap-gate.sh` | 333 | 72 | 91 | 130 |
| `auto-allow-bash.sh` | 262 | 72 | 93 | 204 |
| `block-dangerous.sh` | 262 | 82 | 161 | 423 |
| `compress-output.sh` | 261 | 79 | 108 | 150 |
| `verification-guard.sh` | 239 | 60 | 74 | 124 |
| `skill-router.sh` | 111 | 81 | 164 | 280 |
| `protect-files.sh` | 75 | 50 | 64 | 72 |
| `stale-spec-guard.sh` | 75 | 57 | 80 | 94 |
| `pre-edit-backup.sh` | 72 | 60 | 83 | 91 |
| `post-edit-verify.sh` | 72 | 75 | 101 | 184 |
| `task-watchdog.sh` | 72 | 64 | 95 | 102 |
| `vision-router.sh` | 39 | 84 | 122 | 127 |
| `context-window-guard.sh` | 39 | 59 | 82 | 82 |
| `project-important.sh` | 24 | 66 | 109 | 109 |
| `auto-prune-bash.sh` | 24 | 24 | 54 | 75 |
| `reset-compact-pressure.sh` | 24 | 25 | 44 | 58 |
| `handoff-resume.sh` | 24 | 57 | 84 | 86 |
| `reinject-context.sh` | 2 | 49 | 49 | 49 |

## 9. settings.json groups (spawn budget per call)

| event | matcher | hooks | registered timeouts | spawns/call |
|---|---|---|---|---|
| PreToolUse | Read|Grep|Glob | sensitive-data-guard.sh | 8s | 3 |
| PreToolUse | Edit|Write | protect-files.sh, stale-spec-guard.sh, pre-edit-backup.sh, skill-router.sh, handoff-model-guard.sh, context-hardcap-gate.sh | 8s, 11s, 8s, 20s, 8s, 8s | 18 |
| PreToolUse | Bash | auto-allow-bash.sh, block-dangerous.sh, sensitive-data-guard.sh, handoff-model-guard.sh, context-hardcap-gate.sh, verification-guard.sh | 15s, 8s, 8s, 8s, 8s, 8s | 18 |
| PostToolUse | Read|Grep|Glob | record-execution.sh | 8s | 3 |
| PostToolUse | Edit|Write | post-edit-verify.sh, record-execution.sh, task-watchdog.sh | 8s, 8s, 8s | 9 |
| PostToolUse | Bash | compress-output.sh, record-execution.sh | 12s, 8s | 6 |
| UserPromptSubmit | (all) | sensitive-data-guard.sh, skill-router.sh, vision-router.sh, context-window-guard.sh | 8s, 20s, 12s, 10s | 12 |
| Stop | (all) | completion-gate.sh | 8s | 3 |
| PreCompact | (all) | reinject-context.sh | 8s | 3 |
| SessionStart | (all) | project-important.sh, auto-prune-bash.sh, reset-compact-pressure.sh, handoff-resume.sh | 8s, 12s, 12s, 8s | 12 |
| SessionEnd | (all) | session-episode.sh | 8s | 3 |

## 10. Recent hot-path additions (`git log --diff-filter=A`)

| commit | date | subject | files added |
|---|---|---|---|
| `6b339905` | 2026-09-20 | handoff: wave 3 — TASK-231, TASK-232 | `templates/.claude/hooks/session-episode.sh` |
| `4903ee62` | 2026-09-18 | handoff: restore wave-4a files removed by stale worktree diff | `templates/.claude/hooks/project-important.sh` |
| `2b367850` | 2026-09-18 | handoff: wave 4a — TASK-041 (sessionstart wiring, hook template+manifest) | `templates/.claude/hooks/project-important.sh` |
| `5ffefb09` | 2026-09-18 | handoff: wave 3 — TASK-038 | `templates/.claude/ukit/runtime/project-important.mjs`, `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs` |
| `ebb846b8` | 2026-09-17 | handoff: R4.5 fix round 1 — TASK-018, TASK-023 | `templates/.claude/ukit/runtime/hook-chain-budget.mjs` |
| `c9da9734` | 2026-09-17 | handoff: wave 6 — TASK-025 copy-back (Stop coordinator) | `templates/.claude/ukit/runtime/stop-coordinator.mjs` |
| `a1361afd` | 2026-09-17 | handoff: wave 5 — TASK-031 copy-back | `templates/.claude/ukit/runtime/hook-payload-store.mjs` |
| `66787f98` | 2026-09-17 | handoff: wave 5 — TASK-019 copy-back | `templates/.claude/ukit/runtime/hook-telemetry.mjs`, `templates/.claude/ukit/runtime/hook-telemetry.sh` |
| `3afc88e6` | 2026-09-17 | handoff: wave 5 — TASK-029 copy-back (context capacity negotiation) | `templates/.claude/ukit/runtime/context-capacity.mjs` |
| `6f224875` | 2026-09-17 | handoff: wave 3 — TASK-028 copy-back | `templates/.claude/ukit/runtime/async-lock.mjs` |
| `e4b647a3` | 2026-09-17 | handoff: wave 3 — TASK-016 copy-back | `templates/.claude/ukit/runtime/hook-process.mjs` |
| `7aa89361` | 2026-09-17 | handoff: wave 2 — TASK-015, TASK-017 | `templates/.claude/ukit/runtime/transcript-tail.mjs` |
| `2652bbff` | 2026-09-17 | milestone: TASK-014 bounded stdin transport (H01) | `templates/.claude/ukit/runtime/hook-input.mjs`, `templates/.claude/ukit/runtime/hook-input.sh` |
| `6b40da83` | 2026-09-12 | handoff: wave 1 batch 2 — TASK-016 wall-clock watchdog hook (hardPolicy=split) | `templates/.claude/hooks/task-watchdog.sh`, `templates/.claude/ukit/runtime/task-watchdog.mjs` |
| `0fc81692` | 2026-09-12 | handoff: wave 1 fix — anchor runtime-dir ignores, track lost TASK-014 CLI twin | `templates/.claude/ukit/index/task-budget-validator.mjs` |
| `cfc3b7f1` | 2026-09-08 | 2.3.0 — fail-closed sensitive-data gate; contract tables unified to executionContracts.js; tierLane wiring; evidence + vision hardening | `templates/.claude/hooks/sensitive-data-guard.sh` |

## 11. Findings emitted

| id | evidence | p50 | p95 | status | fixTask |
|---|---|---|---|---|---|
| `chain-pretooluse-read-grep-glob` | telemetry | 57 | 76 | confirmed | TASK-234 |
| `chain-pretooluse-edit-write` | telemetry | 316 | 433 | confirmed | TASK-234 |
| `chain-pretooluse-bash` | telemetry | 349 | 505 | confirmed | TASK-234 |
| `chain-posttooluse-read-grep-glob` | telemetry | 64 | 149 | confirmed | TASK-234 |
| `chain-posttooluse-edit-write` | telemetry | 125 | 221 | confirmed | TASK-234 |
| `chain-posttooluse-bash` | telemetry | 90 | 145 | confirmed | TASK-234 |
| `chain-userpromptsubmit-all` | telemetry | 319 | 585 | confirmed | TASK-234 |
| `chain-stop-all` | telemetry | 81 | 108 | confirmed | TASK-234 |
| `chain-precompact-all` | telemetry | 49 | 49 | confirmed | TASK-234 |
| `chain-sessionstart-all` | telemetry | 96 | 191 | confirmed | TASK-234 |
| `chain-sessionend-all` | settings.json | n/a | n/a | deferred | - |
| `hook-hook-chain-runner` | telemetry | 106 | 409 | confirmed | TASK-234 |
| `hook-skill-router-sh` | telemetry | 55 | 130 | confirmed | TASK-234 |
| `hook-vision-router-sh` | telemetry | 82 | 232 | confirmed | TASK-234 |
| `hook-context-window-guard-sh` | telemetry | 55 | 90 | confirmed | TASK-234 |
| `hook-auto-allow-bash-sh` | telemetry | 64 | 96 | confirmed | TASK-234 |
| `hook-block-dangerous-sh` | telemetry | 89 | 190 | confirmed | TASK-234 |
| `hook-context-hardcap-gate-sh` | telemetry | 67 | 93 | confirmed | TASK-234 |
| `hook-stale-spec-guard-sh` | telemetry | 53 | 74 | confirmed | TASK-234 |
| `hook-pre-edit-backup-sh` | telemetry | 55 | 74 | confirmed | TASK-234 |
| `hook-completion-gate-sh` | telemetry | 81 | 108 | confirmed | TASK-234 |
| `hook-project-important-tail` | telemetry | n/a | 1551 | confirmed | TASK-235 |
| `record-execution-multiplicity` | telemetry | 39 | 64 | not-a-bug | - |
| `index-router-cold-start` | telemetry | 319 | 585 | confirmed | TASK-234 |
| `c29-c32-hot-path-additions` | git-log | n/a | n/a | confirmed | TASK-234 |
| `existing-chain-runner-baseline` | telemetry | 106 | 409 | confirmed | TASK-234 |
| `process-floor` | micro-benchmark | 40.235959 | 45.548333 | not-a-bug | TASK-234 |
| `hook-reinject-context-sh-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-auto-prune-bash-sh-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-reset-compact-pressure-sh-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-session-episode-sh-unmeasured` | unavailable | n/a | n/a | deferred | - |

