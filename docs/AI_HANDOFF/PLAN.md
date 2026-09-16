# PLAN — Cycle C19: intermittent hang liveness hardening

## §1 Intent

UKit intermittently appears frozen during prompt submission, tool hooks, indexing, and Stop continuation. This cycle converts the forensic audit into implementable, TDD-first work. The user selected “Audit + tái hiện” and asked for at least 10, preferably 20, bugs with root cause, exact fix specs, regression tests, commands, acceptance criteria, and rollout order.

Locked constraints: “Sensitive-data gate is fail-closed and default-ON.” Never echo detected secrets. Only the user may edit `.ukit/storage/security/allowlist.json`. Do not weaken security to reduce latency. Do not use destructive commands for reproductions. Ordinary contributors still use one command: `ukit install`.

## §2 Evidence and classification

Controlled reproductions on 2026-09-16 established the following:

| ID | Finding | Severity / confidence | Repro evidence |
|---|---|---|---|
| H01 | Shell wrappers read/copy all stdin before Node watchdog starts | High / confirmed | 32 MiB `task-watchdog.sh` input took 581.9 ms even with `UKIT_HOOK_DEADLINE_MS=1`; cap happens after `cat` |
| H02 | Node timer cannot interrupt synchronous child/process or sync filesystem work | Critical / confirmed | 100 ms timer remained unfired while `execFileSync` blocked 720 ms |
| H03 | Wrapper timeout does not kill Node grandchild/process tree | Critical / confirmed | wrapper timed out with SIGTERM/ETIMEDOUT; recorded grandchild remained alive; safely terminated by harness |
| H04 | Context guard synchronously reads/parses up to 24 MiB on every prompt | High / confirmed design risk | 23 MiB transcript: 328.7 ms cold, 121.9/118.5 ms warm on healthy local temp disk; external-volume stall remains unbounded by timer |
| H05 | Vision hook has a 3 s watchdog around a 6 s `execFileSync` | High / confirmed | source mismatch plus H02 proves watchdog cannot enforce the shorter deadline |
| H06 | OMP chains serialize hooks and scale to 16–24 s | High / confirmed | six 200 ms hooks produced 1,254 ms runner time; configured six-hook budget is 24,000 ms |
| H07 | OMP runner’s 2 MiB output cap is treated as a killed child | High / confirmed | 3 MiB stdout produced `ENOBUFS`, `code=1`, `killed=true` after 18 ms |
| H08 | Direct Claude hooks have no equivalent per-hook latency telemetry | Medium / confirmed | telemetry writer exists only in `hook-chain-runner.mjs`; no direct-hook writer found |
| H09 | Index stale-check and rebuild enumerate the repository twice | High / confirmed | changed fixture used four Git invocations after initial build: 2 stale-check + 2 rebuild |
| H10 | Each Git discovery can consume ~30 s before fallback | High / source-confirmed | two sequential `spawnSync` calls, each timeout 15 s |
| H11 | Filesystem fallback has no top-level deadline/cancellation | Critical / source-confirmed | `collectFiles` loop/readdir/stat has no abort/deadline |
| H12 | Fallback follows directory symlinks outside project root | Critical / confirmed | failed-Git fixture indexed `linked/external.js` whose real path was outside root |
| H13 | Git candidate stat uses unbounded `Promise.all` | High / source-confirmed | one stat promise per discovered candidate with no concurrency limit |
| H14 | `refresh-index --changed` is log-only, not incremental | Medium / confirmed | flag parsed and printed but never affects stale check/build |
| H15 | Index refresh/build lacks a top-level deadline | High / source + field evidence | source has no deadline; real refresh exceeded 120 s and Git commands exceeded 30 s |
| H16 | Task-watchdog state update is lost under concurrency | Critical / confirmed | 16 concurrent increments persisted as 1 |
| H17 | Completion gate and task watchdog independently block Stop | High / source-confirmed | Stop registers both hooks; ordinary completion allows 6 + final-notice block, watchdog adds up to 2 |
| H18 | Vibecode bypasses continuation cap | Critical / confirmed | continuation counts 0,1,5,6,7,20,100 all returned `continue=true` |
| H19 | Ledger lock timeout runs mutation unlocked | High / source-confirmed | bounded lock is liveness-friendly but permits last-writer-wins evidence loss |
| H20 | Permission/session-start locks spend 5 s inside 8 s host budget | High / source-confirmed | lock maxWait=5,000 ms; sync lock I/O and only 3 s remaining margin |
| H21 | `verification-guard` uses `Atomics.wait`, disabling timer progress | High / source-confirmed | `Atomics.wait` in same process as 3 s setTimeout; installed hook is wired by install pipeline even if absent from current dev settings |
| H22 | Fixed hard cap 500k may exceed actual backend window | High / design-confirmed | runtime config assumes 500k without capability negotiation |
| H23 | Skill router is a 3,016-line hot-path program on prompts and mutations | Medium / source-confirmed | broad route/state/memory work executes in latency-sensitive hooks |
| H24 | OMP bridge performs synchronous payload writes and stale sweeps per chain | Medium / source-confirmed | synchronous cache filesystem work occurs before runner timeout scope |
| H25 | Current checkout retains legacy stream posture despite 2.4.2 source migration | Critical / confirmed configuration drift | `.claude/settings.json` still has fallback `1` + idle `600000`; template/source defaults are fallback `0` + idle `120000` |

