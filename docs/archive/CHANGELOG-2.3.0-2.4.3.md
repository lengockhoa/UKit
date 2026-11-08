# Changelog archive — 2.3.0 through 2.4.3

Moved verbatim from the root `CHANGELOG.md` in 3.4.80 (repository only; not shipped in the npm package).

## 2.4.3 - 2026-09-18

C19 liveness-hardening release (23 handoff tasks): a full sweep of the shipped hook and
runtime surface against the freeze/stall/orphan classes behind the recurring "session
stands still mid-turn" reports, plus the regression instruments that keep them closed.

- **Bounded hook stdin staging (H01)**: `hook-input.sh`/`hook-input.mjs` runtime helpers
  plus bounded-staging fallback blocks in all 16 hook wrapper templates — a producer that
  never closes the pipe can no longer hold a hook open (SIGKILL at the staging bound).
- **Deadline-aware hot-hook filesystem work**: hook runtime modules self-arm on
  `UKIT_HOOK_DEADLINE_MS` so a wedged read or lock wait exits inside the hook budget
  instead of orphaning a node child.
- **Process-tree + lock containment**: bounded process-tree kill when a descendant escapes
  its group, atomic quarantine of validated stale lock generations, owner-stamp failure
  no longer runs the callback under an ownerless lock, and deep-freeze + containment
  fail-closed for discovery snapshot reuse.
- **Liveness suite + classifier**: `src/diagnostics/classifyHang.js`, `tests/liveness/`,
  and the `test:liveness` script — evidence-only hang classification (an external signal
  is not a TERM→KILL leak) with regression scenarios pinned in tests.
- **Execution-ledger hardening**: bounded route-scoped ledger journal, overflow guard on
  drain commits, journal-local locking, and the Stop coordinator
  (`stop-coordinator.mjs`) with its extracted watchdog path.
- **Runtime shipping fix**: the install pipeline ships every packaged
  `.claude/ukit/runtime` module via the `ukit-runtime-scripts` directory item (TASK-035),
  closing the class where a new runtime module shipped to npm but never installed.

## 2.4.2 - 2026-09-16

Fix: the gateway resilience posture disabled the only recovery path a buffering gateway
leaves open — the direct client-side cause of the recurring "session stands still mid-turn
until the user interrupts and re-prompts" freeze. Live probes of the stall-class gateway on
2026-09-16 proved the full chain: the gateway still buffers entire streams (a 16-token
probe returned 23 SSE events in ONE body read), so a long generation is silent until it
finishes; the non-streaming route is healthy (HTTP 200 + valid Anthropic Message); and the
managed env shipped since 2.3.16 kept the non-streaming fallback DISABLED with a 10-minute
stream-idle watchdog — meaning the client sat in dead air and, on abort, had no recovery
path at all. The managed posture now flips to fail-fast-and-recover.

- **Posture flip** (`src/core/gatewayResilienceEnv.js`): `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK`
  managed default `'1'` → `'0'` (fallback stays enabled — on a buffering gateway a
  non-streaming POST is the one request shape without an idle watchdog), and
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS` `'600000'` → `'120000'` (a silent stream aborts after
  2 minutes and recovers via the healthy non-streaming route instead of hanging for 10).
  Values equal to the previously shipped defaults are UKit's own earlier writes and are
  migrated on the next `ukit install` (new `GATEWAY_RESILIENCE_ENV_LEGACY_DEFAULTS` map +
  `migrated` report field, backup written as usual); genuinely user-tuned values are still
  never touched.
- **Probe misdiagnosis fixed** (`src/core/gatewayProbe.js`): the probe 404'd healthy
  alias-based gateways because it POSTed the built-in default `claude-sonnet-4-5`, which is
  not provisioned there ("No active credentials for provider: claude", `model_not_found`,
  reproduced live) while real sessions run on the `ANTHROPIC_DEFAULT_*_MODEL` lane aliases.
  The probe now resolves `ANTHROPIC_MODEL` → `ANTHROPIC_DEFAULT_OPUS/SONNET/HAIKU_MODEL`
  before the built-in default and reports the probed model. `anthropic-version` is now sent
  for the Bearer scheme too (live-verified accepted), and the API key is resolved through
  the same 3-tier order as the base URL (env → project settings → home settings) so plain
  terminals no longer probe keyless (`resolveGatewayApiKey`).
- **request-id re-classified** (same file, `docs/GATEWAY.md` §3): a missing `request-id`
  on an HTTP 200 + valid Anthropic Message is an advisory hint, not a FAIL — the real
  gateway ships no request-id even on healthy responses and sessions complete fine. The
  Message-shape hard gate still catches the 888-byte error-envelope class from 2.3.16.
- **Docs**: `docs/GATEWAY.md` intro/§1/§2/§3/§4/§5 updated for the fail-fast posture,
  the 2026-09-16 buffering reconfirmation, the legacy-value migration, and the probe's
  alias-model + key resolution.
- **Verification**: focused suites green (gatewayProbe 14, gatewayResilienceEnv 23,
  packageVersion 3); full `yarn test` green; live re-probe after the fix reports the alias
  model, a healthy non-streaming route, and the still-present buffering signature.
- **Orphan-leak class closed for the remaining hooks (2.4.1 follow-up)**: the 2.4.1 watchdog
  shipped in exactly one hook (`skill-router.sh`); the other 18 node-spawning hooks could still
  orphan a node grandchild to launchd when their work hung (wedged import, stalled mount — this
  repo lives on an external volume). Every remaining hook now arms the same wall-clock
  self-deadline: inline heredoc/`node -e` blocks carry
  `setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()` directly, wrapper hooks pass
  `UKIT_HOOK_DEADLINE_MS` (default 3000 ms) and their runtime scripts (`execution-ledger`,
  `output-compression`, `reinject-context`, `post-edit-verify`, `pre-edit-backup`,
  `stale-spec-check`) self-exit only when that env var is present, so CLI usage is never
  self-killed. Lock-mutation blocks with a 5000 ms bounded wait (auto-allow-bash,
  auto-prune-bash, reset-compact-pressure) use an 8000 ms deadline so the watchdog can never
  fire while the mutation is legally waiting for the lock.
  `tests/consistency/hookWatchdogCoverage.test.js` enforces the coverage for every future hook.
- **Bounded stdin transport for the hook chain (C19 wave 1, H01)**: hook payloads no longer
  materialize unbounded in a shell variable or the exec environment — the exec-env path that
  made large PreToolUse payloads fail `exec` outright (E2BIG) on macOS. New
  `templates/.claude/ukit/runtime/hook-input.sh` (`ukit_stage_hook_input` via `mktemp` +
  byte-capped `head`, drained producer, overflow policies `truncate`/`temp-file`/`refuse`)
  and `hook-input.mjs` (streaming reader + CLI) stage every payload to a bounded temp file;
  all 16 node-spawning wrapper hooks now pass `INPUT_FILE`, never the payload, with a
  bounded inline fallback when the helper is absent. Sensitive-data-guard overflow is
  fail-closed (`refuse`, silent exit 2); 32 MiB receipts verified < 10 s.

- Machine-envelope lane in the sensitive-data gate: harness-injected notifications (task-notification / system-reminder / cross-session-message tags) now deliver with a redacted labels/counts advisory instead of being blocked when they quote secret-shaped test fixtures — ends the silent "Waiting for N background agents" stall. User-typed prompts, file/grep/bash channels, allowlist and overflow-refuse posture unchanged (fail-closed, default-ON, never echoes values).

## 2.4.1 - 2026-09-14

Fix: the skill-router hook could hang the session and leak an orphaned process. `skill-router.sh`
runs on the `UserPromptSubmit`/`PreToolUse` hot path. Unlike its sibling hooks
(`task-watchdog.sh`, `handoff-resume.sh`), its node heredoc had no self-deadline watchdog: when
indexed-context resolution hung (a wedged import, a stalled mount), the host killed only the bash
wrapper with the node grandchild reparented to launchd and spinning forever — one orphan per run,
hundreds accumulated over days, adding sustained RSS pressure that presented as UKit freezing with
no message. The hook now arms the same wall-clock watchdog its siblings carry
(`setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()`, default 3000 ms, overridable via
`UKIT_HOOK_DEADLINE_MS`), so a hang can never outlive the hook. Early exit only drops the routing
hint — the same posture as a cache miss, and advisory-only as the hook already is. Applied
byte-identically to the live and shipped (template) copies.

## 2.4.0 - 2026-09-14

Solution-discipline wording + offline instruments. This release is **additive**: it changes
instruction text that is already loaded in daily sessions and adds offline test instruments
under `tests/`, which the published tarball does not ship. It changes no runtime, config,
route, hook, or gateway behaviour, and it removes no existing behaviour.

- **Solution ladder + carve-outs in the delivery lane.** `templates/.claude/skills/delivery/SKILL.md`
  (and its active mirror) now carry the canonical ladder: choose the smallest solution that fully
  meets the stated requirements and project conventions; prefer reuse of an equivalent codebase
  helper, then the standard library / native API / an already-installed dependency, and treat new
  custom code or a new dependency as the last resort. The carve-out is explicit: never drop
  validation, security, accessibility, error handling, compatibility, or required tests to reduce
  code, and never ship a weaker version and ask. The delivery "Tier 2 — Structure Scan" step now
  prefers the project index/resolver and falls back to raw Glob/Grep only when the index is stale,
  missing, or returns no match — understanding source before editing is never skipped.
- **Feature-implementer ladder (Claude Code + omp).** `templates/.claude/agents/feature-implementer.md`,
  its active byte-twin, and `templates/.omp/agents/feature-implementer.md` gain the same ladder plus
  a guard reminder that fewer lines are not a reason to drop a guard. The daily-mode test rule is
  left verbatim: the ladder must not become an excuse to cut tests.
- **Reviewer rubric (Claude Code + omp).** The `code-reviewer` copies gain 5 evidence-first
  solution-fit questions (duplicate semantics / standard library suffices / guard-dropping
  simplification / shared root cause / speculative abstraction) and a rule that says
  **never grade brevity or line count as a quality win**. The sidecar diff lane stays
  non-blocking with no auto-delete; verdict and model-isolation contracts are unchanged.
- **Offline instruments (not shipped).** A pure metric protocol
  (`tests/benchmarks/solution-discipline/protocol.mjs`), four acceptance fixtures under
  `tests/fixtures/solution-discipline/` (F01 reuse-helper, F06 trust-boundary, F09 keep-failure-path,
  F11 required-interface) with good/bad reference solutions, and a host driver core exercised through
  fake hosts (nonzero exit, timeout, malformed events, duplicate usage, missing terminal event).
  These live under `tests/`, which `package.json.files` does not publish, so they stay out of the
  tarball by construction; the release check confirms the packed file list contains no `tests/` path.
- **Deferred, with reasons.** The paid pilot (roadmap PT-06) and confirmatory benchmark (PT-09) are
  deferred: no spending cap is approved and no billable model call was made this cycle. The runtime
  lifecycle work (PT-07/PT-08 — shared renderer plus route/lifecycle/omp integration) is deferred
  because the evidence for instruction-only wording is sufficient to start and no runtime drift has
  been observed yet. The remaining fixtures and live-host probing are queued in
  `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md` for the funded pilot cycle.
- **Evidence record.** The preflight inventory this release builds on is pinned in
  `docs/plans/ponytail-evidence.md` (revision pin, existing/proposed inventory, command map, blockers).
- **Truthfulness.** Savings are unverified until a paid benchmark pilot runs; no token/LOC reduction
  is claimed for this release.

## 2.3.24 - 2026-09-13

Post-2.3.23 routing and self-install audit. Two real defects fixed, plus the repo-local
Release Policy mirror restored and guarded.

- **`isInformationalPrompt` ported into the src canonical copy.** `src/index/taskRouting.js`
  was missing the informational-prompt guard that the shipped copies in
  `templates/.claude/ukit/index/route-task.mjs` and `templates/.claude/hooks/skill-router.sh`
  received in 2.2.14. The 2.3.22 `consultationOnlySignal` only catches question-shaped
  prompts (trailing `?`, a leading interrogative, or Vietnamese `…là gì / được không`), so a
  prompt with an **embedded** interrogative and no leading marker — `"please tell me what the
  auth module does"`, `"explain what files the installer writes"` — routed to `shared-edit`
  with a write+verification contract in src while the shipped templates routed it
  `informational`. That is exactly the fabricated-mutation-debt class 2.3.22 set out to fix,
  still live in the copy that drives `ukit index route`. The helper is now byte-equivalent
  across all three copies; implement/debug-worded questions still keep their lanes. Locked by
  a new `tests/index/taskRouting.test.js` regression (verified RED without the call site).
