# perf-measure.md — raw measurement notes (TASK-233)

Generated: 2026-09-20T20:25:35.265Z

Appendix source for `docs/AI_REPORT/AI_REVIEW_BUGS_REPORT.md`. Every number in
`perf-findings.json` comes from one of the four sources below. TASK-236 re-runs
the identical command for the before/after table (SPEC §5). Two numbers from two
different snapshots are only comparable once their provenance line agrees.

## 1. Reproduce

```bash
node scripts/perf/audit-perf.mjs \
  --telemetry-dir "/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.ukit/storage/cache/hook-latency" \
  --out "/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006/scripts/perf/perf-findings.json"
node scripts/perf/diff-perf-findings.mjs <earlier-snapshot>.json scripts/perf/perf-findings.json
node --test tests/handoff/c33/perfFindings.test.js

- root: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006`
- settings.json: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-006/templates/.claude/settings.json`
- hooks resolved from: `NOT FOUND`
- telemetry: `/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.ukit/storage/cache/hook-latency` — 55285 rows in 103 files
- snapshot provenance: generatedAt `2026-09-20T20:25:35.265Z`, telemetryRows: 55285, telemetryFiles: 103 — hooks append continuously, so a report is a point-in-time view, not a stable dataset
- benchmark iterations per subject: 10

## 2. Process floor (live spawnSync, ms)

| subject | p50 | p95 | max |
|---|---|---|---|
| `bash -c true` | 1.82 | 3.11 | 3.11 |
| `node -e 0` | 14.75 | 15.39 | 15.39 |
| `node hook-telemetry.mjs --finish` | 17.66 | 18.19 | 18.19 |

A hook row = wrapper bash + node runtime + advisory telemetry child = **3 processes**.

## 3. Telemetry append overhead (O5 — in-process `appendTelemetryRow`, ms)

| subject | iterations | p50 | p95 | max |
|---|---|---|---|---|
| `appendTelemetryRow` → throwaway temp root | 10 | 0.038 | 0.356 | 0.356 |

Writer: `templates/.claude/ukit/runtime/hook-telemetry.mjs`. Measured against a temp project root, so auditing a tree never adds rows to the dataset it is counting.

## 4. Per-hook standalone re-run (`/bin/bash <script>` with `{}` on stdin, ms)
| hook | p50 | p95 | max |
|---|---|---|---|
| _(no settings hook resolvable from this root)_ | | | |

## 5. Router/index helper cold start (ms)

| helper | p50 | p95 | max |
|---|---|---|---|
| `query-index.mjs` | 22.8 | 24.9 | 24.9 |

## 6. Per-hook telemetry (every hook with rows)

| hook | n | p50 | p95 | max | total |
|---|---|---|---|---|---|
| `hook-chain-runner` | 7494 | 83 | 386 | 2020 | 1062916 |
| `block-dangerous.sh` | 5107 | 83 | 237 | 426 | 461434 |
| `sensitive-data-guard.sh` | 5001 | 45 | 91 | 1591 | 398855 |
| `context-hardcap-gate.sh` | 5083 | 58 | 90 | 291 | 310612 |
| `auto-allow-bash.sh` | 4359 | 56 | 88 | 285 | 245614 |
| `compress-output.sh` | 4206 | 49 | 67 | 207 | 214967 |
| `record-execution.sh` | 4880 | 39 | 63 | 178 | 207226 |
| `handoff-model-guard.sh` | 5037 | 22 | 54 | 189 | 128254 |
| `verification-guard.sh` | 3025 | 35 | 62 | 137 | 121090 |
| `skill-router.sh` | 969 | 54 | 131 | 311 | 61816 |
| `protect-files.sh` | 1469 | 22 | 160 | 344 | 57143 |
| `task-watchdog.sh` | 857 | 39 | 218 | 237 | 40808 |
| `pre-edit-backup.sh` | 660 | 52 | 73 | 216 | 33277 |
| `stale-spec-guard.sh` | 670 | 48 | 72 | 169 | 31818 |
| `post-edit-verify.sh` | 644 | 43 | 62 | 145 | 29475 |
| `vision-router.sh` | 287 | 76 | 222 | 395 | 27687 |
| `context-window-guard.sh` | 287 | 48 | 86 | 109 | 14534 |
| `record-execution.mjs` | 1922 | 5 | 16 | 53 | 12051 |
| `completion-gate.sh` | 119 | 80 | 108 | 174 | 9881 |
| `sensitive-data-guard.mjs` | 1900 | 4 | 6 | 15 | 7793 |
| `handoff-resume.sh` | 100 | 32 | 60 | 97 | 3671 |
| `project-important.sh` | 47 | 38 | 61 | 62 | 1962 |
| `block-dangerous.mjs` | 1127 | 1 | 2 | 3 | 1623 |
| `probe-source-only.sh` | 20 | 10 | 22 | 22 | 216 |
| `probe-s2.sh` | 15 | 10 | 25 | 25 | 164 |

## 7. Per tool / per event cost (chain-runner total where present, else direct sum)

| scope | calls | cost p50 | cost p95 | hook rows/call p50 | direct / chain-runner calls |
|---|---|---|---|---|---|
| PostToolUse Bash | 4206 | 88 | 152 | 2 | 2406 / 1800 |
| PostToolUse Edit | 544 | 129 | 224 | 3 | 351 / 193 |
| PostToolUse Glob | 59 | 78 | 117 | 2 | 0 / 59 |
| PostToolUse Grep | 223 | 24 | 104 | 2 | 0 / 223 |
| PostToolUse Read | 1672 | 42 | 127 | 2 | 393 / 1279 |
| PostToolUse Write | 97 | 132 | 223 | 4 | 46 / 51 |
| PreToolUse Bash | 4347 | 329 | 482 | 6 | 2519 / 1828 |
| PreToolUse Edit | 550 | 326 | 437 | 6 | 356 / 194 |
| PreToolUse Glob | 59 | 59 | 74 | 2 | 0 / 59 |
| PreToolUse Grep | 223 | 8 | 75 | 2 | 0 / 223 |
| PreToolUse Read | 1683 | 44 | 73 | 2 | 404 / 1279 |
| PreToolUse Write | 103 | 345 | 418 | 6 | 46 / 57 |
| event (unattributed) (clustered, gap ≤ 1500ms) | 770 | 318 | 1567 | 1 | 747 / 23 |
| event PostToolUse (clustered, gap ≤ 1500ms) | 6924 | 86 | 158 | 2 | 3319 / 3605 |
| event PreCompact (clustered, gap ≤ 1500ms) | 5 | 49 | 53 | 1 | 0 / 5 |
| event PreToolUse (clustered, gap ≤ 1500ms) | 7089 | 268 | 452 | 6 | 3431 / 3658 |
| event SessionEnd (clustered, gap ≤ 1500ms) | 1 | 2020 | 2020 | 1 | 0 / 1 |
| event SessionStart (clustered, gap ≤ 1500ms) | 91 | 116 | 268 | 2 | 36 / 55 |
| event Stop (clustered, gap ≤ 1500ms) | 116 | 81 | 111 | 1 | 113 / 3 |
| event UserPromptSubmit (clustered, gap ≤ 1500ms) | 313 | 298 | 582 | 4 | 200 / 113 |

## 8. Hook multiplicity proof (repeat-fire check)

| hook | max fires in one tool call | calls observed | fire-count distribution |
|---|---|---|---|
| `auto-allow-bash.sh` | 6 | 4354 | {"1":4353,"6":1} |
| `block-dangerous.mjs` | 1 | 1127 | {"1":1127} |
| `block-dangerous.sh` | 24 | 3651 | {"1":3475,"2":59,"3":55,"6":1,"20":1,"22":58,"23":1,"24":1} |
| `completion-gate.sh` | 3 | 117 | {"1":116,"3":1} |
| `compress-output.sh` | 3 | 4204 | {"1":4203,"3":1} |
| `context-hardcap-gate.sh` | 46 | 5034 | {"1":5032,"5":1,"46":1} |
| `context-window-guard.sh` | 4 | 259 | {"1":238,"2":15,"3":5,"4":1} |
| `handoff-model-guard.sh` | 46 | 4987 | {"1":4984,"2":1,"5":1,"46":1} |
| `handoff-resume.sh` | 4 | 89 | {"1":81,"2":6,"3":1,"4":1} |
| `post-edit-verify.sh` | 4 | 641 | {"1":640,"4":1} |
| `pre-edit-backup.sh` | 6 | 655 | {"1":654,"6":1} |
| `probe-s2.sh` | 15 | 1 | {"15":1} |
| `probe-source-only.sh` | 20 | 1 | {"20":1} |
| `project-important.sh` | 5 | 37 | {"1":33,"2":1,"3":1,"4":1,"5":1} |
| `protect-files.sh` | 26 | 917 | {"1":806,"2":57,"3":1,"10":52,"26":1} |
| `record-execution.mjs` | 1 | 1922 | {"1":1922} |
| `record-execution.sh` | 4 | 4875 | {"1":4873,"3":1,"4":1} |
| `sensitive-data-guard.mjs` | 3 | 1896 | {"1":1893,"2":2,"3":1} |
| `sensitive-data-guard.sh` | 21 | 4949 | {"1":4927,"2":15,"3":3,"4":1,"5":2,"21":1} |
| `skill-router.sh` | 26 | 916 | {"1":894,"2":15,"3":5,"4":1,"26":1} |
| `stale-spec-guard.sh` | 6 | 661 | {"1":656,"2":4,"6":1} |
| `task-watchdog.sh` | 4 | 852 | {"1":849,"2":2,"4":1} |
| `verification-guard.sh` | 6 | 3020 | {"1":3019,"6":1} |
| `vision-router.sh` | 4 | 259 | {"1":238,"2":15,"3":5,"4":1} |

## 9. hook-chain-runner nested per-script (already-consolidated omp path)

| script | n | p50 | p95 | max |
|---|---|---|---|---|
| `handoff-model-guard.sh` | 2074 | 39 | 59 | 166 |
| `context-hardcap-gate.sh` | 2068 | 68 | 84 | 152 |
| `record-execution.mjs` | 1922 | 5 | 16 | 53 |
| `sensitive-data-guard.mjs` | 1903 | 4 | 6 | 15 |
| `auto-allow-bash.sh` | 1844 | 72 | 83 | 426 |
| `compress-output.sh` | 1800 | 73 | 95 | 169 |
| `verification-guard.sh` | 1795 | 56 | 68 | 305 |
| `record-execution.sh` | 1683 | 66 | 129 | 253 |
| `sensitive-data-guard.sh` | 1634 | 60 | 76 | 203 |
| `block-dangerous.mjs` | 1130 | 1 | 2 | 3 |
| `block-dangerous.sh` | 737 | 79 | 150 | 425 |
| `skill-router.sh` | 376 | 69 | 168 | 280 |
| `protect-files.sh` | 261 | 50 | 59 | 360 |
| `stale-spec-guard.sh` | 261 | 58 | 72 | 149 |
| `pre-edit-backup.sh` | 253 | 59 | 74 | 115 |
| `post-edit-verify.sh` | 244 | 68 | 94 | 184 |
| `task-watchdog.sh` | 244 | 59 | 74 | 118 |
| `vision-router.sh` | 122 | 84 | 164 | 231 |
| `context-window-guard.sh` | 122 | 61 | 74 | 86 |
| `project-important.sh` | 65 | 15 | 105 | 529 |
| `auto-prune-bash.sh` | 64 | 25 | 42 | 75 |
| `reset-compact-pressure.sh` | 64 | 25 | 39 | 58 |
| `handoff-resume.sh` | 64 | 57 | 79 | 86 |
| `reinject-context.sh` | 5 | 49 | 53 | 53 |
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
| `chain-pretooluse-read-grep-glob` | telemetry | 44 | 73 | confirmed | TASK-234 |
| `chain-pretooluse-edit-write` | telemetry | 330 | 436 | confirmed | TASK-234 |
| `chain-pretooluse-bash` | telemetry | 329 | 482 | confirmed | TASK-234 |
| `chain-posttooluse-read-grep-glob` | telemetry | 42 | 126 | confirmed | TASK-234 |
| `chain-posttooluse-edit-write` | telemetry | 130 | 224 | confirmed | TASK-234 |
| `chain-posttooluse-bash` | telemetry | 88 | 152 | confirmed | TASK-234 |
| `chain-userpromptsubmit-all` | telemetry | 298 | 582 | confirmed | TASK-234 |
| `chain-stop-all` | telemetry | 81 | 111 | confirmed | TASK-234 |
| `chain-precompact-all` | telemetry | 49 | 53 | confirmed | TASK-234 |
| `chain-sessionstart-all` | telemetry | 116 | 268 | confirmed | TASK-234 |
| `chain-sessionend-all` | telemetry | 2020 | 2020 | confirmed | TASK-234 |
| `hook-hook-chain-runner` | telemetry | 83 | 386 | confirmed | TASK-234 |
| `hook-skill-router-sh` | telemetry | 54 | 131 | confirmed | TASK-234 |
| `hook-vision-router-sh` | telemetry | 76 | 222 | confirmed | TASK-234 |
| `hook-auto-allow-bash-sh` | telemetry | 56 | 88 | confirmed | TASK-234 |
| `hook-block-dangerous-sh` | telemetry | 83 | 237 | confirmed | TASK-234 |
| `hook-context-hardcap-gate-sh` | telemetry | 58 | 90 | confirmed | TASK-234 |
| `hook-pre-edit-backup-sh` | telemetry | 52 | 73 | confirmed | TASK-234 |
| `hook-completion-gate-sh` | telemetry | 80 | 108 | confirmed | TASK-234 |
| `hook-project-important-tail` | telemetry | n/a | 61 | confirmed | TASK-235 |
| `record-execution-multiplicity` | telemetry | 39 | 63 | not-a-bug | - |
| `index-router-cold-start` | telemetry | 298 | 582 | confirmed | TASK-234 |
| `c29-c32-hot-path-additions` | git-log | n/a | n/a | confirmed | TASK-234 |
| `existing-chain-runner-baseline` | telemetry | 83 | 386 | confirmed | TASK-234 |
| `process-floor` | micro-benchmark | 34.230624 | 36.691084000000004 | not-a-bug | TASK-234 |
| `telemetry-append-overhead` | micro-benchmark | 0.037875 | 0.355833 | not-a-bug | - |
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

