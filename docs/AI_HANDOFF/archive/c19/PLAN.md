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

Manual adversarial review on 2026-09-16 passed after corrections: all 20 task files are ≤80 lines; each has the required sections, an explicit regression, a happy/compatibility case, at least two distinct edge rows, concrete test files/commands, dependencies, interfaces, acceptance criteria, and lint/typecheck N/A. Dependency graph has no cycle; Wave 3 was reordered to match its dependencies; C18 remains visible and unsuperseded. New test/module paths are intentionally executor-created; existing test names were aligned to the repository. Independent Agent review was attempted but unavailable with the verbatim error: `claude-uni-super is temporarily unavailable, so auto mode cannot determine the safety of Agent right now. Wait a moment and then try this action again. If it keeps failing, continue with other tasks that don't require this action and come back to it later. Note: reading files, searching code, and other read-only operations do not require the classifier and can still be used.` No independent signoff is claimed.
## Plan Review Log

### Round 1 — 2026-09-17 · bao-opus (independent reviewer)
Status: Issues Found
REVIEWER_MODEL: bao-opus

Findings:
1. blocking — Mandatory footer missing: the document ends at `## Planner self-audit` (PLAN.md:88) with no `## Planner Report` section and no `PLANNER_MODEL:` line anywhere, so the planner's self-reported model ID is unrecorded and the C19 model-isolation audit trail cannot start. Fix: append a `## Planner Report` section at the end of this file containing `PLANNER_MODEL: <planner's exact model ID>` (keep all `## Planner self-audit` content unchanged).
2. minor — §5 (PLAN.md:69) claims "No lint/typecheck script exists in `package.json`; N/A." This review was restricted to PLAN.md only, so the claim is unverified; if any lint/typecheck script does exist, every task's Verification Commands must include it (the per-task code-review gate blocks on this at step 0). Fix: verify the claim once and correct §5 or the affected task commands.

NOTES: Sections §1–§7 are present and substantive. Wave structure covers exactly TASK-013..032 (1+6+4+5+4=20) and is consistent with §2 finding families; Wave 3's explicit dependency order (028 → 024/027 → 026 → 025 last) matches the self-audit's reorder claim; locked constraints from §1 (fail-closed default-ON gate, no secret echo, user-owned allowlist, `ukit install` only) are restated verbatim and unweakened in §4/§6; slices are bounded with justified family splits; no YAGNI concerns. The `## Plan Review Log` section did not exist prior to this entry (created by this append — not a finding).

### Round 1 resolution — 2026-09-17 · planner
Status: Findings Addressed

1. blocking (fixed): mandatory footer appended at the very end of this file as `## Planner Report` + `PLANNER_MODEL:`; all `## Planner self-audit` content unchanged.
2. minor (verified — claim holds, no correction required): `package.json` re-checked on 2026-09-17. Defined scripts: `start`, `doctor`, `diff`, `index:build`, `index:refresh`, `index:query`, `bug:triage`, `skill:audit`, `test`, `test:watch`, `test:artifact`, `test:release-core`, `release:verify`; `devDependencies` is vitest only (no eslint/biome/typescript). No `lint`/`typecheck` script exists, so §5's N/A stands and no task Verification Commands require a lint/typecheck entry; `docs/AI_HANDOFF/tasks/` left untouched.

## Planner Report
PLANNER_MODEL: bao-opus
PLAN_REVIEW: Approved by bao-opus (Round 2 — 0 blocking; Round 1 findings resolved: Planner Report footer added, §5 lint/typecheck N/A verified against package.json)

### Round 2 — 2026-09-17
Status: Approved
REVIEWER_MODEL: bao-opus

Findings: none

NOTES: Round 1 blocking verified fixed — `## Planner Report` + `PLANNER_MODEL: bao-opus` now end the file (PLAN.md:111-112) with `## Planner self-audit` unchanged at PLAN.md:88-92. Round 1 minor resolved by the planner's recorded package.json re-check (PLAN.md:109); its script inventory matches §5's own commands (`yarn test`, `test:release-core`, `test:artifact`, Vitest-targeted), so §5's N/A correctly stands unmodified. Round 1's line citations (PLAN.md:69, PLAN.md:88) still hit identical content, confirming an append-only revision with the Round 1 log intact. Final pass over §1-§7 + footer: no placeholders, wave coverage still 20/20 tasks (013-032) with Wave 3 order matching its dependencies, §1 locked security constraints restated verbatim and unweakened in §4/§6 — no completeness/consistency/clarity/scope/YAGNI issues. This round's scope was PLAN.md-only per protocol, so the lint/typecheck acceptance rests on the planner's dated verification.