- **Self-install detection no longer misfires on a local install.** The 2.3.23 guard treated
  any `templates/` directory inside the install root as a self-install. A downstream project
  that installs UKit locally (`node_modules/@ngockhoale/ukit/templates`) therefore matched,
  and every `docs/` entry was downgraded to `skip` — so `ukit update` silently stopped
  refreshing that project's docs. `isSelfInstall` now requires the package root itself to be
  the project root (`<projectRoot>/templates` exactly) or the target `package.json` to name
  `@ngockhoale/ukit`. Locked by a new `buildPlan` regression for the `node_modules` shape
  (verified RED under the old containment test).
- **Release Policy mirror restored.** A `ukit install` run inside this repo (self-install)
  had overwritten root `CLAUDE.md`/`AGENTS.md` from `templates/`, wiping the repo-local
  Release Policy section that `docs/PROJECT.md` mandates at the top of both files. Restored
  from the byte-identical pre-wipe copy; a new `tests/consistency/configDocsSync.test.js`
  guard fails loudly if a future self-install wipes either copy again.
- **Verification.** `yarn test` 87 files / 1,553 tests green (also under `--sequence.shuffle`);
  `yarn release:verify` exit 0; artifact unpacked ceiling raised once to 5,960,000 with
  rationale in `tests/integration/packageArtifact.test.js`.

## 2.3.23 - 2026-09-13

Self-install no longer clobbers UKit's own canonical docs. Running `ukit install` inside the UKit
source repository (e.g. the global CLI invoked from the repo) overwrote `docs/PROMPT_CACHING.md` —
the canonical 368-line ruleset — with the distilled 127-line copy shipped under `templates/docs/`,
because the manifest item is `overwrite_with_backup` and self-install went undetected.

- **Self-install detection.** `buildInstallPlan` now recognizes an install targeting the UKit repo
  by two independent signals: the templates resolving inside the install target (the repo has a
  `templates/` directory, the global CLI does not), or the target `package.json` naming
  `@ngockhoale/ukit`. This covers the common case where the global CLI runs inside the repo, which
  the path-containment check alone misses.
- **Docs downgraded to seed-only.** On a detected self-install, every `overwrite_with_backup`
  entry whose target lives under `docs/` is downgraded to `skip`: a missing doc is seeded, but an
  existing canonical doc is never overwritten. Downstream projects are unaffected — their docs
  refresh on `ukit update` as before.
- **Verification.** New `buildInstallPlan` regressions cover the containment signal, the
  package-name signal, and the unchanged downstream path; the full suite stays green.

## 2.3.22 - 2026-09-13

Consultation-question routing fix — pure questions no longer fabricate mutation debt that the
completion gate then enforces against an answer turn. Observed live the same day: two Vietnamese
consultation questions (no English signal word, no target file) scored every candidate mode ≤ 0,
the mode ladder's upward bias resolved the find-cause/shared-edit tie to `shared-edit`, and the
gate blocked the answer turn six times ("missing write-evidence / verification-evidence") until
the continuation cap released it.

- **Consultation questions carry no completion contract.** A question-shaped prompt (trailing `?`,
  a leading English or ASCII-folded Vietnamese interrogative, or a `là gì / được không` tail) with
  no implement/review/debug/failure/impact signal and no target file routes `informational` — the
  same no-mutation-debt lane delivery-only requests already use. Applied to
  `src/index/taskRouting.js`, the standalone router `route-task.mjs`, and the hook-embedded
  routing copy in `skill-router.sh` (live twins byte-identical).
- **Leading interrogatives override action words.** The router's signal regexes are English-only,
  so Vietnamese how-questions mentioning an action ("Làm sao mà đo được khi tôi cài hệ thống
  này…?") kept a mutation contract. A leading interrogative (làm sao / thế nào / tại sao / phải
  làm gì / …) now marks the prompt consultative even when it contains implement verbs
  (sửa / thêm / cài / cài đặt / …) — asking HOW something is done is not ordering the action
  performed. Question-phrased edit orders ("bạn sửa giúp tôi… không?") keep their write contract.
- **Verification.** New routing regressions lock the two incident prompts to `informational` with
  empty contract evidence, and lock both guard directions (English signal-word questions and
  question-phrased Vietnamese edit orders stay in their lanes); full suite green.

