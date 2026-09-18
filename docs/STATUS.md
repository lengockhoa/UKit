# STATUS

## Freshness
- Last meaningful update: 2026-09-19
- Updated by: Claude (C22 regression gate + release prep)
- Status confidence: high
- Stale after: 72h

## Active work

**2026-09-19 — cycle-22 re-audit: 25 fixes → 2.6.4 (release in flight).** Second
full-repo audit (handoff-fullstack C22, 4 audit lanes) on the 2.6.3 base confirmed
25 hang/freeze/silent-idle/silent-hook bugs with root causes — all fixed
(one-bug-one-commit), all register rows `verified`. Carried C21 residuals closed:
R1 = full async-fsp conversion of the compact-threshold chain + `isDirectRun`
basename guard before `realpathSync`; R2 = handoff-resume sync fs inside deadline.
Headlines: completion-gate crash-streak breaker (cap `stopGateMaxCrashStreaks`=3,
omp parity), §8 announcements on missing-script/deadline-expiry silent exits,
self-deadlines for compact-threshold CLI / verify-release / parallel-agents,
`withFileLock` stat-error busy-spin bounded (both twins), 4 unreachable sweep caps
fixed, vision receipt lifecycle fixed both directions, all registered timeouts ≥
internal worst case + margin. Gate: 2329 + 101 + 2318 + 11 + 4 checks green.
Register: `docs/AI_HANDOFF/BUGS-2.6.4.md`. Remaining: lane reviews → publish 2.6.4
→ cycle archive.

**2026-09-18 — cycle-21 stability release 2.6.2.** Full-repo audit (handoff-fullstack

**2026-09-18 — cycle-21 stability release 2.6.2.** Full-repo audit (handoff-fullstack
cycle-21, 4 audit lanes) confirmed 17 hang/silent-idle/silent-hook bugs with root causes —
all fixed, reviewed (4 independent reviewers), and re-fixed over 2 auto-fix rounds.
Headline: every hook now *announces* on degraded/stalled input per §8 (fail-closed
ask-JSON + stderr BLOCKED + exit 2; advisory systemMessage + exit 0) — no more silent
truncation; sync fs removed from deadline-guarded node blocks; all registered hook
timeouts cover stage+deadline+margin; spawnSync timeouts use SIGKILL; `ukit update`
reports `global-root-query-timeout` instead of hanging. Residuals BUG-C21-R1/R2 deferred
(next cycle). Full suite 2265/2265. Register: `docs/AI_HANDOFF/BUGS-2.6.2.md`.

**2026-09-18 — handoff-fullstack v2 shipped in 2.6.0.** Autonomous create→implement→review
loop: handoff-cursor Stop-gate lane (never-stall fix for post-recap idle), mandatory
15-section SPEC.md enforced by `handoff-model-guard.sh`, Phase 0 legacy sweep,
`cancelled_superseded` + `-R<n>` recovery, idle watchdog + quiet-period close, Phase F
docs-sync/archive. Commits `78b3392` + `26d29b3`; full suite 2203/2203 green.

**2026-09-18 — C20 closed; 2.5.0 + 2.5.1 published.** `PROJECT_IMPORTANT.md` feature shipped
(13 handoff tasks, spec `docs/PROJECT_IMPORTANT_SPEC.md`). Post-release advisory fixes in
2.5.1: real `lstat` in the projectImportant odd-error fallback (broken symlink now correctly
`unsafe-type`, not `missing`), non-string `projectRoot` guard, uninstall backup-exhaustion
warning, SessionStart index-0 assertion. No active blockers; the live omp 'steer'
smoke is now **PASS on both lanes** — transcript forensics on a real omp session show
`ukit-hook-context` delivering `PROJECT_IMPORTANT.md` (marker 847291) at session_start
and immediately after each of two real `compaction` events. Older entries below are
historical context.

## Previous work (historical)

**2026-09-16 — C18 freeze closeout (TASK-012): trigger = gateway credential flap (unfixable repo-side); delivery gap = `--settings` profile files; records + WORKLOG re-budget landed:**

- **Root-cause chain.** Trigger: the gateway answered HTTP 404 `model_not_found` with the
  verbatim body line `No active credentials for provider: anthropic` — a provider credential
  flap on the gateway side, unfixable repo-side; only the gateway operator can restore
  credentials. Delivery gap: sessions launched with `--settings ~/.claude/profile/<name>.json`
  (wrapper apps) bypass `~/.claude/settings.json`, so the resilience keys never reached the
  frozen process's env; wrapper-app sessions also store transcripts outside
  `~/.claude/projects`, hiding them from transcript-side tooling. A mid-turn silent hang stays
  invisible to the Stop-gate by design — out of scope, not a UKit defect. Contract documented
  as `docs/GATEWAY.md` §7 (+ §7.1 failure signature).
- **Machine fix already applied (recorded as actually written, not "corrected").** The fix
  added the two resilience keys to `~/.claude/settings.json` + `~/.claude/profile/bao.json`
  using the then-current pre-2.4.2 values
  (`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'`);
  the pre-fix backup `~/.claude/profile/bao.json.bak-before-resilience-keys-20260916` predates
  the keys entirely. The 2.4.2 posture flip (entry below) later superseded them — both machine
  files now hold `'0'`/`'120000'`, matching the repo-side managed defaults, which migrate old
  `'1'`/`'600000'` writes on the next `ukit install`.
- **Restart guidance:** frozen sessions must be fully restarted — relaunched through a
  repaired profile file — to pick the keys up; env/settings changes never reach a running
  process mid-session.
- **C18 tasks:** TASK-010 (probe surfaces the gateway error message as `errorDetail`,
  truncated to 300 chars) and TASK-011 (doctor per-file profile resilience scan, `scanned`
  shape) landed; TASK-012 (this closeout: GATEWAY.md §7, status/worklog records, WORKLOG back
  under budget) completes the cycle.
- **WORKLOG budget.** `docs/WORKLOG.md` was 715 lines (doctor: 716/600 red — the only red
  check). Moved the 8 oldest complete entries (2026-09-11 2.3.13 and older, through 2026-09-10
  wave 6; 194 lines) to the gitignored machine-local `docs/WORKLOG_ARCHIVE.md`, inserted
  newest-first above its previous head. Duplication check pinned (stated concretely): after
  each move, every moved entry title is grepped verbatim (`grep -Fc "<title>"`) — exactly 1
  hit in the archive, 0 in `docs/WORKLOG.md`; entries move as contiguous blocks, never copied,
  so no non-header line exists in both files. Same mechanism is noted in the WORKLOG header.

**2026-09-16 — agent-linger bug: hook orphan-leak class closed; client posture flipped to fail-fast:**

- User report: finished agents left idle, never removed. Live proof in-session: 2 background agents
  went silent with results uncollected (reaped by cleanup time). Repo-side: 18/21 hooks could still
  orphan node grandchildren (2.4.1 covered only skill-router). Watchdog now armed in every
  node-spawning hook + 6 runtime scripts (env-gated, CLI-safe), enforced by
  `tests/consistency/hookWatchdogCoverage.test.js`; tests/hooks 414/415 (the 1 red —
  `sensitiveDataGuard` password-assignment case — proven pre-existing on HEAD via stash check; needs
  its own fix). Details: `docs/WORKLOG.md` 2026-09-16.
- 2.4.2 posture (parallel evidence-backed work already in tree) supersedes the 09-15 machine fix:
  `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='0'` + `CLAUDE_STREAM_IDLE_TIMEOUT_MS='120000'` now set
  in `~/.claude/settings.json` + `~/.claude/profile/bao.json` (backups written). Restart long-running
  sessions to pick it up.
- C18 handoff cycle: plan ready (TASK-010 gatewayProbe error body, TASK-011 doctor profile scan,
  TASK-012 GATEWAY.md/docs) → P2.5 plan review in flight. Watchdog side-lane landed uncommitted; rides
  the checkpoint commit.

**2026-09-15 — EPortal freeze = gateway-stall class (NOT UKit); machine cleanup finished:**

- EPortal project has no UKit install → its silent freeze is not a UKit-hook issue. The documented
  UNIC stream-stall class fits (silent stop right after a tool output; global env lacked the 2.3.16
  managed keys while `API_TIMEOUT_MS` is 50 min). Fix applied machine-wide: added
  `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK=1` + `CLAUDE_STREAM_IDLE_TIMEOUT_MS=600000` to
  `~/.claude/settings.json` env (backed up). User must restart the stuck EPortal session.
- Finished the deferred cleanup: `tjcg.auto-accept-claude-code` leftovers purged from
  `~/.claude/settings.local.json` + `~/.claude/hooks/auto-accept-hook.sh` (broken no-`hookEventName`
  shape was erroring on every tool call in every project; extension itself was already uninstalled).
  All 4,205 stale `ukit-*` temp dirs removed from `$TMPDIR` (~40 MB, 0 remain) — the removal
  `block-dangerous.sh` deferred to a human was authorized by the user ("gỡ tiếp") and is recorded in
  `docs/WORKLOG.md`. 0 UKit orphans (2.4.1 watchdog holding); 6 VSDB `fake-ssh` orphans untouched.
- **Second stall datapoint (same day, screenshot 2): a VISIBLE completion-gate block, judged
  correct-by-design.** A different session's turn ended after diagnosing a real defect
  (`JSON.parse(undefined)`; a line-90 check tests only root-JSON emptiness, `username` unchecked
  after parse; `fn_get_pr_status_list` may return rows without `username`) — gate blocked demanding
  fix-or-clean-audit statement; user typed "làm tiếp đi". Audit was NOT clean (actionable defect,
  named file+line), so the 2.3.9 valve rightly did not release. This is the opposite class from the
  silent EPortal freeze: UKit worked as intended. Both pasted screenshots analysed natively; vision
  receipts written under `.ukit/storage/cache/vision/` (0 pending markers).
- **Open (needs user input):** that session's original prompt lives in Orca's own config dir
  (unreadable from here). If it was a pure consultation question (no fix request, no target), the
  route should have been `informational` and the block would be a 2.3.22-class false gate → router
  fix + release would follow. Questions naming a target keep their contract per the documented
  2.3.22 residual, and the analysis names file+line — contract likely stands. No router change
  until the prompt is inspected. No repo source/template/config change otherwise → no version bump,
  no release.

**2026-09-14 release 2.4.1 — skill-router orphan-leak freeze fixed:**

Shipped `@ngockhoale/ukit@2.4.1` (npm `latest` = 2.4.1, parity confirmed). Bug-fix release, hook-only.

- **Report**: user saw UKit "đứng ngang" (hang) with no message. Screenshot text illegible; diagnosis
  from process/hook evidence.
- **Root cause**: `skill-router.sh`'s node heredoc had no self-deadline watchdog (unlike siblings
  `task-watchdog.sh`/`handoff-resume.sh`). A hung indexed-context resolution orphaned the node
  grandchild to launchd (ppid=1) once per run; 200+ accumulated over days (~5.5 GB RSS) → freeze.
- **Fix**: added the same watchdog (`HOOK_DEADLINE_MS` default 3000 ms, `UKIT_HOOK_DEADLINE_MS`
  override) to live + template `skill-router.sh`, byte-identical. Advisory-only early exit.
- **Cleanup**: killed 228 accumulated orphans → 0. ~4195 stale UKit temp dirs remain on disk
  (non-critical); deletion deferred to a human — `block-dangerous.sh` correctly blocks `rm -rf`
  outside the allowlist and was not bypassed.
- **Verification**: skillRouterHook tests 45/45 (hung case 511 ms, 0 orphans after); `release:verify`
  exit 0; truthfulness guard rotated `release240` → `release241`.
- **Source of truth**: `CHANGELOG.md` 2.4.1, `docs/WORKLOG.md`.

**2026-09-14 release 2.4.0 — Ponytail roadmap adopted offline-max (handoff cycle C17, 9/9 tasks done):**

Shipped `@ngockhoale/ukit@2.4.0` (npm `latest` = 2.4.0, pushed `origin/main`). This release is
**additive**: it rewrites instruction text already loaded in daily sessions and adds offline test
instruments under `tests/`; no runtime, config, route, hook, or gateway behaviour changed, and no
existing behaviour removed. Source of truth: `docs/AI_HANDOFF/{PLAN,HISTORY,PROPOSAL-C18}.md`,
`CHANGELOG.md`.

- **Instruction layer (loaded every session):** solution-selection ladder ("smallest solution that
  fully meets requirements — reuse an equivalent helper, then stdlib/native/installed dep, custom
  code as last resort; never drop validation/security/tests to shrink a diff") added to the delivery
  skill + feature-implementer (Claude Code + omp copies, byte-twin verified); a 5-question
  solution-fit rubric + "never grade brevity" rule in the code-reviewer copies. Also fixed the
  delivery skill's observed instruction conflict (unconditional Glob/Grep → index-first with
  fallback), per roadmap PT-03.
- **Offline instruments (not in the tarball):** metric protocol (`tests/benchmarks/solution-discipline/protocol.mjs`),
  4 acceptance fixtures (F01/F06/F09/F11) with good/bad discrimination, and a host driver core with a
  6-case fake-host failure matrix.
