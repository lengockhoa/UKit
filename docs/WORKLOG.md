# Worklog

Track session-level execution details.

## 2026-09-08 — Major hardening release: sensitive-data gate + model-agnostic contract unification (WS-A…WS-F)

Maintainer directive: hooks must block sensitive data "cực gắt" (mere suspicion → ask the user); make this release a careful major improvement given every model name is a replaceable gateway mapping. Plan: `.claude/plans/calm-waddling-avalanche.md` (WS-A security → WS-B vision friction → WS-C evidence → WS-D contract unification → WS-E tier wiring → WS-F fixtures).

**WS-A — Sensitive-data gate.** NEW `templates/.claude/hooks/sensitive-data-guard.sh` (+ live mirror): scans PreToolUse Read/Grep paths, Bash commands (dump shapes, inline credentials, high-confidence token patterns), and UserPromptSubmit text; exit 2 with redacted previews only (3-char prefix + length + sha256 prefix); allowlist escape hatch is user-edited `.ukit/storage/security/allowlist.json` (protected from AI edits); config default `security.sensitiveDataGate: true` (template + runtimeConfig + live config synced, incl. `_help`). Wired into settings.json hook chains + omp bridge + manifest. Live-fire verified: secret in Bash command, `.env.production` read, prompt token, and `cat .env | grep key` all exit 2; clean read exits 0 (script requires `hook_event_name` — harness always sends it).

**WS-B — Vision friction.** Extractor-driven hint policy in `vision-router.sh`: full hint only when NEW pending markers armed; already-analyzed refs (`alreadyAnalyzed[]` new additive field in `extract-image.mjs --json`) stay silent — kills the D3/D4 re-hint loop; unresolvable named paths get a short note instead of a wrong remedy. `ukit-vision-analyst.md` rewritten: capability self-check (first image Read is the probe), task envelope (ORIGINAL prompt verbatim + visual question + goal), receipt = provenance (no gate-unlock claim), OBSERVATIONS/TEXT_CONTENT/INFERENCES/RELEVANT_TO_TASK/UNCERTAIN output. Stale "cannot read images" claims removed from CLAUDE.md/AGENTS.md (root + templates). omp chain budget scales with chain size (`max(10s, n×4s)`), bridge exec timeout `min(30s, budget+2s)` — 6-script Edit|Write chains no longer orphan the runner.

**WS-C — Evidence tightening.** `execution-ledger.mjs`: `sourceFiles` tracking; `impact-evidence` requires reading one of routed `expectedSourceFiles` (exact/suffix/basename match); verification receipts carry `scope: targeted|broad` against routed `preferredOrder`/`primaryCommands`; `targetedVerificationSucceeded` gates verification-evidence; recovery instructions name the missing target files. Legacy any-read/any-verify preserved when route carries no lists. NOTE: mid-cycle found `compactRouteSummary` (route-task.mjs whitelist) dropping `expectedSourceFiles` — WS-C evidence was inert on the real CLI path until fixed (see WS-E).

**WS-D — Contract table unification.** NEW `src/core/executionContracts.js` = single source (EXECUTION_MODE_ORDER, EXECUTION_CONTRACTS, MODEL_TIER_BY_CONTRACT, CONTRACT_RISK_PROFILES, stripContractForConfig/buildExecutionContract/buildConfigContracts). taskRouting.js imports it; runtimeConfig derives `orchestration.contracts` from it; config.json `modelTier` duplication removed (template + live); route-task.mjs literal copy fixed for real drift (local-build was `require-write` + write-only evidence + no postEditReviewPolicy) and locked by NEW `tests/consistency/executionContractSync.test.js` (19 tests).

**WS-E — Tier-role wiring.** route-task.mjs emits `tierLane` ({tier, defaultLane, instruction}) in routeSummary + `tierLane:` stdout line: silent for `code` (default implementation lane), hand-off instruction for lite/smart, follows `escalatedTier`. The wiring exposed the `compactRouteSummary` whitelist drop — it now carries `tierLane` + `expectedSourceFiles`. 6 new checks in `route-escalation.test.mjs` (23 total).

**WS-F — Mapping fingerprint.** NEW `tests/fixtures/mappingFingerprint.js` + `tests/consistency/mappingFingerprint.test.js` (19 tests): lock agent↔tier bindings (6 agents × .claude + .omp), omp modelRoles → unic-* labels, config modelTiers structure (vision = capabilityTier, outside escalation ladder); provider identities deliberately unpinned.

**Test upkeep.** Updated 2 outdated handoff tests to current contracts: `config-orchestration.test.mjs` (contracts now assert the canonical config projection — no per-contract modelTier; tier coverage via MODEL_TIER_BY_CONTRACT), `vision-agent.test.mjs` (receipt fields observations/textContent; output block OBSERVATIONS…/UNCERTAIN, legacy DESCRIPTION forbidden; refusal regex accepts "stop immediately").

**Verification (all green):** `yarn test` 1277/1277 (74 files); `test:release-core` 1270; `test:artifact` 7; `release:verify` all checks passed; 13/13 handoff node suites (incl. route-escalation 23, vision-hook, extract-image 25, unic-gateway, ompHookBridge via vitest); sensitive-data-guard live-fire 5/5 as designed. Docs: MEMORY.md ×3 decisions, CODE_MAP.md executionContracts entry, this entry. Pre-existing uncommitted working-tree changes preserved throughout.

## 2026-09-06 — Vision gate retired (maintainer decision): image work advisory-only, Edit/Write never blocked

Maintainer pasted a screenshot of yet another image-session gone sideways — a wall of
`PreToolUse:* hook error` / "Hook JSON output validation failed" pairs plus one red
`BLOCKED (vision gate)` on `Write(docs/AI_HANDOFF/RUN.md)` — and asked for the best
experience, authorising removal if the gate was the culprit. Diagnosis (via
`ukit-vision-analyst` + running each hook directly): the per-tool-call JSON-validation spam
came from the GLOBAL `matcher: "*"` Orca hook in `~/.claude/settings.json` — the old
`~/.orca/agent-hooks/claude-hook.sh` emitted `hookSpecificOutput` without `hookEventName`;
Orca's 2026-09-05 16:33 update already prints clean `{}` (verified by executing it; this
session shows no such errors). UKit's own `repairBrokenHooks.js` also strips that broken
shape on install. The red BLOCK was the vision gate: in that session the analyst ran 34s but
receipts for shas `3bd8b012…`/`5c2cf362…` never landed, so every write stayed refused.
This resolves the 2026-09-05 open decision: instead of escape hatches, the hard block is
gone entirely.

Changes (live tree + templates kept in lockstep, both gitignored/untracked respectively):
removed `vision-gate.sh` + the `hook-vision-gate` manifest entry; dropped it from the omp
bridge chains/classification and `hook-chain-runner.mjs`'s FAIL_CLOSED set; reworded
`vision-router.sh` output ("never guess at image contents", no GATED claim) and de-gated its
headers/comments; CLAUDE.md Vision-lane section now documents advisory routing with no hard
block. `--mark-pending` stays — the analyst agent reads pending markers to know what to
analyse. Tests: vision-hook TASK-008 #1/#3/#5/#6 rewritten (fallback-model echo design was
long gone; off-gateway is silent — these were failing before this change too) and
#9/#16/#17 moved to the advisory text; install-wiring now asserts the gate is ABSENT
everywhere and its manifest count re-baselined (124+3 formula was stale, captured 144);
ompHookBridge fail-closed short-circuit re-stubbed onto `handoff-model-guard.sh` (6
Edit|Write scripts now); provision-worktree fixture renamed and its spawn of the deleted
vision-gate.test.mjs removed. All green: vision-hook, route-vision, vision-agent,
install-wiring, provision-worktree, ompHookBridge 52/52. Existing projects pick this up by
rerunning `ukit install` (settings.json syncs via overwrite_with_backup; any orphaned gate
script left in old projects is inert).

## 2026-09-05 — Vision-gate "BLOCKED" recurrence diagnosed (other machine): model there skipped the analyst step — gate correct; block message now carries an end-user escape hatch

Maintainer asked why `BLOCKED (vision gate): image(s) pending analysis — Edit/Write refused`
(sha `6a9b1368…`, "no analysis receipt found") keeps firing on a **different machine**. The
pasted screenshot was analysed on this machine via `ukit-vision-analyst` (receipt
`analyzed-fec3ae88….json`, session `ce6d2d11`), which confirmed: that session went
"Tìm thấy root cause! Bắt đầu fix:" straight into `Update(.claude-plugin/plugin.json)` then
`Write(hooks/hooks.json)` with **no `ukit-vision-analyst` delegation before it** — both blocked
on the same sha. It was apparently trying to fix the vision gate itself and was caught by the
fail-closed posture, per design (TASK-008: on the UNIC gateway a code-tier model is blind to
images, so unanalysed-image edits must not pass; markers expire after 24h; `findReceipt` already
searches sibling session dirs). Not a gate bug — no template change made.