H02 is a causal multiplier for H04/H05/H20/H21/H24, not a duplicate symptom. H09–H15 form one indexing failure family but require bounded slices because discovery reuse, fallback containment, and cancellation have different interfaces/tests. H17–H19 form the Stop/state family.

## §3 Causal model

Prompt freeze: host invokes several hooks → wrapper materializes input → synchronous Node work blocks event loop → self-watchdog cannot fire → host may kill only the wrapper → grandchild can survive. On OMP, serial composition multiplies latency and ENOBUFS is misclassified as timeout infrastructure.

Index freeze: stale check performs full discovery → rebuild repeats full discovery → two 15 s Git probes per pass → Git failure enters an unbounded symlink-following walk → unbounded stats amplify external-volume pressure. `--changed` provides no fast path.

Stop freeze: completion gate and watchdog independently emit block decisions. Concurrent unlocked state writes lose counters, while vibecode has no absolute continuation cap. Missing direct latency/correlation telemetry makes these paths indistinguishable from gateway stalls.

## §4 Implementation waves

Wave 0 (configuration): TASK-013 migrates the checked-in dev settings to the already-tested 2.4.2 fail-fast posture.

Wave 1 (hook boundary): TASK-014 introduces bounded stdin transport; TASK-015 removes blocking sync work from hot hooks; TASK-016 adds process-group cancellation; TASK-017 contains context scanning; TASK-018 fixes chain ENOBUFS/budgets; TASK-019 adds direct telemetry. Security guard semantics remain unchanged.

Wave 2 (index): TASK-020 reuses a discovery snapshot; TASK-021 bounds Git/fallback and rejects symlink escape; TASK-022 limits I/O concurrency and adds cancellation; TASK-023 makes `--changed` real.

Wave 3 (Stop/state/locks), dependency order: TASK-028 replaces blocking lock waits and `Atomics.wait`; then TASK-024 serializes watchdog state and TASK-027 preserves ledger evidence; TASK-026 adds a vibecode circuit breaker; TASK-025 coordinates Stop decisions last.

Wave 4 (adaptive policy): TASK-029 negotiates context cap; TASK-030 budgets/caches skill-router work; TASK-031 moves OMP bridge payload maintenance off the critical path; TASK-032 adds a liveness integration suite and failure classifier.

Run targeted tests per task, then full `yarn test` at each wave boundary. Roll out behind internal compatibility paths where protocol shape changes. Never make sensitive-data detection advisory.

## §5 Verification strategy

Every task is bugfix work and must follow RED → GREEN. Tests must use temp directories, fake hooks/Git binaries, deterministic delays, and non-secret synthetic payloads. Do not rely on sleeping external volumes or destructive commands. Process tests must record and clean up every spawned PID. Timing assertions use generous upper bounds and assert classification/state, not millisecond precision.

No lint/typecheck script exists in `package.json`; N/A. Targeted Vitest commands are specified in each task. Wave boundary command: `yarn test`. Final release checks: `yarn test:release-core` and `yarn test:artifact`.

## §6 Global acceptance criteria

- At least 20 distinct findings remain traceable from evidence to one implementation task.
- Every hot hook starts its enforceable deadline before unbounded input/I/O/child work.
- A timed-out hook leaves no live descendant owned by the test.
- Context scanning is tail-bounded and asynchronous; no 24 MiB whole-file hot-path parse.
- Index stale-check/build share discovery, fallback cannot leave root, and all discovery paths have deadline + bounded concurrency.
- Stop blocking has one coordinator and an absolute cap in every autonomy mode.
- Concurrent state updates preserve all monotonic counters/evidence.
- Direct and OMP hook paths emit bounded, redacted latency/failure telemetry.
- Security invariants remain verbatim: “Sensitive-data gate is fail-closed and default-ON.” No secret values in logs/errors; allowlist remains user-owned.
- Installation remains `ukit install`; no new contributor command.

## §7 Task map

TASK-013 through TASK-032 are in `docs/AI_HANDOFF/tasks/`. Each task is ≤80 lines, owns a bounded interface, embeds its own tests, verification commands, dependencies, and acceptance criteria.

## Planner self-audit

Scope is intentionally split into 20 tasks because the user requested coder-ready specs and RULES requires bounded task files. Confirmed defects are separated from source-confirmed risks; no claim says the current source already fixed a defect unless tests/source prove it. Gateway outage remains a separate correlation lane: hook/index fixes must not be presented as a universal explanation for provider-side silence.