- **Review:** 8 tasks `approved`/`approved_minor`; TASK-002 got `changes_requested` — a `toNumber`
  coercion silently turned a present-but-non-numeric usage field (`input_tokens:"100"`) into `0` with
  `complete:true`; fixed in one round (absent fields still default 0, present non-numeric → `unavailable`)
  with 6 pinning tests, re-reviewed `approved`. 1 fix round used of a max-2 budget.
- **Deferred by locked decision (no paid API):** PT-06 (pilot) / PT-09 (confirmatory benchmark) —
  instruments built, no model called, no spending cap approved. PT-07/PT-08 (runtime lifecycle)
  deferred until drift evidence appears. Queue: `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md`.
- **Not claimed:** any token/LOC/cost saving. Savings stay **unverified** until a funded pilot runs —
  the CHANGELOG says so explicitly, per the roadmap's quality-before-token rule.

**2026-09-13 release 2.3.24 — post-2.3.23 audit: src routing divergence + self-install false-positive fixed; Release Policy mirror restored:**

Two real defects found by an independent deep audit (each reproduced before acceptance) plus a
repo-hygiene restore, all shipped in one patch cycle.

- **`src/index/taskRouting.js` was missing `isInformationalPrompt`** — the shipped copies
  (`templates/.claude/ukit/index/route-task.mjs`, `templates/.claude/hooks/skill-router.sh`) got
  it in 2.2.14, src never did. Prompts with an embedded interrogative but no leading marker or
  trailing `?` routed `shared-edit` **with a write+verification contract** in src (the
  fabricated-mutation-debt class 2.3.22 claimed to close) while the shipped copies routed
  `informational` — and src is the copy that drives `ukit index route`. Ported verbatim; new
  `tests/index/taskRouting.test.js` regression (RED `shared-edit` → GREEN `informational`).
- **Self-install detection false-positive** (`src/core/buildPlan.js`): `isSelfInstall` matched
  any `templates/` dir inside projectRoot, so a downstream project with a **local** UKit install
  (`node_modules/@ngockhoale/ukit/templates`) had every docs entry downgraded to `skip` and
  `ukit update` silently stopped refreshing its docs. Now requires `<projectRoot>/templates`
  exactly or the `@ngockhoale/ukit` package.json name. Dead `isPathInside` helper removed; new
  `buildPlan` regression for the `node_modules` shape.
- **Release Policy mirror restored** — the 09:02:03Z self-install incident had also wiped the
  repo-local Release Policy section from root `CLAUDE.md`/`AGENTS.md` (mandated by
  `docs/PROJECT.md`; proved via backups). Restored byte-identical; `tests/consistency/configDocsSync.test.js`
  now fails if either copy loses it. Root `CLAUDE.md`/`AGENTS.md` are gitignored, so this is a
  live-file restore, not a commit.
- **Rejected (traced)**: audit's "isInformationalPrompt should honor targetFile" — that would
  re-introduce the fabricated-debt bug; edit orders phrased as questions are already caught by
  the helper's `implementWords` guard.
- **Verification**: `yarn test` 87 files / 1,553 tests green (also `--sequence.shuffle`);
  `release:verify` exit 0; unpacked artifact ceiling 5,950,000→5,960,000 (observed 5,952,395).
- **Housekeeping (not a code bug, CLOSED)**: `docs/WORKLOG.md` had grown to 1,556 lines vs the
  600-line doctor budget. Archived the 36 oldest entries (≤2026-09-10 post-2.3.9) into the
  gitignored `docs/WORKLOG_ARCHIVE.md`, preserving newest-first order across both files (20
  entries / 549 lines remain in WORKLOG). `ukit doctor` now fully green; no code change, no
  version bump.

**2026-09-13 release 2.3.22 — consultation questions no longer fabricate mutation debt:**

User-visible bug fixed: two Vietnamese consultation questions were gate-blocked six times for
"missing write/verification evidence" — signal-free prompts with no target file tied
find-cause/shared-edit at 0 and the ladder's upward bias picked `shared-edit`, so an answer
turn carried a write+verification contract it could never satisfy. Fix: `consultationOnlySignal`
in `deriveExecutionMode` (question-shaped + no signal + no target → `informational`, no
contract); leading interrogatives (làm sao/what/how…) override VN implement verbs, while
question-phrased edit orders keep their contract. Applied to src + route-task.mjs +
skill-router.sh embedded copies (live twins byte-identical). RED was the real incident prompt.
Verification: full suite 1545/1545, release:verify pass. Version ×3 bumped, CHANGELOG,
artifact unpacked ceiling 5,940,000 → 5,950,000 with rationale. Residual (accepted): targeted
questions keep contracts (enforcement for VN edit orders); non-question VN imperatives still
over-gate — the safe direction. Same session: docs/GATEWAY.md §6 (Secret Guard false-positive
class, gateway-side); BAGuide verified current at 2.3.21.

**2026-09-13 gateway Secret Guard false-positive class (docs-only, no release):**

The UNIC gateway's pre-forward secret scanner blocked whole requests on ordinary repo file
paths — its own `matched value` diagnostic proved the "secrets" were
`templates/docs/PROMPT_CACHING` and `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime` (plus one
unverified 21-char `credential-assignment` match); retries re-sent the same context and
re-tripped the rule, and the verdict was not stable (identical context later passed). Recorded
as §6 in `docs/GATEWAY.md` (path-shaped exemption, fail-visible matches, allowlist,
deterministic verdicts — all gateway-side; no UKit knob by design, `ukit doctor --gateway`
deliberately does not probe it). `docs/` is in no npm `files` entry → repo-local only, no
version bump/publish. Remedy for affected sessions: reword/mask the flagged path or have the
gateway operator allowlist it.

**2026-09-13 cycle C16 (2.3.21) — prompt-caching ruleset shipped + deterministic prompt assembly, publish pending orchestrator R5:**
**2026-09-13 cycle C16 (2.3.21) — prompt-caching ruleset shipped + deterministic prompt assembly, publish pending orchestrator R5:**

C16 turns the prompt-caching research into shipped guidance and makes the hook surfaces that inject
into model context deterministic. No new commands and no default runtime behavior change — the
tool-call policy ships as guidance only (roadmap §10.1 requires A/B before any behavior change).

- **TASK-026 canonical rules doc** — repo-local `docs/PROMPT_CACHING.md`, distilled from the UNIC
  caching roadmap: CTX-01..10 (MUST) + SHOULD set + never-do list, five evidence-labeled vendor
  sections (Anthropic, OpenAI, DeepSeek, GLM, MiniMax), adopt/adapt/reject matrix. Every UNIC
  statement is labeled `unknown`/`inferred`; upstream docs are never treated as UNIC guarantees.
  Repo-local by design — not shipped.
- **TASK-027 determinism fix** — `templates/.claude/hooks/skill-router.sh` ordered model-visible
  memory-recall output by volatile `updatedAt` timestamps; identical state produced different
  prompt bytes across runs, defeating prompt caching (CTX-01/CTX-04). Now a stable sort with a
  deterministic tiebreak and no volatile timestamps in model-visible output; live `.claude/hooks/`
  twin byte-identical. New `tests/hooks/promptAssemblyDeterminism.test.js` + an ordering regression
  in `tests/hooks/skillRouterHook.test.js`.
- **TASK-028 shipped guidance** — `templates/docs/PROMPT_CACHING.md` (CTX rules + never-do list +
  short tool-call policy) ships via manifest item `docs-prompt-caching`
  (`mergeStrategy: overwrite_with_backup`); `templates/CLAUDE.md` + `templates/AGENTS.md` gain a
  byte-identical `## Prompt Caching` pointer section; repo `CLAUDE.md`/`AGENTS.md` carry a minimal
  pointer. Deferred/rejected Track B/C items recorded in
  `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md`.
- **Release record.** `package.json` is 2.3.21; `tests/core/packageVersion.test.js` pins `2.3.21`
  (both literals) and keeps the runtime-config parity test (skips with a logged reason on this
  fresh worktree where the gitignored `.ukit/storage/config.json` is absent); CHANGELOG has
  `## 2.3.21 - 2026-09-13` above 2.3.20. The `.ukit/storage/config.json` runtime twin is bumped in
  the main tree by the orchestrator after copy-back.
- **Verification.** Version pin 3/3 green (1 skipped parity on the fresh worktree);
  `npm publish --dry-run` clean and includes `templates/docs/PROMPT_CACHING.md`;
  `yarn release:verify` green; full `yarn test` green apart from the known fresh-worktree
  provisioning failures tied to gitignored live `.claude/` mirrors, reproduced identically on the
  base commit.
- **R5 boundary (explicit).** The orchestrator runs real `npm publish` at R5 after review approval
  (Release Policy: same-cycle publish, mandatory, never ask); until then 2.3.21 is **in-repo only
  and not live on any user machine**. After R5, users pull it with `ukit update`.
- **Debug threads.** No open correctness thread in this cycle. Next candidates: new bounded bug
  investigations; C17 Track B/C runtime items stay deferred pending a published UNIC contract or
  new host extension points.

**2026-09-13 cycle C15 (2.3.20) — silent-stop class fixed in-repo, awaiting R5 publish:**

C15 wave 1 closes the whole silent-release class on top of the already-published 2.3.19 (published
to npm 2026-09-13; npm is the distribution channel, `ukit update` pulls from npm). The release
record is metadata-only plus the `--post-publish` parity step — no new feature or artifact-ceiling
change.

- **TASK-022 execution ledger** — `templates/.claude/ukit/runtime/execution-ledger.mjs`
  (`--evaluate-stop`) is never silent: the missing final `else` now emits a loud `systemMessage`
  for the invisible-blocker and empty-evidence paths, malformed stdin is crash-bounded-blocked
  and then loudly released, and the C14 lost-route-state release shape is pinned.
- **TASK-023 fail-loud wrappers** — `templates/.claude/hooks/completion-gate.sh` and
  `record-execution.sh` emit a `systemMessage` naming the missing/failing runtime and the
  `ukit install` remedy instead of exiting 0 silently.
- **TASK-024 omp bridge** — `templates/.omp/hooks/pre/ukit-bridge.js` blocks a reentrant stop with
  the actionable reason like the CLI, bounded by the ledger cap.
- **Release record.** `package.json` is 2.3.20; `tests/core/packageVersion.test.js` pins `2.3.20`
  and asserts `.ukit/storage/config.json` `version === pkg.version`; CHANGELOG has
  `## 2.3.20 - 2026-09-13` above 2.3.19; `scripts/release/verify-release.mjs` gained an opt-in
  `--post-publish` registry-parity check (`npm view @ngockhoale/ukit version` === `package.json`,
  exit 1 printing both on mismatch; flagless mode unchanged). The Release Policy is repo-only
  maintainer workflow and is deliberately not described as user-facing.
- **Verification.** Version pin 3/3 green; `npm publish --dry-run` exit 0 (`@ngockhoale/ukit@2.3.20`,
  433 files); `yarn release:verify` exit 0. A `--post-publish` run pre-publish correctly exits 1
  (registry 2.3.19 vs package 2.3.20).
- **R5 boundary (explicit).** The orchestrator runs real `npm publish` at R5 after review approval
  (Release Policy: same-cycle publish, mandatory, never ask); until then the fix is **in-repo only
  and not live on any user machine**. After R5, the user runs `ukit update` on the other Mac
  (EPortal, stale at 2.3.0) — no task in this repo touches that machine.
- **Debug threads.** C15 silent-stop thread is resolved in-repo; the R5 publish + user update are
  the remaining steps. Next candidates: new bounded bug investigations.

**2026-09-12 cycle C14 (2.3.19) — completion-gate reentrant-stop fix shipped:**

C14 wave 1 records the C14 correctness fix already landed in TASK-020. The release is
metadata-only: no new feature, threshold, template, or artifact-ceiling change.

- **TASK-020 completion gate** — `templates/.claude/ukit/runtime/execution-ledger.mjs`
  (`--evaluate-stop`) no longer silently releases a reentrant stop. The `stop_hook_active` valve
  emitted only a `systemMessage` with no `decision` while completion evidence was still missing,
  so the session idled until the user typed "tiếp"; a reentrant stop is now gated like any other
  stop (block again with the actionable missing-evidence reason), bounded by the visible
  continuation cap and the verification-loop blocker.
- **Release record.** `package.json` is 2.3.19; `tests/core/packageVersion.test.js` pins
  `2.3.19`; CHANGELOG has `## 2.3.19 - 2026-09-12` above 2.3.18 naming the fix and its file.
  Version pin and the TASK-020 ledger suite (69/69) are green; `yarn release:verify` is the
  closing gate. Artifact ceilings unchanged (the fix deletes more lines than it adds).
- **Debug threads.** C14 reentrant-stop silent-release thread is cleared. Next candidates: new
  bounded bug investigations.

**2026-09-12 cycle C13 (2.3.18) — validator + progress-guard bug sweep shipped:**

C13 wave 1 records two correctness fixes already landed in TASK-017 and TASK-018. The
release is metadata-only: no new feature, threshold, template, or artifact-ceiling change.