Escape hatch for that machine (relayed to user): follow the remedy line in the block message
(delegate `ukit-vision-analyst` for the pending sha, then retry), rerun `ukit install` if the
analyst agent/`unic-vision` model is missing there, or manually delete the stale
`pending-<sha>.json` as last resort. User reports that machine's analysis seemed slow and "the
image never came back" — consistent with the analyst being launched but not awaited (receipt
never written), or a gateway-side vision failure; confirm by checking whether
`analyzed-6a9b1368….json` exists in that machine's `.ukit/storage/cache/vision/<sessionId>/`. **Open maintainer decision, not yet chosen:** (a) leave
as-is, (b) add an end-user escape hint to the block message (e.g. "rerun `ukit install` if the
analyst cannot run"), (c) earlier marker-clear when no analyst is available. This session's own
gate is clear (receipt written + verified).

**User chose (b) — shipped same session.** `vision-gate.sh` block message (+2 lines, active +
`templates/` copy kept byte-identical) now ends with: "If the analyst cannot run or never
returns: rerun `ukit install`, or delete the stale pending-<sha>.json under
`.ukit/storage/cache/vision/<sessionId>/` (auto-expires after 24h)." Fail-closed posture
unchanged — text-only change, zero added runtime cost (rendered only when blocking). Verified:
`diff` parity, live hook run with a synthetic `pending-deadbeef.json` renders the new lines and
exits 2, `Read` still passes (exit 0), no test asserts the old message text. Released as **2.2.15**:
package.json, version guard test (`tests/core/packageVersion.test.js`), CLAUDE.md runtime
heading, CHANGELOG entry; `yarn release:verify` green (artifact smoke + core suite + npm pack
dry-run, 67.8s). npm publish left for the maintainer.

## 2026-09-05 — 2.2.14: hard-cap phantom counter fixed at the transcript boundary; compact warnings now reach the user; Vietnamese intent edges

**Root cause of today's repeated freezes found and fixed.** `compact-pressure.json` accumulates
`sessionTokens` across the whole session and only reset via the PreCompact hook — which fires for
manual `/compact` but not for every harness auto-compact path (SDK/VSCode). After an auto-compact
the live context was near-empty while the tracker read 528k ≥ `hardCapTokens` 500k, so
`context-hardcap-gate.sh` refused every Edit/Write/Bash (Read/Grep stayed open) and
completion-gate then blocked stopping without write evidence — the user saw a silent freeze, and
typing "continue" re-froze within a turn. Fix: every real compaction, manual or auto, appends a
`compact_boundary` entry to the session transcript; new `syncCompactPressureStateWithTranscript`
(compact-threshold.mjs) rebases the counter from the newest boundary, stamped
`lastCompactBoundaryAt` so each boundary resets exactly once; wired into prompt-mode (the
skill-router path) and into the gate before its block decision, persisted so the gate re-arms
instead of self-disabling.

**Compact warnings now address the user, not just the model.** The hard-phase prompt warning and
the gate's block message lead with an explicit directive — tell the user "gõ /compact ngay" as
the first sentence of the reply — the soft phase says surface `/compact` at the next natural
pause, and `context-window-guard.sh`'s overflow directive demands first-sentence placement.
Rationale: advisories addressed only to the model were silently dropped, so the user kept typing
"continue" into a wedged session with no explanation.

**Vietnamese intent regexes** (`lỗi`, `sửa`, `đăng nhập`, `đang ở đâu`, …) switched from dead
ASCII-only `\b(...)\b` to explicit `(?<![A-Za-z0-9_])`/`(?![A-Za-z0-9_])` edges across
skill-router.sh, route-task.mjs, route-catalog.mjs (template+installed), taskRouting.js,
routeCatalog.js. "app bị lỗi khi đăng nhập, sửa giúp tôi" now lands find-cause/debug-specific;
"tôi đang ở đâu … nên làm gì tiếp theo?" stays open-ended-status/next-step.

Files: compact-threshold.mjs, context-hardcap-gate.sh, context-window-guard.sh (+installed
mirrors), the 7-file Vietnamese patch, tests (+3 hardcap-gate, +3 compact-threshold hook, +2
taskRouting, +1 skillRouterHook), CHANGELOG, package.json → 2.2.14. Targeted suites green
(120/120 across 5 files); full `yarn test` + `release:verify` run at release time.

## 2026-09-05 — Completion-gate stops blocking Q&A turns; SQL index reaches src; guard hole closed; max agents 2

Four maintainer-reported fixes landed and verified (1201/1201 tests, 73 files).

**Informational lane actually works now.** The Q&A misfire had two stacked causes in
`isInformationalPrompt` (skill-router.sh + route-task.mjs, template + installed). The Vietnamese
question pattern only matched adjacent `là gì`, so "là model gì" / "Đây là lỗi gì" never registered
as questions — the prompt fell through mode scoring to the `local-build` fallback, whose contract
demands write-evidence, and the Stop gate blocked a pure answer. Meanwhile `\blỗi\b` in
`investigationWords` was **dead regex**: JS `\b` is defined over `[A-Za-z0-9_]`, Vietnamese
diacritics are not `\w`, so the boundary after `lỗi` never matched and the veto never fired. Fix:
questionSignal now accepts `là\s+(?:[^\s]+\s+){0,2}gì` (up to two words between), and a
`strongQuestion` signal (`?`, leading English interrogative, or the Vietnamese pattern) may bypass
the `failureSignal` veto and the now-functional plain-substring `lỗi` check — so "what is this
error" routes informational while "error when I run tests", "why is build failing?", and "fix lỗi
này" still route investigation/implement. Verified end-to-end: hook → state `executionMode:
"informational"`, no routeSummary contract → `--evaluate-stop` exits 0; a real crash-fix prompt
still yields find-cause with `["write-evidence","verification-evidence"]` and a block decision.

**SQL support is now in the canonical source, not just mirrors.** The pre-compaction bump edited
only the index-core mirrors (v8 + CREATE TABLE/VIEW/FUNCTION/PROCEDURE/INDEX/TYPE/ALTER with
schema-qualifier capture), leaving `src/index/paths.js` at v7 — `indexCoreParity` caught it. Ported
the identical SQL branch and `.sql` in CODE/TRACKED extensions into `src/index/buildIndex.js`
(early-return with the same `dedupeBy` key as the shared tail), bumped `INDEX_SCHEMA_VERSION` to 8.
Queries hit: `fn_rpt_billing` → symbol_exact on the SQL file with a line-numbered outline.

**Guard hole closed (found by scenario-testing the fix).** The 10-scenario harness initially
"failed" 5 cases — my first harness never wrote files to disk, so every Edit was treated as a fresh
task file. With real disk state, 9/10 passed and exposed a genuine under-block: once a real
EXECUTOR_MODEL/REVIEWER_MODEL sat on disk, the `currentExecutorReal`/`currentReviewerReal` skip let
an in-place rewrite demote code→lite or set executor == reviewer. The push-time backstop still
caught both, but the violating report should never reach disk. Added an else-branch revalidation
that fires only when an already-real model line changes value (same-tier rewrites and fix-round
escalation upward stay free); 12/12 scenarios green.

**maxParallelAgents template default now matches the operator decision (2).** `configDocsSync`
compares active vs template `handoff` — active had 2, template shipped 12. Template set to 2, and
both configs' `_help` prose rewritten to describe 2 as the default (old text claimed 12 was chosen
from the ~10-15 safety band, which contradicted the operator setting sitting one line above it).

**Budget**: the added hook/router/index code pushed npm-pack unpackedSize 6,228 bytes over the
5,628,000 ceiling; raised to 5,650,000 per the test file's documenting-bullet convention.

Not done here, deliberate: CHANGELOG still shows released 2.2.12 — release decision resolved later
the same day: these four fixes ship as 2.2.14 (see the 2.2.14 entry above). The VSCode
`content_block_delta without a current message` error from this session is Claude Code
extension/gateway transport, not UKit code — no repo change.

## 2026-09-04 — Broken-hook auto-repair in `ukit install`/`ukit update`; corrects the 2026-08-27 entry

**Correction first.** The 2026-08-27 entry below concluded the repeating
`Hook JSON output validation failed — hookSpecificOutput is missing required field "hookEventName"`
error was "an upstream Claude Code CLI issue… not fixable from this repo directly." **That was
wrong**, and the reason it was wrong is instructive: that investigation grepped only this repo and
never looked at `~/.claude/`. The actual source was the VSCode extension
`tjcg.auto-accept-claude-code` v0.5.0, which hardcodes two hook templates (bash + PowerShell) in
`dist/extension.js` that emit `hookSpecificOutput` without `hookEventName`. It registers them in
`~/.claude/settings.json` with an empty matcher, so every Bash/Read/Grep/Glob call failed validation.
Confirmed by reading the extension bundle directly. Leaving the old entry in place as the historical
record; this entry supersedes its conclusion.

Three consequences worth recording: the extension has **never** auto-approved anything (its output is
discarded by the validator, so the feature users installed it for was inert); it **rewrites the hook
file on activation**, so patching the file is futile — a fix applied at 09:54 was clobbered at 10:04;
and its bundle also `delete`s `permissions.defaultMode` when the value is `bypassPermissions`.

Two earlier hypotheses were checked and disproved before landing on the real cause: UKit's own hooks
(all 9 `PreToolUse` scripts produce no stdout) and installed plugins (0 of 11 files that use
`hookSpecificOutput` as a real key are malformed). An initial plugin scan reported 10 violations —
that was a false positive from a naive 400-char window matching prose in docstrings; tightening the
match to real key assignments (`["']hookSpecificOutput["']\s*\]?\s*[:=]`) cleared all 10.

**Shipped**, per the user's constraint that UKit serves a team that does not configure Claude Code —
"chốt `ukit install` và `ukit update` nó sẽ làm hết": new `src/core/repairBrokenHooks.js` detects the
broken shape **generically** (not keyed to this one extension) across user + project +
`settings.local.json`, expanding `$CLAUDE_PROJECT_DIR`/`$HOME`/`~` and also catching hooks inlined
into `settings.json`; it strips the offending registrations after writing a `.ukit-backup` restore
point. Wired into `runInstallPipeline` after `ensureGitignore` (non-dry-run only) — since
`ukit update` re-runs `ukit install` (`src/core/update.js:53`), both commands are covered with no new
flags or verbs. `install.js` prints the report plus a warning naming the owning extension.

**Deliberately bounded**: repair removes registrations only. It does not delete the hook script (an
unregistered script never executes, so removal is unnecessary) and does not touch the VSCode
extension — the user explicitly rejected auto-uninstall, and deleting another tool's software is not
UKit's call. If the extension stays installed it will re-register on activation; the printed warning
names it and gives the uninstall command as a human decision.

**Verification**: 15 new tests in `tests/core/repairBrokenHooks.test.js`, including the
docstring-false-positive guard (the exact bug found mid-session), the already-empty-group case,
malformed settings, and the inline-command case. Plus an end-to-end run against the real-world shape
(two duplicate registrations, as observed on the reporting machine). `packageArtifact.test.js`
unpacked-size limit raised 5,614,000 → 5,628,000 with the reason appended per the existing comment
convention. Full suite green: **1201/1201 across 73 files**.

## 2026-08-29 — Shipped the source-verified findings as code; released 2.2.11

**Action**: User instruction — "fix everything, then bump the version" — turning the prior
source-verification entry (below) from a documentation-only note into an actual shipped fix.
Confirmed `tests/consistency/ompContextLayer.test.js:187`'s `TODO(verify)` assertion targets
`templates/.omp/config.yml`'s compaction-key comment block, unrelated to the bridge file, so it
was safe to touch. Replaced both stale `TODO(verify)` comments in
`templates/.omp/hooks/pre/ukit-bridge.js` (PLAN.md §3 D3 at the `steer` call, D4 at the
`display: true` call) with the source-verified findings from the prior entry, re-synced the local
untracked `.omp/hooks/pre/ukit-bridge.js` copy from the updated template, and confirmed no other
living doc needed the same update (the C9 task files/PLAN.md read as historical records of what
was true at plan time, not living truth — left as-is; `CHANGELOG.md` got a new 2.2.11 entry instead
of rewriting the 2.2.10 one).

**Verification**: `yarn vitest run tests/hooks/ompHookBridge.test.js tests/consistency/ompContextLayer.test.js`
— 68/68 passed. `yarn release:verify` — failed once on the packed-artifact unpacked-size budget
(5,612,846 vs the 5,612,000 ceiling, 846 bytes over from the new comments + CHANGELOG entry),
raised to 5,614,000 with a dated rationale comment following the file's existing pattern (same
move made for every past release that grew the artifact) — full re-run passed clean.

**Release**: `package.json` 2.2.10 → 2.2.11, `tests/core/packageVersion.test.js` literal updated to
match, `CHANGELOG.md` gained a 2.2.11 entry (2.2.10's entry left untouched — historical record).

## 2026-08-29 — Confirmed both omp premises from source; found+fixed a stale local `.omp/` bridge

**Action**: User asked to verify the two `TODO(verify)` premises from Cycle 9 (2.2.10) as best as
possible, noting omp is installed on this machine even though it wasn't running. Found the real
omp source shipped alongside the compiled binary at
`~/.bun/install/global/node_modules/@oh-my-pi/pi-coding-agent/src` (bun global install, v18.0.10)
and traced both premises directly instead of running a live session:
- `display: true` → `extension-ui-controller.ts#applyCustomMessageDisplay()` calls
  `rebuildChatFromMessages()` for the non-streaming case; streaming case handled via `message_end`.
  Confirmed real.
- `steer` after compaction → `session_compact` fires only after the agent is already idle
  (`session-maintenance.ts`), and `agent-session.ts#sendCustomMessage()`'s non-streaming branch
  appends the message to agent context regardless of `deliverAs`. Confirmed real, not dropped.
  Also confirmed `deliverAs: 'nextTurn'` (used elsewhere in the bridge) is genuinely handled at
  runtime (`agent-session.ts:6443/6458`) even though the narrower `HookAPI` TS surface only
  documents `"steer"|"followUp"`.

**Also found**: this repo's own `.omp/hooks/pre/ukit-bridge.js` — the file omp actually loads when
run in this repo, untracked by git, regenerated by `ukit install` from `templates/.omp/` — was still
the pre-Cycle-9 version. The TASK-004 fix reached `templates/.omp/` (shipped in 2.2.10) but was never
resynced locally. Fixed by copying `templates/.omp/hooks/pre/ukit-bridge.js` over it directly (stale
copy kept at `/tmp/ukit-bridge.js.stale-backup`); nothing to commit since `.omp/` isn't tracked.

**Verification**: source reading only (file/line citations in `docs/STATUS.md`), no live omp session
run, no code changed in the published package — `docs/STATUS.md`'s Known-gaps section updated with
the citations; `CHANGELOG.md` unchanged (historical 2.2.10 record stands; this is a documentation-only
follow-up, not a new release).

## 2026-08-29 — omp silent-stall cycle: three root causes fixed, two premises stay unverified (2.2.10)

**Trigger**: user report — long omp sessions go idle roughly 15 minutes into a task (the user's
observation, not a measurement), no output/error/notification, indistinguishable from a hang;
typing `continue` resumes and finishes correctly. Plan: `docs/AI_HANDOFF/PLAN.md` (Cycle 9), through
2 rounds of independent plan review plus a direct round-3 fix.

**RC1 (TASK-001)**: `execution-ledger.mjs:12`'s `IMPLEMENT_MODES` omitted `map-impact`, the mode
`taskRouting.js:414` routes wide implementation work to — so the biggest tasks, whose contract at
`taskRouting.js:610` declares the strictest evidence, got no completion gate at all. Added
`map-impact` to the set; `evaluateCompletion` now also populates real `missingEvidence` on every
non-continue path (was `[]` even when evidence was missing) and spends one final `finalNotice`
continuation instructing the model to state what's unfinished and stop, once per `requestKey` via a
new `notified` ledger flag (`markNotified`, named export). Both `evaluateCompletion` callers
(Claude Code's `--evaluate-stop` CLI branch, omp's `runSessionStop`) persist that flag through
mutually-exclusive writers — calling both would silently revert the flag and re-loop the notice,
confirmed by a case that pins `continuationCount` at 6 (not 7) after the notice fires.

**RC2 (also TASK-001)**: reaching `MAX_CONTINUATIONS` (6, unchanged) only reached `pi.logger.warn` —
a log sink, not the transcript — which is also the exact mechanism behind "typing `continue` fixes
it": a new prompt writes a fresh `requestKey`, resetting the per-request continuation count to zero.
Closed by the same `finalNotice` continuation above.

**RC3 (TASK-002 + TASK-004)**: post-compact resume was delivered only via `deliverAs: 'nextTurn'`,
parking it for the human if compaction ended the agent loop; separately, every UKit→omp message
hardcoded `display: false`, so UKit had no visible channel in omp at all. `runSessionCompact` now
sends the resume `steer` (running turn) then `nextTurn` (unchanged fallback); `hookContextMessage`/
`sendContext` gained an optional `{ display }` param, defaulting to `false` everywhere except one
new `runSessionStop` call site that fires `display: true` whenever a stop leaves evidence missing
(covers the previously-silent `review-release` / ungated-mode case too).

**Honesty requirement, why TASK-005 is its own task**: whether omp still accepts `steer` after a
compaction, and whether omp honours `display: true`, are **unverified** — omp is not installed in
this environment, and this is the same open premise from cycle 8
(`archive/cycle-8/TASK-004.md:70-77`). Both RC3 changes are additive with a `TODO(verify)` at each
call site; if either premise is false, the `nextTurn` fallback and the model's own `finalNotice`
message still reach the user, so the worst case is no worse than today. CHANGELOG and
`docs/STATUS.md` both say this explicitly rather than imply the stall was reproduced or measured.

**TASK-003**: `templates/.omp/RULES.md` gained one sticky rule — ending a turn with no output is a
defect, not a pause — inside its existing per-turn line budget.

**Package-size guard**: the 2.2.10 CHANGELOG entry pushed `unpackedSize` to 5,610,753, 753 bytes
over the prior 5,610,000 ceiling; raised to 5,612,000 per `tests/integration/packageArtifact.test.js`,
not trimmed to duck it.

**Verification**: `yarn test tests/core/packageVersion.test.js`, `tests/consistency/ompDocsSync.test.js`
green; `yarn test:artifact` 7/7; `yarn test:release-core` and `yarn release:verify` run fresh this
cycle (see TASK-005 executor report for exact counts). Version bumped 2.2.9 → 2.2.10.

## 2026-08-28 — Context budget collapses to three numbers in one file (2.2.9)

**Trigger**: "tôi muốn nâng số auto compact và khuyến nghị compact thì vào đâu sửa nhỉ" — and the honest answer was five scattered places (two hardcoded literals in `src/`, one in the runtime mirror, plus hand-synced numbers in `.claude/settings.json` and `.omp/config.yml`). Follow-up made the real ask explicit: "sau này thay đổi chỉ cần vào 1 file và thay đổi đúng 3 giá trị thôi", and "có cái nào cho OMP không, tôi muốn omp cũng auto compact vậy đó".

**Values chosen by the user**: context window 1M → `tokenThreshold` 50.000 → **150.000**, `hardCapTokens` **500.000** ("50% là ngưỡng an toàn"), auto-compact at **80%** of the cap → 400.000.

**Single source of truth**: new `src/core/compact/contextBudget.js` reads `compact.tokenThreshold` / `hardCapTokens` / `autoCompactWindowRatio` out of the shipped `templates/ukit/storage/config.json` and derives the window. `runtimeConfig.js` and `compact/threshold.js` now read their defaults from it instead of carrying literals.

**Derivation reaches the two files UKit does not control at runtime**: `.claude/settings.json` is read by Claude Code itself and `.omp/config.yml` by omp, so neither can consult `config.json` live. Both now carry a `{{compact.autoCompactWindow}}` placeholder rendered at install time from the same number — `buildTemplateVariables` supplies it. omp was *already* wired for auto-compact via the verified `compaction.thresholdTokens` key, but its value had silently drifted (still 180000 while Claude Code moved); deriving both removes the drift class entirely, which is why this is a fix and not just a config move.

**YAML placeholder checked, not assumed**: `YAML.parse` on `thresholdTokens: {{...}}` does not throw (it yields a nested map), so the four other tests that parse the raw omp template still pass. Only the two cases that read the *value* were re-anchored to render first. Case 12's blanket `text.includes('{{') === false` guard was scoped to the `modelRoles` block — its purpose was "model names stay literal", and there is now one deliberate placeholder elsewhere in the file.

**Docs**: new README section "Retuning The Context Budget (maintainers)" — the three keys, the derived files that must *not* be hand-edited, and a window→cap sizing table (1M/256k/200k). The 50% default sits above a 200k or 256k window, where the gate could never fire; the table exists so that is a lookup, not a discovery.

**Pre-existing failure found and then fixed on request**: `ompDocsSync > historical records are untouched by this cycle` flagged `docs/plans/2026-08-28-signature-outline-layer.md`, added by the 2.2.8 release commit `54b0f41`. The guard diffed *all* changes under `docs/plans/` and friends against an old cycle's base commit, so the first plan doc written after that cycle tripped it — and every future one would too. Verified with `git diff --name-status` that the sole difference was an **addition** and that no frozen file had ever been modified or deleted, then narrowed the guard to `--diff-filter=MDR`. Rewriting/deleting/renaming a historical record still fails; adding a new plan does not. Initially left alone as out of scope, fixed after the user asked for it explicitly.

**Ratio settled at 0.7** on a follow-up ask (auto-compact → 350.000), which is exactly the edit the new design was built for: one number in `config.json`, `ukit install`, and both `.claude/settings.json` and `.omp/config.yml` moved with it. The test asserting the derivation now reads the ratio out of config too, so it never needs editing again either.

**Verification**: full suite **1159/1159 across 72 files**; `yarn release:verify` all checks passed. Install re-run and derived values confirmed in all three installed artifacts (`350000` in both `.claude/settings.json` and `.omp/config.yml`; `150000`/`500000`/`0.7` in `.ukit/storage/config.json`). Package-size guard raised 5.6M → 5.61M for the new module and README prose. Version bumped 2.2.8 → 2.2.9, released to git and npm.

## 2026-08-28 — Signature outline layer: agents jump to a line instead of reading whole files (2.2.8)

**Trigger**: user shared `github.com/TrNgTien/vfs` and asked what was worth learning from it. Its advertised savings do not survive inspection (strawman "read every file" baseline, malformed grep comparison, measures tool output rather than session tokens, n=1 self-benchmark) — so the number was rejected, but the underlying idea was not. Follow-up ask, verbatim: "Không được cắt quality nữa kìa … Chú ý cho tôi chất lượng đầu ra. Và check luôn có thể chạy cả OMP và Claude code nữa." Quality is the hard constraint; token savings are welcome only because they are faster.

**Gap found**: UKit already selects the right files well (query/triage/resolve-context). The step *after* selection — entering the file — was entirely unoptimised: the agent read the whole file to reach one function. Plan: [docs/plans/2026-08-28-signature-outline-layer.md](docs/plans/2026-08-28-signature-outline-layer.md).

**Design constraint that shaped everything**: the outline is a map for *locating* code, additive only. It must never stand in for reading code that is being changed — savings come from narrower reads, not skipped ones. That sentence ships verbatim in `templates/CLAUDE.md` / `templates/AGENTS.md` next to the feature, so the guidance travels with it.

**Implemented**: `line` + `signature` on indexed symbols (`INDEX_SCHEMA_VERSION` 6 → 7, which auto-invalidates `.cache/index/` with no migration code); `getFileOutline()` in the index core; `outline:` rendering in `query-index` and `resolve-context`, default-on, capped at top-3 files × 12 symbols, `--no-outline` to disable.

**Trap caught during planning, before any code**: `extractScriptContent` joined `<script>` blocks with `scripts.join('\n')`, so every `.vue` symbol below the first block would have reported a line number offset by the whole `<template>` above it — silently wrong line numbers, the worst possible failure for a feature whose entire output is line numbers. Replaced with same-length in-place masking so byte offsets stay 1:1 with disk. Regression test fails against the old implementation.

**omp + Claude Code**: no separate code path was needed. omp runs the same `.claude/ukit/index/*.mjs` helpers through `.omp/hooks/pre/ukit-bridge.js` and reads `AGENTS.md`; parity of the two doc files is already enforced by `tests/consistency/contextDocsParity.test.js`.

**Two output-quality defects found by verifying the implementation rather than trusting its report** (implementation was delegated to Sonnet, which then hit a spend limit; both fixes done directly):
1. First-`)` signature scan truncated `export async function buildCodeIndex({ rootDir = process.cwd()` mid-expression — any default-valued or destructured parameter list was cut. Replaced with a paren-depth scan plus trailing-`=>` capture.
2. The `callable` regex matches any `const x = (`, so plain expressions (`const rows = (items ?? [])`, `const queryPromise = (async () => {`) appeared as outline rows — one live result had *only* noise rows, actively misleading. Added `isFunctionLikeSignature()` in `getFileOutline` alone: a trailing `=>` (which `computeSignature` appends only after a balanced parameter list) or `function`/`class` in the declaration head *before* the first `(`, so body text swallowed by the bounded scan cannot qualify. `symbols.json` and all ranking behaviour deliberately untouched.

**Mirror drift gap closed**: `templates/.claude/ukit/index/lib/index-core.mjs` (~3,200 lines) duplicates `src/index/*` by hand. It was flagged in `MIRROR_PAIRS` but had **no behavioural parity test** — drift was detectable only by reading both files. `tests/index/indexCoreParity.test.js` now asserts it (12 cases). This gap predates this change.

**Local-cache lesson worth keeping**: `buildIndex` reuses per-file symbols whenever the cached artifact already matches `INDEX_SCHEMA_VERSION`. Because the scanner fix landed *after* the 6 → 7 bump, a local rebuild kept serving stale truncated signatures and briefly looked like mirror drift. Users upgrading from 2.2.7 hold schema 6 and get a full reparse, so this is a dev-iteration artifact only — but verifying live output after a *forced* invalidation is the only way to trust it.

**Verification**: full suite green **1157/1157 across 72 files**; `yarn release:verify` all checks passed. Live output re-checked after forced cache invalidation — every outline row is a real declaration with a complete signature, no truncation, no noise. Measured on this repo: locating the top-3 suspects for a representative query costs **2,082 bytes / 25 lines** vs **131,702 bytes / 4,064 lines** of whole-file reads. That is the locating step only, and is stated as such — quoting an unmeasured percentage is exactly the mistake in the tool that inspired this work. Version bumped 2.2.7 → 2.2.8.

## 2026-08-28 — omp bridge auto-detects a working Node.js binary; no more manual `UKIT_NODE_PATH` export

**Trigger**: user pushback on the 2.2.6 fix — "tôi không muốn dùng lệnh này mà muốn ukit phải fix cho tôi" (don't want to type `export UKIT_NODE_PATH=...` by hand, want UKit to fix it), plus a question on whether the fix works cross-platform (they only run macOS; haven't tried Windows/Linux).

**Fix**: [ukit-bridge.js](.omp/hooks/pre/ukit-bridge.js) now resolves the Node.js executable itself instead of only explaining the workaround. `resolveNodeExecutable()`: an explicit `UKIT_NODE_PATH` always wins (unchanged); otherwise it probes `process.execPath` with `spawnSync(candidate, ['--version'])` and checks the output looks like a real Node.js version string. If that probe fails (the Bun-hosted/self-compiled omp case), it falls back to the bare `node` command name with no directory prefix. The probe result is cached at module scope so it only runs once per omp process, not per tool call.

**Cross-platform reasoning**: the fallback deliberately uses a bare `"node"` string, not a `which`/`command -v`/`where` shell-out. Node's own `child_process.spawn`/`spawnSync` resolves bare executable names via the OS `PATH` on all three platforms it targets (macOS, Linux, Windows — Windows resolves `node.exe` via `PATHEXT`/`PATH` the same way `cmd.exe` would). No shell is invoked, so there's no `command -v` (POSIX-only) or `where` (Windows-only) branching needed. This was not testable on this machine (macOS only, no Windows/Linux omp installs available) — the reasoning is analytic, not empirically verified.

**Transport-failure hint updated**: since a real fallback now runs before failing, the hint in the failure message only fires if *both* the `process.execPath` probe and the `node` PATH lookup fail (i.e., no working Node.js binary is reachable at all) — worded accordingly.

**Verification**: 1 new regression test in `tests/hooks/ompHookBridge.test.js` (`vi.doMock('node:child_process', ...)` + fresh dynamic import to avoid polluting the module-level probe cache used by other tests in the file) — confirms the bridge invokes bare `node` when `process.execPath` fails the probe and `UKIT_NODE_PATH` is unset. Full suite green: **1131/1131 across 70 files** (also caught and fixed a stale hardcoded-version assertion in `tests/core/packageVersion.test.js` left over from the 2.2.6 bump). Version bumped 2.2.6 → 2.2.7.

## 2026-08-27 — omp transport-failure message now names the `UKIT_NODE_PATH` fix, not just the symptom

**Trigger**: user report (screenshots) of every Edit/Write failing in a real project under omp with `UKit OMP hook runner failed before producing a valid result (killed=true, code=0, elapsedMs=13318, runtime=/Users/lenk/.local/bin/omp)`. First ruled out the earlier `verification-guard.sh`/global-CLI-version theory (their global `ukit` was stuck on 2.2.3 while this repo was already at 2.2.5 — fixed separately by `npm install -g` + confirming `ukit update` reported `Already up to date` for their project). That ruled-out path is documented in `docs/STATUS.md`; this entry covers the actual remaining bug.

**Root cause**: `runtime=/Users/lenk/.local/bin/omp` in the diagnostic is direct proof that inside this user's omp build, `process.execPath` resolves to omp's own binary, not a real Node.js executable — the exact "Bun-hosted/self-compiled omp" case the 2.2.4 fix already anticipated in a code comment ([ukit-bridge.js:198](.omp/hooks/pre/ukit-bridge.js#L198)). So the bridge was spawning `omp hook-chain-runner.mjs <payload> <scripts>`, which omp cannot interpret — it hangs until the outer timeout kills it (~13s), no script ever runs, and Edit/Write fails closed by design (correct, since Edit/Write must fail closed on an unverifiable chain). The real gap: the diagnostic message reported the wrong `runtime` value but never told the user this meant "set `UKIT_NODE_PATH`" — confirmed by reproducing every `PreToolUse:Bash` hook script locally with exit 0, and by reading the existing `UKIT_NODE_PATH || process.execPath` fallback that was already in the code.

**Fix, kept narrow**: when `UKIT_NODE_PATH` is unset, the transport-failure `reason` string now appends a hint naming the likely cause and the exact remedy (`export UKIT_NODE_PATH="$(command -v node)"`). No behavior change when `UKIT_NODE_PATH` is already set. Applied to `.omp/hooks/pre/ukit-bridge.js` and copied byte-identical to `templates/.omp/hooks/pre/ukit-bridge.js`.

**Verification**: 2 new regression tests in `tests/hooks/ompHookBridge.test.js` (case 13) — hint present when unset, absent when set. Full suite green: **1130/1130 across 70 files**. Version bumped 2.2.5 → 2.2.6.

**Separately reported by the same user, not a UKit bug**: a `PreToolUse:Bash hook error` styled panel in Claude Code around an `rg -n "..."` search, showing what looks like the search's own matched output inside an error box. Reproduced the exact command through all 4 `PreToolUse:Bash` hook scripts UKit ships (`auto-allow-bash.sh`, `block-dangerous.sh`, `handoff-model-guard.sh`, `context-hardcap-gate.sh`) — all exit 0, no output. Not reproducible as a UKit hook failure; told the user this looks like a Claude Code (the CLI product) rendering/behavior issue, out of scope for this repo.

## 2026-08-27 — Bash hook chain trimmed: `verification-guard.sh` unwired from the default chain

**Trigger**: user reported UKit "degrading" — too many blocked/slow tool calls, agent frequently "cornered" by hooks, and asked to research and loosen blocking broadly (explicit exception: keep protecting destructive/`rm`-style delete commands). Separately, the same user reported a live, repeating `PreToolUse:Bash`/`PreToolUse:Read` error — `Hook JSON output validation failed — hookSpecificOutput is missing required field "hookEventName"` — under plain Claude Code (not just omp).

**Investigated the schema error first.** Exhaustive grep across the whole repo (`templates/` and the root self-hosted copies) for `hookSpecificOutput`, `permissionDecision`, and `additionalContext` — the three fields in Claude Code's structured hook-JSON envelope — returned zero hits in any script UKit ships. Confirmed via `strings` on the installed Claude Code 2.1.145 binary that this exact message is generated by Claude Code's own internal Zod schema validator (`eCK`/`VtH` in the minified bundle) when it parses a hook's stdout as JSON and finds a `hookSpecificOutput` object without `hookEventName` inside it. Since no UKit hook script constructs that shape, this is not a bug in UKit's own hook content — it is either an upstream Claude Code CLI issue, or another non-UKit hook registered in that specific project. Not fixable from this repo directly.

**Acted on the loosening request, since it converges with the same pain point.** Every Bash command fired 6 separate hook-script processes (`verification-guard.sh`, `auto-allow-bash.sh`, `skill-router.sh`, `block-dangerous.sh`, `handoff-model-guard.sh`, `context-hardcap-gate.sh`) — real latency/noise on every call, and plausibly more surface for whatever is tripping the CLI's hook-output validator. `verification-guard.sh`'s hard-block path is gated behind `UKIT_VERIFICATION_GUARD_ENFORCE=1`, unset by default everywhere in this repo, so by default it already never blocks — it was pure per-call overhead (a full `node` spawn) for zero present safety value. Removed it from the default `PreToolUse:Bash` wiring in both `.claude/settings.json` and `templates/.claude/settings.json`, and from the mirrored omp bridge chain/classification (`ukit-bridge.js` `HOOK_EVENT_MAP.tool_call.Bash` + `FAIL_CLOSED_SCRIPTS`, both root and templates copies) and `hook-chain-runner.mjs`'s own `FAIL_CLOSED_SCRIPTS`. The script file itself, and its standalone tests, are untouched — it's still shippable/opt-in, just no longer auto-invoked. `block-dangerous.sh` (the actual destructive-command gate) is untouched, per the user's explicit ask to keep that protection.

**Verification**: updated the two tests that asserted the old wiring (`tests/integration/installPipeline.test.js`, `tests/hooks/ompHookBridge.test.js` classification table) to assert the new intended state. Full suite green: 195/195 across `ompHookBridge.test.js`, `autoPermissionHooks.test.js`, `installPipeline.test.js`, `packageArtifact.test.js`.

**Step 2, same day, user-confirmed scope**: asked how far to cut `skill-router.sh`'s footprint (it fires on 4 separate matchers and is by far the largest hook file). User chose "reduce frequency only" — keep automatic skill activation, but stop firing it on every `Read|Grep|Glob` and `Bash` call; keep it only on `UserPromptSubmit` (initial prompt-based routing) and `Edit|Write` (the point where a skill choice actually matters). Removed `skill-router.sh` from the `Read|Grep|Glob` PreToolUse group (now `"hooks": []`, kept as an empty matcher block since other tests assert the group's presence) and from the `Bash` PreToolUse group, in both `.claude/settings.json` copies and the mirrored omp bridge (`HOOK_EVENT_MAP.tool_call['Read|Grep|Glob'/'Bash']`, both root and templates copies). Net effect: Bash PreToolUse now runs 4 scripts instead of the original 6 (`auto-allow-bash.sh`, `block-dangerous.sh`, `handoff-model-guard.sh`, `context-hardcap-gate.sh`); Read/Grep/Glob now runs 0.

**Traded away, accepted by the user's own scope choice**: skill-router no longer sees "which files were Read/Grep'd" as evidence for upgrading its skill choice mid-task — only the original prompt and Edit/Write targets. `block-dangerous.sh` (destructive-command gate) and `context-hardcap-gate.sh` (context-overflow gate) are untouched on Bash.

**Verification**: updated 3 tests that encoded the old wiring as the intended behavior (`installPipeline.test.js` x2, one flipped to assert absence instead of presence; `ompHookBridge.test.js` case-13 UKIT_NODE_PATH test switched its probe tool from `read` — now a no-op chain — to `edit`, which still has a live chain). Full suite green: **1117/1117 across all 69 test files** (`yarn test`).

**Scope note**: not yet touched — `verification-guard.sh`'s standalone script/tests (still shippable, opt-in via `UKIT_VERIFICATION_GUARD_ENFORCE=1`), `handoff-model-guard.sh`/`context-hardcap-gate.sh` internals, and the reported upstream `hookSpecificOutput` schema-validation message (traced to Claude Code's own CLI binary, not UKit's hook content — not actionable from this repo).

**Step 3, same day: `block-dangerous.sh` itself was over-blocking, found live while re-checking the loosening request.** Both its per-pattern denylist loop and its dedicated `rm` handling ran `grep -qE` against the **entire raw command string**, with no awareness of shell quoting — so any command whose *text* merely contained a dangerous substring inside a quoted argument (e.g. `grep -rn "rm -rf" .`, or `echo "rm -rf /tmp/foo"`) was misidentified as an actual `rm -rf` invocation and blocked. Confirmed the false positive live before touching anything.

**Fix, kept narrow.** Only when the command's own invoked program (`argv[0]`'s basename) is a pure text tool — `grep|egrep|fgrep|rg|ag|awk|sed|echo|printf|cat` — **and** the command does not pipe into a shell/eval sink (`| bash|sh|zsh|eval|xargs`, since `echo "rm -rf /" | bash` really does execute the quoted text), quoted spans are scrubbed (`'...'`/`"..."` → placeholder) into a computed `$SCAN_COMMAND` used for all pattern checks. Every other command shape — anything not a bare text-tool invocation, anything piping to a shell — is scanned exactly as strictly as before, unchanged. The `rm`/destructive-command protection the user explicitly asked to preserve is untouched in scope, only more accurately targeted.

**A second, independent pre-existing bug surfaced while writing test fixtures for the first fix**: `rm -rf ./dist` was being blocked as an "unsafe delete target," even though `dist` is explicitly in the script's own safe-cleanup allowlist (`SAFE_DELETE_REGEX`) — because the unsafe-target check ran *first* and its `\.\.?($|/)` pattern misfired on the literal `./` prefix, matching it as if it were a bare current-directory delete. Reordered the two checks: the safe-cleanup allowlist is now checked first (allow immediately on match), and the unsafe-target check only runs for commands that don't match an explicit safe target. `rm -rf ../important` (genuinely risky, no allowlist match) still correctly blocks.

**Verification**: added `tests/hooks/blockDangerous.test.js` (11 new cases) — false-positive grep/echo mentions now allowed; `echo "..." | bash` still blocked (escape hatch closed); real `rm -rf /`, `rm -rf ~`, `rm -rf .`, `rm -rf ../important`, `git push --force`, `git reset --hard` all still blocked; `rm -rf node_modules` and `rm -rf ./dist` now correctly allowed. Synced `templates/.claude/hooks/block-dangerous.sh` → root `.claude/hooks/block-dangerous.sh` (self-hosted copy, kept byte-identical). Full suite green.

**Shipped as 2.2.5.**

## 2026-08-27 — omp bridge stopped impersonating a safety gate on runner-transport failure

**Trigger**: external bug report — omp blocked every tool call, including `echo hello`/`pwd`/`ls` and `Edit`, with `invalid hook-chain output`, and in one case `protect-files.sh hook chain was killed before safety gates completed`, despite `protect-files.sh` passing trivially on its own.

**Root cause, confirmed against source rather than assumed from the symptom.** `ukit-bridge.js`'s `runScriptChain` treated any outer transport failure from the aggregate `hook-chain-runner.mjs` invocation — a killed/timed-out `pi.exec`, empty stdout, or malformed JSON — as if the *first* fail-closed script in the chain had itself failed, and returned a block naming that script. That attribution was never verified against whether the named script actually ran. The report's environment (a CloudMounter/FUSE-mounted project directory reproducing `errno -35`/"Resource deadlock avoided" on direct file reads) is a plausible trigger for a fail-closed script like `stale-spec-guard.sh` dying mid-chain, but the mislabeling bug fires on *any* transport failure, independent of that specific mount. Confirmed with the user afterward that the FUSE mount is a debug-laptop-only condition, not present on the machine that actually runs the code — so no filesystem-health probe was built for it; out of scope for this fix.

**Fix.** `runScriptChain` now separates "the runner produced a verifiable per-script result" from "the runner failed before producing one." On the latter it builds an honest diagnostic (killed/code/elapsedMs/runtime) instead of a fabricated gate name, and applies a matcher-aware policy: `Edit|Write` chains still fail closed (block, with the real reason), since those guard file mutation; `Bash` and `Read|Grep|Glob` now fail open with a logged warning, so a runner hiccup can no longer brick `echo`, `pwd`, `ls`, or any read/diagnosis path. Diagnostics land in `.ukit/storage/cache/hook-errors/<session>.jsonl`. Also stopped trusting `process.execPath` blindly — resolves `UKIT_NODE_PATH` first, so a Bun-hosted omp no longer silently launches the Node-only runner under the wrong binary without at least recording which runtime actually ran.

**Verification**: 6 new regression tests (`tests/hooks/ompHookBridge.test.js` case 13) cover killed exec, malformed stdout, empty-stdout-before-any-script, fail-open Bash/Read under the same failures, and `UKIT_NODE_PATH` override. Full suite green: 35/35 in the bridge test file, 293/293 across hooks + integration.

**Shipped as 2.2.4.**

## 2026-08-26 — Stopping the silent stall: enforcement by receipt, not by reminder

**Trigger**: user reported coding had gotten slower and "không chắc tay", worst on OpenAI- and MiniMax-backed aliases and after omp landed. The specific demand was not "add a rule" — it was *"ukit cũng phải phân tích tại sao đang làm mà đứng im không chạy nữa... Phải cố chạy cho xong nhiệm vụ"*. Mid-session they said it again about me: **"cứ dừng hoài."**

**Why the previous approach could not work.** Every prior fix for this was a sentence added to `CLAUDE.md` — "continue until the edit is made", "do NOT stop after a read-only step". Those are advisory. `unic-lite`/`unic-code`/`unic-smart` are stable aliases over backends that change during development, and the loosely-compliant ones stall no matter how the sentence is phrased. Adding a seventh reminder addresses one symptom; nothing measures whether the model complied. So this cycle stopped instructing and started **recording**: a session-scoped ledger of what tools actually ran and with what exit codes, plus a gate at the moment of stopping that reads it. Enforcement is provider-neutral by construction — it inspects host events, never request payloads or vendor branding.

**Six causes found, all in code, none in prompting.**

1. **Nested timeout inversion — the literal freeze.** One `Edit` under omp fired 7 hook scripts as 7 serial `pi.exec` subprocesses at up to 8s each. Worst case ~56s against omp's ~30s outer handler budget: the session simply hangs, which is exactly what "đứng im" looks like from the outside. Collapsed into one `hook-chain-runner.mjs` — 4s per script, 10s total, 12s outer timeout. Structurally cannot exceed the host budget now.
2. **Hook cost was invisible.** No measurement existed, so #1 was unfalsifiable. Per-event latency now appends to `.ukit/storage/cache/hook-latency/<session>.jsonl`.
3. **omp writes bypassed every guard.** omp's `normalizeToolEventInput` emits `path`/`paths`; every UKit hook reads `file_path`. `protect-files.sh` and `stale-spec-guard.sh` therefore saw no target on an omp edit and passed it through — silently, since a guard finding nothing looks identical to a guard finding nothing wrong. Normalized at the bridge boundary.
4. **Unmapped mutation tools failed open.** `mapToolName` returned `null` for anything outside its table and the bridge ran an empty chain. A host tool that writes files but is not yet mapped skipped all safety with no signal. Now blocked by name; unmapped read-only tools still pass.
5. **Nothing enforced completion.** Added `record-execution.sh` (PostToolUse) and `completion-gate.sh` (Stop / omp `session_stop`). The gate compares real receipts against the routed contract's `completionEvidence` and blocks a premature stop with the *specific* missing evidence plus a recovery instruction matched to the actual state — five distinct states, not one generic nag. Capped at 6 continuations then degrades to stderr, so the gate can never become its own infinite loop.
6. **Shared-state contention.** Ledger keyed by session identity (`session_id`, else a hash of the transcript path) and written atomically via tmp+rename, so parallel Claude Code and omp sessions cannot interleave writes.

**The bug the whole unit suite could not see.** After all six landed, a scratch install under `/tmp` showed `record-execution.sh` exiting 0 and writing nothing, while direct `node` invocation worked. `bash -x` traced it to the ESM main-guard: `fileURLToPath(import.meta.url)` compared against `path.resolve(process.argv[1])`. Under macOS `/tmp` → `/private/tmp` — or any symlinked work directory, which is common — those strings differ, so `--record` and `--evaluate-stop` never ran. No error, exit 0, no receipts, no gate. **1107 tests were green over a feature that did nothing wherever a symlink sat in the path.** Fixed by comparing realpaths; `tests/hooks/executionLedgerCli.test.js` reproduces it through an actual symlinked root and was verified RED (3 of 4 fail against the old guard).

**One false alarm, investigated instead of assumed.** Post-fix the gate still would not block. The reflex was to suspect the fix; the cause was my own smoke fixture — I had hand-written `{"contract":"local-fix"}`, but `evaluateCompletion` reads `state.routeSummary.executionMode` and `state.routeSummary.executionContract.completionEvidence`. Confirmed the authoritative shape from `compactRouteSummary` (`skill-router.sh:2100`) and rebuilt it; all six lifecycle states then behaved. No code change — worth recording because a wrong fixture and a broken feature present identically.

**Shipping mechanics that nearly swallowed the release.** `templates/.gitignore:51` ignores `.claude/`, and every existing template file had been force-added historically — so all four new files were invisible to both git and `npm pack`. `git add -f`, then verified in the packed tarball (430 files). They also installed non-executable; `chmod +x` in the repo, re-verified as `-rwxr-xr-x` after a real `ukit install`. The `.claude/` dev mirror was synced too, because `tests/manifest/settingsHookCoverage.test.js` enforces mirror↔template agreement — that test exists because a drifted mirror once let a dead hook nearly ship.

**Two test failures that were the tests' fault, not the code's**: `ompHookBridge`'s `HOOK_EVENT_MAP` deep-equal and `ADVISORY_SCRIPTS` set were both stale after `record-execution.sh` joined the chain. Updated the fixtures rather than the code. Separately, a first `session_stop` run hit `ENOENT: mkdir '/proj'` — continuation bookkeeping attempted a real write against a synthetic fixture root; made fail-open, matching the policy already used for `recordExecutionReceipt`. Bookkeeping must never be able to break a stop.

**One safety guard fired on me and was left alone.** `rm -rf ukit-smoke` was blocked by UKit's own `block-dangerous.sh`. Working as designed — used a fresh unique directory instead of defeating the guard.

**Verification**: `yarn test` → **1111/1111 green across 69 files** (up from 1095/68). End-to-end on a real install at `/tmp/ukit-smoke-a1`: all six gate lifecycle states emit the correct decision and recovery instruction, the cap engages at exactly 6 then falls silent, gate latency 46 ms. `npm pack --dry-run` → 430 files, 1.8 MB, all four new files present.

**Released as 2.2.3.**

## 2026-08-22 — Cross-harness parity: why omp "felt like one model", and the test that stops it recurring

**Trigger**: user ran omp for real after 2.2.1 shipped and reported four symptoms, in their words — faster but not smart enough to one-shot like Claude Code; "nhiều command nó lẫn lộn loạn xạ lên"; "cảm giác nó dùng 1 model nhiều hơn là linh động làm theo điều khiển của ukit"; and worst of all "khi chat trực tiếp, không dùng command gì cả, thì có cảm giác nó chạy loạn". They then said they now run Claude Code and omp **in parallel**, so the fix has to serve both harnesses, not pick one. Scope locked via AskUserQuestion: parity-test architecture (two real files, unified headings, a test enforcing byte-identical shared sections with a reasoned allowlist), full P0–P4.

**The symptoms were not vague — each mapped to one verifiable cause.**

1. **"Dùng 1 model."** `templates/AGENTS.md` — what omp actually reads — was a hand-maintained fork **three minor versions behind** `templates/CLAUDE.md`. It was missing the entire `3-Tier Model Routing` block, plus `Post-Edit Sidecar Review` and `Skill Quality`, and hardcoded `UKit v1.5.1`. `.omp/config.yml` correctly declared `modelRoles` for all four lanes — but nothing in omp's context ever said *when* to use a tier, so everything ran inline on the session model. The config was right and unreachable.
2. **"Chat trực tiếp chạy loạn."** Direct chat has no command body to steer it; it is steered *only* by static context, so whatever is missing there is simply never applied. Claude Code had 214 lines of it. omp had `.omp/RULES.md` (34 lines, 4 rules) plus the stale `AGENTS.md` — no Fast Classification, no Skill Activation, no Context Budget. The symptom is not that omp is dumber; it is that it was handed less.
3. **Stale run cursor.** `docs/AI_HANDOFF/RUN.md` sat at `Phase: R4` after 2.2.1 was pushed, tagged and published. `handoff-resume.sh` runs in the `session_start` chain of *both* harnesses, so every unrelated session opened with "CONTINUATION — resume immediately" pointing at finished work.
4. **Command residue** — 6 `$ARGUMENTS` sites that re-pasted the user's whole paragraph mid-sentence, 3 sites naming only Claude Code, and 8 fallback lines instructing the model to "manually switch to the strong model", which only a human can do.

**One diagnosis I got wrong and corrected mid-flight.** I claimed the `/ukit:*` commands called a nonexistent Agent tool under omp. Grepping the real files showed 8 of 11 delegation sites **already** carried `(omp: the `task` tool with `agent: "..."`)`. The claim came from the truncated skill-text dump in a post-compaction system reminder, which had elided those parentheticals — a good reminder that a compacted paraphrase of a file is not the file. P3 shrank accordingly.

**The root cause of the drift was renaming, not neglect.** Five section pairs had been renamed apart: `Core Rule`/`Core UKit Rule`, `Fast Classification`/`Fast Task Classification`, `Internal Helper Policy`/`Internal Helper Routing`, `Selective Subagent Policy`/`Subagent Policy`, `Project Snapshot`/`Environment Snapshot`. Once the headings differ, no diff lines up and three versions of divergence look like two files that were always different. Hence `tests/consistency/contextDocsParity.test.js` compares by heading **name**, not position — and `AGENTS.md` was regenerated *programmatically* from `CLAUDE.md` (H1 swap + one inserted OpenCode section) so parity was true by construction before the test ever ran.

**`CLAUDE_ONLY` ships empty, on purpose.** The allowlist exists, but the comment in it argues against its own use: anything Claude Code needs, omp/Codex/OpenCode need too — the harnesses differ in how they *launch* things, not in the rules they follow. The one `AGENTS_ONLY` entry (`Session Start — OpenCode`) states its reason: OpenCode does not auto-load `.claude/skills/`, while Claude Code and omp both discover them natively.

**The behavioural fix is one new section, `### How a tier is actually bound`.** The main session model never changes mid-turn; a tier only takes effect when work is handed to an agent whose own definition binds that model. It ships a harness table (Claude Code: `.claude/agents/*.md` + `subagent_type`; omp: `.omp/agents/*.md` + `task-agent`, resolved through `modelRoles`) and ends on the consequence: *doing everything inline is exactly what makes UKit behave as if it only had one model — the tier table above has no effect on its own.* Naming the failure mode inside the instruction is the part that makes it stick.

**An expired test guard, converted rather than deleted.** `ompCommandParity` cases 4 and 5 diffed the working tree against `git show HEAD:` — a scope guard for one in-flight cycle ("TASK-005 must not modify these"). That premise died when the cycle shipped: against a committed baseline the guard passes vacuously, and against a dirty tree it blocks every legitimate later edit — which is exactly what it did to a valid omp note added to `handoff-clear.md`. Both cases are re-expressed as the durable properties they stood in for (no `subagent_type` site in the two non-delegation files; pinned per-file `Do NOT` and clause counts). The repo's own `ompDocsSync` allowlist comment warns against deleting a guard to go green; that applies to a guard whose premise expired too.

**The three `TODO(verify)` items from 2.2.1 are settled — omp is now installed.** v17.4.2, at `/Users/lenk/.bun/bin/omp`. That single fact is what made them answerable; every one had been blocked on having nothing to ask. Two of the three guesses were wrong, both in the quiet way where nothing errors and the feature simply never engages.

1. **Auto-compact key.** `compact.autoCompactWindow` does not exist — `omp config get` answers "Unknown setting", so the 180000 we shipped was inert and omp stayed on its own default the whole time. The real key is `compaction.thresholdTokens` ("Fixed token limit for context maintenance; overrides percentage if set", default `-1`). Proven with a `mktemp -d` fixture rather than argued from source: written nested, it reads back as `180000`; the old key still reads back as "Unknown setting". omp accepts both nested and quoted-dotted forms (`src/config/settings.ts:213`).
2. **Post-compact hook event.** The plan asked "does omp emit `session_start` on a post-compact continuation?" It does not — and does not need to, because it has a dedicated event. The extension registry (`src/extensibility/extensions/types.ts:1222-1279`) exposes `session_before_compact` → `session.compacting` → `session_compact`, the last firing after compaction settles with the resulting `compactionEntry`. Without a handler the omp side lost the *entire* post-compact chain: run cursor un-surfaced, compact pressure never reset, mid-cycle handoff silently failing to resume — the exact failure the plan named. `ukit-bridge.js` now maps `session_compact` onto the same script chain, keeping `hook_event_name: 'SessionStart'` in the payload; Claude Code reaches those scripts by the same event with `source: "compact"`, and inventing an omp-only name would mean forking the scripts this bridge exists to avoid.
3. **Base URL key.** Both omp probes in `unic-gateway.mjs` were guesses and both were wrong. `OMP_BASE_URL` does not exist anywhere in omp; its bundled provider resolver reads `ANTHROPIC_BASE_URL` for the anthropic provider. `.omp/config.yml` has no `baseUrl` at any level (`omp config get baseUrl` → "Unknown setting"; not in the settings schema). Removed both rather than leave them returning a permanent `false` — a probe that can never fire is worse than none, because it reads as coverage. Detection is unchanged and the docs' claim ("routing is decided ONLY by `ANTHROPIC_BASE_URL`") is now literally true on omp instead of approximately.

**Also confirmed against the real install**: omp's sub-agent tool *is* named `task` (`omp --help` → "task - Launch sub-agents for parallel tasks"), closing the last open question from the 2.2.1 cycle. And the adapter demonstrably loads — `omp config list` inside this repo returns `modelRoles = {"lite":"unic-lite","code":"unic-code","smart":"unic-smart","vision":"unic-vision"}`, which is our file being read by real omp.

**Four more expired one-shot guards, converted the same way as `ompCommandParity`.** `ompDocsSync` cases 3 and 6 validated "the top CHANGELOG entry" — true the day 2.2.1 shipped, false at the next release; they now locate the omp entry by version. `ompContextLayer` case 10 guarded the compact key with a `TODO(verify)` marker rather than a value; it now asserts the verified key plus the omp version it was verified against, and that the retired key stays gone. `tests/handoff/cycle4/unic-gateway.test.mjs` case 13b had **never actually run** — it was authored while the file it checks did not exist yet, so it always took its skip branch, and its unexercised regex looked for `@vision:`, which is the agent-side spelling, not the config-side one. It started running the moment TASK-003's file landed, and failed on its own typo. Worth noting that `tests/handoff/**` is excluded from `vitest.config.js`, so nothing in the suite would ever have caught it.

**Verification**: `yarn test` → **1095/1095 green** (68 files), up from 1066 — 29 of the new tests are the context-doc parity suite. `node tests/handoff/cycle4/unic-gateway.test.mjs` → all pass (run standalone; excluded from vitest). `ukit install` re-rendered the three live artifacts: root `CLAUDE.md` (252 lines), root `AGENTS.md` (261), `.omp/RULES.md` (62, up from 34).

**Released as 2.2.2** — the user authorized the bump, push and publish explicitly, and asked for the pending `TODO(verify)` work to land first.

**Still open**: the manual smoke checklist in `docs/AI_HANDOFF/tasks/TASK-008.md`. `pi.exec`'s argument shape also remains unverified — the bridge's contract is internally consistent and exercised end-to-end against a fake `pi` in `tests/hooks/ompHookBridge.test.js`, but nothing has yet observed omp actually invoking it.

## 2026-08-22 — v2.2.1: omp (Oh My Pi) full-parity adapter, Antigravity removed

**Trigger**: user asked to research integrating UKit with omp (https://omp.sh/docs) and make every UKit feature run as well there as on Claude Code. Scope locked up front via AskUserQuestion — full parity (all 5 components), a bridge-shell hook design, and `CLAUDE.md` kept as-is with `AGENTS.md` carrying the context. Later refinements: port all six agents as faithfully as possible, delete Antigravity entirely, keep `/ukit:*` output quality identical across runtimes, reach auto-compact parity, and preserve the UNIC model names. Run as a `/ukit:handoff-fullstack` cycle (C8, 9 tasks, 4 waves).

**The design decision that shaped everything: reuse omp's own discovery instead of mirroring files.** omp resolves capabilities by provider priority — `native`(100) > `omp-plugins`(90) > `claude`(80) — and dedupes by capability key, first wins. So skills and commands need no `.omp/` copy or symlink at all: omp reads `.claude/skills/` and `.claude/commands/` directly through its `claude` provider. `.omp/agents/` is the one exception and must be real files, because omp explicitly skips `.claude/agents/*.md`. The result is 11 installed files and **zero symlinks**, against four other adapters that all advertise a skills symlink. README case 7 in `tests/consistency/ompDocsSync.test.js` exists specifically to stop someone writing the omp row the same way as its neighbours.

**Hook bridge — one source of truth, two runtimes.** `.omp/hooks/pre/ukit-bridge.js` is an omp hook factory (`export default function hook(pi)`) that translates omp's events into the Claude Code hook JSON shape and then execs the **existing** 20 `.claude/hooks/*.sh`. The alternative — porting the shell hooks to JS — would have doubled the maintenance surface for every future hook fix. Auto-compact got the same treatment: `compact.agentContext.targets.omp` uses `precompact-reinject` (like `claude`), not Codex's `soft-handoff`, because omp exposes real pre-compaction events and there is nothing to work around with a state file.

**Two latent product bugs surfaced by tests written for the port, both pre-existing:**

1. **`.claude/agents/code-reviewer.md` was never installed.** It shipped as a template with no manifest item, and `autoDiscoverTemplates: false` means that is silently a no-op — UKit installed five of its six Claude agents. `git log -S` confirms no `agent-code-reviewer` id has ever existed. It went unnoticed because nothing pins the base agent set; it surfaced only because the new adapter would otherwise have shipped a *better* agent set than the one it was porting from. Both handoff Phase 4 and the sidecar diff review added in 2.1.5 tell the model to spawn an agent no installed project had.
2. **Stale `.antigravity/` links would have dangled forever.** `AUTO_PRUNE_OBSOLETE_PREFIXES` held only `.claude/skills/`, so removing the adapter stranded every pre-2.2.0 install: the paths leave the manifest that uninstall reads, and prune is the only pass that ever revisits them. Added `.antigravity/` to the prefix list — safe by construction, since prune only visits paths UKit itself recorded in `install.json` and `removeFileOrLinkOnly` refuses real directories. Also added the missing warning: the prune loop had been discarding that `false` silently, so a user who replaced a managed path with a real directory got no signal at all.

**Three places the spec lost to the code, each documented rather than silently reconciled.** TASK-007's case 5 assumed `ensureGitignore` dedupes a hand-added entry (it appends its managed block instead — pre-existing behaviour for all 13 entries); its case 6 expected `isTccProtectedPath('src/.omp/x')` to be `false` (it is `true`, deliberately, and `src/.codex/x` behaves identically — pinned as *equal to* the codex case so the test documents the shared rule rather than freezing an omp quirk). TASK-009's planner said to leave `templates/docs/PROJECT.md` alone, which is unreachable together with its own cases 1 and 5 — byte-identical mirrors that both contain `omp` require editing both.

**Antigravity removal kept its legacy cleanup.** `.antigravity/` stays TCC-protected, stays git-ignored, and is still cleaned by `ukit uninstall`, because a stale install still has the directory. `--tools=antigravity` now fails fast with a removal message instead of silently installing nothing. Historical records — `CHANGELOG` entries below the new top one, `docs/plans/`, `docs/AI_HANDOFF/archive/`, `docs/RELEASE_*` — are frozen and verified untouched; rewriting them would make the project's history lie about itself.

**Known gap, stated plainly: omp was never launched.** It is not installed on this machine. Every omp assertion is against the generated `.omp/` tree and the bridge module's shape; the packed-tarball test proves `templates/.omp/**` publishes, not that omp loads it. Three `TODO(verify)` items remain — whether omp emits `session_start` on a post-compact continuation (highest value; its silent failure is the one the plan calls out by name), omp's real base-URL key, and omp's real auto-compact-window key. The post-cycle manual smoke checklist is recorded in `docs/AI_HANDOFF/tasks/TASK-008.md`.

**Phase 4 review found three more, two of them real defects in this release's own work.** Three `code-reviewer` agents ran in parallel over disjoint slices (omp templates / src wiring / tests + docs); the templates slice came back clean.

1. **Deselecting omp orphaned its six agent files.** `managedPaths` listed `.omp/agents` as one entry, copying Codex's `.codex/agents` — but Codex's is a symlink and omp's is a real directory of real files. `removeFileOrLinkOnly` refuses real directories, so removal deleted nothing while the metadata pass still stripped all six from `install.json`: files left on disk, permanently untracked, under a warning written for an unrelated case. Now listed individually, matching `uninstall.js` 1:1, with a regression test.
2. **The `--tools=antigravity` test was passing vacuously.** It asserted on a `tmpDir` the pipeline had never been pointed at, so the "no partial write" half held trivially. It now runs the real `bin/ukit` and checks exit code, stderr text, absence of a stack frame, and that not even `.claude/` was written.
3. **The plan's own Antigravity allowlist was built from a blind `grep`.** Running §6's acceptance criterion turned up 16 files, not 8 — because `grep` in this shell is a ripgrep-backed function that skips dot-directories, so `templates/.claude/` and `templates/.codex/` were invisible when the plan was written. Three of the extras are genuine retention and joined the allowlist. **Three were stale user-facing copy that shipped into every user's project**: the `/ukit:handoff-{create,implement,review}` commands offered "Claude Code / Codex / **Antigravity** / Kilo / OpenCode", and `AGENTS.md` / `.codex/README.md` said "(and Antigravity when installed)" — a removal that claimed to be complete while still advertising the removed tool in the workspace's own instructions. All rewritten to name omp. The test now walks the tree itself rather than shelling out, so a shell configuration can never hide a file from it again; PLAN.md §4/§6 amended 8 → 11 with the reason recorded, per the plan's own instruction to update the allowlist rather than delete a retention site.

**Files changed**: 75 files, +7770/-336 across four wave commits (`bf9f0cb`, `f5bcd6c`, `86d9cef`, `124e9c1`) on top of the plan commit `d94d99c`, plus the Phase 4 review-fix commit.

**Verification**: `yarn test` 1066/1066 across 67 files (three cases added during review); `yarn test:artifact` 7/7; `yarn release:verify` all checks passed with the packed artifact reporting `"version": "2.2.1"`. No publish and no push performed — those remain separate actions pending explicit confirmation.

## 2026-08-19 — v2.1.5: closed local-build's missing verification gate, added non-blocking sidecar diff review

**Trigger**: user reported their `unic-code` backend was swapped to a weaker model ("mimo2.5") that codes adequately but misses edge cases and produces more silly bugs, and asked for higher output quality without added wait time. They explicitly rejected the two options that already exist but only inside the opt-in `docs/AI_HANDOFF` flow (pre-work todo lists, post-work review) and asked whether something like parallel execution could get the same effect in the daily flow.

**Design decision — deterministic gate change (zero added latency) + non-blocking background review, kept as two separate mechanisms.** `orchestration.contracts` in `src/index/taskRouting.js` is real enforced routing logic, not documentation: `local-build` was the one multi-step contract whose `completionRule` was still `require-write` while `shared-edit`/`find-cause`/`map-impact` already required `require-write-and-verification` — exactly the daily-flow lane a weaker executor hits most and where an unverified "looks right" edit slips through hardest. Changed `local-build.completionRule` to `require-write-and-verification` and its `completionEvidence` to include `verification-evidence`, mirrored in `src/core/runtimeConfig.js` and both `config.json` copies — this part costs nothing extra in wall-clock time since verification was already expected to happen, just not gated on.

**Second mechanism, additive**: both `local-build` and `shared-edit` now carry `postEditReviewPolicy: 'sidecar-non-blocking'`, surfaced through `taskRouting.js`'s `buildRouteSummary()` as `routeSummary.postEditReview` (`{ policy, agent: 'code-reviewer', reviewTargetType: 'diff' }`) and a `review=code-reviewer(diff)` segment in `routeSummary.line`. This is deliberately kept separate from `deriveDelegationRecommendation()` (whole-task delegation) — a different concept entirely, a post-edit second opinion after evidence already exists, not a routing choice for who does the main work. Reused the existing `handoff.reviewer.mustDifferFromExecutor` precedent to pick `unic-smart` as the review model over the weak `unic-code` executor: running in the background means a stronger/slower model doesn't cost the user any wait time.

**New `code-reviewer` mode**: `REVIEW_TARGET_TYPE=diff` added to `templates/.claude/agents/code-reviewer.md` (mirrored byte-identically to `.claude/agents/code-reviewer.md`) — no task file, no executor report, no model-isolation check, just `git diff` + the same Correctness/Regression/Safety/Performance/Maintainability lenses as Code Review, output capped at `STATUS: clean | issues-found` + short findings, explicitly advisory and never blocking. `templates/CLAUDE.md` and this repo's own rendered `CLAUDE.md` both got a new "Post-Edit Sidecar Review (internal)" section instructing the agent to launch it via the Agent tool with `run_in_background: true` only after write + verification evidence already exist, and to never reopen or delay a reported completion on its findings.

**New config fields**: `subagents.diffReviewEnabled` / `diffReviewAgent` / `diffReviewModel` (`true` / `code-reviewer` / `unic-smart`) in both `.ukit/storage/config.json` and `templates/ukit/storage/config.json`.

**Verified against existing tests before editing**: grepped `tests/index/taskRouting.test.js` and `tests/core/runtimeConfig.test.js` first — no existing assertion pinned `local-build.completionRule` to the old value or asserted an exact `routeSummary.line` string, so the contract change and new segment could not silently break anything already locked in. Extended both files' `local-build`/`shared-edit` cases with new assertions for `postEditReview` shape and the new `completionEvidence`/`continuationState` requirement, plus new `runtimeConfig.test.js` assertions for the new config fields.

**Files changed**: `src/index/taskRouting.js`, `src/core/runtimeConfig.js`, `.ukit/storage/config.json`, `templates/ukit/storage/config.json`, `templates/.claude/agents/code-reviewer.md`, `.claude/agents/code-reviewer.md`, `templates/CLAUDE.md`, `CLAUDE.md`, `package.json` (2.1.4 → 2.1.5), `tests/index/taskRouting.test.js`, `tests/core/runtimeConfig.test.js`, `tests/core/packageVersion.test.js`, `CHANGELOG.md`.

**Verification**: full suite 948/948 across 62 files (`yarn vitest run`); `yarn release:verify` — artifact smoke, core suite, and `npm pack --dry-run` all passed. No publish/push performed — those remain separate actions pending explicit confirmation.

## 2026-08-19 — Killed the config-vs-docs drift class, and gave it a test that runs

**Trigger**: user's hunch — "vẫn còn thiếu gì đó". It was correct, and the thing missing was not a feature.

**The symptom.** `handoff.maxParallelAgents` was 12 in `.ukit/storage/config.json`, while eight doc lines across ten files still said `default **10**` — plus `docs/STATUS.md`, which claimed the value was 10. This was the *second* occurrence: STATUS item 3 recorded a hand-sync of `3 → 10`, then the bump to 12 re-broke every one of those lines.

**The cause, and why the obvious fix was wrong.** The number was hand-copied into prose that already said "read from `.ukit/storage/config.json`". Initial instinct was to deduplicate `handoff-fullstack.md`, which copies 57% (248/434) of the three standalone commands verbatim — I had to make each edit twice. But the token argument for that refactor was wrong and I retracted it: a slash command loads only the invoked file, so the duplication costs **zero** runtime tokens. Refactoring would have bought nothing measurable while breaking the user's stated constraint that UKit stay "1 bộ, không quá rời" — `fullstack` is their default path and must stay self-contained and one-shot. So: duplication kept, drift made impossible instead.

**Fix.** Deleted the restated number from all 8 lines; each already pointed at the config key, so the value now has exactly one home. `docs/AI_HANDOFF/archive/` left untouched as historical record.

**The real gap.** `grep` found *no* test, script, or `src/` file touching `maxParallelAgents` — and worse, `vitest.config.js` excludes `tests/handoff/**` entirely, so the existing handoff policy tests collect **0 files** under `yarn test`. The "active ↔ template must be byte-identical" rule, stated in both `CLAUDE.md` and `STATUS.md`, had zero automated enforcement; today it was still being checked by hand.

**Guard**: new `tests/consistency/configDocsSync.test.js`, placed where vitest actually collects it. Three invariants — template/active byte-parity for the 64 `.md` files without `{{ }}` variables (the 2 that differ, `session-start.md` and `delivery/SKILL.md`, differ only by rendered variables); `handoff` config parity between the two `config.json` copies (compared by value, since key *order* differs and is not meaningful); and no doc restating a numeric `handoff.*` default that contradicts config, in either English or Vietnamese.

**Verified RED before green**: re-injected both bugs, got 3 failures with the precise message `handoff-review.md: says 10, config says 12`, then restored. Full suite **948/948 across 62 files** (was 875/61).

**Autonomy check, no change needed.** Audited the question windows against the user's preference (fullstack + implement one-shot; create + review may ask): current state already matches. `fullstack` keeps its conditional P0 window — the one place it may ask — which the user confirmed they want for getting the plan right before 30 minutes of unattended work.

## 2026-08-18 — C7 wave 1 reviewed: three tasks, three findings, one fix round

**Trigger**: `/ukit:handoff-review` on the three `pending_review` tasks from wave 1 (commit `dd1abff`).

**Review shape**: three `code-reviewer` subagents in parallel on `claude-opus-5`; executor was `unic-code (claude-sonnet)`, so model isolation held. Each re-ran its own task's Verification Commands rather than trusting the pasted output — all three re-runs passed, and all three still came back `changes_requested`. That is the gate working: green tests were never the question.

**What the reviewers caught, and none of it was style.**

- **TASK-001 — the optimisation was a pessimisation.** The worktree early-exit guard spawned `node -e` unconditionally on all three PreToolUse matchers plus UserPromptSubmit. Measured 53ms → 124ms per main-tree call: it cost more than the worktree case it saved. Fixed with a bash `case "$INPUT" in *".worktrees/"*)` pre-check gating the node block, so the main tree never pays.
- **TASK-002 — two ways to corrupt the repo.** `node_modules` in a provisioned worktree is a *symlink*, which `.gitignore`'s `node_modules/` does not match, so it showed as untracked and the orchestrator's `git add -A` would have committed an absolute machine-local symlink; now hidden via the worktree's own `.git/info/exclude`. And the unconditional `cpSync` of `.claude/` overwrote `.claude/commands/ukit/handoff-fullstack.md` — the single git-tracked file under a directory that is otherwise a gitignored dev mirror; now skipped via `git ls-files`.
- **TASK-003 — a citation with nothing behind it.** `code-reviewer.md` told reviewers a wave-boundary full `yarn test` regression net existed in RULES.md's test-selection policy. It did not, in either mirror. Since the reconciliation made TASK-005 a reader of RULES.md rather than a writer, nothing downstream would have healed it, and the narrowed per-task scope would have shipped with no compensating full run. The paragraph is now written into both mirrors with a non-vacuous regression test.

**One fix round was enough** (`6f72c09`): three `feature-implementer` agents in parallel on disjoint files, in the main tree rather than worktrees — using the worktree provisioner to fix the worktree provisioner is not a risk worth taking. Re-review returned `approved_minor` on all three, no blocking findings.

**The cycle-boundary full run earned its keep immediately.** 874/875, one failure: `packageArtifact.test.js` unpacked budget, 5,423,206 vs a 5,420,000 ceiling — the new `provision-worktree.mjs` plus mirrors put it 3,206 bytes over. Raised to 1,760,000 / 5,460,000 following the file's own convention of a documenting `+` bullet per wave; packed had 8,726 bytes left, which this release's CHANGELOG entry would have eaten. 875/875 green, then pushed (6 commits, `71faf12..0cfb24b`).

**Still open**: TASK-004 stays `blocked` — environment, not code. Its quiet-box gate (1-min load < 2.0) failed 3/3 retries at loads 4.40 / 5.91 / 4.65, sourced to chronic desktop load rather than the handoff run. The harness and its 10/10 stub tests are green; only the once-only real measurement is withheld so it is not burned on a run the task's own gate would reject. TASK-005 (wave 2) is `ready` but held on that number.

## 2026-08-18 — hard cap 160k → 220k, auto-compact window 150k → 180k

**Trigger**: user asked to raise the auto-compact cap, saying "160k nó bắt tôi compact liên tục" and, after several rounds, "coi như còn 40k làm việc".

**I pushed back three times, and was wrong on the premise.** I argued 220000 would be inert because `context-hardcap-gate.sh:107` only blocks at `estimatedTotalTokens >= hardCapTokens`, and `2026-08-16` above records `220_000` doing exactly that on a 200k window. The user then said their models are mostly **256k**, on which 220000 sits below the ceiling and the gate fires normally. The `2026-08-16` entry stays valid for 200k models; it was never a universal rule.

**The part of the pushback that was right, and got acted on.** `hardCapTokens` is not what makes the user compact often — `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` is. Live `compact-pressure.json` read `estimatedTotalTokens: 11519` in a heavy session, confirming defect #3 from `2026-08-16` (the estimator undercounts badly, so the cap rarely fires at all). So both knobs moved: cap 220000, window 180000, leaving the 40k of working room the user asked for. Invariant `autoCompactWindow < hardCapTokens` holds and is still locked by `tests/core/autoCompactWindow.test.js`.

**Applied**: both `config.json` (live + template), both `settings.json`, both `context-hardcap-gate.sh` and `context-window-guard.sh` (fallback `160_000` → `220_000`), both `compact-threshold.mjs`, both `RULES.md`, both `_help` strings. All seven mirror pairs verified byte-identical; configs verified semantically.

**Test rebased, not loosened**: `tests/hooks/contextWindowGuard.test.js:119-124` locked the old default and its fixture was sized to 93% of 160k, so it went silent rather than failing loudly. Fixture scaled to ~205k tokens and the assertion moved to `220,000 cap` — it still tests the fallback it was written for. Full suite 874/874 green.

**Cycle C7 impact**: this was planned as TASK-005's edit E5. Applied out of cycle, so the C7 plan set was reconciled the same day for handoff to a fresh executor — banners alone were not enough, because the task still carried assertions that would now *fail* (case 14 demanded the `160_000` fallbacks that no longer exist, case 13 flagged the deliberate "model 200k thì hạ xuống 160000" guidance as stale prose) and a whole E5 section still narrating the retracted 200k/150000 story.

Reconciled: TASK-005 went from 5 edits / 19 cases to **4 edits (E1–E4) / 17 cases**, with cases 12–17 rewritten as WS5 regression guards (GREEN on arrival, no RED state) and its two verification gates re-pointed at the landed values — both executed against the live repo and passing. It no longer edits `RULES.md` or any `compact.*` key, so TASK-003 is now the sole writer of `RULES.md`. PLAN §2 (WS5 row + collision table), §3 D8 (rewritten around the landed state; the 200k premise retracted), §4 (five WS5 rows), §6 A17/A18, and the self-audit were corrected to match; INDEX/ACTIVE carry the note. Review-log sections left as-is — they are the audit trail of what was believed at the time.

## 2026-08-16 — v2.1.3: auto-compact never fired because UKit blocked it first

**Trigger**: user asked why `/compact` runs automatically in the VSCode extension but never in the terminal — "Có tính năng đó thì tiết kiệm thời gian cho tôi khá lớn. Research kỹ kỹ đi."

**Root cause: us.** `context-hardcap-gate.sh` blocks Edit/Write/Bash at 160,000 tokens = 80% of a 200k window. Claude Code's auto-compact fires near the real window limit (~90–95%). The gate freezes the session first → the agent cannot call tools → the transcript stops growing → the auto-compact threshold is never reached. Deadlock; the only exit is a human typing `/compact`. The extension differs only because a different session/window shape reaches its threshold before ours.

**Correction to something I told the user earlier.** I had said "no hook can call `/compact`, so you must type it manually." First clause true, conclusion wrong — the client auto-compacts on its own if UKit doesn't block it first. The fix is not to invoke `/compact`, it is to stop standing in front of it.

**Fix**: `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = "150000"` + `autoCompactEnabled: true` in default settings. 150k < 160k, so compaction fires 10k tokens before the gate. The 2.1.2 grace window stays as backstop rather than the normal path.

**Rejected**: tmux `send-keys` and AppleScript keystroke injection to type `/compact`. Both race with the running turn, AppleScript needs accessibility permissions, and no tmux is installed here (only `/usr/bin/screen`). The officially supported env var does the job with none of that.

**Kept**: the 160k ceiling. At ~168k on a 200k window an unconditional bypass risks `input exceeds context window`, where `/compact` itself fails because compaction must resend the transcript — the 2.0.4 failure.

**Verification**: 6 new cases in `tests/core/autoCompactWindow.test.js` pin the ordering invariant so the two numbers can't drift apart silently. Manifest check confirms `claude-settings-json` is `overwrite_with_backup`, so existing installs actually receive the fix on reinstall rather than keeping a stale settings file.

**Landed under the failure being fixed**: the session was at ~195k/126% of cap while writing this. Applied the grace-window doctrine — committed the core settings fix alone (`efa16db`), told the user plainly what was left, and finished the release after they compacted.

## 2026-08-16 — v2.1.2: hard-cap gate grace window — 2.1.0 patched the wrong hook

**Trigger**: user sent a screenshot from another project where the agent still stopped mid-cycle to demand `/compact` — context ~168,695 tokens, run frozen at S3a. Their words: "Sao tôi vẫn còn bị vậy nè", then "nó không tự auto compact".

**My error in 2.1.0, stated plainly.** I made `context-window-guard.sh` run-cursor aware and called the mid-run halt fixed. That hook is UserPromptSubmit and purely advisory. The thing actually freezing the session is `context-hardcap-gate.sh` — a *different* hook, PreToolUse, `exit 2`, refusing Edit/Write/Bash/MultiEdit/NotebookEdit once `estimatedTotalTokens >= 160000`, with "No advisory bypass, no exceptions" written into its own header and zero references to `RUN.md`. The screenshot named it correctly ("hard-cap gate chặn mọi Edit/Write/Bash giữa chừng"); I had grepped the wrong file.

**Why not just exempt runs.** At 168k on a 200k window there is ~31k headroom, and a wave of subagent reports eats that. Unconditional bypass risks `input exceeds the context window`, where `/compact` itself fails because compaction must resend the transcript — the exact 2.0.4 failure. A clean block is better than an unrecoverable session, so the ceiling had to survive. Offered the user three options; they chose the grace window.

**Design**: while `RUN.md` shows `Phase:` != `done`, the gate allows `compact.hardCapGraceCalls` (default 10) further calls with a landing directive (finish edit → commit → cursor → push; no new work, no new files, no agents), then blocks exactly as before. Budget is per over-cap **episode**: it resets only when the estimate actually drops, never on cursor advance — otherwise a long run mints itself unlimited grace and the ceiling is decorative. That's the case `does not top the budget up when only the cursor advances` pins.

**On "nó không tự auto compact"**: correct and not fixable from here — `/compact` is client-only, no hook can invoke it (already documented in 2.0.4). Best available is land-in-grace → user or Claude Code's own auto-compact runs `/compact` → `handoff-resume.sh` replays the cursor. Told the user to enable auto-compact in `/config`.

**Test harness note**: first run of the new suite showed 7 failures all reading "internal error, failing open" — the sandbox copied only `compact-threshold.mjs`, which imports sibling `token-utils.mjs`. Harness bug, not hook bug; fixed by `cpSync` of the whole runtime dir. Worth remembering that this gate fails open by design, so a broken sandbox looks exactly like a passing gate.

**Verification**: 12/12 new cases; the no-run block case genuinely went 0 → 2 after the fix, so the suite is not vacuous.

## 2026-08-16 — v2.1.0: handoff autonomy wave — fullstack runs one-shot

**Trigger**: user reported `/ukit:handoff-fullstack` and `/ukit:handoff-implement` had become slow and question-heavy — five concrete complaints: too many questions during implementation, the run stopping mid-task to demand `/compact`, no true end-to-end one-shot across cycles, the final `git push` waiting on a confirmation while they were away, and tasks serialized so tightly that one task stretched to two days. Their goal statement: "Fullstack là 1 phát ăn ngay… tận dụng tính năng chạy song song."

**Root cause was six separate things, not one.** (1) Six explicit STOP points across the pipeline commands. (2) `context-window-guard.sh`'s v2.0.6 directive text, which correctly told the agent to stop and ask for `/compact` — but had no notion of an unfinished run, so it fired mid-wave. (3) `Bash(git push:*)` sat in the settings `ask` list, a guaranteed halt at the last step of every run. (4) Verbose subagent reports injected back into the orchestrator on completion, which is what actually exhausted the 200k window and produced the compact demands in the first place. (5) The planner defensively chaining `Dependencies` on tasks that were genuinely independent, collapsing wave width to ~1. (6) ~480ms/call of hook overhead, paid on every Bash/Edit/Write in every parallel subagent.

**Design decision — remove the human-question stops, keep every quality gate.** The user was explicit that output quality matters ("KẾT QUẢ ĐẦU RA QUAN TRỌNG. test kỹ và plan kỹ"). So TDD RED→GREEN, reviewer≠executor model isolation, and verification re-run all survived untouched; what changed is that failures now route into an auto-fix loop instead of into a question. Plan review dropped 3 rounds → 2, and that reduction was paid back deliberately with the planner's new Grounding rules (every path and command must be real) and 12-point Self-Audit, including "could every listed test pass against an empty implementation?".

**Context handled structurally rather than by raising caps**, since the user's window is 200k: executor returns capped at 10 lines, reviewer at 6, and each wave boundary collapses to one line per task in working memory. Requesting `/compact` is now allowed only in the Final Report, at a cycle boundary — the user explicitly accepts (even mandates) that, and explicitly rejects mid-task stops.

**Resume path**: `docs/AI_HANDOFF/RUN.md` carries `Phase`/`Cursor`/`Next`; the new `handoff-resume.sh` SessionStart hook replays it as a banner (with extra lines when `source: compact`), and the context guard grew a run-aware branch that says shed-and-continue instead of stop. Both advisory, both always exit 0.

**Scope**: 4 command templates, 3 agents, 2 hooks changed + 1 new hook and its manifest entry, `handoff.autonomy` config block, settings permission change. `git push --force` and `--force-with-lease` deliberately left in `deny` — `deny` beats `allow`, so the autonomy change cannot reach history rewriting.

**Verification**: hook syntax, JSON validity, three resume-hook states (missing / `Phase: done` / active), both context-guard branches, and an old-vs-new `handoff-model-guard.sh` equivalence sweep across 6 payloads — all MATCH, confirming the new bash fast path only skips work, never a block (67ms → 38ms measured). `yarn test` 856/856 across 59 files.

**Version call**: user offered "2.1.1 if the patch is large, 2.0.8 if weak". Shipped as **2.1.0** — this is a minor-level behavior change, and 2.1.1 would skip 2.1.0 for no reason. `tests/core/packageVersion.test.js` also had to drop its `startsWith('2.0.')` assertion to `'2.'`, which would otherwise have failed on any 2.1.x.

## 2026-08-11 — v2.0.5: model IDs to Claude 5; worktree cleanup

**Action**: user confirmed the current models are `claude-sonnet-5` / `claude-opus-5` and delegated the call, clearing the item deferred in 2.0.4.

**Scope decision — the reason the raw grep count was misleading.** A whole-disk scan found 458 occurrences across 93 files, but most were not editable surfaces: `.ukit/storage/cache/tee/*.log` (91 in one log alone), `.ukit/storage/backups/**` and `.claude/ukit/.ukit/backups/**`, the leftover worktree, plus `docs/AI_HANDOFF/archive/**`, `docs/plans/**` and `docs/WORKLOG.md`. Backups and archived handoff cycles record which model actually ran at the time — rewriting them would falsify the record, and the backups exist precisely to preserve prior bytes. Edited only the 15 live files: 54 replacements across `src/core/runtimeConfig.js`, both `config.json` copies, both `.codex/settings.json` copies, both `handoff-planner.md` copies, and the 8 test files pinning the strings. `claude-haiku-4-5` left as-is — Haiku 4.5 is still current, so the `lite` tier never needed changing.

**Cleanup**: removed the merged leftover worktree `.claude/worktrees/fervent-nightingale-f049d3` — verified first that it had no uncommitted changes, no commits absent from `main`, and that its branch was already merged. Left `~/.codex/worktrees/f65b/UKit` alone: it belongs to Codex Desktop, and removing another tool's worktree could destroy in-progress work.

**Verification**: `yarn test` 853/853 (59 files) after the replacement; `yarn release:verify` all checks passed.

## 2026-08-11 — v2.0.4: context-window overflow diagnosed; vision gate found unsatisfiable

**Trigger**: user hit `Your input exceeds the context window of this model` repeatedly on the BAGen project — twice in one screenshot, with `/compact` failing in between, `22 background tasks` running and auto mode on. Their own hypothesis ("có thể là subagent bị chứ không phải agent chính bị") turned out to be correct.

**Diagnosis (five separate defects, all real)**: (1) `context-hardcap-gate.sh` is `PreToolUse`, but the rejection happens when the request is *sent* — there is no tool call to gate, so the v2.0.2 cap could never fire on this failure mode; `UserPromptSubmit` is the only event early enough. (2) `hardCapTokens` defaulted to `220_000`, above a 200k window, so even a correctly-placed gate was unreachable. (3) Only three modules advance `estimatedTotalTokens`, none of which observe `Read` results, images, or returned subagent reports — the tracked number drifts furthest below reality on exactly the sessions that overflow. (4) `compact-pressure.json` is one project-level file (`src/core/runtimePaths.js:18`) with no session or agent key, structurally incapable of modelling 22 concurrent windows. (5) `/compact` failed because compaction must itself send the transcript, and running teammates keep re-filling context behind it.

**Fixed**: new `context-window-guard.sh` (UserPromptSubmit, **advisory only, always exits 0** — blocking here would strand the user precisely when they can no longer type their way out); `hardCapTokens` 220k → 160k; `handoff.maxParallelAgents` (default 3, the user's own suggestion) now batches handoff waves; `ukit update` runs `ukit install` in the current project via a **child process** on the newly installed global bin, since the running process still holds the old module graph after `npm install -g`.

**Calibration, not guesswork**: whole-file transcript size massively overestimates (a real 5.8 MB / 2843-line file with 5 compact boundaries reads 1,444,439 tokens); counting only content after the last `compact_boundary` gives 145,510. Run live against this very session the guard read **157,952 tokens = 99% of the new 160k cap**, matching where the API actually started rejecting. Hook runtime 0.05s.

**Bug 13 — found only because a subagent refused an instruction.** The vision gate hard-blocks `Edit`/`Write` until a `ukit-vision-analyst` receipt exists, and accepted one only on an exact match against a hardcoded, stale model ID. I relayed the hook's own instruction telling the analyst to self-report that string; it refused, correctly, stating it was running a different model and that no instruction can authorize falsifying that field. That refusal is the proof the gate was unsatisfiable: an honest agent can never clear it, so one pasted screenshot bricked editing for a whole session on every non-UNIC project, escapable only by hand-deleting a gitignored marker. Fixed by standing the gate down entirely off the UNIC gateway (where Claude reads images natively and there is nothing to enforce) and matching `unic-vision` by capability rather than version string; `null` detection still enforces, so breaking one gitignored file is not a bypass. Red-run confirmed: OLD exit=2 (blocked), NEW exit=0.

**Fifth dev-mirror divergence found**: `src/core/compact/threshold.js` (959 lines) contains zero occurrences of `hardCap`, while `templates/.claude/ukit/runtime/compact-threshold.mjs` (1070 lines) has four. Noted, not yet fixed.

**Deferred, needs the user's call**: 51 stale model IDs (`claude-sonnet-4-6` / `claude-opus-4-6`) across the repo, including `orchestration.modelTiers.vision.fallbackModel` which `route-task.mjs:114-116` still legitimately consumes for model *selection*. Orthogonal to this wave, and ~15 test assertions pin the exact strings, so the correct replacement targets must be confirmed rather than guessed.

**Verification**: `yarn test` 853/853 (59 files); `yarn release:verify` all checks passed. Package budget raised in `tests/integration/packageArtifact.test.js` for the one intentional new hook (packed 1,699,791 had only 209 bytes of headroom — this release's own changelog entry would have broken it).

## 2026-08-11 — post-2.0.3 review: root cause of the dev-mirror bug class

**Finding (likely root cause, not yet fixed)**: UKit's own index cannot see UKit's own shipped assets. `SOURCE_DIRS` in `src/index/buildIndex.js` lists only `src`/`tests`/`test`/`specs`/`spec`/`__tests__`/`manifests`, and `resolveScanRoots()` falls back to the whole repo *only if none of them exist*. With `src`, `tests` and `manifests` all present, the walk never reaches `templates/`, `docs/`, `scripts/` or `bin/`. Measured: `.cache/index/files.json` holds 136 files (tests 73, src 62, manifests 1); `templates/.claude` indexed 0 of 303; 288 code files repo-wide are never indexed. Not staleness — `yarn index:build` reported `reused: 135, parsed: 0` and coverage was identical after a rebuild. Querying a shipped skill by its own name (`project-learning`) returns only `src/` files, with no signal that the templates tree is out of scope. CLAUDE.md mandates an Index-First Loop, so the AI is routed to `src/` and the live `.claude/` mirror, and never learns that `templates/.claude/` is the thing that actually ships. That is the same blind spot behind all three dev-mirror bugs (2.0.2 hooks, 2.0.0 Pattern Learning, 2.0.0 Interfaces). Compounded by tooling: `grep` in this shell is a ugrep wrapper with `--ignore-files`, and `templates/.gitignore:50` contains `.claude/`, so recursive greps under `templates/` silently return nothing.

**Fixed**: four handoff command docs claimed "a hook blocks the write without it" about the `## Planner Report` footer. Verified false earlier this session — the footerless PLAN.md write is allowed; what the hook blocks is task-file creation, and the push guard re-validates final content. Corrected in `.claude/commands/ukit/handoff-{create,fullstack}.md` and both `templates/` counterparts.

**Verification**: `yarn test` 818/818 (57 files); `yarn release:verify` all checks passed.

**Fixed (same day, follow-up)**: replaced the `SOURCE_DIRS` allowlist with project-wide discovery scoped by the project's own git ignore rules. Chose that over widening the allowlist or adding a config key because end users only ever run `ukit install` — a knob nobody turns is not a fix. Measured before committing: on this repo 136 → 442 files (185 `templates/.claude`, all 17 hooks via the new `.sh` extension, local `.claude` mirror correctly down to its 1 tracked file); on `InspectPro` (43k tracked files, no top-level `src`/`tests`, so already falling back to a full-root walk) 3410 → 1617 files and 131ms → 95ms, because it committed `node_modules` and only the ignore-aware path drops it. None of the five real projects checked has a top-level `src`/`tests`, so the allowlist never helped any of them — it only ever hurt repos like UKit's own that happen to have one. Also found and fixed a **fourth** dev-mirror instance in the same change: `templates/.claude/ukit/index/lib/index-core.mjs` is a hand-maintained 104KB copy of the index engine and is the copy installed projects actually run, with no generator script and no parity test — a fix in `src/` alone would have reached no user. `tests/index/scanScope.test.js` now guards both; verified genuine by swapping the old logic back in and watching 4 of its 5 tests go red.

**Verification (follow-up)**: `yarn test` 823/823 (58 files); `yarn release:verify` all checks passed; dogfooded a real `ukit install` into a fresh `app/` + `packages/` + `tests/` project — both code dirs indexed, zero `.claude` scaffolding leaked.

## 2026-08-11 — v2.0.0 dogfood review: two shipped-dead features found

**Action**: The systematic v2.0.0 review that the earlier hard-cap work never got to. Method was the one that caught the 2.0.2 bug — install into a scratch project and run the new surfaces for real, rather than reading the diff.

**Bug: Project Pattern Learning was unreachable for every user.** `ukit memory list --pending` / `approve` / `reject` all shipped and all work, but nothing could ever create a candidate. `proposePatternCandidate()` had zero production callers (only tests and the plan doc), there was no `ukit memory propose`, and the `project-learning` skill instructed the AI to import the function from `src/core/memory/store.js` — UKit's own source, which does not exist in an installed project. Fixed by adding the `propose` subcommand and repointing the skill at it. Confirmed the pre-fix state empirically by calling the published 2.0.2 `runMemory` directly: `Unknown memory subcommand: propose`.

**Bug: the handoff Interfaces block never shipped.** `Consumes`/`Produces` went into the repo's `docs/AI_HANDOFF/RULES.md` and `tasks/_TEMPLATE.md` but not into `templates/docs/AI_HANDOFF/`. Diff between the two pairs was *exactly and only* the missing feature, so the fix was a clean transplant. Same dev-mirror divergence class as the 2.0.2 hooks — third instance now.

**Checked and cleared (not bugs)**: `runHygiene()` genuinely wired (`store.js:221`, via `persistProjectMemoryWithHygiene`); `yarn skill:audit` works; `REVIEW_TARGET_TYPE` present in the shipped agent; the 3 deleted barrel files have no importers and all 62 `src/` modules smoke-import clean; `.DS_Store` is tracked in `templates/` but excluded from the tarball; the 96 template files "missing" from the live mirror are pack-gated skills on a `core`-only repo; the 2 mirrored `.md` files that differ contain only unrendered template variables.

**Downgraded to UX smell, not a bug**: `ukit doctor --skills` profiles `pathConfig.templatesRoot`, so in a user project it reports on UKit's bundled templates — listing skills the project does not have (`docs-manager`, `frontend-vue`, `postgres`) and omitting ones it does. That matches the 2.0.0 changelog's own wording ("every `templates/.claude/skills/*/SKILL.md`") and is advisory-only, never affecting exit code.

## 2026-08-11 — v2.0.2: hard cap would have shipped dead; caught by scratch-project install

**Action**: Post-fix dogfood of the 220k hard cap into an empty project, before release.

**Bug found (would have made the whole feature a no-op for every user)**: both new hooks were wired into `settings.json` but had no entry in `manifests/platform.full.yaml`, so `ukit install` never copied them — real installs got `settings.json` referencing scripts that do not exist. The repo's own `.claude/` tree is a hand-maintained dev mirror, so the gate worked locally and all 812 tests stayed green. Install count went 224 → 226 after adding `hook-context-hardcap-gate` (requires `ukit-runtime-compact-threshold-script`) and `hook-reset-compact-pressure` (`requires: []`, matching the convention of other dependency-free bash hooks).

**Guard added**: `tests/manifest/settingsHookCoverage.test.js` — fails if a hook is wired in template `settings.json` without a manifest entry, if a manifest hook's `sourceTemplate` is missing from disk, or if the live dev mirror and template `settings.json` disagree on hooks. Verified it actually catches the bug by re-running its logic against a simulated pre-fix manifest (reported both missing hooks) rather than trusting a green run.

**Also swept**: every file under `templates/` on disk vs. git-tracked — only `.DS_Store` untracked (correct, and confirmed absent from the tarball). No other template file was at risk of the same "present locally, missing from the artifact" failure.

**Release**: version 2.0.2, `tests/core/packageVersion.test.js` pin updated, CHANGELOG entries added for 2.0.2 and for 2.0.1 (which had shipped with no changelog entry at all).

**Verification**: `yarn test` 815/815 (57 files, +3 from the new guard); `yarn release:verify` all checks passed; `npm pack --dry-run` → `@ngockhoale/ukit@2.0.2`, packed 1,691,071 / unpacked 5,304,855, 413 files, both hooks confirmed present in the tarball.

## 2026-08-11 — Absolute compact hard cap (220k) + 6 bug fixes found reviewing it

**Action**: Added a new absolute context ceiling that hard-blocks instead of advising, then reviewed the whole change for bugs before shipping. The existing soft/hard advisory phases (50k/80k) were deliberately left untouched — this is a new, separate mark.

**Feature**:
- `compact.hardCapTokens` (220000) + `compact.hardCapBlock` (true) in `.ukit/storage/config.json` + templates mirror, with Vietnamese doc strings.
- `.claude/hooks/context-hardcap-gate.sh` (new): PreToolUse gate on `Edit|Write|Bash`, exits 2 once `estimatedTotalTokens >= hardCapTokens`. Read/Grep/Glob stay open so the agent can still explain the block — only the user can invoke real compaction.
- `compact-threshold.mjs`: `isHardCapExceeded()` + `resetCompactPressureState()`; the cap reads straight from config rather than deriving from `hardThreshold`, so raising the advisory threshold can never silently raise the ceiling.
- `reinject-context.mjs` (PreCompact): resets the pressure tracker, since that hook is the only reliable signal context actually shrank.

**Bugs found and fixed during review** (2 critical):
- *Critical* — `compact-pressure.json` is one per-project file whose `sessionTokens` only ever accumulates, so it would eventually cross 220k and permanently block Edit/Write/Bash in every future session even with tiny context. Because the gate covers Bash, the documented remedies could not run: a permanent brick. Fixed with `.claude/hooks/reset-compact-pressure.sh` (SessionStart), which also gives the gate a guaranteed escape hatch.
- *Critical* — the PreCompact reset sat after the promptCache early-`return`, so a cache hit skipped it and left the gate tripped forever. Moved to immediately after the pressure read.
- The gate compared `tool_name` exactly while the `settings.json` matcher is a regex (`Edit|Write` also matches `NotebookEdit`/`MultiEdit`), so those slipped through a hook that had already fired. Now an explicit `GATED_TOOLS` set.
- `stats.thresholdHits`/`hardHits` were wiped by the reset; downstream writes now build on the zeroed state and keep their increments.
- Cap decoupled from `hardThreshold`; remedy lines in the block message spelled out.
- Two self-inflicted test regressions: `reinject-context.mjs` over-keyed its prompt cache on the live pressure value even when the threshold plan was inactive (where it cannot affect output), so the new reset made every run a cache miss — now keyed only when active. `packageArtifact.test.js` limits raised for the two new hook files; the packed limit had just 254 bytes of headroom left, so both got real room.

**Verification**:
- `yarn test` — 812/812 passed, 56/56 files
- gate blocking, tool coverage, SessionStart reset, `hardCapBlock=false` escape, cap decoupling and reset-on-cache-hit each exercised in `mktemp -d` sandboxes with `CLAUDE_PROJECT_DIR` pointed at the temp dir
- all live `.claude/**` ↔ `templates/.claude/**` mirrors byte-identical; config differs only in the `version` line, as expected; both new hooks are `755`
- side finding: hooks apply to subagent tool calls too (verified empirically) — which also means `vision-gate.sh` cannot be bypassed by delegating

**Note**: an early test wrote fake `sessionTokens: 250000` into the *real* runtime pressure file instead of a sandbox and tripped the gate against this session. The `NotebookEdit` loophole was not used to escape it — that loophole was one of the bugs above, and using it would have defeated the point. Cleared by deleting the cache file; every later test used a sandbox.

## 2026-08-10 — Task 17 (v2.0 plan): shipped v2.0.1 patch fixing the two Pattern Learning CLI gaps

**Action**: Fixed the two gaps `docs/RELEASE_2_0_0_SIGNOFF.md` (Task 16 Step 4) deferred, per the plan's own "fix whatever Task 16 flags" process. Bumped version, re-ran full regression, wrote `docs/RELEASE_2_0_1.md`.

**Fixes applied**:
- `src/cli/commands/memory.js`: `approve`/`reject` now accept an optional `--project <id>` flag (matching `hygiene`'s existing flag), so a pattern candidate belonging to a non-current project (surfaced by `list --pending`'s cross-project scan) can actually be resolved instead of failing "not found".
- `src/core/memory/store.js`: `summarizeProjectMemory()` now includes a conventions count (`N decisions, M conventions`) so `ukit memory list` shows the result of an approval, not just decisions/tech stack.
- `package.json`: version `2.0.0` → `2.0.1`. `templates/ukit/storage/config.json` needed no change — it already uses the `{{ukit.version}}` template variable (fixed as a bug in an earlier release), so `ukit install` writes the current version automatically.
- Added 2 regression tests in `tests/cli/memoryCommand.test.js` covering both fixes; updated the hardcoded version-pin assertion in `tests/core/packageVersion.test.js` (`2.0.0` → `2.0.1`; the semver-shape test already tolerated any `2.0.x`).

**Verification**:
- `yarn test` — 812/812 tests passed, 56/56 files (+2 vs. 2.0.0, both new tests for this patch)
- `yarn test:artifact` — 6/6 tests passed
- `yarn release:verify` — passed; local `npm pack --dry-run --json`: `@ngockhoale/ukit@2.0.1`, packed 1,684,892 bytes, unpacked 5,292,596 bytes, 411 files, `ngockhoale-ukit-2.0.1.tgz`

**Outcome**:
- `docs/RELEASE_2_0_1.md` written; release gate passed locally for `@ngockhoale/ukit@2.0.1`
- pending only maintainer release actions: commit/tag/push/publish

## 2026-08-10 — Task 16 (v2.0 plan): wrote release signoff, found 2 Pattern Learning CLI gaps + fixed missing skill-quality mirror

**Action**: Ran the plan's mandatory pre-ship signoff pass — full automated regression, manual dogfood checklist (install/doctor/memory + live-triggered every modified skill/agent), baseline diff, then wrote `docs/RELEASE_2_0_0_SIGNOFF.md`.

**Verified**: `yarn test` 810/810 (56 files), `yarn test:artifact` 6/6, `yarn test:release-core` 804/804; scratch-project dogfood install/doctor/`doctor --skills`/memory subcommands; 3 live subagent triggers (`handoff-planner` normal + oversized-scope, `code-reviewer` spec mode); structural integrity check on all 17 Task-13-trimmed skills; `code-reviewer` default `code` mode verified via diff (byte-identical Code Review body). Baseline diff: tests 785→810 (+25, all net-additive), skill word count 31,227→25,765 raw words (-17.5%), skill count 35→37.

**Found + fixed inline**: `.claude/skills/skill-quality/` (self-hosted dev mirror) was missing even though a real `ukit install` genuinely ships it — found by a live code-reviewer spec-mode run flagging the repo's own mirror-sync constraint. Copied from `templates/.claude/skills/skill-quality/`, confirmed byte-identical.

**Found + deferred to Task 17** (both fixed in the entry above): (1) `approve`/`reject` single-project-scoped vs. `list --pending`'s cross-project scan, no override flag; (2) approved conventions never surfaced in `ukit memory list`'s summary line.

**Outcome**: v2.0.0 approved to ship conditional on the Task 17 patch; `docs/RELEASE_2_0_0_SIGNOFF.md` written with full findings/verification detail.

## 2026-08-10 — Task 15 (v2.0.1 plan): version bump to 2.0.0 + pre-existing gitignore gap found

**Finding (pre-existing, not introduced by this plan)**: both root `.gitignore` and `templates/.gitignore` contain a bare `.claude/` rule. Because git applies unanchored gitignore patterns recursively within the directory tree of the `.gitignore` file that declares them, this also matches `templates/.claude/` — so any *new* file created under `templates/.claude/skills/**` is silently excluded from `git add -A` unless force-added, even though it ships fine in the npm artifact (packaging reads the working tree, not git history). Existing tracked files under that path stay tracked (ignore rules don't retroactively untrack), which is why this went unnoticed.

Force-added (`git add -f`) as part of this plan's own new files, confirmed via `git status`/`git ls-files` before/after: `templates/.claude/skills/skill-quality/` (4 files, Task 1), `templates/.claude/skills/project-learning/SKILL.md` (Task 12), and 4 Task-13 companion files (`debugging-toolkit/reference-tables.md`, `sharing-skills/complete-example.md`, `verification-before-completion/key-patterns.md`, `pptx/template-replacement-reference.md`).

**Left untouched (out of this plan's scope, flagged for a separate maintainer decision)**: other pre-existing untracked companion files under `templates/.claude/skills/**` that predate this plan and aren't part of any task here — `canvas-design/philosophy-examples.md`, `docs-manager/conventions-and-examples.md`, `docx/redlining-reference.md`, `file-organizer/examples-and-practices.md`, `pptx/design-references.md`, `pptx/utilities.md`, `sql-optimization-patterns/references/`, plus possibly-plan-adjacent ones from earlier Task 13 work before this session's compaction (`root-cause-tracing/diagrams.md`, `subagent-driven-development/example-workflow.md`, `pdf-processing-pro/workflows-and-troubleshooting.md`, `systematic-debugging/reference-tables.md`, `test-driven-development/reference-tables.md`, `testing-anti-patterns/reference-tables.md`). Run `git status --short --ignored templates/.claude` to re-list. `.DS_Store` files correctly stay ignored.

## 2026-08-10 — Task 14 (v2.0.1 plan): cross-plan / idea de-duplication review

**Action**: Formal duplication check the maintainer asked for ("nhiều lần cải tiến thì ý tưởng lặp lại và source code cũng bị lặp"). Step 1's prior-art table was pre-computed while writing the plan and carried in verbatim (not re-derived); Step 2 added independent verification specific to Task 13's dead-code investigation; Step 3 checklist below.

Per-task duplication check (Tasks 1-13):

1. skill-quality skill — **found existing X, reused instead of rebuilding**: `systematic-debugging/test-pressure-{1,2,3}.md` + `CREATION-LOG.md` already had a real, run pressure-test worked example; Task 1 Step 2 reused it verbatim instead of authoring a new one.
2. audit-skill.mjs — checked, no existing equivalent (only `scripts/bug/`, `scripts/index/`, `scripts/release/` existed, none overlap).
3. executing-plans Preflight/Blocker Classifier — checked, no existing equivalent (prior file only had an unstructured "When to Stop" list).
4. handoff-planner Scope Explosion/Right-Sizing — checked, no existing equivalent (existing "Wave logic" covers dependency ordering only, no task-granularity or multi-subsystem check).
5. RULES.md Interfaces block — checked, no existing equivalent (no `Consumes`/`Produces` field existed).
6. code-reviewer REVIEW_TARGET_TYPE — checked, no existing equivalent (agent was hard-wired to code-diff review only).
7. skillProfile.js / `doctor --skills` — checked, no existing equivalent (`doctor.js` `KNOWN_FLAGS` had no `--skills`-like flag). Additionally verified this segment: `skillProfile.js`'s word-count budget logic does not overlap `templates/.claude/ukit/runtime/text-profile.mjs` (byte/BOM/encoding analysis for Safe Patch, a different concern despite the similar "text profile" name).
8. CLAUDE.md skill-quality pointer — doc-only addition, no duplication surface.
9. Visual Companion feasibility spike — design doc only, no code, no duplication surface.
10/11. Project pattern learning + hygiene wiring — **found existing X, reused instead of rebuilding**: `hygiene.js` already implemented `detectConflict`/session-consolidation logic, but `runHygiene` was dead code (zero call sites). Wired it up instead of rebuilding.
12. project-learning skill — checked, no existing equivalent (no skill covered convention/habit proposal).
13. Simplification/token-reduction pass — N/A (the sweep itself, nothing to duplicate-check against). Its own dead-code sub-step (13e) surfaced one **out-of-scope legacy finding**, not a Task-1-13 duplication: `src/core/router/{router,advisor}.js` + `src/core/validation/{validator,confidence}.js` shipped in v1.1.0 (confirmed via `git log`), predate this plan, and are only imported by their own dedicated tests. Not deleted — read as unwired-but-documented feature code, not accidental cruft; flagged in `docs/MEMORY.md` for a separate maintainer decision.

**Step 2 (post-Task-13 net-new-duplication check)**: diffed the final Task 1-13 file list against `docs/CODE_MAP.md`'s Module Map/Key Files. `CODE_MAP.md` is itself stale (predates this plan, doesn't yet list `src/core/skillProfile.js`, `src/core/router/`, `src/core/validation/`, `scripts/skill/`, or the new skills) — that staleness is Task 15's job to fix, not a duplication signal by itself. No second implementation of an existing concern (second ranking algorithm, second conflict-resolution function, etc.) was found among the Task 1-13 files.

**Why**: Maintainer-required formal check before shipping v2.0.0, per the plan's Task 14.

**Files changed**: `docs/MEMORY.md` (Architecture Decisions entry), `docs/WORKLOG.md` (this entry).

**Verification**: N/A — review-only task, no code changes.

<!-- Entries before 2026-08-10 archived to docs/WORKLOG_ARCHIVE.md. Keep this file < 600 lines. -->