## 2.3.21 - 2026-09-13

C16 release — the prompt-caching ruleset turns from research into shipped guidance, and the
prompt-assembly surfaces that inject into model context are made deterministic. No new commands
and no default runtime behavior changes: the tool-call policy ships as guidance only, pending the
A/B required before any behavior change.

- **Canonical prompt-caching ruleset (`docs/PROMPT_CACHING.md`, repo-local).** Distills the UNIC
  caching roadmap into CTX-01..10 (MUST), the SHOULD set, and the never-do list, with
  evidence-labeled vendor sections (Anthropic, OpenAI, DeepSeek, GLM, MiniMax) and an
  adopt/adapt/reject matrix. Upstream vendor docs are reference only — never UNIC guarantees
  (UNIC behavior is labeled `unknown`/`inferred`). Repo-local by design; not shipped.
- **Shipped caching guidance (`templates/docs/PROMPT_CACHING.md`).** The distilled CTX rules,
  never-do list, and short tool-call policy now ship with UKit installs through a new manifest
  item `docs-prompt-caching` (`mergeStrategy: overwrite_with_backup`, so `ukit update` refreshes
  it). `templates/CLAUDE.md` and `templates/AGENTS.md` gain a matching `## Prompt Caching`
  pointer section, and the repo-local `CLAUDE.md`/`AGENTS.md` carry a minimal pointer too.
- **Deterministic prompt assembly.** `templates/.claude/hooks/skill-router.sh` ordered
  model-visible memory-recall output by volatile `updatedAt` timestamps, so the same state could
  assemble different prompt bytes across runs and defeat prompt caching (CTX-01/CTX-04). Ordering
  is now a stable sort with a deterministic tiebreak and no volatile timestamps in model-visible
  output; the live `.claude/hooks/` twin is byte-identical. Locked by the new
  `tests/hooks/promptAssemblyDeterminism.test.js` plus an ordering regression in
  `tests/hooks/skillRouterHook.test.js`.

## 2.3.20 - 2026-09-13

C15 bug-fix release record — this release completes the silent-stop class on top of the
already-published 2.3.19 (published to npm 2026-09-13, registry verified, carrying the C14
valve removal); it adds no new features. npm is the distribution channel and `ukit update`
pulls from npm, so an install on 2.3.19 (or older) needs an update to receive these fixes.

- **`--evaluate-stop` never releases a routed stop silently.**
  `templates/.claude/ukit/runtime/execution-ledger.mjs` had a final dispatch with no `else`, so any
  evaluation result of `{continue:false, notify:false}` that was not `capped` wrote nothing at all
  — the Stop was allowed and the session idled with no visible reason. That default path is now a
  loud release: an invisible blocker and a route with empty/short completion evidence both emit a
  `systemMessage` naming the cause and how to resume, instead of silence. Malformed stdin no longer
  crashes the hook into a silent stderr exit — it blocks with the crash detail, bounded by a crash
  counter that loudly releases after the threshold and resets on a clean evaluate.
- **Fail-loud completion-gate wrappers.**
  `templates/.claude/hooks/completion-gate.sh` and `templates/.claude/hooks/record-execution.sh`
  exited 0 silently when the runtime script was missing or failed; both now emit a
  `systemMessage` naming the missing/failing runtime and the `ukit install` remedy.
- **omp reentrant stop gets the same never-silent contract as the CLI.**
  `templates/.omp/hooks/pre/ukit-bridge.js` released a reentrant stop with a non-blocking notice
  and no continuation; it now blocks with the actionable reason like any other stop, stays bounded
  by the ledger's continuation cap, and releases loudly at the cap.

## 2.3.19 - 2026-09-12

C14 bug-fix release record — one correctness fix is shipped; this release adds no new features.

- **Completion gate no longer silently releases a reentrant stop.** `templates/.claude/ukit/runtime/execution-ledger.mjs` (`--evaluate-stop`) had a `stop_hook_active` valve:

## 2.3.18 - 2026-09-12

C13 bug-sweep release record — two wave-1 correctness fixes are shipped; this release adds no new features.

- **Task-budget validator heading and target-count fix.** `src/core/taskBudgetValidator.js` and the shipped twin `templates/.claude/ukit/index/task-budget-validator.mjs` now accept the template's `## Test Cases (REQUIRED — TDD)` heading without a false `missing-field` verdict and count only top-level `## Target Files` bullets, avoiding indented sub-bullet miscounts.
- **Task-progress guard multi-section fix.** `src/core/taskProgressGuard.js` now evaluates milestone entries across every `## Progress` section, so a fresh appended entry is not masked by an older first-section entry while malformed and drift checks remain active.

Verification: version pin and targeted regression suites pass; `yarn release:verify` is the closing release gate.

## 2.3.17 - 2026-09-12

Long-task resilience — a handoff run is now measured before planning, checkpointed during
execution, and auto-split on wall-clock overrun instead of silently wedging. Cycle C12 turns
three questions into enforced machinery: "is this task too big to hand to an executor?"
(answered with data before a task is ever marked `ready`), "did the executor actually record
where it last stood green?" (answered by a machine-checkable milestone protocol), and "what
happens when a task blows its time budget?" (answered by a watchdog that cuts the task in
half and keeps the pipeline moving). Also fixes a repo-level gitignore trap that could
silently swallow new template files.

- **Task-budget validator — `needs_breakdown` as data, not prose.** New
  `src/core/taskBudgetValidator.js` plus a behavior-identical shipped CLI twin at
  `templates/.claude/ukit/index/task-budget-validator.mjs` (self-contained, no `src/`
  dependency, so user installs get the same gate). Thresholds: `maxTargetFiles: 3`,
  `maxTestCases: 8`, `maxVerificationMinutes: 10`, with a table-driven verification-minutes
  estimator (`yarn test:release-core` = 3 min, `node scripts/release/verify-release.mjs` =
  2 min, `yarn vitest run` = 0.5 min per file argument, unknown commands flat 1 min) and an
  `investigate`+`first` prose rule for spike-vs-build splits. The `handoff-planner` agents
  (Claude Code + omp) run the twin on every candidate task and must mark over-budget
  `needs_breakdown` instead of shipping it as `ready`. Missing required sections emit
  `missing-field` reasons; the validator never throws and the CLI always exits 0 (advisory
  gate). TDD: 14/14 vitest cases + 4/4 ship-contract checks.
- **Executor milestone protocol.** Task executors now append `## Progress` entries in a
  fixed, parseable shape — `- <ISO-8601> · milestone: <name> · last-green: <what passed> ·
  files: <paths> · drift: none|<why>` — and both task templates gain a `- Size: S|M|L`
  line. New `src/core/taskProgressGuard.js` makes the entries machine-checkable, with the
  staleness boundary at exactly 2 × `milestoneIntervalMin` (inclusive = ok, beyond = stale).
  The feature-implementer agents (Claude Code + omp) and the `handoff-fullstack` command
  carry matching protocol text as byte-identical pairs. TDD: 6/6 unit cases + 4/4 protocol
  contract checks.
- **Wall-clock watchdog hook, `hardPolicy: "split"`.** New
  `templates/.claude/hooks/task-watchdog.sh` + `templates/.claude/ukit/runtime/
  task-watchdog.mjs`, wired through `.claude/settings.json` (Stop + PostToolUse Edit/Write,
  timeout 4) and `manifests/platform.full.yaml` (`hook-task-watchdog`). Budgets come from
  `handoff.taskBudgets`: S 8/15, M 15/30, L 25/45 soft/hard minutes, `milestoneIntervalMin:
  5` default, `hardPolicy` `"split"` (default) or `"pause"`. Soft overrun emits a visible
  "checkpoint a milestone now" advisory; hard overrun under split policy emits a Stop
  `decision=block` naming the follow-up `TASK-<id>-b` — blocking the stop IS the
  auto-split-and-continue mechanism — capped at 2 blocks per task before degrading to an
  advisory that hands back to the user. The hook can never hang a session: 3 s self-kill
  (`HOOK_DEADLINE_MS`), all-async I/O, 64 KB stdin cap, fail-open `exit 0` on every path;
  PostToolUse is advisory-only and never emits a decision. State lives at
  `.ukit/storage/cache/task-watchdog/state.json`; config load is fail-open to
  `DEFAULT_CONFIG`. TDD: 16 sandbox checks (hard-trip block, pause, cap, fail-open,
  wiring, no-undefined advisories) + config-docs sync coverage.