- **TASK-017 task-budget validator** — `src/core/taskBudgetValidator.js` and shipped twin
  `templates/.claude/ukit/index/task-budget-validator.mjs` accept the template's
  `## Test Cases (REQUIRED — TDD)` heading without a false `missing-field` reason and count
  only top-level Target Files bullets, avoiding indented sub-bullet inflation.
- **TASK-018 task-progress guard** — `src/core/taskProgressGuard.js` scans entries across every
  `## Progress` section, so appended fresh milestones are not masked by stale first-section
  entries; malformed and undeclared-drift checks remain covered.
- **Release record.** `package.json` is 2.3.18; `tests/core/packageVersion.test.js` pins
  `2.3.18`; CHANGELOG has `## 2.3.18 - 2026-09-12` above 2.3.17 with both fix references.
  Version and wave-1 targeted tests are green; `yarn release:verify` is the closing gate.
- **Debug threads.** C13 validator false-missing/miscount and multi-section stale-milestone
  threads are cleared. Next candidates: new bounded bug investigations.

**2026-09-11 gateway-stall root cause part 5 (2.3.16) — operator-facing contract doc + release record:**

Wave 1 (TASK-011 + TASK-012) closed the **client-side defenses** — `applyGatewayResilienceEnv`
writes the two managed env defaults (`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'` +
`CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'`) idempotently into the project's `.claude/settings.json`
env block via a new `merge_env_overwrite_with_backup` strategy (never clobbers user-set
values, fails safe on corrupt JSON, re-runs are no-ops), and `ukit doctor --gateway` does a
live probe of the configured gateway for streaming-buffer detection + non-streaming HTTP-200
shape + `request-id` presence. What wave 1 could not do: hand the gateway **operator** a
written contract so the next "this kind of failure" comes with a checklist instead of a
re-discovery. That gap is what 2.3.16 closes.

- **`docs/GATEWAY.md` (new)** — operator-facing contract, three requirements + client-knob
  table. (1) SSE/bytes relayed incrementally, no full-response buffering (the exact 300 s
  stall signature). (2) Idle streams kept alive ≥600 s under the watchdog
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS` raises. (3) Non-streaming route returns a real Anthropic
  Message with a `request-id` header (the missing check whose absence let the 888-byte
  JSON-but-not-a-Message envelope slip through). Client-side knob table names both managed
  env keys + `ukit doctor --gateway`. Probe hint lines from `src/core/gatewayProbe.js`
  point at this doc.
- **Round-1 plan-review finding incorporated.** The doc explicitly states the two managed
  keys are **safe no-ops on the official Anthropic endpoint** — they only fire when a
  gateway is in the path. `ukit uninstall` therefore deliberately leaves them in place;
  restoring a non-gateway project does not need to clean them up.
- **Release record.** `package.json` 2.3.15 → 2.3.16; `tests/core/packageVersion.test.js`
  assertion moved to `2.3.16`; `CHANGELOG.md` new `## 2.3.16 - 2026-09-11` section
  (prose lead paragraph + bold per-fix bullets, all four substrings present on the section
  span: `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS`,
  `doctor --gateway`, `GATEWAY.md`); `docs/WORKLOG.md` cycle entry (this release).

**Residual unknown — recorded honestly, same posture as 2.3.12.** `gatewayProbe.js` is
exercised end-to-end against the real gateway only through a hermetic `fetchImpl` (every
test path uses an injected `ReadableStream`). A live `ukit doctor --gateway` round-trip
against the real gateway was NOT run in CI and is a **manual post-release step** on a
gateway-connected machine — `ukit install` once after the release is live, run
`ukit doctor --gateway`, confirm three ✓ lines, record result. No code change implied; the
suite already proves the plumbing.

Verification: `yarn vitest run tests/core/packageVersion.test.js` 2/2 green at 2.3.16;
`grep` finds `## 2.3.16` and all three required substrings in `docs/GATEWAY.md`;
`yarn release:verify` exit 0. No commit/push (orchestrator P3).

**2026-09-11 vision-lane root cause part 4 (2.3.15) — the analyst never looked at the image; probe decides, never lane name:**