## Addendum — TASK-033 (2026-09-17, user-ordered mid-cycle)

Live stall class surfaced in a downstream project after C19 planning closed; user ordered "lên plan fix bug này luôn". Two halves:

1. **Ours (fixed in TASK-033)** — the sensitive-data gate blocked harness-injected `<task-notification>` / `<system-reminder>` / `<cross-session-message>` UserPromptSubmit envelopes that quoted secret-shaped TEST FIXTURES (the TASK-014 task/test text contains fake tokens). The block silently dropped the notification → pipeline stalled at "Waiting for N background agents". Fix: machine-envelope lane — envelopes deliver (exit 0) with a redacted labels/counts-only systemMessage; user-typed prompts and all other channels stay fail-closed. Detection stays format-true; no value is ever echoed; gate remains default-ON.
2. **Vendor-side (documented, not fixable here)** — the UNIC gateway's own secret filter blocks whole model requests containing secret-shaped fixture text; this silently killed executor agents and intermittently blocked orchestrator replies. Mitigation for all future briefs: reference fixture FILES by path (agents Read them locally) instead of pasting fixture values into prompts/briefs; the vendor `SECRET_GUARD_ALLOWLIST` is the escape hatch for unavoidable sample values.

Scope guard: the original C19 task set (TASK-013..032) is unchanged; TASK-033 is an extra row reviewed in the same R-phases.

## Addendum — wave-5 copy-back clobber postmortem (2026-09-17)

**Symptom:** after wave-5 copy-backs, `tests/hooks/contextWindowGuard.test.js` (4) + `autoPermissionHooks.test.js` (1) failed deterministically on main, though each task's own worktree was green.

**Root cause (two distinct defects, both from the same wave):**
1. TASK-019 and TASK-029 both target the SAME live file. Their Target Files lists look disjoint — TASK-029 names `.claude/hooks/context-window-guard.sh` (live mirror) while TASK-019 names `templates/.claude/hooks/*.sh` (template) — but the copy-back writes BOTH onto the same live/template pair. TASK-029's capacity-source logic (merged first, `3afc88e`) was overwritten by TASK-019's copy-back (`66787f9`), whose worktree branched before `3afc88e` existed and therefore carried a pre-029 guard.
2. TASK-019's telemetry arm adds one advisory `node hook-telemetry.mjs --finish` spawn to every wrapper's cleanup path. `autoPermissionHooks.test.js` counted node invocations and expected exactly one; it now sees two (decision + advisory finish).

**Fix (`70e716e`):** re-merged the TASK-029 guard body with TASK-019's 4-line telemetry arm; updated the node-count assertion to `['8','2']` (decision path still exactly one locked invocation).

**Lesson for the conflict check (I2) and future waves:** the planner's per-task "Target Files" disjointness test is insufficient because of the template↔live-mirror duality and the all-wrappers copy-back. A task touching `templates/.claude/hooks/` implicitly collides with any task touching `.claude/hooks/` in the same wave. Treat template and live paths as the SAME file for same-wave conflict detection. A wave-boundary full `yarn test` (not just per-task targeted suites) is what caught this — keep running it at every boundary.

**Second lesson (same wave, TASK-025):** the executor's §Verification Commands were the three task-local test files only (29/29 green), but two cross-cutting consistency suites failed on copy-back: `hookWatchdogCoverage` (every node-spawning runtime script must arm the self-deadline watchdog — the new `stop-coordinator.mjs` did not) and `templateParity`/`autoCompactWindow` (live mirror + rendered `settings.json` must be re-synced after a Stop-hook change; a raw template copy leaves `{{…}}` placeholders unrendered). Neither is visible from a task-local test run. **Future constraint:** a task that adds a runtime module or changes a hook must include the relevant `tests/consistency/*` suite in its Verification Commands, and copy-back must re-render `settings.json` rather than copy the template.