- **Gitignore trap fixed at both layers.** An unanchored `.claude/` pattern treats every
  directory named `.claude` at any depth as ignored, and `templates/.gitignore` is a
  per-directory ignore for the `templates/` subtree — so it silently hid NEW files under
  `templates/.claude/**` from `git status`/`diff`/`add` (already-tracked files were
  unaffected, which is why the trap stayed invisible). It ate the TASK-014 CLI twin, which
  a `git worktree remove --force` then destroyed. Root `.gitignore` runtime dirs are now
  anchored (`/.claude/`, `/.codex/`, `/.omp/`, `/.ukit/`, `/.worktrees/`) and the
  `templates/.gitignore` runtime-dir lines are removed with an explanatory NOTE; new
  template files no longer need `git add -f`.

## 2.3.16 - 2026-09-11

Gateway-stall root cause, part 5 — the operator's gateway stayed invisible in the repo. Wave 1
(TASK-011 + TASK-012) shipped the two client-side fixes that defend Claude Code against the
stall and the malformed-body incident; this release closes the loop with a written contract
the operator (UNIC or any other proxy in front of `ANTHROPIC_BASE_URL`) can be handed. The
two client-side fixes are also safe no-ops on the official Anthropic endpoint — they only
fire when a gateway is in the path, so uninstall does not need to clean them up.

- **Managed gateway resilience env defaults.** When `ANTHROPIC_BASE_URL` is non-empty (env,
  project `.claude/settings.json`, or home `~/.claude/settings.json`), `ukit install` now
  writes `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'` and
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'` into the project `.claude/settings.json` `env`
  block via a new `merge_env_overwrite_with_backup` strategy. Never clobbers a user-set
  value (a non-default value moves into the report's `skipped` list); re-running `ukit
  install` is a no-op (`unchanged`); corrupt settings JSON fails safe without overwriting
  the file. New module `src/core/gatewayResilienceEnv.js` + wiring in
  `src/core/runInstallPipeline.js` and `src/cli/commands/install.js`. TDD: 12/12 unit
  cases + 5/5 installCommand wiring cases green.
- **`ukit doctor --gateway` live probe.** New opt-in flag on `ukit doctor` posts one tiny
  streaming and one tiny non-streaming probe to `/v1/messages` and prints a `✓`/`✗` per
  requirement. Streaming is flagged as `buffered` when the first body read alone already
  carries ≥2 SSE events (the exact stall signature). Non-streaming fails when the body is
  HTTP 200 but not an Anthropic Message **or** the `request-id` header is missing — the
  exact check whose absence let the 888-byte gateway error envelope slip through and kill
  the user's turn. New module `src/core/gatewayProbe.js` (`fetchImpl` injectable, fully
  hermetic test surface); wiring in `src/cli/commands/doctor.js` (`--gateway` added to
  `KNOWN_FLAGS` + help; verdict is advisory and MUST NOT set `process.exitCode` so
  scripted `ukit doctor` runs stay hermetic). TDD: 6/6 unit cases + 8/8 doctorCommand
  wiring cases green.
- **Gateway operator requirements doc.** New `docs/GATEWAY.md` states the three
  requirements the operator must satisfy — (1) SSE/bytes relayed incrementally (no
  full-response buffering), (2) idle streams kept alive ≥600 s under the watchdog, (3)
  non-streaming route returns a real Anthropic Message with a `request-id` header — plus a
  client-side knob table (`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK`,
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS`, `ukit doctor --gateway`) and the explicit safe-no-op
  guarantee on the official Anthropic endpoint. Probe hint lines from TASK-012's
  `gatewayProbe.js` point at this doc.

Residual unknown: `gatewayProbe.js` is exercised end-to-end against the real gateway only
through a hermetic `fetchImpl` (every test path uses an injected `ReadableStream`). A live
`ukit doctor --gateway` round-trip against the real gateway was NOT run in CI; it is a
manual post-release step on a gateway-connected machine. Recorded in `docs/STATUS.md`.

## 2.3.15 - 2026-09-11

Vision-lane root cause, part 4 — the analyst never looked at the image. Found by mining the
user's own failing sessions across four real projects (UnicDB, VSDB, BAGuide, AI-Gateway). The
decisive record: a failed analyst subagent transcript is THREE lines with ZERO Read calls — the
analyst refused by name ("I am running on unic-lite, which is not a vision-capable model … I
must refuse to open, describe, or guess") without ever probing. The user confirmed the gateway's
vision routing is stable by design: unic-vision (backed by minimax/glm/chatgpt in their setup)
always reads images; nothing falls back to a non-visual lane. The failure was entirely
UKit-side, two stacked defects:

- **Refusal by name instead of by probe.** The omp analyst template mandated refusing *before
  touching any image* when the runtime model could not be confirmed vision-capable — and any
  backend self-identification (`glm-5-turbo`, `MiniMax-M3`) or lite-lane label counted as "not
  confirmed". Both agent templates now decide ONLY by the first image Read (the probe): if the
  probe shows the image the lane reads it and reports the mapping it actually ran on in
  `MODEL:`; a probe that fails to deliver the image is still `STATUS: WRONG_MODEL`.
- **No fallback after a refusal.** The honored-lane hint ordered the parent to dispatch the
  specialist and simply continue, so a name-refusal left the image unread even though the parent
  could read it natively (`STATUS: OK` ×14 from main Claude lanes in one VSDB transcript). The
  hint now verifies the parent's own vision FIRST (step 2: Read the materialized files yourself,
  write the receipts, do NOT dispatch), dispatches the specialist only when the parent's own
  Read yields no image (step 3), and defines the fallback: on `WRONG_MODEL`/`NO_IMAGE` re-read
  natively, analyse from your own view for pasted images, and never fabricate when no reader can
  see it (step 4).

Unchanged doctrine: never guess at image contents — the fix removes the two paths that turned
"don't guess" into "don't read". omp mirrors synced. TDD: `vision-router-hint` tests 13-14 and
`vision-agent` test 13 written RED first, then GREEN; all vision suites pass.

## 2.3.14 - 2026-09-11

Vision-lane root cause, part 3 — the decisive one: the extractor could not see images in REAL
Claude Code transcripts at all. Found by reproducing the failure against the user's own real
session transcripts after they insisted the bug lived "right at the image" — grep proved the
transcripts contained `"type":"image"` while every extraction returned `imageCount: 0`. The
2.3.12/2.3.13 suites were green because the fixtures modeled an invented transcript shape.

**P1 — real transcript image envelopes were invisible to the extractor.** Verified against
real transcripts from four projects, Claude Code stores images in THREE shapes:

- flat: `message.content[i] = { type: 'image', source: { type: 'base64', … } }` — the only
  shape the pre-fix parser handled;
- pasted: a top-level `attachment` envelope (`type: 'attachment'`,
  `attachment.prompt[]` = content blocks) — every real pasted image lives here, NOT in
  `message.content`; the pre-fix parser extracted nothing from any pasted image;
- tool-returned: `message.content[i] = { type: 'tool_result', content: [ { type: 'image',
  … } ] }` — screenshots coming back from tools nest one level down; also invisible.

Fix: `extractImageBlocks()` now walks a bounded collector (depth ≤ 3) across
`message.content[]`, nested `content[]` arrays inside blocks, and the top-level
`attachment.prompt[]` / `attachment.content` envelopes. Same-base64 payloads across
envelopes dedupe by sha as before. Real-data validation after the fix: the same four
transcripts now extract valid images (PNG 2278×2154 from the paste envelope, JPEG 1400×884
from a tool_result, PNG/JPEG from the flat shape), and a live analyst dispatch read the
real pasted screenshot.

Tests: `tests/handoff/cycle10/extract-image-contract.test.mjs` gains three cases whose
fixtures copy the real envelope structures verbatim (RED pre-fix: `imageCount 0`), plus a
cross-envelope dedupe pin. All cycle10 + cycle4 vision suites green.

## 2.3.13 - 2026-09-11

Vision-lane root cause, part 2: the Codex model catalog could still deny the vision lane on
every gateway machine, even after the 2.3.12 plumbing sweep. Found by a fresh end-to-end
repro (install into a clean project → fire the hook → live dispatch) plus a live gateway
probe on 2026-09-11 that returned `STATUS: OK / MODEL: unic-vision` on a machine whose
`~/.codex/model-catalog.json` omits the alias.

