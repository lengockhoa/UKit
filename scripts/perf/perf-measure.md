# perf-measure.md — raw measurement notes (TASK-233)

Generated: 2026-09-20T22:29:54.643Z

Appendix source for `docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md`. Every number in
`perf-findings.json` comes from one of the four sources below. TASK-236 re-runs
the identical command for the before/after table (SPEC §5). Two numbers from two
different snapshots are only comparable once their provenance line agrees.

## 1. Reproduce

```bash
node scripts/perf/audit-perf.mjs \
  --telemetry-dir "/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.ukit/storage/cache/hook-latency" \
  --out "/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006-f1/scripts/perf/perf-findings.json"
node scripts/perf/diff-perf-findings.mjs <earlier-snapshot>.json scripts/perf/perf-findings.json
node --test tests/handoff/c33/perfFindings.test.js

- root: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006-f1`
- settings.json: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006-f1/templates/.claude/settings.json`
- hooks resolved from: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006-f1/templates/.claude/hooks`
- telemetry: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.ukit/storage/cache/hook-latency` — 61285 rows in 117 files
- snapshot provenance: generatedAt `2026-09-20T22:29:54.643Z`, telemetryRows: 61285, telemetryFiles: 117 — hooks append continuously, so a report is a point-in-time view, not a stable dataset
- benchmark iterations per subject: 10

## 2. Process floor (live spawnSync, ms)

| subject | p50 | p95 | max |
|---|---|---|---|
| `bash -c true` | 1.86 | 3.30 | 3.30 |
| `node -e 0` | 15.13 | 15.85 | 15.85 |
| `node hook-telemetry.mjs --finish` | 17.84 | 18.31 | 18.31 |

A hook row = wrapper bash + node runtime + advisory telemetry child = **3 processes**.

## 3. Telemetry append overhead (O5 — in-process `appendTelemetryRow`, ms)

| subject | iterations | p50 | p95 | max |
|---|---|---|---|---|
| `appendTelemetryRow` → throwaway temp root | 10 | 0.042 | 0.391 | 0.391 |

Writer: `templates/.claude/ukit/runtime/hook-telemetry.mjs`. Measured against a temp project root, so auditing a tree never adds rows to the dataset it is counting.

## 4. Per-hook standalone re-run (`/bin/bash <script>` with `{}` on stdin, ms)
| hook | p50 | p95 | max |
|---|---|---|---|
| _(no settings hook resolvable from this root)_ | | | |

## 5. Router/index helper cold start (ms)

| helper | p50 | p95 | max |
|---|---|---|---|
| `query-index.mjs` | 23.0 | 23.8 | 23.8 |

## 6. Per-hook telemetry (every hook with rows)

| hook | n | p50 | p95 | max | total |
|---|---|---|---|---|---|
| `hook-chain-runner` | 9108 | 80 | 377 | 2020 | 1219678 |
| `block-dangerous.sh` | 5107 | 83 | 237 | 426 | 461434 |
| `sensitive-data-guard.sh` | 5001 | 45 | 91 | 1591 | 398855 |
| `context-hardcap-gate.sh` | 5516 | 56 | 89 | 291 | 328553 |
| `auto-allow-bash.sh` | 4761 | 53 | 86 | 285 | 260855 |
| `compress-output.sh` | 4598 | 49 | 66 | 207 | 232338 |
| `record-execution.sh` | 4880 | 39 | 63 | 178 | 207226 |
| `handoff-model-guard.sh` | 5470 | 22 | 54 | 189 | 134653 |
| `verification-guard.sh` | 3416 | 33 | 61 | 137 | 132814 |
| `skill-router.sh` | 1041 | 53 | 135 | 311 | 66019 |
| `protect-files.sh` | 1514 | 21 | 158 | 344 | 57967 |
| `task-watchdog.sh` | 900 | 38 | 217 | 237 | 41923 |
| `pre-edit-backup.sh` | 702 | 51 | 72 | 216 | 34708 |
| `stale-spec-guard.sh` | 715 | 47 | 70 | 169 | 33198 |
| `post-edit-verify.sh` | 686 | 43 | 61 | 145 | 31133 |
| `vision-router.sh` | 315 | 74 | 221 | 395 | 29273 |
| `record-execution.mjs` | 2699 | 5 | 16 | 53 | 16949 |
| `context-window-guard.sh` | 315 | 45 | 85 | 109 | 15470 |
| `sensitive-data-guard.mjs` | 2667 | 4 | 6 | 15 | 10867 |
| `completion-gate.sh` | 119 | 80 | 108 | 174 | 9881 |
| `handoff-resume.sh` | 118 | 31 | 55 | 97 | 4195 |
| `block-dangerous.mjs` | 1529 | 1 | 2 | 3 | 2188 |
| `project-important.sh` | 47 | 38 | 61 | 62 | 1962 |
| `auto-prune-bash.sh` | 13 | 35 | 44 | 44 | 481 |
| `reset-compact-pressure.sh` | 13 | 34 | 38 | 38 | 446 |
| `probe-source-only.sh` | 20 | 10 | 22 | 22 | 216 |
| `probe-s2.sh` | 15 | 10 | 25 | 25 | 164 |

## 7. Per tool / per event cost (chain-runner total where present, else direct sum)

| scope | calls | cost p50 | cost p95 | hook rows/call p50 | direct / chain-runner calls |
|---|---|---|---|---|---|
| PostToolUse Bash | 4598 | 87 | 150 | 2 | 2406 / 2192 |
| PostToolUse Edit | 582 | 129 | 222 | 3 | 351 / 231 |
| PostToolUse Glob | 60 | 78 | 117 | 2 | 0 / 60 |
| PostToolUse Grep | 280 | 15 | 101 | 2 | 0 / 280 |
| PostToolUse Read | 1957 | 37 | 123 | 2 | 393 / 1564 |
| PostToolUse Write | 101 | 132 | 219 | 4 | 46 / 55 |
| PreToolUse Bash | 4749 | 314 | 476 | 6 | 2519 / 2230 |
| PreToolUse Edit | 588 | 327 | 433 | 6 | 356 / 232 |
| PreToolUse Glob | 60 | 59 | 74 | 2 | 0 / 60 |
| PreToolUse Grep | 280 | 7 | 74 | 2 | 0 / 280 |
| PreToolUse Read | 1968 | 40 | 71 | 2 | 404 / 1564 |
| PreToolUse Write | 110 | 344 | 418 | 7 | 46 / 64 |
| event (unattributed) (clustered, gap ≤ 1500ms) | 771 | 318 | 1567 | 1 | 748 / 23 |
| event PostToolUse (clustered, gap ≤ 1500ms) | 7714 | 84 | 154 | 2 | 3332 / 4382 |
| event PreCompact (clustered, gap ≤ 1500ms) | 6 | 49 | 53 | 1 | 0 / 6 |
| event PreToolUse (clustered, gap ≤ 1500ms) | 7879 | 256 | 444 | 6 | 3431 / 4448 |
| event SessionEnd (clustered, gap ≤ 1500ms) | 1 | 2020 | 2020 | 1 | 0 / 1 |
| event SessionStart (clustered, gap ≤ 1500ms) | 107 | 118 | 289 | 2 | 36 / 71 |
| event Stop (clustered, gap ≤ 1500ms) | 116 | 81 | 111 | 1 | 113 / 3 |
| event UserPromptSubmit (clustered, gap ≤ 1500ms) | 339 | 294 | 585 | 4 | 200 / 139 |

## 8. Hook multiplicity proof (repeat-fire check)

| hook | max fires in one tool call | calls observed | fire-count distribution |
|---|---|---|---|
| `auto-allow-bash.sh` | 6 | 4756 | {"1":4755,"6":1} |
| `auto-prune-bash.sh` | 2 | 11 | {"1":9,"2":2} |
| `block-dangerous.mjs` | 1 | 1529 | {"1":1529} |
| `block-dangerous.sh` | 24 | 3651 | {"1":3475,"2":59,"3":55,"6":1,"20":1,"22":58,"23":1,"24":1} |
| `completion-gate.sh` | 3 | 117 | {"1":116,"3":1} |
| `compress-output.sh` | 3 | 4596 | {"1":4595,"3":1} |
| `context-hardcap-gate.sh` | 46 | 5467 | {"1":5465,"5":1,"46":1} |
| `context-window-guard.sh` | 4 | 285 | {"1":262,"2":17,"3":5,"4":1} |
| `handoff-model-guard.sh` | 46 | 5420 | {"1":5417,"2":1,"5":1,"46":1} |
| `handoff-resume.sh` | 4 | 105 | {"1":95,"2":8,"3":1,"4":1} |
| `post-edit-verify.sh` | 4 | 683 | {"1":682,"4":1} |
| `pre-edit-backup.sh` | 6 | 697 | {"1":696,"6":1} |
| `probe-s2.sh` | 15 | 1 | {"15":1} |
| `probe-source-only.sh` | 20 | 1 | {"20":1} |
| `project-important.sh` | 5 | 37 | {"1":33,"2":1,"3":1,"4":1,"5":1} |
| `protect-files.sh` | 26 | 962 | {"1":851,"2":57,"3":1,"10":52,"26":1} |
| `record-execution.mjs` | 1 | 2699 | {"1":2699} |
| `record-execution.sh` | 4 | 4875 | {"1":4873,"3":1,"4":1} |
| `reset-compact-pressure.sh` | 2 | 11 | {"1":9,"2":2} |
| `sensitive-data-guard.mjs` | 3 | 2661 | {"1":2656,"2":4,"3":1} |
| `sensitive-data-guard.sh` | 21 | 4949 | {"1":4927,"2":15,"3":3,"4":1,"5":2,"21":1} |
| `skill-router.sh` | 26 | 985 | {"1":960,"2":18,"3":5,"4":1,"26":1} |
| `stale-spec-guard.sh` | 6 | 706 | {"1":701,"2":4,"6":1} |
| `task-watchdog.sh` | 4 | 895 | {"1":892,"2":2,"4":1} |
| `verification-guard.sh` | 6 | 3411 | {"1":3410,"6":1} |
| `vision-router.sh` | 4 | 285 | {"1":262,"2":17,"3":5,"4":1} |

## 9. hook-chain-runner nested per-script (already-consolidated omp path)

| script | n | p50 | p95 | max |
|---|---|---|---|---|
| `record-execution.mjs` | 2699 | 5 | 16 | 53 |
| `sensitive-data-guard.mjs` | 2670 | 4 | 6 | 15 |
| `handoff-model-guard.sh` | 2507 | 39 | 58 | 166 |
| `context-hardcap-gate.sh` | 2501 | 68 | 82 | 152 |
| `auto-allow-bash.sh` | 2246 | 72 | 82 | 426 |
| `compress-output.sh` | 2192 | 73 | 92 | 169 |
| `verification-guard.sh` | 2186 | 55 | 67 | 305 |
| `record-execution.sh` | 1683 | 66 | 129 | 253 |
| `sensitive-data-guard.sh` | 1634 | 60 | 76 | 203 |
| `block-dangerous.mjs` | 1532 | 1 | 2 | 3 |
| `block-dangerous.sh` | 737 | 79 | 150 | 425 |
| `skill-router.sh` | 446 | 68 | 166 | 280 |
| `protect-files.sh` | 306 | 50 | 59 | 360 |
| `stale-spec-guard.sh` | 306 | 57 | 70 | 149 |
| `pre-edit-backup.sh` | 295 | 59 | 73 | 115 |
| `post-edit-verify.sh` | 286 | 67 | 92 | 184 |
| `task-watchdog.sh` | 286 | 59 | 72 | 118 |
| `vision-router.sh` | 150 | 84 | 161 | 231 |
| `context-window-guard.sh` | 150 | 59 | 74 | 86 |
| `project-important.sh` | 83 | 15 | 104 | 529 |
| `auto-prune-bash.sh` | 82 | 25 | 65 | 75 |
| `reset-compact-pressure.sh` | 82 | 26 | 57 | 70 |
| `handoff-resume.sh` | 82 | 56 | 69 | 86 |
| `reinject-context.sh` | 6 | 49 | 53 | 53 |
| `completion-gate.sh` | 3 | 111 | 134 | 134 |
| `t234-silent.sh` | 3 | 2 | 106 | 106 |
| `session-episode.sh` | 1 | 2020 | 2020 | 2020 |

## 10. settings.json groups (spawn budget per call)

| event | matcher | hooks | registered timeouts | spawns/call |
|---|---|---|---|---|
| PreToolUse | Read|Grep|Glob | sensitive-data-guard.mjs:8 | 18s | 3 |
| PreToolUse | Edit|Write | context-hardcap-gate.sh:8 | 73s | 3 |
| PreToolUse | Bash | verification-guard.sh:8 | 65s | 3 |
| PostToolUse | Read|Grep|Glob | record-execution.mjs:8 | 18s | 3 |
| PostToolUse | Edit|Write | task-watchdog.sh:8 | 34s | 3 |
| PostToolUse | Bash | record-execution.mjs:8 | 30s | 3 |
| UserPromptSubmit | (all) | context-window-guard.sh:10 | 60s | 3 |
| Stop | (all) | completion-gate.sh:8 | 18s | 3 |
| PreCompact | (all) | reinject-context.sh:8 | 18s | 3 |
| SessionStart | (all) | handoff-resume.sh:8 | 50s | 3 |
| SessionEnd | (all) | session-episode.sh:8 | 18s | 3 |

## 11. Recent hot-path additions (`git log --diff-filter=A`)

| commit | date | subject | files added |
|---|---|---|---|
| `c0443e73` | 2026-09-20 | handoff: wave 2 — TASK-003 (block-dangerous.mjs port) + TASK-004 (record-execution.mjs + ledger emitter) + manifest module entries | `templates/.claude/hooks/block-dangerous.mjs`, `templates/.claude/hooks/record-execution.mjs` |
| `79f747b6` | 2026-09-20 | handoff: wave 1 — TASK-001 (runner .mjs module-steps) + TASK-002 (sensitive-data-guard port + field-salvage) | `templates/.claude/hooks/sensitive-data-guard.mjs`, `templates/.claude/ukit/runtime/hook-field-salvage.mjs` |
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

## 12. Findings emitted

| id | evidence | p50 | p95 | status | fixTask |
|---|---|---|---|---|---|
| `chain-pretooluse-read-grep-glob` | telemetry | 38 | 72 | confirmed | TASK-234 |
| `chain-pretooluse-edit-write` | telemetry | 330 | 432 | confirmed | TASK-234 |
| `chain-pretooluse-bash` | telemetry | 314 | 476 | confirmed | TASK-234 |
| `chain-posttooluse-read-grep-glob` | telemetry | 37 | 119 | confirmed | TASK-234 |
| `chain-posttooluse-edit-write` | telemetry | 130 | 222 | confirmed | TASK-234 |
| `chain-posttooluse-bash` | telemetry | 87 | 150 | confirmed | TASK-234 |
| `chain-userpromptsubmit-all` | telemetry | 294 | 585 | confirmed | TASK-234 |
| `chain-stop-all` | telemetry | 81 | 111 | confirmed | TASK-234 |
| `chain-precompact-all` | telemetry | 49 | 53 | confirmed | TASK-234 |
| `chain-sessionstart-all` | telemetry | 118 | 289 | confirmed | TASK-234 |
| `chain-sessionend-all` | telemetry | 2020 | 2020 | confirmed | TASK-234 |
| `hook-hook-chain-runner` | telemetry | 80 | 377 | confirmed | TASK-234 |
| `hook-skill-router-sh` | telemetry | 53 | 135 | confirmed | TASK-234 |
| `hook-vision-router-sh` | telemetry | 74 | 221 | confirmed | TASK-234 |
| `hook-auto-allow-bash-sh` | telemetry | 53 | 86 | confirmed | TASK-234 |
| `hook-block-dangerous-sh` | telemetry | 83 | 237 | confirmed | TASK-234 |
| `hook-context-hardcap-gate-sh` | telemetry | 56 | 89 | confirmed | TASK-234 |
| `hook-pre-edit-backup-sh` | telemetry | 51 | 72 | confirmed | TASK-234 |
| `hook-completion-gate-sh` | telemetry | 80 | 108 | confirmed | TASK-234 |
| `hook-project-important-tail` | telemetry | n/a | 61 | confirmed | TASK-235 |
| `record-execution-multiplicity` | telemetry | 39 | 63 | not-a-bug | - |
| `index-router-cold-start` | telemetry | 294 | 585 | confirmed | TASK-234 |
| `c29-c32-hot-path-additions` | git-log | n/a | n/a | confirmed | TASK-234 |
| `existing-chain-runner-baseline` | telemetry | 80 | 377 | confirmed | TASK-234 |
| `process-floor` | micro-benchmark | 34.835999 | 37.463708 | not-a-bug | TASK-234 |
| `telemetry-append-overhead` | micro-benchmark | 0.041667 | 0.390833 | not-a-bug | - |
| `hook-sensitive-data-guard-mjs-8-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-context-hardcap-gate-sh-8-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-verification-guard-sh-8-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-record-execution-mjs-8-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-task-watchdog-sh-8-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-context-window-guard-sh-10-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-completion-gate-sh-8-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-reinject-context-sh-8-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-handoff-resume-sh-8-unmeasured` | unavailable | n/a | n/a | deferred | - |
| `hook-session-episode-sh-8-unmeasured` | unavailable | n/a | n/a | deferred | - |