User's final symptom: images sent in Claude Code **or omp** go "through the vision gate" and the
content is never read. Decisive field record: a failed analyst subagent transcript is THREE lines
with ZERO Read calls — it refused by name ("I am running on unic-lite, which is not a
vision-capable model … I must refuse to open, describe, or guess") without ever probing. The user
corrected the interpretation authoritatively: their gateway's vision routing is stable by design
— unic-vision (backed by minimax/glm/chatgpt in their setup) always reads images, 100%, never
falls back to a non-visual lane. The failure was entirely UKit-side: (1) the omp analyst template
MANDATED refusing by name before probing, and any backend self-ID (`glm-5-turbo`,
`MiniMax-M3`) or lite-lane label counted as "not confirmed"; (2) the honored-lane hint had no
fallback after a refusal, so the image stayed unread even though main Claude lanes read fine
(VSDB `STATUS: OK` ×14). Also confirmed live: UnicDB still ran runtime **2.3.9** (installed
09-08), so 2.3.12–2.3.14 fixes never reached it — installed into UnicDB + BAGuide at 2.3.15.
Fix (TDD, RED→GREEN): hint now orders native-read-first (parent Reads materialized files, writes
receipts, no dispatch), dispatches the specialist only when the parent's own Read shows no
image, and defines the WRONG_MODEL/NO_IMAGE fallback (re-read natively; pasted image visible in
context → analyse from own view; never fabricate). Both agent templates (.claude + .omp) decide
ONLY by the first image Read probe, never by lane name. Post-fix validation: live analyst
dispatch on the unic gateway → `STATUS: OK / MODEL: unic-vision`, real pixels described, no
refusal. Suites: vision-hook, vision-router-hint (tests 13–14), vision-lane-fallback,
extract-image-contract, vision-agent (test 13), claudemd-unic, config-orchestration — all
green; packageVersion 2.3.15.

**2026-09-11 vision-lane root cause part 3 (2.3.14) — real transcript shapes invisible to the extractor FIXED; found by reading the user's own pasted screenshots:**

The user insisted the bug lived "right at the image". They were right: running the extractor
against REAL session transcripts (`~/.claude/projects/**`, four projects) proved transcripts
that grep-verify contain `"type":"image"` still extracted `imageCount: 0`. Claude Code stores
images in three shapes — flat `message.content[]` (the only one the old parser handled), a
top-level `attachment` envelope (`attachment.prompt[]`, where every PASTED image actually
lives), and tool_result-nested `content[]`. All real pasted-image traffic was invisible →
NO_IMAGE → "image reading always errors". Fix: bounded collector (depth ≤ 3) across all three
envelopes; cross-envelope sha dedupe kept. Real-data validation: the same transcripts now
extract valid PNG 2278×2154 (paste envelope), JPEG 1400×884 (tool_result), PNG/JPEG (flat);
live analyst dispatch read the real pasted screenshot end-to-end (STATUS: OK). The
2.3.12/2.3.13 suites stayed green only because fixtures modeled an invented shape — new
fixtures copy the real structures verbatim (RED pre-fix). Timing ruled out empirically
(48 MB transcript → 0.2 s « 6 s hook budget). The read screenshots also surfaced the UI bug
the user was pointing at (see WORKLOG 2.3.14).

**2026-09-11 vision-lane root cause part 2 (2.3.13) — Codex catalog deny FIXED; live dispatch evidence recorded:**

Fresh end-to-end repro (clean-project install → hook fire → live analyst dispatch) exposed the
defect 2.3.12 left behind: `unic-gateway.mjs` derived `aliasAvailable` solely from
`~/.codex/model-catalog.json`, so on this machine (catalog exists, omits `unic-vision`) every
image prompt got "Vision lane unavailable … do NOT dispatch ukit-vision-analyst" — and on any
machine without a Codex catalog the lane was dead by default. Live gateway probe the same day:
dispatch of the alias returned `STATUS: OK / MODEL: unic-vision` with real pixel data — the
catalog verdict was false. Fix: the catalog may only CONFIRM the alias (new `catalogListed`
field); silence never denies. Consumers unchanged (dormant `=== false` fallback branches kept,
still tested). TDD: cycle10/cycle4 suites rewritten RED (catalog-silent → `visionModel:
claude-sonnet-5` fallback observed live in the RED run) then GREEN; all 7 vision suites green;
e2e re-run shows the honored-lane dispatch hint. This also RESOLVES the 2.3.12 residual unknown
below: a live UNIC round-trip dispatch was performed manually on 2026-09-11 and succeeded.

**2026-09-11 vision-lane freeze-sweep (cycle 10 of the handoff queue) — four vision-lane defects FIXED; released as 2.3.12:**

The four defects that stranded the vision image lane on nearly every image are fixed, the
second consumer of the same `aliasAvailable` advisory now honors the fallback, and the
installed vision-agent file mode is corrected. No release action taken — this is the record
only.

- **P1 absolute-path resolution** (`templates/.claude/ukit/index/extract-image.mjs` +
  `templates/.claude/hooks/vision-router.sh`): `--detect` could not arm an absolute path outside
  the project, and trailing punctuation or wrapping quotes broke the existence check. Fix:
  `stripPathNoise()` tries raw / soft-trailing-stripped / wrapping-pair-stripped / both shapes
  against `fs.existsSync`; hook-side regex uses the same tolerance. Relative handling unchanged.
- **P1 marker/image contract** (`extract-image.mjs`): `--mark-pending --json` returned each
  marker receipt (`{ path: 'pending-<sha>.json', bytes: 0 }`) inside the same `images[]` array
  that was supposed to carry materialized images — the dispatch hint could carry a
  `pending-*.json` path. Fix: `images[]` is now the materialized-only invariant (empty in
  `--detect` / `--mark-pending`; every entry has bytes > 0 and a non-`.json` extension
  otherwise); receipts live in a new `pendingMarkers[]`. On-disk marker format untouched —
  only JSON presentation changed.
- **P1 session discovery + handoff** (`extract-image.mjs` + `vision-router.sh`): default
  discovery could return a newer-but-empty subagent transcript over the parent's image-bearing
  one; the hook never forwarded `--session`. Fix: `discoverSessionFile()` honors
  `CLAUDE_CONFIG_DIR`, realpaths the cwd slug, and runs a bounded newest-first scan
  (`DISCOVERY_SCAN_BOUND = 5`) with a cheap 64 KiB `transcriptHasImageHead()` peek — never an
  unbounded walk or full-content parse. On no match: `STATUS: NO_IMAGE scanned=<names>`. Hook
  hint always carries `--session <payload.transcript_path>` when the payload provides one;
  explicit `--session` still bypasses discovery and the NO_IMAGE branch.
- **P1 lane fallback at both consumers** (`vision-router.sh` + `templates/.claude/ukit/index/route-task.mjs`):
  `unic-gateway.mjs`'s `aliasAvailable: false` advisory was ignored by both consumers, so a
  gateway without vision routed the analyst with `[model: unic-vision]` and the agent model
  had to read the image, only to fail mid-dispatch. Fix: both consumers now honor
  `aliasAvailable === false` — `resolveVisionModel` returns a non-`unic-vision` (native/main-
  model) lane and states the unavailability; the hook hint omits `[model: unic-vision]`, says
  `vision lane unavailable`, and instructs a native read. Missing-field and
  `unicMode === false` behavior unchanged.
- **Agent-file mode hygiene** (`.claude/agents/ukit-vision-analyst.md`): installed copy was
  mode 755 from a stale local artifact; `chmod 644` to match the template's git `100644`.
  `copyFileSafe` preserves template mode so the 755 never gets rewritten by `ukit install`.
- **Residual unknown — real UNIC round-trip dispatch is NOT covered by the test suite.** The
  cycle10 + cycle4 scripts prove the plumbing (path resolution, contract shape, session
  discovery, hint construction, lane fallback, agent-file mode) end-to-end against the real
  extractor and hook. A live UNIC gateway with `aliasAvailable: false` actually returning a
  different backend model has no automated coverage. Recorded here so the release record does
  not imply full end-to-end proof.
- **Record, not shipped:** `package.json` 2.3.11 → 2.3.12 (TDD: 2.3.12 asserted RED, bump
  GREEN, 2/2 green); CHANGELOG gets `## 2.3.12` with four bold lead-ins matching the 2.3.11
  voice + agent-file mode note. No `git add`/`commit`/`push`, no `ukit publish` — release
  decision is a human one.
- **Verification:** `yarn test tests/core/packageVersion.test.js` 2/2 green; full vision net
  (cycle10: extract-image-contract 9/9, vision-router-hint 9/9, vision-lane-fallback 5/5;
  cycle4: extract-image 25/25, vision-hook green, route-vision green, unic-gateway green) +
  `yarn test:release-core` green + `yarn release:verify` exit 0.

**2026-09-11 bug sweep wave 11 — SessionStart hang + router state corruption FIXED; RELEASED as 2.3.11:**

Release 2.3.11 (user-authorized "bump"): `yarn release:verify` passed (artifact smoke + core suite + pack dry-run); commit `043635a`, tag `v2.3.11`, main + tag pushed, npm published `@ngockhoale/ukit@2.3.11` (registry confirmed), global CLI upgraded to 2.3.11 **before** `ukit install` self-refresh, all hook mirrors byte-compared clean (no repeat of the wave-11 downgrade incident). Contains wave-11 content only (2.3.10 already carried waves 7-10).

**2026-09-11 bug sweep wave 11 (continuing mid-run silent-stop audit) — SessionStart hang + router state corruption FIXED (unreleased):**

- **P1 handoff-resume.sh could hang session start forever** (`templates/.claude/hooks/handoff-resume.sh`): "advisory, always exit 0" was enforced only by `|| true`, which never fires when the embedded node process wedges (hung runtime import, unresolved lock wait, stalled fs read) — session start stalls mid-run with no visible reason. Added a 3s wall-clock watchdog (`UKIT_HOOK_DEADLINE_MS`, env-tunable) that exits 0, and converted the RUN.md read to async so the timer can fire during a slow read. Regression: a wedged `readResumeIntent` fixture previously hung until externally killed; now exits cleanly ≤3s (`tests/hooks/handoffResumeHook.test.js` **6/6 green**).
- **P1 skill-router state writes could tear; audit merge lost updates** (`templates/.claude/hooks/skill-router.sh`): all five `skill-router-state.json`/`route-audit.json` writes were direct `writeFileSync` (torn/empty state → downstream read falls back to `{}` → completion gate releases a premature Stop with no message), and the audit append was an unlocked read-modify-write. All writes now use tmp+rename (`writeJsonFileAtomic`); the audit merge runs under the standard PID+owner-token lock (fail-open after 5s, self-contained copy per hook convention). Regression: 16 concurrent router runs previously kept only **13/16** audit entries; now **16/16**, state always parses, no tmp/lock residue (`tests/hooks/stateConcurrencySweep.test.js`).
- **P1 incident: post-release self-refresh downgraded live hooks.** The still-installed 2.3.9 global CLI ran `ukit install` after the 2.3.10 publish and rewrote six live mirrors with pre-release content — resurrecting the just-fixed lock-theft bugs in this workspace. Fixed by upgrading the global CLI to 2.3.10 (`npm i -g @ngockhoale/ukit@latest`), re-running `ukit install`, and byte-comparing every `templates/.claude/hooks/*.sh` + `templates/.omp/hooks/pre/*.js` mirror. Deferred candidate guard: `ukit install` should warn when the workspace's ukit version is newer than the running CLI.

Verification: full suite **81 files / 1,444 tests green**. Artifact unpacked ceiling raised once to 5,800,000 after observed 5,786,278. No release action taken.

Deferred for the next bounded slice: `ukit install` stale-CLI downgrade warning (deterministic regression first).

**2026-09-11 bug sweep wave 10 (continuing mid-run silent-stop audit) — remaining advisory lock false-stale reclaim FIXED; RELEASED as 2.3.10 (waves 7-10 content):**

- **P1 auto-allow / auto-prune / compact-pressure reset could steal live locks** (`templates/.claude/hooks/auto-allow-bash.sh`, `auto-prune-bash.sh`, `reset-compact-pressure.sh`): all three retained mtime-only lock reclamation even after the shared runtime and verification guard adopted PID + owner-token locks. A slow live holder could be removed after 10 seconds, then remove a successor lock in `finally`; for permission state this can drop an allow rule and create an unexpected human permission prompt mid-run. Each hook now records `{ pid, token, ts }`, reclaims only missing/malformed or provably-dead owners, and releases only its own token. Active mirrors are synchronized. Focused regressions: `tests/hooks/autoPermissionHooks.test.js` + `tests/hooks/sessionPressureState.test.js` **38/38 green**.

Release 2.3.10 (user-authorized "bump lên patch mới"): `yarn release:verify` passed (artifact smoke + core suite + pack dry-run); commit `bda30db`, tag `v2.3.10`, main + tag pushed, npm published `@ngockhoale/ukit@2.3.10`, `ukit install` self-refresh completed. Contains waves 7-10 freeze content.

**2026-09-11 bug sweep wave 9 (continuing mid-run silent-stop audit) — verification-progress lock false-stale reclaim FIXED (unreleased):**

- **P1 verification guard could steal a live lock, then wait past the hook budget** (`templates/.claude/hooks/verification-guard.sh`): its independent mtime-only lock implementation could delete a slow live writer after 10s, while the displaced writer could remove a successor lock in `finally`. Under parallel verification this could lose progress and make the pre-tool hook appear stalled. It now uses the same PID + random owner-token protocol as the runtime lock: reclaim only an owner proven dead, and release only the matching owner token. The live mirror is synchronized. Focused verification: `tests/hooks/autoPermissionHooks.test.js` **27/27 green**.

Deferred for the next compact/fresh context: continue a bounded audit of remaining hook-chain child timeouts, lock waits, unreported early exits, and session-state persistence paths; each suspected path needs a reproduction/regression before a change.

**2026-09-11 bug sweep wave 8 (user: "rà soát lại tiếp bug bị đứng nữa chừng, fix toàn bộ liên quan") — eight remaining freeze/liveness defects FIXED (unreleased):**

1. **P1 clean map-impact Stop loop** (`templates/.claude/ukit/runtime/execution-ledger.mjs`): a completed analysis-only map-impact route still demanded `write-evidence` + `verification-evidence`, causing an endless Stop → invented Edit demand loop. A narrow visible release valve now permits only a completed impact read with no mutation attempt and no failed verification; incomplete analysis and partial/failed edits remain gated.
2. **P1 omp hook child timeout falsely blocked edits** (`templates/.omp/hooks/pre/ukit-bridge.js`): a 4s-killed `protect-files`/other gate script was treated as its fail-closed verdict, freezing all Edit/Write calls on a slow machine. Timeouts now fail open as infrastructure failures with a visible warning; `block-dangerous.sh` remains deliberately fail-closed, preserving destructive-command protection.
3. **P1 unmapped omp mutation tool hard-blocked forever** (same bridge): a renamed/new omp mutation tool got a permanent “add host adapter mapping” block, which a running agent cannot resolve. Mutation-shaped calls now normalize to `Edit`, run the full safety chain, and steer a visible mapping-warning context.
4. **P1 hard-cap grace pool crossed session boundaries** (`context-hardcap-gate.sh`): global `hardcap-grace.json.N` slots let one session spend or reset another session’s landing allowance, stranding the second session mid-edit. Slots and advisory JSON are now session-keyed; legacy no-session calls retain one bounded `default` pool.
5. **P2 transcript fallback repeatedly consumed hook budget** (`compact-threshold.mjs` + hard-cap gate): every mutation reopened/parses up to 4MB of transcript tail to detect auto-compaction. A persisted, session-bound two-second boundary-probe coalesces mutation bursts to one scan while PreCompact stays immediate and a changed transcript path scans immediately.
6. **P2 skill-router wasted a second Node process per tool event** (`skill-router.sh`): its prompt-only compact-threshold CLI was spawned after every Pre/PostToolUse even though tool payloads have no prompt and exit immediately. Tool payloads now skip that no-op spawn.
7. **P2 stale lock reclaim could steal a live owner** (`src/core/fileOps.js`, `token-utils.mjs`): mtime-only reclaim could delete a slow-but-live holder, then the stale owner’s `finally` could delete a successor lock — lost receipts could re-trigger completion debt. Both interop copies now stamp PID+random owner tokens, prove owner liveness before reclaiming, and release only their own token.
8. **P3 opt-in verification guard could still hard-freeze runs** (`verification-guard.sh`): inherited `UKIT_VERIFICATION_GUARD_ENFORCE=1` converted an advisory test-order recommendation into exit-2. The guard is now exclusively advisory; actual safety gates retain enforcement.

Verification: focused freeze regressions **255/255**; full suite **81 files / 1,439 tests green**. All affected active/template mirrors synced byte-identical. Artifact unpacked ceiling raised once to 5,785,000 after observed 5,773,755. No release action taken.

**2026-09-10 bug sweep wave 7 (user: "rà soát lại bug bị đứng nữa, fix toàn bộ") — five mid-run-freeze defects FIXED (unreleased):**

1. **P1 continuation-cap reset loop** (`templates/.claude/ukit/runtime/execution-ledger.mjs` + omp bridge):
   the router re-keys `requestKey` on every Edit/Write (targetFile is part of the key), but the
   continuation budget was keyed on `requestKey` — so the count reset to 0 on every re-key, the cap
   (6) was unreachable, and the Stop gate looped forever on omp (no `stop_hook_active` valve). Fix:
   budget identity is now `promptKey` (logical prompt hash) in all three places — `carriedEvidenceLedger`
   carries `continuationCount`/`continuationRequestKey`/`notified` across re-keys, `evaluateCompletion`
   keeps evidence+budget for same-prompt re-keys, `incrementContinuation` (CLI + bridge) takes the
   promptKey. Additionally omp now has `stop_hook_active` parity via `noteStopProgress`: a reentrant
   `session_stop` whose recovery turn produced no new receipts releases with a visible notice instead
   of re-blocking (vibecode exempt). Locked by `executionLedgerCli` + `ompHookBridge` regressions.
2. **P1 receipt race + sessionless ledger wipe** (same file): (a) concurrent receipts shared one
   `pid`-suffixed atomic-write temp path — same-process parallel writers crashed with ENOENT mid-hook;
   temp paths are now unique. (b) the whole `recordExecutionReceipt` read-modify-write runs under
   `withFileLock`, so parallel subagent receipts no longer drop each other. (c) a missing/foreign route
   state (single-owner slot re-stamped by a parallel subagent) rebuilt the session ledger from a blank,
   erasing all banked evidence mid-request; without a live requestKey the recorder now appends to the
   current ledger instead.
3. **P1 lock waits exceeded the hook child budget** (same file): `withFileLock` waited up to 5s but
   `hook-chain-runner.mjs` kills children at 4s — a contended lock got the recording hook killed
   mid-chain and omp's fail-closed Edit|Write chain then **blocked the edit itself**. All ledger lock
   waits now cap at 2.5s and fail open (HOOK_SAFE_LOCK_WAIT_MS).
4. **P1 vibecode had no blocker exit** (same file + bridge): vibecode bypasses the cap and every
   reentrant valve, so a verification that kept failing identically looped forever. Two adjacent
   identical failed verifications (no edit in between) now mint a **visible** `verification-loop`
   blocker; vibecode routes additionally get a cumulative escape after the same command fails 4×
   across edits. The blocker release surfaces its reason (CLI systemMessage / omp display notice);
   permission-branch blockers stay silent as before. Blockers and streaks survive re-keys, reset on
   a genuinely new prompt.
5. **Wave-7 sweep items already fixed earlier this session:** piped/redirected verification now counts
   as targeted (`yarn test 2>&1 | tail -6`), and delivery-only requests ("push this to git" /
   "đẩy bộ này lên git đi") route `informational` with no mutation debt in all three routing copies —
   the hook's no-route branch also drops any carried contract for them.

Deferred sweep findings (documented, not yet fixed): map-impact clean-analysis valve, omp 4s
child-budget kill → transport-failure classification, 4MB transcript tail read caching per mutation,
skill-router double node spawn on PreToolUse, omp unmapped mutation tools, withFileLock stale-reclaim
ownership token, hardcap grace slot session binding, verification-guard dead code.

Verification: ledger 65/65, omp bridge 62/62, hooks+consistency+routing 26 files/641 tests, full
suite **81 files / 1,429 tests green**. Packed/unpacked artifact budget raised once with rationale
(wave-7 entry in `packageArtifact.test.js`). All live mirrors synced (`skill-router.sh`,
`execution-ledger.mjs`, `ukit-bridge.js`; byte-parity holds). No release action taken.

**2026-09-10 bug sweep wave 5 (user: "dò bug chuyên gây cho AI đứng im") — freeze-class bugs fixed and released as 2.3.9.**

1. **P1 clean-audit Stop loop** (`templates/.claude/ukit/runtime/execution-ledger.mjs`): a
   `find-cause` + `recommend-only` audit without an actionable bug was blocked indefinitely
   for missing mutation evidence. A narrow release valve now permits the visible clean-audit
   outcome, but still blocks after a failed verification or incomplete mutation.
2. **P1 worker hand-back failure** (`templates/.claude/.omp` `bug-debugger` and
   `feature-implementer`): routed workers could ask an end user directly, despite lacking that
   communication channel. They now run one bounded discriminating step and return a machine-
   readable `STATUS: BLOCKED` report to the parent with the missing artifact/decision.
3. **P1 malformed context-cap config** (`context-hardcap-gate.sh`, compact thresholds): invalid
   hard cap/grace values could shrink the cap to one or spend no landing allowance; a present
   wrong-shaped `hardCapBlock` setting could unexpectedly block Edit/Write/Bash. Strict positive-
   integer validation and malformed-toggle fail-open handling prevent those stall paths without
   changing the absent-key default. Runtime/live mirrors are synchronized.

Verification: focused hard-cap test **34/34** and full suite **81 files / 1,396 tests green**.
Released: commit `886b88d`, tag `v2.3.9`, npm `@ngockhoale/ukit@2.3.9`, pushed and self-installed.

**Post-release P1 Stop-gate routing false block fixed (unreleased):** a release verification/report continuation was scored as `map-impact` solely because fallback candidate scoring rewarded an unspecified impact lane. The gate then demanded impact, write, and verification receipts even after a valid no-mutation release report. `src/index/taskRouting.js` and the shipped standalone router now penalize `map-impact` without an actual impact signal, and recognize release-verification continuations as `review-release`; the latter requires verification evidence only and never forces an invented edit. Focused routing, contract-parity, and completion-ledger verification: **117/117 green**; full suite: **81 files / 1,397 tests green**.

**2026-09-10 bug sweep wave 6 (user: "tiếp tục dò tiếp, bug chuyên gây đứng AI") — two more liveness defects FIXED (unreleased):**

1. **P1 chained-verification false negative** (`templates/.claude/ukit/runtime/execution-ledger.mjs`):
   the completion gate reported `missing verification-evidence. Verification ran but did not match
   the routed plan (yarn test)` even though the agent ran exactly
   `node .claude/ukit/index/route-task.mjs '…' --session-id … && yarn test`. `matchesRoutedCommand()`
   compared the whole Bash string, so a planned command following a setup helper in an `&&` chain
   never matched and `targetedVerificationSucceeded` stayed false → forced continuation loop.
   Fix: quote-/escape-aware `terminalShellCommandUnit()` accepts only a simple top-level `&&` chain
   and matches its **terminal unit** against the routed command. `||`, `;`, `|`, backticks, grouping,
   newline, background `&`, quoted mentions, and malformed quoting all fail closed (stay broad).
   Locked by `tests/hooks/executionLedgerCli.test.js` (47 tests incl. the real-path regression and
   five strict negatives).
2. **P1 embedded hook still routed release continuations to `map-impact` + stale `route-v2` cache reuse**
   (`templates/.claude/hooks/skill-router.sh` + `templates/.claude/ukit/index/route-task.mjs`): the
   Claude hook embeds its own routing copy and had neither the release-verification override nor the
   no-impact map-impact penalty fixed in `src/index/taskRouting.js` (commit `d14e4ac`), so Claude Code
   sessions still got the fabricated impact/write debt. Because `route-cache.json` request keys are
   version-less (`route-v2`), a cached stale `map-impact` contract could also be restored verbatim
   after the fix. Fix: hook `deriveExecutionMode()` now recognizes release-verification continuations
   as `review-release`; `map-impact` candidate score penalizes missing impact signal; both state
   producers bumped the request-key namespace to `route-v3`, making obsolete `route-v2` entries
   unreachable. Live `.claude/hooks/skill-router.sh` resynced (byte-parity test holds). Locked by
   `tests/hooks/skillRouterHook.test.js` (43 tests incl. exact Wave-5 prompt → `review-release` +
   legacy-cache non-reuse).

Verification: focused suites green (`skillRouterHook` 43/43; routing+contract+ledger 123/123); full
suite **81 files / 1,404 tests green**. Pushed as commit `0aae507` (main, `d14e4ac..0aae507`). No
release action taken — next release needs its own version/authorization decision.

**2026-09-10 bug sweep wave 4 (user: "dò bug chuyên gây cho AI đứng im") — freeze-class bugs FIXED; released as 2.3.8.**

All fixes verified: full suite **81 files / 1,373 tests green**, including two shuffled runs.
1. **P1 session-wipe compact-pressure** (`compact-threshold.mjs` + `src/core/compact/threshold.js`):
   a new Claude Code session's SessionStart hook reset `compact-pressure.json` for EVERYONE —
   parallel subagents / sibling sessions lost their token accounting mid-flight and froze at
   the wrong gate. State is now a session-keyed document (`v:2`, `sessions` map, ≤8 newest,
   newest projected at top level for legacy readers); every reader/writer (hooks
   context-hardcap-gate / output-compression / reinject-context / reset-compact-pressure,
   src mirror) picks its bucket via hook payload `session_id`. Locked by
   `tests/hooks/sessionPressureState.test.js` (8 tests incl. concurrent src+mirror).
2. **P1 auto-allow permission-rule loss** (`auto-allow-bash.sh`): unlocked settings+usage RMW
   dropped allow rules under concurrency (30 writers kept 26/30) — next bash command prompts
   and the agent stalls waiting on a human. Now ONE locked atomic RMW (parent dirs created
   BEFORE lock to avoid mkdir-ENOENT fail-open); `auto-prune-bash.sh` shares the same lock
   point; `verification-guard.sh` persist is locked+atomic too (Atomics.wait backoff).
3. **P2 cache-utils lock** (`cache-utils.mjs`): index cache RMW serialized via `withFileLock`
   + compact atomic `writeCacheJson` (20 concurrent writers kept 2 before; single-line cache
   contract preserved — installPipeline preloads match `.tmp-` names now).
4. **P2 execution-ledger counters** (`execution-ledger.mjs`): `incrementContinuation`/
   `markNotified` wrapped in `withFileLock` — parallel Stop hooks can no longer reset each
   other's continuationCount (the anti-freeze nudge itself was racy).
Accepted follow-ups (by design, documented): skill-router state writes stay unlocked
(latest-wins shared route memory, one UserPromptSubmit per turn); execution-ledger receipt
appends can interleave (liveness-safe: MAX_CONTINUATIONS=6 + finalNotice + stop_hook_active).
Test-infra notes: standalone-copy tests must ship `token-utils.mjs` beside runtime .mjs
siblings (runtime cross-imports are the architecture); `.tmp-` atomic names matched by basname
counters. Artifact ceiling raised once this wave: unpacked 5,725,000 → 5,745,000 (actual
5,732,428).

**2.3.8 released 2026-09-10 (standing authorization "làm xong là bump luôn chớ chờ chi nữa"):**
wave-4 content — session-scoped compact-pressure document, auto-allow/auto-prune/verification-
guard lock+atomic writes, cache-utils lock, execution-ledger counter locks. release:verify pass,
tag `v2.3.8`, npm publish, push, self-install. See WORKLOG 2026-09-10 (wave 4).

**2026-09-10 bug sweep wave 3 (user: "vẫn chưa debug hết bug, dò thêm") — src-side findings FIXED; hooks/runtime agent sweep in flight.**

Fixed + verified this wave (local commits, awaiting release):
1. **P0 uninstall symlink-parent escape** (`src/core/uninstall.js`): lexical prefix checks let
   `fs.rm(recursive)` delete through a symlinked `.claude` into EXTERNAL directories (data
   loss outside the project). Now every parent component is lstat-checked; entries with a
   symlinked parent are refused, warned, and reported via `skippedSymlinkParents`.
2. **P1 lost-update races on shared state files**: `appendOutputHistory` +
   compact-pressure mutators (prompt/output/plan + plain write) were unsynchronized RMW —
   30 concurrent hook processes left 1/25 output entries and 17/510 sessionTokens.
   New `withFileLock` (mkdir directory lock, stale reclaim 10s, fail-open 5s) in
   `src/core/fileOps.js` + protocol-compatible mirror copy in `token-utils.mjs`
   (same `<file>.lock` path → CLI and hook processes interlock). Mirror state writes are
   now atomic (tmp+rename) too. 10 regression tests incl. src↔mirror interop.
3. **Flaky order-dependent test** (`tests/cli/indexTools.test.js`): leaked
   `mockResolvedValueOnce` under `--no-outline` poisoned the next test under shuffle
   (18/30 solo red → 0/30; full suite shuffle 3/3 green).
4. **Runtime dep security**: `yaml` 2.8.2 → 2.9.0 (GHSA-48c2-rrv3-qjmp, stack overflow DoS).
   Production audit now 0 findings.

Full suite after wave: **78 files / 1,359 green**. Sweep lanes that came back clean:
manifest↔template↔variable↔packaging cross-checks (143 sources + 491 dir files all shipped,
no unresolved `{{ }}`), syntax gate over all shipped scripts, agent A's remaining src areas
(compact logic, token, memory, plans, runtimeConfig, fileOps, repair/update/uninstall CLI).

Hooks/runtime `.mjs` sweep (agent B) still in flight — findings will be verified + fixed
as wave 4 (user pre-authorized: "làm xong là bump luôn").

**2.3.7 released 2026-09-10 (user-authorized "làm xong là bump luôn chớ chờ chi nữa"):**
wave-3 content — P0 uninstall symlink guard, withFileLock state-file locks (src + mirror,
interop-tested), flaky indexTools test fix, yaml 2.9.0. release:verify pass, tag `v2.3.7`,
npm publish, push, self-install. See WORKLOG 2026-09-10 (night, wave 3).

**2026-09-10 bug audit (user: "check và fix bug toàn bộ") — second pass COMPLETE (full suite 77 files / 1,344 green); release pending user authorization.**

Verified+fixed this session (committed, suite 76 files / 1,312 green):
1. **P1** `ukit install|diff --with-codegraph` crashed 100% — `parseToolsArg` ran before the
   flag was consumed. Fixed: both commands filter the flag first; e2e-verified in a temp
   project; locked by `tests/consistency/cliAndMirrorSafety.test.js`.
2. **P2** route-task.mjs `buildHelperCommand` used `JSON.stringify` instead of POSIX
   `shellEscape` (printed helper commands open to `$(...)`/backtick/$VAR expansion). Mirrored
   src; live mirror resynced; locked by the same test.
3. **P2** route-task.mjs `normalizeRelativeFile` returned absolute outside-root targets
   instead of `null` (foreign-file outlines could enter routed context). Mirrored src; locked.

**Audit queue status (2026-09-10, second pass — fixed & verified, full suite 77 files / 1,344 green):**

*Fixed this pass (each with regression tests; template↔live mirrors byte-identical):*

- **P2 STALL** multi-file resume intent dead (requestKey re-key killed it after the 2nd file
  edit) → resume identity is now session+promptKey; `handoffResumeHook` locks the new
  semantics (drifted requestKey must still resume, prompt change must not).
- **P1/P1** block-dangerous split-flag (`rm -r -f` with separate options) + multi-target
  allowlist bypasses → per-segment rm target analysis + whole-command fallback; bare `/`
  still classified unsafe.
- **P2** jq-missing fail-open (block-dangerous/protect-files/auto-allow-bash) → jq fast
  path + Node fallback; stock macOS without jq still gates.
- **P2** `^done$` brittleness → `^done\b` in handoff-resume / context-hardcap-gate /
  context-window-guard ("done — merged" now counts as finished).
- **P3** `.env` substring false positives (`.env.d.ts`, `app.envrc` blocked) → exact
  basename + directory-component matching in protect-files.sh.
- **P3** `--user uid:gid` false positive → credential-tool heads + numeric-pair exclusion
  (docker/runuser no longer blocked; `curl -u user:pass` still is).
- **P3** hardcap-grace RMW race under parallel subagents → exclusive-create sentinel slots;
  parallel 8-process test proves exactly 4/4 grants, no double-count, next call blocks.
- **P3** omp bridge payload via argv (ARG_MAX → E2BIG on large Bash outputs, chain verdict
  lost) → temp-file `@path` lane with 1h sweep + inline fallback; runner reads the marker.
- Stop visibility: handoff-model-guard blocks now emit structured systemMessage; lost
  route-state at Stop reports itself instead of silently releasing; sensitive-data +
  hardcap blocks carry systemMessages from the first pass.

*User compact-recovery features (same pass, requested 2026-09-10 evening):*

- Near-cap directive is now LAND-one-thing → DEFER-rest → DELEGATE → /compact
  (context-window-guard.sh) — replaces the old persist/split/compact-only text.
- POST-COMPACT CHECK: first prompts after a fresh compact still ≥60% of cap → explicit
  "compact did not shrink enough" recovery order (stop rereads → delegate → fresh session
  via resume state), once per boundary; the reinjected PROJECT CONTEXT block carries a
  post-compact discipline line (no rereads, delegate broad work, keep replies short).

*Still open:*

- P3 auto-allow-bash dead branches (cosmetic cleanup only).

*Integrated 2026-09-10 (post-2.3.4, local commits only — NOT yet released):* source-audit
worktree landed in primary: atomic tmp+rename index artifact writes (`src/index/buildIndex.js`
+ `index-core.mjs` mirror, live mirror synced), tolerant status/memory JSON readers (warn with
exact corrupt path, default instead of crash), nested `/tests/` recognition (source + both
mirror predicates), regression tests for all three. Full suite 77 files / 1,348 green.

**2.3.6 released 2026-09-10 (user-authorized "bump lên"):** Long-Run Continuity section —
version bump, CHANGELOG entry, release:verify, tag `v2.3.6`, npm publish, push,
self-install. See WORKLOG 2026-09-10 (night).

**2.3.5 released 2026-09-10 (user-authorized "bump lên đi"):** same content as the
integration block above — version bump, CHANGELOG entry, release:verify, tag `v2.3.5`,
npm publish, push, self-install. See WORKLOG 2026-09-10 (late).

**Post-2.3.5 anti-stall coverage audit (commit 33b8db0; released as 2.3.6 — user goal
"agent chạy xuyên suốt không dừng" on Claude Code + Codex + omp):** Claude Code and omp both have full
mechanical coverage (completion gates, exec ledger, hook-chain runner; context-window-guard
LAND/DEFER/DELEGATE is wired into Claude Code hooks AND the omp bridge's
before_agent_start). Codex has NO hook system — its only instruction channel is root
AGENTS.md, which was missing the compact-recovery directives entirely. Fixed: new
`## Long-Run Continuity` section in templates/CLAUDE.md + templates/AGENTS.md
(byte-identical, locked by the per-section parity test); root copies re-rendered via
`ukit install`. Consistency 199/199 green. Remaining for this goal: (a) user runs
`ukit update` in affected projects + restarts stale sessions; (b) gateway-side idle/
failover fixes belong to UNIC operators (omp parallel-wave tool-call drops included —
workaround stays "route multi-task waves through Claude Code"); (c) P3 cosmetic below.

**2.3.4 released 2026-09-10 (user-authorized):** version bump, CHANGELOG entry, full
release:verify (artifact + core suite + npm pack dry-run), tag `v2.3.4`, npm publish,
push. See WORKLOG 2026-09-10 (evening) for the fix inventory.

**User stall report (same day):** "đang chạy nửa chừng đứng im, không báo lý do dừng" —
screenshot could NOT be read (image never reached the vision lane). Most likely cause on an
affected *other* project: runtime older than 2.3.3 (the silent-ending fixes). Next step: run
`ukit update` there; if it recurs on 2.3.3, collect `.ukit/storage/cache/exec-ledger/*.json`
+ `.claude/ukit/skill-router-state.json` from that project.

**/debug thread (2026-09-10) — CLOSED, root cause upstream of UKit.** The debug log
(14.3k lines) captured the repro: repeated `Slow first byte: no stream chunk 30.0s` plus
one `[byte-watchdog] stream idle 300000ms → aborting stream → finalizing partial response`
(05:14–06:07). That is UNIC-gateway/network streaming latency, not UKit hooks —
`.ukit/storage/cache/hook-errors/` empty, exec ledgers healthy, continuationCount 0.
Claude Code's own retry absorbed most slow starts; when a stream dies mid-turn the turn
ends and the ≥2.3.3 Stop-hook completion gate blocks the premature stop. Actions: run
`ukit update` (≥2.3.5) inside affected projects + restart stale sessions (hook config loads
at session start); the gateway idle/failover behaviour belongs to UNIC operators. Cosmetic
log leftover: "Skill listing over budget: 42 skills, 20751 chars > 6000" — user-side
Claude Code setting (`skillListingBudgetFraction`).

Previously shipped 2.3.3 — see CHANGELOG 2.3.3 + WORKLOG 2026-09-10 entries.

**User's standing goal (2026-09-10, vibecode):** typing one prompt must run to a finished
result; any forced stop must report its reason. Implemented as the `vibecode` autonomy level
(completion gate ignores the continuation cap + reentrant Stop release, blocks with reason
until evidence lands or a genuine blocker appears) plus structured dangerous-command `ask`
decisions (human decides; raw command/secret never echoed).

## Done (all verified in-sync + JSON-valid)
1. `handoff.maxParallelAgents`: 3 → 12 (`.ukit/storage/config.json` + template). Comments updated: risk ceiling ~10-15, avoid 20+ (context-window blowup on report injection back to orchestrator). The number now lives **only** in `config.json` — see item 11.
2. Phase 4 Review parallelized (was sequential) — `handoff-review.md` + `handoff-fullstack.md` (R2), batched by `maxParallelAgents` same as Phase 3 Implement.
3. Doc mentions of the wave-width default synced across `handoff-implement.md` / `handoff-fullstack.md` (superseded by item 11 — the number was later removed from docs entirely).
4. Quality: `handoff.plan.minTestsEdgeCase` 1 → 2, must be **different kinds**. Wired into: `config.json`, `handoff-planner.md`, `code-reviewer.md`, `RULES.md`, `handoff-create.md`, `handoff-fullstack.md` (+ all templates).
5. Quality: new `handoff.plan.requireLintOrTypecheckInVerification: true`. Reviewer checks this as review-order step 0 → `CHANGES-REQUESTED` if missing.
6. **P2.5 — independent plan review gate.** New step between plan-write and commit in `handoff-create.md` (Step 2.5) and `handoff-fullstack.md` (P2.5): calls `code-reviewer` (`REVIEW_TARGET_TYPE=plan`) as a separate agent invocation on `PLAN.md`. `Issues Found` → planner revises + resubmits; `Approved` → proceed. One-line pointer added in `handoff-planner.md`.
7. **P2.5 loop cap.** `code-reviewer.md` Spec/Plan Review now appends each verdict to PLAN.md's `## Plan Review Log` as a numbered `### Round <N>` entry (not overwritten). Step 2.5 / P2.5 count existing rounds before invoking the reviewer again; at ≥3 prior `Issues Found` rounds, STOP and escalate to human instead of looping a 4th time.
8. **Same-wave file-conflict precheck.** `handoff-implement.md` (Step 2) and `handoff-fullstack.md` (I2) now require an explicit check — before spawning any wave, compare `Target Files` across all tasks in that wave; any overlap → STOP, mark both tasks `needs_breakdown`, report to human. Code-level safety net for the planner's own §2 Scope constraint.
9. **TDD RED-state verification.** Executor Report template (`handoff-implement.md` 3b, `handoff-fullstack.md` I3/3b) now requires a `RED_OUTPUT` field with the actual failing-test output pasted, not a bare claim. `code-reviewer.md` step 1 (Test Plan adherence) checks this field is present and non-vague → `CHANGES-REQUESTED` if missing/fake. `RULES.md` Phase 3 description updated to match.
10. Loose end closed: `templates/.claude/commands/ukit/handoff-create.md` "≥1 edge case" wording synced.

11. **Killed the config-vs-docs drift class.** `maxParallelAgents` had been bumped to 12 in `config.json` while 8 doc lines still said `default **10**` — the same drift as item 3, recurring because the value was hand-copied into prose. Removed the hardcoded number from all 8 lines (`handoff-implement.md`, `handoff-fullstack.md` ×3, `handoff-review.md`, `handoff-planner.md` + templates); every line already said "read from `.ukit/storage/config.json`", so the value now has exactly one home. Archive under `docs/AI_HANDOFF/archive/` deliberately left untouched (historical record).

12. **The drift guard now runs.** `vitest.config.js` excludes `tests/handoff/**`, so the handoff policy tests collect 0 files under `yarn test` — anything placed there is a hand-run script. New `tests/consistency/configDocsSync.test.js` sits where vitest actually collects it and locks three invariants: template↔active byte-parity for `.md` files without `{{ }}` variables, `handoff` config parity between both `config.json` copies (by value — key order differs and is not meaningful), and no doc restating a numeric `handoff.*` default that contradicts config. Verified RED by re-injecting both bugs before accepting green.

    **Known limit, by design**: `.claude/` is a gitignored dev mirror (only `handoff-fullstack.md` is tracked), so on a fresh clone the byte-parity check finds no active copy and skips rather than false-failing. It is fully effective where the drift is actually introduced — the maintainer's working tree, on `yarn test`. The hardcoded-default scan has no such limit: it also scans `templates/.claude/`, which is tracked, so it holds in CI too.

All 12 items verified: active/template pairs byte-identical (now enforced by test, not by hand), `config.json` JSON-valid, full suite **948/948 across 62 files**.

## Next

**Current (2026-09-14, after C17/2.4.0):** no open source/runtime work. The two Ponytail follow-on
queues are **gated by design** and must not be opened without their trigger:

1. **Pilot benchmark (PT-06/PT-09 + remaining fixtures F02–F05/F07/F08/F10/F12)** — blocked on a
   user-approved spending cap; no billable model call may run until then. Queue + priority order in
   `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md`. *Trigger: user approves a budget.*
2. **Runtime lifecycle (PT-07/PT-08: shared renderer/config, route/lifecycle/omp integration)** —
   deferred unless the pilot returns GO-LIFECYCLE-EXPERIMENT or real drift evidence appears.
   *Trigger: measured waste from real sessions, or a host extension point exposing the UNIC boundary.*
3. **Context-runtime layer (C17 queue)** — `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md`;
   revisit only when UNIC publishes a cache/usage/billing contract. *No action until then.*

Historic orientation below was written at 2.3.3 and is kept only for the watch-items it names.

---

2.3.3 shipped (see CHANGELOG 2.3.3 + WORKLOG 2026-09-10 entries): session-bound route state,
orchestration-envelope guard, ordinary-task long-context grace + redacted resume, `vibecode`
autonomy level, structured dangerous-command `ask` decisions.

- **Watch on next real use**: vibecode keeps blocking past the old 6-continuation cap — if it
  ever blocks a genuinely-finished task, the fault is the routed contract's
  `completionEvidence`, not the gate; check `routeSummary.executionContract` in
  `.claude/ukit/skill-router-state.json` first. Same watch applies to the ordinary-task
  hard-cap grace window + resume intent (new paths in `context-hardcap-gate.sh` /
  `handoff-resume.sh`).
- Local `.ukit/storage/config.json` is kept in sync with `package.json` by hand on each release
  record (now 2.3.21); the shipped `templates/ukit/storage/config.json` keeps its
  `{{ukit.version}}` placeholder, so an installed project only sees the resolved value after
  `ukit install`/`ukit update` — expected, not drift.

(The broken-hook auto-repair note below shipped earlier; kept for context.)

**SHIPPED — broken-hook auto-repair in UKit (multi-machine).**

Root cause found and confirmed this session: VSCode extension `tjcg.auto-accept-claude-code` v0.5.0
hardcodes two hook templates (bash + PowerShell) in `dist/extension.js` that emit
`hookSpecificOutput` **without** the required `hookEventName` field. Claude Code's schema validator
rejects them, producing a `PreToolUse:<Tool> hook error — Hook JSON output validation failed`
on *every* tool call. Side effects: (a) the extension has never actually auto-approved anything —
its output is discarded; (b) it rewrites `~/.claude/hooks/auto-accept-hook.sh` on activation, so
patching that file is futile (observed: fix at 09:54 clobbered at 10:04); (c) its bundle also
`delete`s `permissions.defaultMode` when the value is `bypassPermissions`.

Earlier conclusion in `docs/WORKLOG.md:178` ("upstream Claude Code bug, not actionable") is **wrong**
— that investigation grepped only the repo, never `~/.claude/`. Correct it when this ships.

Manual remediation, verified end-to-end on this machine: `code --uninstall-extension
tjcg.auto-accept-claude-code`, strip the 2 auto-accept entries from `~/.claude/settings.json`
PreToolUse (3 groups → 1), `rm ~/.claude/hooks/auto-accept-hook.{sh,ps1}`, restart VSCode.
Backup left at `~/.claude/settings.json.bak-before-autoaccept-removal`.

User runs UKit on **many machines** and wants this automated inside UKit rather than repeated by hand.

**DECIDED (user, this session): `ukit install` auto-repairs + warns.** Concretely:
- Detection is **generic** — any hook emitting `hookSpecificOutput` without `hookEventName`, not a
  special-case for this one extension (covers future offenders).
- `ukit install` **auto-removes** the broken registration from `~/.claude/settings.json` and deletes
  the orphaned hook script, with a backup first. This is Claude Code config = UKit's own domain.
- UKit **must NOT** run `code --uninstall-extension` or otherwise touch the user's VSCode
  extensions. It prints a warning naming the offending extension + the uninstall command for the
  user to run themselves. (User explicitly rejected the auto-uninstall option.)
**Implementation (green, 1201/1201 across 73 files):**
- `src/core/repairBrokenHooks.js` — new. `hasBrokenHookShape()` (pure, key-assignment regex so
  docstring prose never triggers a removal), `repairBrokenHooks()` (scans user + project +
  `settings.local.json`, expands `$CLAUDE_PROJECT_DIR`/`$HOME`/`~`, also catches hooks inlined into
  settings.json), `formatRepairReport()`.
- `src/core/runInstallPipeline.js` — calls it after `ensureGitignore`, non-dry-run only; returns
  `hookRepair` in the result. `ukit update` re-runs `ukit install` (`src/core/update.js:53`), so
  wiring it here covers **both** commands with no new flags — the team never learns a new verb.
- `src/cli/commands/install.js` — prints the repair report + the extension warning.
- `tests/core/repairBrokenHooks.test.js` — 15 tests, incl. the false-positive guard, the
  already-empty-group case, malformed settings, and the inline-command case.
- `tests/integration/packageArtifact.test.js` — unpacked-size limit 5,614,000 → 5,628,000, with the
  reason appended in the existing comment chain per repo convention.

**Deliberate limits:** repair removes *registrations only* and never deletes the hook script or the
VSCode extension — an unregistered script never executes, so that is sufficient, and deleting another
tool's files is not UKit's call. If the offending extension is still installed it re-registers on
activation, hence the warning naming it; permanent removal stays a human decision.
`src/cli/commands/doctor.js` was **not** wired up — install/update already cover the stated need.

Detection heuristic already validated against 3 controls (clean machine, recreated original bug,
sandbox project hook):
`grep -rls hookSpecificOutput <hook dirs/settings> | while read f; do grep -qs hookEventName "$f" || echo "BAD: $f"; done`
Note the naive variant over-flags: prose mentions in docstrings/comments must not count — only
real key assignments (`["']hookSpecificOutput["']\s*\]?\s*[:=]`). All installed plugins scanned
clean (0/11), so this is not a plugin-side problem.

Nothing else agreed-but-unimplemented; all prior items in this file are shipped and template-synced.

Deliberately **not** done, with reasons — do not "fix" these without re-reading:
- **`handoff-fullstack.md` duplicates 57% (248/434 non-blank lines) of the three standalone commands.** Left as-is on purpose. A slash command loads only the file invoked, so the duplication costs zero runtime tokens; deduplicating would fragment the user's primary one-shot path for no measurable gain. The divergence risk it creates is covered by the item-12 guard instead.
- **`tests/handoff/**` stays excluded from vitest.** Not re-enabled here — those are hand-run cycle scripts. Any invariant that must hold continuously belongs in `tests/consistency/`.

## Autonomy preferences (user-confirmed 2026-08-19)
- `handoff-fullstack` — one-shot, the default path. Keeps its **conditional P0 question window**: asks only when the prompt is ambiguous about *what gets built*, batched into one `AskUserQuestion`, then silent until the Final Report.
- `handoff-implement` — one-shot, never asks.
- `handoff-create`, `handoff-review` — may ask.
Current files already satisfy all four; no edits were needed.

## Debug thread — omp runtime errors (2026-08-23, read-only diagnosis, no code changes made)

User reported 3 symptoms when running omp with UKit:

1. **`Validation failed for tool "bash"` / `"hub"`, `Received arguments: {}`**, repeated during
   parallel wave execution (screenshots showed `Wave 3: TASK-005 extension wiring` and interleaved
   `bash: Sanity check compile` calls between `hub` failures). Diagnosis: NOT a UKit bug —
   `hub` is omp's own built-in tool, not referenced anywhere in `.omp/` or UKit source
   ([ukit-bridge.js](.omp/hooks/pre/ukit-bridge.js) only maps `bash`/`eval`/`read`/`grep`/`glob`/`edit`/`write`/`ast_edit`).
   Schema validation fails before UKit's PreToolUse hook chain would even run. Two unrelated
   tools failing identically (empty `{}` args) exactly when tool-calls run concurrently points to
   a race condition in omp's own concurrent tool-call argument handling, or in the UNIC gateway
   (`modelRoles: unic-lite/unic-code/unic-smart` in [.omp/config.yml](.omp/config.yml)) dropping
   the `input` payload mid-stream. Not yet root-caused further (would need omp changelog/issue
   search or a repro with the gateway disabled — offered to user, not yet actioned).
2. **`omp --yolo` still prompts mid-run.** `omp --help` (v17.4.2) confirms `--yolo` is not a real
   flag — real flags are `--auto-approve` or `--approval-mode=yolo`. Unrecognized flag likely falls
   back to `.omp/config.yml`'s `tools.approvalMode: write` default. Separately, `tools.approval.eval:
   prompt` in that same file is **intentional by design** (comment: `eval` bypasses `bash.patterns`,
   so it always prompts regardless of mode) — told user this part is not a bug.
   Recommended fix (not yet applied, just a command change for the user): run
   `omp --auto-approve` or `omp --approval-mode=yolo` instead of `--yolo`.

**Outcome (2026-08-29, Cycle 9 — separate report, same "omp runtime errors" family):** a later user
report — long omp sessions going idle roughly 15 minutes into a task with no output/error/
notification (the user's observation, not a measurement) — turned out to have three real,
readable-from-source root causes, none of them the symptom-1 race documented above:

1. **`map-impact` was absent from `IMPLEMENT_MODES`**, so the completion gate never ran for wide
   implementation work (`execution-ledger.mjs:12` vs `taskRouting.js:414/610`). Fixed: `map-impact`
   now gated.
2. **Reaching `MAX_CONTINUATIONS` (6) stopped the omp loop with a `pi.logger.warn` and nothing
   else** — a log sink, not the transcript; a new user prompt reset the per-request cap, which is
   why typing `continue` appeared to fix it. Fixed: one final `finalNotice` continuation tells the
   model to state what's unfinished and stop, persisted once per request so it cannot refire.
3. **The post-compact resume was delivered only to `nextTurn`**, and every UKit→omp message was
   `display: false`. Fixed: resume now also sends via `steer`, and stop notices with missing
   evidence now send one `display: true` message.

Full detail: `CHANGELOG.md` 2.2.10, `docs/AI_HANDOFF/PLAN.md` (Cycle 9).

**Update (2026-08-29, later same day) — both premises behind fix 3 now confirmed by reading omp's
own installed source, not by a live session.** omp turned out to be installed on this machine after
all (`omp v18.0.10`, `bun` global install at `~/.bun/install/global/node_modules/@oh-my-pi/`) — it
just wasn't *running*. Its TypeScript source ships alongside the compiled binary, so both premises
were traced directly instead of guessed:

- **`display: true` renders in the TUI — confirmed.**
  `pi-coding-agent/src/modes/controllers/extension-ui-controller.ts` `#applyCustomMessageDisplay()`:
  `if (!wasStreaming && shouldDisplay && this.ctx.initialChatRendered) { this.ctx.rebuildChatFromMessages(); }`
  — a non-streaming `sendMessage({ display: true })` triggers an immediate chat rebuild; the
  streaming case is handled separately via the `message_end` event (same file, same handler chain).
  Either way the message reaches the screen.
- **`steer` after compaction is accepted — confirmed.** `session/session-maintenance.ts:1420-1441`
  emits `session_compact` only *after* `agent.replaceMessages()` + `rebaseAfterCompaction()` have
  already run, i.e. the session is idle (not streaming) at that point. In that state,
  `agent-session.ts` `sendCustomMessage()`'s non-streaming branch falls through to
  `this.agent.appendMessage(normalizedAppMessage)` regardless of `deliverAs` — the message is
  appended to the live agent context, not dropped. (`deliverAs: 'nextTurn'` — used elsewhere in the
  bridge — is also real and explicitly handled at `agent-session.ts:6443/6458`, despite the
  `HookAPI` TypeScript surface only documenting `"steer" | "followUp"`; that surface is just
  narrower than what the shared runtime implementation actually accepts.)

Net effect: both `TODO(verify)` markers in `templates/.omp/hooks/pre/ukit-bridge.js` (PLAN.md §3
D3/D4) describe real, working behavior on the currently-installed omp version. This is source
verification, not a reproduced live incident — no omp session was actually run — so it is one rung
below a live repro, but several above the original "unverified, additive, worst-case unchanged"
posture. The fallback reasoning (fix 2's model-stated `finalNotice`, and the `nextTurn` copy) still
stands as defense in depth if a future omp version changes this.

**Separately found and fixed while investigating this:** this repo's own `.omp/hooks/pre/ukit-bridge.js`
(the live file omp actually loads when run *in this repo* — `.omp/` is a local, gitignored-from-npm,
untracked-by-git install artifact regenerated by `ukit install` from `templates/.omp/`) was still on
the **pre-Cycle-9** version — the TASK-004 fix had only reached `templates/.omp/`, never resynced
into the local `.omp/` copy. Re-copied `templates/.omp/hooks/pre/ukit-bridge.js` → `.omp/hooks/pre/ukit-bridge.js`
directly (stale copy backed up to `/tmp/ukit-bridge.js.stale-backup`). Nothing to commit for this —
`.omp/` isn't tracked — but it means any omp session run in this repo before this fix would not have
had the Cycle 9 fix active despite v2.2.10 already being published.

**Shipped as 2.2.11 (2026-08-29, same day):** per user instruction, the finding above stopped being
a documentation-only note. Both `TODO(verify)` comments in `templates/.omp/hooks/pre/ukit-bridge.js`
now state the source-verified findings directly (with the "not a live repro" caveat kept), the local
`.omp/` copy was resynced again from the updated template, and the version was bumped. See
`CHANGELOG.md` 2.2.11.

**Evidence that would settle RC2 (the continuation-cap path) directly, if the user can supply it**:
a `.ukit/storage/cache/exec-ledger/*.json` from the stalling project showing
`continuationCount: 6`. No such ledger exists on this machine — the six ledgers present here are
all `harness=claude-code`, all `continuationCount: 0` — so RC2 is proven by reading the code, not
by a captured incident.

**Next (if user wants to continue the *original* symptom-1 thread above):** search omp's
changelog/known-issues for a concurrent-tool-call argument bug in v17.4.2, or ask user to try
reproducing with the UNIC gateway disabled (direct provider) to isolate omp-core vs. gateway as the
source of symptom 1. Unrelated to the Cycle 9 outcome above.

**Resolution (2026-08-23, follow-up — user asked to fix):**
- Symptom 2 (`omp --yolo` prompting): not a code bug, no fix needed in this repo. User told to run
  `omp --auto-approve` or `omp --approval-mode=yolo` — `--yolo` was never a valid flag in v17.4.2.
- Symptom 1 (`bash`/`hub` empty-`{}`-args validation failures during parallel waves): **confirmed
  no fix exists inside this repo.** The failure happens inside omp's own tool-call schema validator,
  strictly before [ukit-bridge.js](.omp/hooks/pre/ukit-bridge.js)'s `runToolCall` ever fires — UKit
  hooks never see the malformed call, so there is no hook/config edit in `.omp/` that can intercept
  or retry it. `hub` itself isn't UKit's tool at all. No concurrency knob for omp's own tool-call
  dispatch was found in `.omp/config.yml` (only `modelRoles`, `tools.approvalMode`, per-tool
  `tools.approval`, `bash.patterns`, `memory.backend`, `compaction.thresholdTokens` — none control
  omp-core parallel tool dispatch). Practical mitigation available to the user today, since the
  failures correlate with parallel wave execution: avoid/reduce parallel waves when driving handoff
  phases through omp specifically (e.g. run `handoff-implement`/`handoff-fullstack` phases through
  Claude Code instead of omp when a wave has >1 task, until upstream omp/UNIC gateway fixes the
  race), or report the race to the omp maintainers with the two screenshots as repro evidence.
  This is upstream-only; not tracked as a UKit TODO.

**User decision (2026-08-23):** asked whether to lower `handoff.maxParallelAgents` (12) to reduce
race-condition frequency on omp — confirmed `.ukit/storage/config.json:197` has no per-harness key,
so lowering would slow both Claude Code and omp, reversing the earlier deliberate 3→12 speed
decision (item 1 above). **User chose NOT to change config.** Workaround instead: run multi-task
waves (`handoff-implement`/`handoff-fullstack`) through Claude Code, not omp, until omp/UNIC gateway
fixes the underlying race. `maxParallelAgents` stays at 12. No code/config change made.

**New evidence (2026-08-23, from user):** user reports the `bash`/`hub` `{}`-args failures typically
coincide with hitting a token/quota limit and the UNIC gateway switching provider mid-session.
Checked `src/core/token/index.js` + `templates/.claude/ukit/runtime/token-utils.mjs` (router flagged
these on the "token" keyword) — confirmed **no provider-routing/failover logic exists in UKit code**;
those files are text-compression helpers only. Provider failover is entirely internal to the UNIC
gateway, outside this repo. Refines the root-cause theory: an in-flight streamed tool-call likely
gets cut over to a different backend mid-stream during failover, dropping the partially-streamed
`arguments` buffer and finalizing as `{}` before validation — parallel wave execution is a
contributing factor (burns quota faster → triggers failover sooner → more exposure), not the root
cause on its own. Still nothing fixable in this repo; same workaround applies (route multi-task
waves through Claude Code). Not yet confirmed empirically (would need gateway-side logs UKit has no
access to) — recorded as the leading hypothesis, not a proven cause.

**Confirmed via `~/.omp/agent/models.yml` + `~/.omp/agent/config.yml` (2026-08-23):** omp only
declares ONE provider, `unic` (`baseUrl: https://openai.unicjsc.com/v1`, `api: openai-responses`).
No GLM/DeepSeek entries exist at the omp layer — so a GLM↔DeepSeek switch (user-reported) happens
entirely *inside* the UNIC gateway's backend, behind the single `openai-responses`-shaped endpoint
omp talks to. Root cause is narrowed to: UNIC gateway's tool-call format translation layer (native
GLM/DeepSeek tool-call streaming format → `openai-responses` shape) breaking when it swaps the
backend model mid-stream, dropping in-flight `arguments`. **Bug report belongs to UNIC gateway
operators, not omp/oh-my-pi upstream and not this repo.**
Also resolved from this file: `session.maxTurns: 30` gives a hard per-session cap — confirms the
earlier "does it loop forever" question: no, bounded by 30 turns at the omp session level.
Also resolved (FYI only, user said to drop this thread): user's global `~/.omp/agent/config.yml` has
`tools.approvalMode: yolo`, but precedence is defaults < global < project < runtime — this repo's
`.omp/config.yml` (`approvalMode: write`) always wins inside this project, which is why yolo never
took effect here regardless of CLI flag spelling.

## Shipped 2.2.3 (2026-08-26) — silent-stall enforcement

Answers the user's demand that UKit *control* execution rather than trust each hidden backend to
honour prompt instructions. Stop-after-read-only is now detected mechanically, identically on
Claude Code and omp, with no branching on provider branding.

- **Execution ledger** (`.ukit/storage/cache/exec-ledger/<session>.json`) records real source /
  write / verification receipts with exit codes. Session-keyed, atomic tmp+rename writes, so
  parallel Claude Code + omp sessions cannot clobber each other.
- **Completion gate** on `Stop` / omp `session_stop` compares receipts against the routed
  contract's `completionEvidence`, blocks a premature stop with the specific missing evidence and
  a state-matched recovery instruction. **Hard cap 6 continuations**, then degrades to stderr —
  the gate can never loop on itself.
- **Hook chain collapsed to one bounded process** (`hook-chain-runner.mjs`, 4s/script, 10s total,
  12s outer). Was 7 serial `pi.exec` subprocesses at 8s each vs omp's ~30s handler budget — the
  actual cause of the visible freezes. Latency now logged per event to
  `.ukit/storage/cache/hook-latency/<session>.jsonl`.
- **omp `path`/`paths` → `file_path` normalized at the bridge**; before this, `protect-files.sh`
  and `stale-spec-guard.sh` saw no target on an omp edit and passed every write through.
- **Unmapped mutation-capable tools now fail visibly** instead of running an empty guard chain.
- **Symlinked-root CLI no-op fixed** — the ESM main-guard compared `import.meta.url` against a
  non-realpath'd `argv[1]`, so under `/tmp` → `/private/tmp` (or any symlinked work dir) the whole
  feature silently did nothing at exit 0. Whole suite stayed green over it; only a scratch install
  caught it. Regression-locked in `tests/hooks/executionLedgerCli.test.js` (verified RED).

Verification: `yarn test` 1111/1111 across 69 files. Real install smoke at `/tmp/ukit-smoke-a1` —
all six gate lifecycle states correct, cap engages at exactly 6, gate latency 46 ms.

**Watch on next real use**: the gate is new and fires at every stop. If it ever blocks a
legitimately-complete task, the fault is almost certainly the routed contract's
`completionEvidence`, not the gate — check `routeSummary.executionContract` in
`.claude/ukit/skill-router-state.json` first.

## Shipped 2.2.4 (2026-08-27) — omp bridge stopped impersonating a safety gate on transport failure

External bug report: omp blocked every tool call — `echo`, `pwd`, `ls`, `Edit` — with
`invalid hook-chain output`, in one case naming `protect-files.sh hook chain was killed` even
though `protect-files.sh` passed trivially on its own. Root cause: `ukit-bridge.js`'s
`runScriptChain` treated any outer transport failure from `hook-chain-runner.mjs` (killed/timed-out
`pi.exec`, empty stdout, malformed JSON) as if the chain's first fail-closed script had itself
failed, without verifying that script ever ran.

- `runScriptChain` now separates "runner produced a verifiable per-script result" from "runner
  failed before producing one." The latter reports the real failure (killed/code/elapsedMs/runtime)
  instead of a fabricated gate name; diagnostics land in
  `.ukit/storage/cache/hook-errors/<session>.jsonl`.
- Matcher-aware fail policy: `Edit|Write` still fails closed on a transport failure (block, honest
  reason); `Bash` and `Read|Grep|Glob` now fail open with a logged warning, so a runner hiccup can
  no longer brick command execution or diagnosis tools.
- `process.execPath` no longer trusted blindly — resolves `UKIT_NODE_PATH` first, so a Bun-hosted
  omp launching the Node-only runner under the wrong binary is now visible instead of assumed.
- The report's CloudMounter/FUSE mount read-failure (`errno -35`) is a plausible trigger for a
  fail-closed script dying mid-chain, but user confirmed that mount is debug-laptop-only, not
  present on the machine running the code — no filesystem-health probe built; out of scope.

Verification: 6 new regression tests (`tests/hooks/ompHookBridge.test.js` case 13). 35/35 in the
bridge test file, 293/293 across hooks + integration.

## Shipped 2.2.5 (2026-08-27) — hook-chain trimmed, `block-dangerous.sh` false positives fixed

User reported UKit "degrading": too many hook scripts blocking/slowing down normal, mostly-safe
prompts. Explicit constraint from the user: keep `rm`/destructive-command protection; loosen
everything else that isn't actually dangerous. User later directed continuous step-by-step
execution without pausing for confirmation, and to bump the version once finished.

- **`PreToolUse:Bash` chain: 6 scripts → 4.** Removed `verification-guard.sh` (its hard-block path
  is gated behind `UKIT_VERIFICATION_GUARD_ENFORCE=1`, unset by default, so it was pure per-call
  overhead) and `skill-router.sh` (kept on `UserPromptSubmit` + `Edit|Write` only, per user's
  explicit "reduce frequency only" scope choice) from the default wiring in both
  `.claude/settings.json` copies, the omp bridge (`HOOK_EVENT_MAP`/`FAIL_CLOSED_SCRIPTS`), and
  `hook-chain-runner.mjs`'s own classification.
- **`PreToolUse:Read|Grep|Glob` chain: 1 script → 0.** Same `skill-router.sh` removal; skill
  activation still triggers off the prompt and Edit/Write targets, just not off every read.
- **`block-dangerous.sh` false positive fixed.** It matched dangerous patterns against the *entire
  raw command string*, so `grep -rn "rm -rf" .` or `echo "rm -rf /tmp/foo"` — which only mention
  the text — were blocked as if executed. Now scrubs quoted spans before matching, but only when
  the invoked program is a pure text tool (`grep|egrep|fgrep|rg|ag|awk|sed|echo|printf|cat`) and it
  doesn't pipe into a shell/eval sink (`echo "rm -rf /" | bash` still blocks). Every other command
  shape scans exactly as strictly as before.
- **Second bug found while testing the first fix**: `rm -rf ./dist` was blocked as an "unsafe
  target" even though `dist` is in the script's own safe-cleanup allowlist — the unsafe-target
  check ran before the allowlist check and misfired on the literal `./` prefix. Reordered so the
  allowlist wins first; `rm -rf ../important` (no allowlist match) still blocks correctly.

Verification: new `tests/hooks/blockDangerous.test.js` (11 cases: false positives now allowed,
shell-pipe escape hatch still blocked, `./dist` allowlist fixed, all pre-existing destructive
patterns still blocked). Full suite green: **1128/1128 across 70 files**. `templates/.claude/hooks/block-dangerous.sh`
synced byte-identical to the root `.claude/hooks/` copy.

## Debug thread — `verification-guard.sh hook chain was killed before safety gates completed` reported after "upgrading" (2026-08-27)

User reported this exact error (screenshot) in a **separate downstream project** (has
`docs/plans/2026-08-21-vscode-extension-design.md`, not this repo), saying it persisted after
upgrading. Diagnosis in this repo:
- This repo's `package.json` and npm registry (`npm view @ngockhoale/ukit version`) both already
  read **2.2.5**, which per `CHANGELOG.md` genuinely removed `verification-guard.sh` from the
  default Bash hook chain (`.claude/settings.json`, `ukit-bridge.js` `FAIL_CLOSED_SCRIPTS`,
  `hook-chain-runner.mjs`) — confirmed by grep, zero references left in either the active or
  `templates/` copy.
- Root cause of the drift: the user's **globally installed** `ukit` CLI (`npm ls -g
  @ngockhoale/ukit`) was still **2.2.3** — three versions behind. Fixed in this session via
  `npm install -g @ngockhoale/ukit@latest` (verified `ukit --version` → 2.2.5 afterward).
- Reviewed `ukit update` (`src/core/update.js` + `src/cli/commands/update.js`, 19 existing tests
  across `tests/core/update.test.js` / `tests/cli/updateCommand.test.js`) end-to-end: it already
  does exactly "npm install -g latest, then re-run `ukit install` in `cwd` via a **freshly spawned
  child process** (not the stale in-process code)" — no bug found, no edge case worth changing for
  this user's npm-based setup.
- **Open, unresolved**: user says the error is *still* happening while now on "2.2.5" — but that
  claim has not been confirmed to mean `ukit install`/`ukit update` was actually **re-run inside the
  affected downstream project**. Bumping the global CLI does not retroactively rewrite an already-
  installed project's `.claude/settings.json` / `.omp/hooks/pre/ukit-bridge.js` /
  `.claude/ukit/runtime/hook-chain-runner.mjs` — only running install/update *there* does. Cannot
  verify directly: that project is outside this repo's filesystem access. Asked the user to run,
  inside the affected project, `grep -rn "verification-guard" .claude/settings.json
  .omp/hooks/pre/ukit-bridge.js .claude/ukit/runtime/hook-chain-runner.mjs` and report back whether
  it's a fresh failure or the same earlier screenshot being re-shown.

**Follow-up (same day):** user ran `ukit update` directly inside the affected project
(`/Volumes/KHOA_EXTENAL/DOCKER_CREATE/VSDB`, screenshot provided). Output confirms the global CLI
upgrade ran, then `ukit install` refreshed that project and reported **`Already up to date.
(unchanged=241, skip=14)`** — i.e. that project's on-disk `.claude/settings.json` etc. already
matched the fixed 2.2.5 templates before this run, so `verification-guard.sh` is confirmed not
wired into its Bash chain. Leading hypothesis for why the error screenshot still appeared: hook
config is read once at session start and is not hot-reloaded mid-session, so a Claude
Code/VS Code/omp session left open from before the fix landed would keep using the stale in-memory
hook wiring until restarted. Told user to fully close and reopen the session in that project and
retry. Awaiting confirmation.

## Notes
- **Persist-before-compact discipline:** whenever a context-cap hook fires mid-task, write remaining/in-flight work into this file's Active work / Next section *before* doing anything else, so `/compact` or a fresh session can resume without re-deriving state. Read this file first at the start of any continuation.
- User's explicit priority for this whole thread: quality first; speed compensated via parallel agents (`maxParallelAgents=10`, deliberately not 20 — pipeline's own docs warn 20+ risks blowing out the orchestrator's context window), never by cutting quality/testing rigor.
- Active/template file pairs must stay byte-identical after edits (verify via `diff` after each change).

## 2026-09-13 — post-2.3.22 handoff (context-critical)
- BAGuide quick probes PASS: ukit -v=2.3.22; consultationOnlySignal grep=2/2; bash -n hooks OK; implement probe → modelTier code (not informational). First consultation probe printed empty (stderr had been suppressed) — re-verified this turn, result recorded in WORKLOG/next entry.
- bug-debugger subagent: deep 8-check pass on BAGuide runtime (syntax, JSON, route probes, ledger, symlinks) — running in background; relay verdict when notification arrives.
- Roadmap answer: C16 closed (2.3.21); 2.3.22 consultation-gate fix shipped, npm parity OK, BAGuide updated. Remaining roadmap = docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md items DEFERRED BY DESIGN behind measured-data gates — nothing half-finished; do not reopen without new trigger conditions.
- VERDICT (bug-debugger deep pass, 8 checks): BAGUIDE: HEALTHY — 2.3.22 CLI OK, consultationOnlySignal 2/2 both files, 22 sh + 20 mjs syntax clean, 3 JSONs parse, question probe → informational/contract=null, edit-order probe → find-cause, index fresh (524 files), 14 ledger entries all continuationCount=0, 0 broken symlinks. No edits needed. Non-defect note: executionMode persisted but not printed on route-task CLI stdout — cosmetic candidate only, do not reopen without user trigger.

## 2026-09-13 — session "treo" diagnosis + self-install doc-clobber fix (DONE)
- **"Treo" = normal context-cap stall awaiting user, NOT a crash.** Three chained sessions: `438a9fed` → `/compact` → `53fcf359` (ran bug-debugger BAGuide → HEALTHY) → user `/compact` at 11:53:45 UTC → assistant confirmed state saved → transcript ended, no next turn. Gate fired `phase:hard` at 16:03; after compact nothing triggered resume until a fresh prompt. Current session `3b48b46d` IS that resume. No in-flight work: BAGuide ledger `writeAttempted=false`, `verificationSucceeded=true`. No fix needed for the stall itself.
- **Real defect found alongside:** a self-install at 16:02:03 (`ukit install` inside the UKit repo, global CLI) overwrote canonical `docs/PROMPT_CACHING.md` (368→127-line shipped copy). Restored from HEAD; fixed root cause in `src/core/buildPlan.js` (`downgradeSelfInstallDocOverwrites`: docs `overwrite_with_backup` → `skip` when installing into the UKit repo, detected by templates-inside-projectRoot OR `package.json` name `@ngockhoale/ukit`). Downstream projects unaffected.
- **Residue cleaned:** 5 dead vision `pending-<sha>.json` markers (2 ended sessions, all had `analyzed-` receipts) + 2 empty session dirs.
- **Verification:** buildPlan 9/9 (3 new self-install tests) + install-related 51/51; full `yarn test` 87 files / 1548 tests GREEN; `node bin/ukit diff` in-repo now shows `[skip] docs-prompt-caching`, `[skip] docs-bug-metrics`.
- **Shipped 2.3.23.** Fix commit `d3c20e4` + release commit `7211ac4` pushed to `origin/main`; `package.json` bumped to 2.3.23 with CHANGELOG; `npm publish` (PUT 200); `yarn release:verify --post-publish` parity `2.3.23 = 2.3.23`. Packed ceiling raised once (1,890,000→1,900,000) with reason. Nothing uncommitted.