**P1 — the Codex model catalog could deny the Claude Code vision lane from another tool's
config.** `unic-gateway.mjs` derived `aliasAvailable` solely from
`~/.codex/model-catalog.json`: a catalog that omitted `unic-vision` — or was missing
entirely, the default on any machine that never used Codex CLI — produced
`aliasAvailable: false`, and both consumers (the vision router hint and route-task's
`resolveVisionModel`) then force-downgraded the lane to "read natively / do NOT dispatch"
or a config fallback. The catalog is a different tool's config and says nothing about what
the gateway resolves server-side for this session — the same principle TASK-007 already
established for endpoints. Fix: the catalog may now only CONFIRM the alias (new
`catalogListed` field); silence (absent, malformed, or alias-omitting catalog) leaves the
lane honored, with an informational advisory instead of a denial. The analyst agent's own
`WRONG_MODEL` self-check remains the in-band safety net: a genuinely dead alias fails
loudly and never guesses. `aliasAvailable: false` is reserved for a future source of
positive unavailability evidence, so the dormant fallback branches in both consumers are
unchanged and still covered by tests.

Tests: `tests/handoff/cycle4/unic-gateway.test.mjs` and
`tests/handoff/cycle10/vision-lane-fallback.test.mjs` rewritten for the flip (catalog
silent → lane honored; catalog missing → lane honored; listing → positive confirmation),
with the strict `=== false` fallback contract kept as a source-level case.

## 2.3.12 - 2026-09-11

Vision-lane freeze-sweep (post-2.3.11): the four defects that stranded the vision image lane on
nearly every image are fixed, the second consumer of the same advisory now honors the fallback,
and the installed vision-agent file mode is corrected. The cycle10 + cycle4 scripts prove the
plumbing; a real UNIC round-trip dispatch is not covered by the suite (see `docs/STATUS.md`).

**P1 — `--detect` could not resolve absolute image paths outside the project, or paths wrapped
in quotes or trailing punctuation.** `extract-image.mjs`'s `--detect` arm accepted relative
paths and in-project absolutes, but the path-capture regex in `vision-router.sh` then refused an
out-of-project image ("did not resolve from the project root … Nothing was armed"), and
trailing punctuation / wrapping quotes (`'<abs>/x.png'.`, `"<abs>/x.png"`) broke the existence
check. Fix: `stripPathNoise()` in the extractor tries raw / soft-trailing-stripped /
wrapping-pair-stripped / both shapes against `fs.existsSync`; the hook-side regex now uses the
same tolerance. The interior of the path is never touched, and relative handling is unchanged.

**P1 — marker receipts were leaked into `images[]`, so the dispatch hint could carry a
`pending-*.json` path to the analyst.** `--mark-pending --json` returned each marker receipt
(`{ path: 'pending-<sha>.json', bytes: 0 }`) inside the same `images[]` array that was supposed
to carry materialized images; downstream code that filtered "bytes > 0" still sometimes passed
the marker through, and the dispatch hint could carry a `pending-*.json` path the analyst would
not have materialized. Fix: `images[]` is now the materialized-only invariant (empty in
`--detect` / `--mark-pending` mode; every entry has bytes > 0 and a non-`.json` extension
otherwise); receipts live in a new top-level `pendingMarkers[]` carrying
`{ path, sha, bytes: 0, … }` per detection. On-disk marker format (`pending-<sha>.json`,
`bytes: 0`) is untouched — only JSON presentation changed.

**P1 — the hook never forwarded the parent transcript, and default session discovery could
pick a newer-but-empty subagent transcript over the parent's image-bearing one.** When a
subagent spawn raced the paste, the subagent's empty transcript was the newest file in the
sessions root, so `discoverSessionFile()` returned it and the analyst got `imageCount: 0`. The
dispatch hint also lacked any `--session` argument, so the analyst could not materialize from
the parent transcript even when one was named in the payload. Fix: `discoverSessionFile()`
honors `CLAUDE_CONFIG_DIR` when set, calls `fs.realpathSync` so the macOS `/var` ↔ `/private/var`
symlinks do not drift the slug, and runs a bounded newest-first scan (`DISCOVERY_SCAN_BOUND = 5`)
with a cheap 64 KiB `transcriptHasImageHead()` peek — never an unbounded walk or full-content
parse. When nothing image-bearing is found, the script emits an explicit `STATUS: NO_IMAGE
scanned=<names>` (and a JSON line first under `--json`) instead of a fake success. The hook
hint now always carries `--session <payload.transcript_path>` whenever the payload provides one;
explicit `--session` still bypasses discovery and the NO_IMAGE branch entirely.

**P1 — when the vision lane was unavailable, both consumers forced a failing dispatch instead
of degrading to native read.** `unic-gateway.mjs`'s `aliasAvailable: false` advisory was
ignored by `resolveVisionModel` in `route-task.mjs` and by the hook's hint builder, so a
gateway without vision routed the analyst task with `[model: unic-vision]` and the agent model
itself had to read the image, only to fail mid-dispatch. Fix: both consumers now honor
`aliasAvailable === false` — `resolveVisionModel` returns a non-`unic-vision` (native/main-
model) lane and states the unavailability in the routed output; the hook hint omits
`[model: unic-vision]`, says `vision lane unavailable`, and instructs a native read instead of
dispatching the analyst. The missing-field case preserves today's default; the
`unicMode === false` short-circuit is unchanged. Also: installed
`.claude/agents/ukit-vision-analyst.md` is now mode 0644 (template stays `100644` in git) — a
stale 755 from a prior install that was never regenerated by `ukit install` because
`copyFileSafe` preserves template mode.

## 2.3.11 - 2026-09-11

Freeze-sweep wave 11 (post-2.3.10): the two deferred liveness candidates fixed via TDD, plus
a self-refresh downgrade trap repaired during verification. All template/live mirrors are
byte-synced.

**P1 — SessionStart hook could hang the session forever.** `handoff-resume.sh`'s "advisory,
always exit 0" rested on `|| true`, which never fires when the embedded node process wedges
(hung runtime import, unresolved lock wait, stalled file read) — session start stalls mid-run
with no visible reason. A 3s wall-clock watchdog (`UKIT_HOOK_DEADLINE_MS`, env-tunable) now
exits 0 unconditionally, and the RUN.md read is async so sync I/O cannot block the timer.

**P1 — router state writes could tear; route-audit merge lost entries.** All five
`skill-router-state.json` / `route-audit.json` writes were direct `writeFileSync`: a torn or
empty state parses as `{}` downstream and completion-gate.sh then releases a premature Stop
with no message. Writes now go through tmp+rename (`writeJsonFileAtomic`), and the audit
append runs under the standard PID + owner-token lock (5s bounded, fail-open). 16 concurrent
router runs previously kept only 13/16 audit entries; now 16/16.

**Incident — post-release self-refresh downgraded live hooks.** Running `ukit install` from a
global CLI older than the published release rewrote six live hook mirrors with pre-release
content, resurrecting just-fixed lock-theft bugs in the development workspace. Recovered by
upgrading the global CLI and re-installing; the deferred guard candidate is a stale-CLI
warning in `ukit install`.

## 2.3.10 - 2026-09-11

Freeze-sweep waves 7-10 (post-2.3.9): twelve verified mid-run-freeze defects fixed, each locked
by a regression reproducing the failure first. All affected template/live mirrors are byte-synced.

**P1 — continuation budget reset on every route re-key.** The router re-keys `requestKey` per
tool call (the target file is part of the key), but the Stop-gate continuation budget was keyed
on `requestKey` — the count reset to 0 on every re-key, the cap was unreachable, and omp looped
forever (no `stop_hook_active` valve). Budget identity is now the logical prompt hash
(`promptKey`) everywhere, and omp gained `stop_hook_active` parity via `noteStopProgress`.

**P1 — parallel execution receipts crashed and raced.** Same-process concurrent receipt writers
shared one temp path and crashed with ENOENT mid-hook; unlocked read-modify-write also dropped
receipts, and a missing/foreign route state could rebuild a session ledger from blank, erasing
banked evidence. Temp paths are unique, the whole receipt write runs under `withFileLock`, and
a missing route no longer blanks the ledger.

**P1 — ledger lock waits exceeded the hook child budget.** `withFileLock` waited up to 5s but
the hook chain kills children at 4s, so a contended lock got the recording hook killed and omp's
fail-closed Edit|Write chain then blocked the edit. Ledger lock waits now cap at 2.5s and fail
open — a lost receipt beats a killed hook.

**P1 — vibecode had no exit when verification kept failing identically.** Two adjacent identical
failed verifications (no edit between) now mint a visible `verification-loop` blocker; vibecode
additionally escapes after the same command fails 4× across edits.

**P1 — clean map-impact Stop loop.** A completed analysis-only `map-impact` route still demanded
write + verification evidence. A narrow visible release valve permits a completed impact read
with no mutation attempt and no failed verification; incomplete analysis and partial edits stay
gated.

**P1 — omp hook child timeouts falsely blocked edits.** A 4s-killed `protect-files` gate was
treated as its fail-closed verdict, freezing all edits on a slow machine. Timeouts now fail open
as infrastructure failures with a visible warning; `block-dangerous.sh` stays fail-closed. An
unknown mutation-shaped omp tool now normalizes to `Edit` and runs the normal safety chain
instead of emitting an impossible "add host mapping" block.

**P1 — hard-cap grace slots crossed session boundaries.** Global grace slots let one session
spend or reset another session's landing allowance, stranding it mid-edit. Slots and advisory
state are now session-keyed.

**P2 — transcript fallback rescanned up to 4MB per mutation.** A persisted, session-bound
2-second boundary-probe cache coalesces mutation bursts to one scan; `skill-router.sh` also
skips its redundant prompt-only Node spawn on tool payloads.

**P1 — lock stale-reclaim could steal a live owner.** The shared runtime lock used mtime-only
reclaim: a slow-but-alive holder was deleted after 10s, then deleted its successor's lock in
`finally` — lost receipts re-triggered completion debt. All lock implementations (runtime
mirror, verification guard, auto-allow, auto-prune, compact-pressure reset) now stamp
PID + random owner tokens, reclaim only provably-dead owners, and release only their own token.

**P3 — stale verification-guard enforcement env var froze runs.** An inherited
`UKIT_VERIFICATION_GUARD_ENFORCE=1` turned an advisory test-order recommendation into an
exit-2 block. The guard is now exclusively advisory; real safety gates keep enforcement.

Also in wave 7: piped/redirected verification (`yarn test 2>&1 | tail -6`) counts as targeted,
and delivery-only requests ("push this to git") route `informational` with no fabricated
mutation debt in all three routing copies.

Full suite: 81 files, 1,439 tests green (plus wave 9-10 focused regressions). No npm tag
policy change; artifact unpacked ceiling raised once to 5,785,000 with dated rationale.

## 2.3.9 - 2026-09-10

Freeze-sweep wave 5: fixes for completion-gate loops, worker-agent dead ends, and malformed
context-cap configuration that could otherwise halt all mutation progress.

**P1 — clean `find-cause` audits were forced into a Stop-hook loop.** A recommend-only
investigation that found no actionable bug still required write and verification evidence, so
the completion gate blocked the honest outcome and demanded a fabricated edit. The execution
ledger now permits that narrow clean-audit outcome while retaining normal recovery blocks after
a failed verification or incomplete mutation.

**P1 — routed workers could wait for a user they cannot contact.** The Claude Code and omp
`bug-debugger` / `feature-implementer` agents instructed workers to “ask the user” on unclear
or non-reproducible work. They now perform one bounded next diagnostic step and return a
structured `STATUS: BLOCKED` report with the exact missing artifact or decision to the parent
agent, which owns user communication.

**P1 — malformed context-cap configuration could brick mutations.** Invalid
`compact.hardCapTokens` could collapse the cap to one token, invalid
`hardCapGraceCalls` could eliminate the landing window, and wrong-shaped present
`hardCapBlock` values could unexpectedly leave the hard gate enabled. The shared source/runtime
threshold logic and Claude hook now accept only positive integer budgets, while malformed
non-boolean `hardCapBlock` values fail open; the documented absent-key default remains enabled.
The context-window advisory uses the same hard-cap validation. Regression coverage includes
negative/zero/fraction/string/boolean/null budgets and malformed toggle values.

Full suite: 81 files, 1,396 tests green.

## 2.3.8 - 2026-09-10

Freeze-sweep wave 4: every fix in this release targets the "agent silently stops working"
class — lost permission rules that turn into human-waiting prompts, a session start that
wipes a sibling session's near-cap warnings, torn state files, and lost concurrency
bookkeeping. All found by verified reproducers and fixed with regression coverage.

**P1 — SessionStart wiped a sibling session's compact-pressure state.** The SessionStart
reset hook deleted the whole project-wide `compact-pressure.json`, so starting a second
session in the same project zeroed the first session's pressure history: its near-cap
warnings stopped firing, it ran into the real context cap, and it stalled. Pressure state
is now a session-keyed document (`{"v":2,"sessions":{<session_id>:{…}}}`) with the newest
record's flat fields still projected at the top level for raw readers. Every writer and
reader threads the hook payload's `session_id` (compact-threshold CLI, output-compression,
reinject-context PreCompact, context-hardcap-gate); a brand-new session id starts clean
and never inherits a sibling's totals; the reset hook removes only the calling session's
record; sessions are pruned to the 8 most recent; a legacy flat file upgrades in place.
Ships in both `src/core/compact/threshold.js` and the runtime mirror.

**P1 — concurrent auto-allow invocations lost Bash permission rules.** The hook's
read-modify-write of `settings.local.json` and `permission-usage.json` was unlocked, and
30 concurrent invocations kept only 26/30 rules and 23/30 usage records — a lost rule
means the next run of that command prompts for permission again, i.e. the agent sits
waiting for a human click. Both files are now written inside one mkdir lock on
`<permission-usage.json>.lock` (protocol-compatible with `withFileLock`, fail-open ≤5s,
parent directory created before locking) with atomic tmp+rename writes, so Claude Code
can never observe a torn settings file either — a torn parse would drop the entire allow
list and prompt on every command. `auto-prune-bash.sh` now shares the same lock and
atomic writes.

**P2 — index cache writes lost entries under concurrency.** `cache-utils.mjs`
read-modify-write cycles were unlocked: 20 concurrent writers kept 2 entries. All cache
reads-modify-writes (write + touch paths) now run under `withFileLock` with atomic
compact writes (cache files stay single-line JSON by contract).

**P2 — verification-progress and execution-ledger counters lost concurrent updates.**
`verification-guard.sh` now records attempts through a locked re-read + merge (sync
`Atomics.wait` backoff so the hook's `process.exit` flow is untouched) and writes
atomically; `execution-ledger.mjs`'s continuation/notified counters re-read inside
`withFileLock` so parallel subagent Stop hooks cannot reset each other's budgets.

Full suite: 81 files, 1,373 tests green, including two shuffled runs.

## 2.3.7 - 2026-09-10

Bug-sweep wave 3: a data-loss escape in uninstall, cross-process races on shared runtime
state, one flaky test, and one vulnerable runtime dependency — all found by verified
reproducers and fixed with regression coverage.

**P0 — uninstall could delete files outside the project root.** Tracked-path ownership
checks were purely lexical: with `.claude` (or any parent directory) symlinked to an
external location, uninstall's recursive remove resolved through the symlink and deleted
whatever it pointed at — e.g. a shared dotfiles directory. Uninstall now inspects every
directory component between the project root and each tracked entry (the entry itself may
still be a tracked symlink, which is unlinked, never followed); entries with a symlinked
parent are refused, warned, and reported in a new `skippedSymlinkParents` field in both
dry-run and real results.

**P1 — concurrent state mutations silently lost updates.** `appendOutputHistory` and the
compact-pressure writers (prompt, output, plan, and the plain state write) performed
unsynchronized read-modify-write cycles on files under `.ukit/storage/cache/`. With
parallel subagents firing hooks in separate processes, 30 concurrent updates left a single
surviving output-history entry (of a 25 cap) and 17 of 510 accumulated sessionTokens —
understating context pressure and delaying compaction. All mutations now run under
`withFileLock`, a directory-lock protocol beside each state file (atomic `mkdir`, stale
reclaim after 10s, fail-open after 5s so a stuck lock can never freeze a hook). The lock
ships in both `src/core/fileOps.js` and the runtime mirror `token-utils.mjs` using the
same `<file>.lock` path, so CLI processes and hook processes serialize against each
other; mirror state writes also became atomic (tmp + rename). An interop test runs both
implementations against one project root to keep the protocols locked together.

**Flaky test** — the `--no-outline` index-tools test queued a `getFileOutline` once-mock
its own flag guaranteed would never be consumed; `vi.clearAllMocks()` drains no once-queues,
so test order leaked the stale value into the next test (18/30 shuffled solo runs failed).
The dead queue is gone; the full suite is now 3/3 green under `--sequence.shuffle`.

**Dependency** — runtime dependency `yaml` 2.8.2 → 2.9.0 (GHSA-48c2-rrv3-qjmp, stack
overflow via deeply nested YAML — UKit parses project-supplied manifests). Production
dependency audit is now 0 findings.

Full suite: 78 files, 1,359 tests green.

## 2.3.6 - 2026-09-10

Anti-stall coverage parity release: the compact-recovery and stop-reason directives that
UKit hooks inject at runtime on Claude Code and omp now also reach harnesses that have no
hook system at all.

A new `## Long-Run Continuity` section ships in both `templates/CLAUDE.md` and
`templates/AGENTS.md` (byte-identical, enforced by the per-section context-docs parity
test). Codex and OpenCode load no hooks, so root `AGENTS.md` is their only instruction
channel — before this release those sessions never saw the near-cap recovery order (LAND
one thing → DEFER the rest to `docs/STATUS.md` → DELEGATE broad work to subagents → only
then compact) or the post-compact discipline (no rereads of pre-compact context; if the
first turn after a compact still sits at ≥60% of the cap, recover by delegating or starting
fresh from disk state instead of burning the window again).

The same session closed the long-running stall investigation with debug-log evidence: the
observed "runs a while, then goes silent" behaviour is UNIC-gateway/network streaming
latency (repeated 30s slow-first-byte, one 300s byte-idle abort), not UKit hooks —
hook-error cache empty, exec ledgers healthy. When a dead stream ends a turn early, the
existing ≥2.3.3 Stop-hook completion gate blocks the premature stop, so staying current
(`ukit update`) plus restarting stale sessions (hook config loads at session start) is the
full remediation available in-repo; gateway-side idle/failover fixes belong upstream.

## 2.3.5 - 2026-09-10

Source-audit hardening release: the code index cannot corrupt itself, and a corrupt runtime
cache can no longer take down `ukit status` or `ukit memory`.

Index artifacts (`files`, `symbols`, `imports`, `calls`, `tests-map`, `hotspots`,
`archetypes`, `relations`, `analogs`, `meta`) are now written through same-directory
`.tmp-<timestamp>-<random>` files followed by an atomic `rename`, in both the source builder
(`src/index/buildIndex.js`) and the shipped `templates/.claude/ukit/index/lib/index-core.mjs`
runtime mirror. A build that crashes mid-write — or two builds racing in one repo — can no
longer leave a half-written artifact that poisons every subsequent index read; failed writes
clean their temp file up before rethrowing.

`ukit status` and `ukit memory` now read their cache/memory JSON through tolerant readers:
a corrupt `compact-history.json`, `compact-pressure.json`, `prompt-cache.json`,
`output-history.json`, or memory file prints a warning naming the exact file path and falls
back to defaults instead of crashing the whole command mid-report. `readJsonIfExists` itself
stays strict everywhere else, so genuinely bad callers still fail loudly.

Nested test layouts (`packages/widget/tests/unit/...`) are now recognized as tests by the
source path classifier and both runtime-mirror predicates — those files previously slipped
past test detection, broke archetype classification, and never appeared in the test map.

Each fix ships with regression coverage: a rename-spy test asserting all ten artifacts move
through temp files, corrupt-fixture tests asserting the warned paths and surviving output,
and a nested-`tests/` mapping/archetype test. Full suite: 77 files, 1,348 tests green.

## 2.3.4 - 2026-09-10

Silent-stall audit and compact-recovery release. Two themes: every block reports a
user-visible reason, and compaction must actually buy back context.

Security hooks can no longer be bypassed or silently disabled. `block-dangerous.sh` catches
split recursive/force flags (`rm -r -f`, `rm --force -r`) and evaluates every delete target
per shell segment, so one allowlisted word can no longer legitimise a sibling target
(`rm -rf dist /`); a bare `/` stays classified unsafe, wrapped forms keep the whole-command
fallback, and detections surface as structured `ask` decisions that never echo the raw
command. `block-dangerous.sh`, `protect-files.sh`, and `auto-allow-bash.sh` fall back to
Node when `jq` is absent (stock macOS), so a missing optional binary cannot disable a gate.
`protect-files.sh` matches exact sensitive basenames and directory components instead of
substrings — `.env.d.ts` and `app.envrc` are source files, not secrets — and emits a
structured human-decision response on real blocks. `sensitive-data-guard.sh` only treats
`-u/--user` as credentials on tools that authenticate with it, so `docker run --user
1000:1000` no longer false-blocks while `curl -u user:pass` still does.

Stops always carry a reason. `handoff-model-guard.sh` pairs its stderr refusal with a
structured `systemMessage`; the completion gate reports a lost route state after real
session activity instead of releasing silently; hard-cap grace and sensitive-data blocks
already speak `systemMessage` from 2.3.3. `Phase: done …` with trailing status text now
counts as finished (`^done\b`, not `^done$`) in `handoff-resume.sh`,
`context-hardcap-gate.sh`, and `context-window-guard.sh`, so annotated done-phases stop
being resumed forever. Multi-file resume intents survive compaction: identity is session +
prompt key, because the router re-keys `requestKey` on every tool call and that churn is
what made post-compact resume a silent no-op.

The hard-cap grace budget is race-proof. Parallel subagents hitting the cap in one episode
used to race a single read-modify-write counter and multiply the budget; each spent call
now claims an exclusive-create sentinel file, so the sentinels present are the true count
and one claim can never be counted twice (verified by an 8-process parallel test: exactly
the configured grants, the next call blocked).

omp payloads moved off argv. PostToolUse Bash payloads embed whole tool outputs and exceed
macOS's ~256KB-per-argument limit, failing exec with E2BIG before any hook ran. The bridge
now writes the payload to a temp file (`@path` marker, hourly sweep, inline fallback for
read-only roots) and `hook-chain-runner.mjs` reads the marker; raw JSON never starts with
`@`, so both forms stay unambiguous.

Compact recovery, directed. Near-cap advisories now order the work: land the smallest
finishable item end-to-end, defer the rest as one-line notes to disk, delegate broad
reads/searches to subagents, then ask the user to compact. A new post-compact check fires
once per compact boundary when the live context after the boundary is still ≥60% of the
cap: stop re-reading old files (the fastest way to re-inflate a just-compacted session),
delegate, or finish in a fresh session — UKit resume state carries the goal across with a
near-empty window. The reinjected PROJECT CONTEXT block carries the same discipline.

Also fixed: `ukit install|diff --with-codegraph` crashed before the flag was consumed;
`route-task.mjs` helper commands use POSIX single-quote escaping instead of `JSON.stringify`
(printed commands were open to `$(...)`/backtick expansion) and reject absolute outside-root
targets instead of routing foreign-file context.

## 2.3.3 - 2026-09-10

False-stop and long-context release. Four fixes that share one theme: UKit must run a prompt
to a finished result, and any stop must say why.

Session-bound completion gate. Project-scoped route state could outlive the session-scoped
execution ledger, so a new session could inherit an older session's completion contract and
stop with a false `missing write-evidence` message. `skill-router.sh` now binds fresh, cached,
and route-less state to `sessionId`; `execution-ledger.mjs` accepts route state only when its
session matches the hook payload and ignores unbound legacy state for session-aware payloads.
Same-session gating and prompt-scoped evidence carry remain intact. Regression coverage now
covers mismatched sessions, unbound legacy state, and prior-session route isolation.

Orchestration envelopes no longer corrupt the active route. `<task-notification>`,
`<tool-result>`, `<system-reminder>`, and `<local-command-caveat>…</local-command-stdout>`
payloads delivered through the prompt boundary were treated as explicit user prompts,
rewriting route/cache/audit state mid-run. `skill-router.sh` now ignores complete envelopes
before routing (fail-open, opening-tag attributes accepted); router exceptions surface on
stderr instead of disappearing. Related ownership fixes: Stop evaluation loads route state
with the current session payload, execution-ledger/route-task reject incompatible explicit
session ownership without inventing identity, subagent tool calls cannot rewrite the main
route, and cache entries are not touched before ownership is established.

Ordinary long-context tasks preserve and resume. A natural-language routed task with no
`docs/AI_HANDOFF/RUN.md` previously hit the hard-cap gate with no landing window and no
resume cursor after compaction. Ordinary ledger state now gets the existing finite
`hardCapGraceCalls` landing budget (only with explicit session ownership, matching
session/prompt/request identity, unfinished evidence, and no blocker); the first grace call
writes a 30-minute hash-only resume intent that `handoff-resume.sh` consumes once and
emits as a continuation instruction with no raw prompt/command data. The
`context-window-guard.sh` fallback moved from 220k to the shipped 500k default.

New `vibecode` autonomy level. One typed prompt must run to a finished result: with
`autonomy.level: vibecode`, the completion gate opts out of the continuation cap entirely and
keeps blocking (including the reentrant `stop_hook_active` Stop) until completion evidence
arrives or a genuine blocker is recorded — every block carries its reason. `deriveTaskRoute`
now propagates `autonomyLevel` and a `continuousExecution` policy
(`{ enabled, stopOn, maxContinuations }`) into `routeSummary` for every level, and
`validateRuntimeConfig` accepts the fourth level.

Dangerous commands are a human decision, not a silent block. `block-dangerous.sh` now emits a
structured `permissionDecision: "ask"` (PreToolUse JSON) with the raw command scrubbed from
all output — arguments and comments can carry secrets — while exit 2 still refuses the call
for harnesses that ignore structured output. The omp bridge chain layer translates the same
structured decision into an `ask` verdict; because omp has no native ask, its host boundary
surfaces it as a block carrying the decision reason.

## 2.3.2 - 2026-09-09

Docs-contract release. "Every stop says why — no silent idle" is now a shipping Execution
Contract rule, born from a real incident: a turn ended waiting for the user's `npm login`,
the request sat at the bottom of a long report, the user did their part (created
`~/.npmrc`), and the idle session looked exactly like a stall for 79 minutes.

The new contract (identical in `CLAUDE.md` and `AGENTS.md`, parity-test enforced): when a
turn ends only because the user must act (login, approval, protected-file edit), the reply
opens with one line naming the exact action — `WAITING ON YOU: <command/action>` — and a
one-shot wakeup (~20-30 min) is scheduled when the harness provides one, so the session
re-checks and auto-continues once the user has acted. An ended turn cannot observe
external/auth changes by itself; without that line the idle session is indistinguishable
from a stall. Companion rule: any error (failed command, hook, test, publish) is reported
verbatim in the same turn, never silently retried past the user.

Decision recorded in `docs/MEMORY.md` with the incident as the reason. Verified: all
doc-referencing suites 298/298 (incl. the CLAUDE↔AGENTS parity test, which caught the
first one-sided edit before it could ship), consistency 194/194.

## 2.3.1 - 2026-09-09

"1 prompt mà đứng 10 lần" is fixed at the root. Four stall vectors in the completion
gate and router are gone, no stop is silent anymore, and routine backend model swaps
are now worked through instead of stalled on. All found by root-cause debugging with a
failing regression test per fix.

1) Stop-hook recursion: `execution-ledger.mjs --evaluate-stop` re-blocked the reentrant
Stop event (Claude Code re-invokes Stop with `stop_hook_active: true` after a block), so
one block became a self-sustaining block/continue chain ending in a cap-forced mid-task
stop. The gate now honors `stop_hook_active` and, when evidence is still missing, emits
a user-visible `systemMessage` instead of silently ending.

2) requestKey churn wiped evidence: `skill-router.sh` rebuilds requestKey per tool call
(commandText/targetFile are hashed in), so the first verification command re-keyed the
route mid-request and `--record` took the freshLedger path, erasing the write/verification
evidence the same request had produced — the gate then re-blocked until the cap forced a
silent stop. The ledger now keys evidence identity by the user prompt text
(`promptKey`); a re-key within one logical request carries evidence forward, a genuinely
new prompt starts clean.

3) Subagent stalls: subagent tool calls run the same hooks against the same session
ledger and route state (docs-confirmed; sidechain payloads carry `agent_id`/
`agent_type`). A subagent's Edit could re-route the request to a different
executionMode, which both broke the old promptKey identity (wiping main evidence) and
replaced the main route's completionEvidence. Fixes: promptKey is the prompt text alone
(null prompt never carries), and `skill-router.sh` early-exits on sidechain payloads so
subagent tool calls never touch the main route state. omp's bridge invokes the same
script, so every harness is covered.

4) No silent endings: the non-gated modes' `notify` and the post-cap `capped` paths now
emit a `systemMessage` alongside their stderr line — previously these ended turns with
the user seeing nothing.

Gateway model swaps (limit hit → a different vendor model behind the same alias) are
detected from the transcript's per-assistant `message.model` and surfaced in
`context-window-guard.sh` as ONE routine line per hour: keep working, do not restart or
re-plan; if a tool call errors after a swap, re-check the tool and call it again. The
swap itself cold-reads the prompt cache once — that latency is transport-level and
cannot be removed by hooks; everything after it now continues automatically.

Integrated on top of 2.3.0 (rebased; not published as 2.2.17): 2.3.0's stricter gates
made the re-key carry load-bearing for `targetedVerificationSucceeded`/`sourceFiles`
too — without carrying them, a mid-request re-key re-demanded targeted evidence and
re-introduced the stall this release fixes (regression-tested RED→GREEN). The 2.3.0
notify test that expected a silent stdout was updated to the no-silent-stops contract.

Verified: executionLedgerCli 29/29, skillRouterHook 33/33, contextWindowGuard 18/18;
full suite 1280/1280 (74 files) and `release:verify` green on the integrated tree;
template↔live mirrors byte-identical (live settings.json re-rendered through the install
pipeline, not copied raw).

## 2.3.0 - 2026-09-08

Model-agnostic hardening release. Every configured model name is treated as a gateway
mapping whose backend can change at any time, so correctness now comes from stable role
contracts, explicit evidence, and regression fixtures — never provider identity.

**Sensitive-data gate (fail-closed, default ON).** NEW `sensitive-data-guard.sh` scans
PreToolUse Read/Grep paths, Bash commands (secret-dump shapes, inline credentials,
high-confidence token patterns like `sk-…`), and UserPromptSubmit text; on suspicion it
blocks with exit 2 and shows only redacted previews (3-char prefix + length + sha256
prefix) — never the value. The only approval path is the USER editing the protected
allowlist `.ukit/storage/security/allowlist.json` (sha256 of the value, or an allowed file
path); `security.sensitiveDataGate: true` ships as the default and the gate can be disabled
in `.ukit/storage/config.json` for debugging. Wired into Claude settings hook chains, the
omp bridge, and the install manifest. Live-fire verified across all four channels.

**Contract tables unified to one source.** NEW `src/core/executionContracts.js` is the
canonical table set (execution modes, contracts, contract→tier mapping, risk profiles).
`taskRouting.js` imports it, runtime config defaults derive from it, and the shipped
`route-task.mjs` keeps a literal copy locked by a new sync test — fixing a real drift where
route-task's `local-build` contract was missing verification evidence and the post-edit
review policy. `config.json` no longer duplicates `modelTier` per contract.

**Tier-role wiring.** Route state now carries a `tierLane` hand-off: silent when the
contract tier is `code` (the default implementation lane), an explicit "hand this to an
agent bound to the lite/smart tier" instruction otherwise, and it follows `escalatedTier`
on repeat failures. This surfaced and fixed a real gap: `compactRouteSummary` is a
whitelist and was silently dropping `expectedSourceFiles`, which made target-aware
completion evidence inert on the real CLI path.

**Evidence tightening.** Completion-gate `impact-evidence` now requires reading one of the
routed target files (any random read no longer counts), and verification receipts record
`targeted` vs `broad` scope against the routed verification plan; recovery instructions
name the exact files expected.

**Vision flow smoothing.** Already-analysed images no longer re-trigger route hints
(`alreadyAnalyzed[]` from `extract-image.mjs --json`); unresolvable image paths get a short
note instead of a wrong remedy; the vision analyst gets a capability self-check (first
image Read is the probe), a task envelope carrying the ORIGINAL user prompt verbatim, and
an observations-vs-inference output block; hook-chain budgets now scale with chain size so
growing Edit/Write chains never orphan the runner.

**Mapping fingerprint fixtures.** New consistency tests lock agent↔tier bindings across
Claude Code and omp, the omp modelRoles → `unic-*` labels, and the tier structure
(vision stays a capability tier outside the escalation ladder) — provider identities are
deliberately left unpinned so gateway mappings can change freely without breaking
behavior contracts.

Verified: `yarn test` 1277/1277 (74 files), `test:release-core` 1270, `test:artifact` 7,
`release:verify` all checks passed, 13/13 handoff node suites, sensitive-data-guard
live-fire 5/5 as designed.

