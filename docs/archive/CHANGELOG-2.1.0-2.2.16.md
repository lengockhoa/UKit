# Changelog archive — 2.1.0 through 2.2.16

Moved verbatim from the root `CHANGELOG.md` in 3.4.79 (repository only; not shipped in the npm package). The 2.2.1 omp-adapter entry stays in the root `CHANGELOG.md`.

## 2.2.16 - 2026-09-06

The vision gate is gone — image work is advisory-routed, never blocked. Since TASK-008, a
pasted image on the UNIC gateway armed `vision-gate.sh`, which refused every Edit/Write until
`ukit-vision-analyst` had produced receipts for ALL pending images. In practice this
repeatedly stranded sessions (receipts that never landed, one stale marker blocking
unrelated writes), so the maintainer retired the hard block: `vision-gate.sh` and its
manifest entry `hook-vision-gate` are removed from both the live tree and templates, the omp
bridge and `hook-chain-runner.mjs` no longer list it, and `vision-router.sh` now says "never
guess at image contents" instead of claiming edits are GATED. Routing to
`ukit-vision-analyst` still happens — on this gateway the main tier genuinely cannot read
images — but nothing blocks while it runs. Supersedes the 2.2.15 escape hatch, which patched
a message on a gate that no longer exists. Verified: vision-hook, route-vision,
vision-agent, install-wiring, provision-worktree, and ompHookBridge (52/52) all green.
(An interim 2026-09-05 patch that added an escape hatch to the block message is included
here and immediately superseded — the gate itself no longer exists.)

## 2.2.14 - 2026-09-05

The context hard-cap gate no longer bricks healthy sessions with a phantom token count. The
tracker behind `compact.hardCapTokens` accumulates every prompt and tool output across a
session, and it only reset on the PreCompact hook — which fires for a manual `/compact` but not
for every harness auto-compact path (SDK/VSCode being the known gap). A session whose live
context had been compacted down to almost nothing could therefore reach a tracked 528k against
the 500k cap: Read/Grep stayed open but every Edit/Write/Bash was refused, and the user saw the
assistant freeze with no error. Every real compaction — manual or automatic — now also leaves a
`compact_boundary` entry in the session transcript, so `compact-threshold.mjs` rebase the
counter from that record (`syncCompactPressureStateWithTranscript`, stamped
`lastCompactBoundaryAt` so each boundary resets exactly once). Both the prompt-time hook and
`context-hardcap-gate.sh` sync before acting, and the reset is persisted so the gate re-arms
instead of disabling itself.

When the cap is genuinely reached, the model is now ordered to tell the user instead of going
quiet. The hard-phase prompt warning and the gate's block message both lead with an explicit
directive — tell the user "gõ /compact ngay" as the first sentence of the reply, since typing
"continue" alone hits the same block — and the advisory soft phase tells the model to surface
`/compact` at the next natural pause. `context-window-guard.sh`'s overflow directive likewise
demands the compact instruction as the first sentence rather than a buried suggestion.

Vietnamese concrete bug reports route to the debug lane again. Signals such as `lỗi`, `sửa`,
`đăng nhập`, `đang ở đâu` were written inside `\b(...)\b`, but JavaScript `\b` is ASCII-only and
those words have diacritic edges, so the patterns could never match — "app bị lỗi khi đăng nhập,
sửa giúp tôi" fell through to informational lanes while the identical English prompt routed
correctly. All Vietnamese intent patterns in the router and catalog now use explicit
`(?<![A-Za-z0-9_])` / `(?![A-Za-z0-9_])` edges; regression tests cover the debug-lane prompt,
the open-ended status question, and hook-level state.

## 2.2.13 - 2026-09-05

Question-shaped prompts no longer get blocked by the completion gate. "Đây là lỗi gì?",
"model bạn đang dùng là model gì", or "what is this error?" route to the informational lane and
answer freely; only prompts that actually ask for a change (fix/sửa/build/…) still owe write and
verification evidence before claiming done. Two layered causes: the Vietnamese question pattern
only matched adjacent `là gì` (missing "là model gì" / "là lỗi gì"), and the `\blỗi` veto never
fired at all — JavaScript `\b` word boundaries don't exist around diacritic characters. A
`strongQuestion` signal (an explicit `?`, a leading interrogative, or the Vietnamese pattern) now
overrides error-wording vetoes, while "error when I run tests" and "why is build failing?" still
route to investigation.

The source-code index understands SQL from the canonical source, not just the installed mirror.
`CREATE TABLE/VIEW/FUNCTION/PROCEDURE/INDEX/TYPE` and `ALTER TABLE` statements are extracted as
symbols with schema-qualified names captured by their bare object name (`qas.fn_rpt_billing` →
`fn_rpt_billing`), and `.sql` files are tracked and code-indexed. The schema bump had previously
landed only in the runtime mirror; `src/index/` now carries the same v8 schema so the mirror-parity
test holds and the `scripts/index` lane benefits too.

The handoff model-tier guard closes an under-block found while scenario-testing it. Once a real
`EXECUTOR_MODEL` or `REVIEWER_MODEL` was on disk, an in-place rewrite could silently demote the
executor to a lite tier or set executor == reviewer; validation now also fires when an
already-real model line changes value (same-model rewrites and upward escalation stay free). The
push-time backstop was unaffected — this moves the rejection to write time, where it belongs.

`handoff.maxParallelAgents` template default is now 2, matching the operator setting; the config
help prose no longer claims a default of 12 one line above a configured 2.

## 2.2.12 - 2026-09-04

`ukit install` and `ukit update` now clean up broken Claude Code hook registrations automatically.

A hook whose stdout contains a `hookSpecificOutput` object without the required `hookEventName`
field fails Claude Code's schema validation on **every** tool call, surfacing as a repeating
`PreToolUse:<Tool> hook error — Hook JSON output validation failed`. Such a hook has no effect
either way, since its output is discarded — it produces nothing but noise.

New `src/core/repairBrokenHooks.js` detects that shape generically (not keyed to any one vendor)
across user settings, project settings, and `settings.local.json`, expanding
`$CLAUDE_PROJECT_DIR`/`$HOME`/`~` in hook commands and also catching hooks inlined into
`settings.json` instead of a script file. Offending registrations are removed after a
`.ukit-backup` restore point is written next to each settings file. Detection matches only real
key assignments, so prose mentions of the field in a hook's own comments or docstrings never
trigger a removal.

Wired into the install pipeline; since `ukit update` re-runs `ukit install`, both commands are
covered with no new flags or commands to learn — teammates still only need `ukit install`.

Scope is deliberate: UKit removes the *registration* only. An unregistered hook script never
executes, so that is sufficient, and UKit does not delete the script file or uninstall the tool
that wrote it. When the owning tool can be identified from the hook source, the install report
names it and notes that it may re-register on activation, leaving permanent removal as a human
decision.

Known real-world instance: VSCode extension `tjcg.auto-accept-claude-code` v0.5.0 hardcodes two
such hook templates and rewrites its hook file on activation.

## 2.2.11 - 2026-08-29

Same-day follow-up to 2.2.10. The two premises that release shipped as unverified were checked
against omp's own installed TypeScript source (`@oh-my-pi/pi-coding-agent` v18.0.10, not a live
session — omp still was not run) and both hold:

- **`steer` after a compaction is accepted, not dropped.** `session-maintenance.ts` fires
  `session_compact` only after `agent.replaceMessages()`/`rebaseAfterCompaction()` already ran, so
  the session is idle at that point, and `agent-session.ts`'s `sendCustomMessage()` non-streaming
  branch appends the message to the live context regardless of `deliverAs`.
- **`display: true` does trigger a visible re-render.** `extension-ui-controller.ts`'s
  `applyCustomMessageDisplay()` calls `rebuildChatFromMessages()` for the non-streaming case (the
  streaming case renders via the `message_end` event instead).

`templates/.omp/hooks/pre/ukit-bridge.js`'s two `TODO(verify)` comments (PLAN.md §3 D3, D4) are
updated to record this — from "unverified, additive, worst-case-unchanged" to "source-confirmed,
one rung below a live repro." No runtime behaviour changes; both delivery paths (`steer` +
`nextTurn`, and the `finalNotice` fallback) stay in place as defense in depth either way. A stale
local `.omp/hooks/pre/ukit-bridge.js` install artifact in this repo — untracked, regenerated by
`ukit install`, and out of sync with `templates/.omp/` since before 2.2.10 shipped — was also found
and resynced; that file is never part of the published package.

## 2.2.10 - 2026-08-29

User report: long omp (Oh My Pi) sessions go idle roughly 15 minutes into a task — no output, no
error, no notification, indistinguishable from a hang. Typing `continue` makes the session resume
and finish correctly (the user's observation, not a measurement — no field reproduction of the
stall exists on this machine to time it). Three real root causes were found by reading the source,
not guessed:

### Fixed

- **`map-impact` — the mode wide implementation work actually routes to — was never gated by the
  completion loop.** `templates/.claude/ukit/runtime/execution-ledger.mjs:12`'s `IMPLEMENT_MODES`
  set omitted it, while `src/index/taskRouting.js:414` routes exactly this kind of task to
  `map-impact` and `src/index/taskRouting.js:610` gives it the strictest contract
  (`impact-evidence`, `write-evidence`, `verification-evidence`). So the longest tasks declared the
  most evidence and got no gate at all — the session could stop with nothing written and nothing
  verified, silently. `map-impact` is now in `IMPLEMENT_MODES`.
- **Reaching the continuation cap ended the session with a log line, not a message.** At
  `MAX_CONTINUATIONS` (6, unchanged), `evaluateCompletion` returned `{ capped: true }` and the only
  reaction was `pi.logger.warn` — a log sink, not the transcript. This is also the mechanical reason
  a new prompt (`continue`) appeared to "fix" the stall: a new prompt writes a fresh `requestKey`,
  which resets the per-request continuation count back to zero. The gate now spends exactly one
  final continuation (`finalNotice`) instructing the model to state what is unfinished and stop, and
  persists a one-shot `notified` flag on the ledger so the notice cannot refire.
- **The post-compact resume was delivered only to the next user turn, and every UKit→omp message was
  `display: false`.** After an omp auto-compaction, the `docs/AI_HANDOFF/RUN.md` resume cursor was
  sent with `deliverAs: 'nextTurn'` only — if compaction ended the agent loop, the cursor waited for
  a human to type something. Separately, every message the bridge built hardcoded `display: false`,
  so UKit had no user-visible channel in omp at all, for context or for stop notices.
  `runSessionCompact` now sends the resume as `steer` (reaches a still-running turn) *and*
  `nextTurn` (unchanged fallback), and `runSessionStop` now sends one `display: true` notice
  whenever it stops with evidence still missing — including the previously-silent
  `review-release` / ungated-mode case.

**Two premises behind the third fix are unverified — omp is not installed in this development
environment.** Whether omp still accepts a `steer` message after a compaction, and whether omp
honours `display: true` on a bridge message, were not and could not be reproduced or measured here.
Both changes are additive: if either premise is false, the `nextTurn` delivery and the model's own
`finalNotice` message (from the second fix) still reach the user, so the worst case is unchanged
from today's behaviour, never worse. See `docs/STATUS.md` for the open thread and the evidence that
would confirm the continuation-cap path directly.

- **`templates/.omp/RULES.md` gains one sticky rule**: ending a turn with no output is a defect, not
  a pause — a model-side backstop for whatever a code gate cannot reach.

## 2.2.9 - 2026-08-28

Retuning UKit's context budget used to mean editing five scattered places and hand-syncing two
of them. It is now **three numbers in one file**, and everything else is derived at install time.

The shipped defaults also move up for a 1M context window: compaction is recommended at 150,000
estimated tokens (was 50,000) and the hard cap sits at 500,000 — half the window (was 220,000).

### Changed

- **`compact.tokenThreshold` / `compact.hardCapTokens` / `compact.autoCompactWindowRatio` in
  `.ukit/storage/config.json` are now the only knobs.** New `src/core/compact/contextBudget.js`
  reads them and derives the rest, so the defaults in `runtimeConfig.js` and
  `compact/threshold.js` no longer carry their own copies of the number. Edit the three values,
  rerun `ukit install`, and the whole budget follows. Documented in README →
  *Retuning The Context Budget (maintainers)*, including a window→cap sizing table, because the
  new 500,000 default sits **above** a 200k or 256k model's window, where the gate could never fire.
- **New defaults:** `tokenThreshold` 50,000 → **150,000**; `hardCapTokens` 220,000 → **500,000**;
  auto-compact fires at **70%** of the cap → 350,000.

### Fixed

- **omp auto-compact had silently drifted out of sync.** `.omp/config.yml`'s
  `compaction.thresholdTokens` was still 180,000 while Claude Code's
  `CLAUDE_CODE_AUTO_COMPACT_WINDOW` had moved on — the two were separate hand-maintained numbers
  with nothing pinning them together. Both are now rendered from the same derived value at
  install time, so **omp and Claude Code auto-compact at the same point** and cannot drift apart
  again.
- **`ompDocsSync > historical records are untouched by this cycle` failed on every new plan doc.**
  The guard compared *all* changes under `docs/plans/` and friends against an old cycle's base
  commit, so the first plan added afterwards (2.2.8's) tripped it permanently. Narrowed to
  `--diff-filter=MDR`: rewriting, deleting or renaming a historical record still fails; adding a
  new plan does not.

## 2.2.8 - 2026-08-28

UKit already picked the right files to open, but the step *after* that — actually entering the
file — was unoptimised: the agent read the whole thing to find the one function it needed. This
release adds a signature outline so it can jump straight to a line instead.

The outline is a map for **locating** code, not a substitute for reading it. Any code that is
about to be changed must still be read; the saving comes from narrower reads, not skipped ones.
That rule is stated in the shipped `CLAUDE.md` / `AGENTS.md` guidance next to the feature itself.

### Added

- **Indexed symbols now carry `line` and `signature`.** `query-index` and `resolve-context` print
  an `outline:` block (`line: signature`) for the top suspect files, so an agent can go straight
  to `Read(file, offset=<line>)`. On this repo, locating the top-3 suspects for a representative
  query costs 2,082 bytes / 25 lines instead of 131,702 bytes / 4,064 lines of whole-file reads.
  On by default; `--no-outline` turns it off. Capped at the top 3 files and 12 symbols each.
- **`getFileOutline()`** in the index core, returning line-sorted, name-deduped rows. Missing
  file, missing artifact, or a stale schema all resolve to `[]`, so callers can render
  unconditionally.
- **First behavioural parity test for the hand-maintained index mirror**
  (`tests/index/indexCoreParity.test.js`). `templates/.claude/ukit/index/lib/index-core.mjs`
  duplicates `src/index/*` by hand and was flagged in `MIRROR_PAIRS` but never actually compared;
  drift could only be caught by reading both files. It is now asserted.
- **Both harnesses covered.** omp runs the same Node helpers and reads `AGENTS.md`, so the
  guidance ships identically in `templates/CLAUDE.md` and `templates/AGENTS.md` (byte-identical
  section bodies, enforced by `tests/consistency/contextDocsParity.test.js`). No separate omp
  code path was needed.

### Fixed

- **`.vue` line numbers would have been silently wrong.** `extractScriptContent` joined the
  `<script>` blocks together, so a symbol in the second block reported a line number offset by the
  whole `<template>` above it. Script regions are now masked in place, preserving byte offsets, so
  reported lines match the file on disk.

### Changed

- `INDEX_SCHEMA_VERSION` 6 → 7. Existing `.cache/index/` artifacts are invalidated and rebuilt
  automatically on first use; no migration step and no user action.

## 2.2.7 - 2026-08-28

Follow-up to 2.2.6: that release only made the wrong-runtime failure message *explain* the
`UKIT_NODE_PATH` workaround better, but a user still had to diagnose the error and export the
variable by hand. This release removes the manual step for the common case.

### Fixed

- **The omp bridge now auto-detects a working Node.js binary instead of requiring
  `UKIT_NODE_PATH` to be set by hand.** [`ukit-bridge.js`](.omp/hooks/pre/ukit-bridge.js) probes
  `process.execPath` with `--version` before trusting it; if that fails (e.g. a Bun-hosted or
  self-compiled omp reporting its own binary as `process.execPath`), it falls back to the bare
  `node` command name and lets normal OS `PATH` resolution find a real Node.js binary — this
  works the same way on macOS, Linux, and Windows, since Node's `child_process` spawn does `PATH`
  lookup for bare executable names on all three. An explicit `UKIT_NODE_PATH` still always wins
  and skips the probe. The probe result is cached for the life of the omp process, so it only
  runs once, not on every tool call. The transport-failure message's `UKIT_NODE_PATH` hint now
  only appears when both the probe and the `node` PATH fallback have failed.

### Added

- **1 regression test** in `tests/hooks/ompHookBridge.test.js` — with `UKIT_NODE_PATH` unset and
  `process.execPath` mocked to fail the `--version` probe, the bridge falls back to invoking the
  bare `node` command instead of blocking the tool call.

## 2.2.6 - 2026-08-27

Follow-up to a real-world report: a user on a Bun-hosted/self-compiled omp build kept getting
every Edit/Write blocked with `UKit OMP hook runner failed before producing a valid result
(killed=true, ..., runtime=/Users/.../bin/omp)`. The diagnostic added in 2.2.4 was already
honest about the failure, but it did not say *why* — `runtime=` pointed straight at omp's own
binary (proof that `process.execPath` inside that omp build resolves to omp itself, not a real
Node.js binary), yet the message never told the user the fix was to set `UKIT_NODE_PATH`.

### Fixed

- **The omp bridge's transport-failure message named the wrong-runtime symptom but never the
  fix.** [`ukit-bridge.js`](.omp/hooks/pre/ukit-bridge.js) already resolved
  `process.env.UKIT_NODE_PATH || process.execPath` and reported the resolved `runtime` on failure
  (2.2.4), but a user seeing `runtime=/Users/lenk/.local/bin/omp` had no way to know that string
  meant "wrong binary" or what to do about it. When `UKIT_NODE_PATH` is unset, the failure
  message now appends: the reported runtime may not be a real Node.js binary, and the exact fix —
  `export UKIT_NODE_PATH="$(command -v node)"`. No behavior change when `UKIT_NODE_PATH` is
  already set.

### Added

- **2 regression tests** in `tests/hooks/ompHookBridge.test.js` (case 13) — the wrong-runtime
  hint appears when `UKIT_NODE_PATH` is unset, and is omitted when it is already set.

## 2.2.5 - 2026-08-27

Follow-up to the user's report that UKit had become too heavy-handed: too many hook scripts firing per tool call, too much blocking, and a concrete false-positive in the destructive-command gate itself. This wave trims default hook wiring and fixes the false positive, while explicitly preserving `rm`/destructive-command protection as instructed.

### Changed

- **`PreToolUse:Bash` now runs 4 hook scripts instead of 6.** `verification-guard.sh` was removed from the default Bash chain (both `.claude/settings.json` copies, the omp bridge's `HOOK_EVENT_MAP`/`FAIL_CLOSED_SCRIPTS`, and `hook-chain-runner.mjs`'s own classification). Its hard-block path is gated behind `UKIT_VERIFICATION_GUARD_ENFORCE=1`, unset by default, so it was pure per-call overhead (a full `node` spawn) for zero present safety value. The script and its standalone tests are untouched — still shippable, opt-in.
- **`PreToolUse:Read|Grep|Glob` no longer runs `skill-router.sh`.** Automatic skill activation still runs on `UserPromptSubmit` and `Edit|Write`, where a skill choice actually matters;

### Fixed

- **`block-dangerous.sh` misidentified dangerous *text* as a dangerous *command*.** Both its per-pattern denylist and its `rm` handling matched against the entire raw command string with no awareness of shell quoting, so `grep -rn "rm -rf" .` or `echo "rm -rf /tmp/foo"` — which merely mention the text — were blocked as if they executed it. Quoted spans are now scrubbed before matching, but only when the command's own invoked program is a pure text tool (`grep|egrep|fgrep|rg|ag|awk|sed|echo|printf|cat`) and it does not pipe into a shell/eval sink (`| bash|sh|zsh|eval|xargs`), since `echo "rm -rf /" | bash` really does execute the quoted text. Every other command shape is scanned exactly as strictly as before.
- **`rm -rf ./dist` (and other allowlisted safe-cleanup targets with a `./` prefix) was blocked as an "unsafe delete target."** The unsafe-target check ran before the safe-cleanup allowlist check and its pattern misfired on the literal `./` prefix. Reordered so the allowlist is checked first; genuinely risky targets like `rm -rf ../important` still block.

### Added

- **11 regression tests** in `tests/hooks/blockDangerous.test.js` covering the false-positive fix, the closed shell-pipe escape hatch, the `./dist` allowlist fix, and all pre-existing destructive-command blocks (`rm -rf /`, `rm -rf ~`, `rm -rf .`, `rm -rf ../important`, `git push --force`, `git reset --hard`).

## 2.2.4 - 2026-08-27

Follow-up to 2.2.3's hook-chain collapse: a real omp session on a CloudMounter/FUSE-mounted project reported every tool call — including harmless `echo`, `pwd`, `ls`, and `Edit` — failing with `invalid hook-chain output`, and in one case `protect-files.sh hook chain was killed before safety gates completed`, despite `protect-files.sh` itself passing trivially. The bridge was misattributing any aggregate-runner transport failure to the first fail-closed script in the chain, whether or not that script ever ran.

### Fixed

- **Outer transport failures no longer impersonate a specific safety gate.** `runScriptChain` in `ukit-bridge.js` treated a killed/timed-out `pi.exec`, empty stdout, or malformed JSON from `hook-chain-runner.mjs` as proof that the chain's first fail-closed script (e.g. `protect-files.sh`) had failed — without verifying that script ever ran. It now distinguishes "the runner returned a verifiable per-script result" from "the runner itself failed before producing one," and on the latter reports the real failure (killed/code/elapsedMs/runtime) instead of a fabricated gate name. Diagnostics are appended to `.ukit/storage/cache/hook-errors/<session>.jsonl`.
- **Bash and Read/Grep/Glob no longer fail closed on a bridge/runner outage.** Only `Edit`/`Write` chains still block when the runner can't produce a verdict, since those guard file mutation.
- **`process.execPath` is no longer trusted blindly for the runner subprocess.** The bridge resolves `process.env.UKIT_NODE_PATH || process.execPath` and records the resolved runtime in the failure diagnostic, so a Bun-hosted omp launching the Node-only runner under the wrong binary is now visible instead of silently assumed.

### Added

- **6 regression tests** in `tests/hooks/ompHookBridge.test.js` (`case 13`) covering a killed outer exec, malformed stdout, a non-zero exit with empty stdout before any script ran, fail-open behavior for Bash and Read chains under the same failures, and `UKIT_NODE_PATH` override.

## 2.2.3 - 2026-08-26

Sessions were stalling mid-task — the model would read source, then simply stop, with the work half done and nothing wrong upstream. This wave stops treating that as a prompting problem. Instructions asking a model to "continue until the edit is made" are advisory by nature: every hidden backend behind `unic-lite` / `unic-code` / `unic-smart` / `unic-vision` reads them slightly differently, and the ones that read them loosely stall. UKit now records what actually happened — real Edit/Write receipts, real verification exit codes — and enforces completion mechanically at the point of stopping, identically on Claude Code and omp. Nothing in the enforcement path branches on provider branding.

### Fixed

- **Silent stalls were unenforceable, because nothing measured them.** A stop after a read-only pass was indistinguishable from a stop after finished work:
- **The omp bridge could exceed omp's own handler budget and freeze the session.** A single `Edit` fired 7 hook scripts as 7 serial `pi.exec` subprocesses at up to 8s each — worst case well past omp's ~30s outer timeout, which surfaces to the user as the session simply hanging. They now run in one bounded `hook-chain-runner.mjs` process: 4s per script, 10s total budget, under a 12s outer timeout. Per-event latency is appended to `.ukit/storage/cache/hook-latency/<session>.jsonl` so hook cost stops being invisible.
- **omp writes bypassed the safety gates entirely.** omp's `normalizeToolEventInput` emits `path` / `paths`;
- **An unmapped mutation-capable tool failed open and silently.** `mapToolName` returned `null` for any tool not in its table, and the bridge ran an empty script chain — so a host tool that writes files but is not yet mapped skipped every guard with no signal. Such tools are now blocked with a message naming the tool; unmapped read-only tools still pass through.
- **The ledger CLI silently did nothing under a symlinked project root.** Its main-guard compared `fileURLToPath(import.meta.url)` against `path.resolve(process.argv[1])`.
- **`.omp/config.yml` documented the model aliases backwards**, calling the UNIC names "LITERAL model names, not aliases".

### Added

- **`tests/hooks/executionLedgerCli.test.js`** (4 tests) — drives the real CLI through a symlinked root:
- **Manifest entries and dev-mirror parity for the four new files** — `record-execution.sh`, `completion-gate.sh`, `execution-ledger.mjs`, `hook-chain-runner.mjs`.

## 2.2.2 - 2026-08-22

Running Claude Code and omp side by side exposed that they were not, in fact, running the same UKit. `CLAUDE.md` and `AGENTS.md` are hand-maintained forks of one instruction set read by different harnesses, and `AGENTS.md` had fallen three minor versions behind — so omp was never told the model-tier table existed. This wave re-unifies them and adds a test that makes the drift impossible to repeat.

It also settles the three `TODO(verify)` items 2.2.1 shipped with. Those were plan-time guesses about omp's API, unresolvable at the time because omp was not installed on any machine that could answer them. omp v17.4.2 is now installed and was inspected directly — and two of the three guesses were wrong, in the quiet way where nothing errors and the feature simply never engages.

### Fixed

- **Auto-compact was never actually configured on omp.** `.omp/config.yml` set `compact.autoCompactWindow:
- **Post-compact hooks never ran on omp.** The bridge assumed omp re-emitted `session_start` after a compaction, the way Claude Code's matcher-less `SessionStart` hook fires with `source:
- **Two UNIC gateway probes could never have fired.** `unic-gateway.mjs` probed an `OMP_BASE_URL` env var and a `baseUrl` key in `.omp/config.yml`.
- **omp behaved as if UKit only had one model, because it was never told otherwise.** `templates/AGENTS.md` — the context doc omp, Codex and OpenCode read — was missing the entire `3-Tier Model Routing` block, plus `Post-Edit Sidecar Review` and `Skill Quality`, and still announced itself as `UKit v1.5.1`. `.omp/config.yml` declared `modelRoles` for all four lanes, but nothing in omp's context ever said *when* to use a tier, so everything ran inline on the session model.
- **Five section pairs had been renamed apart** — `Core Rule`/`Core UKit Rule`, `Fast Classification`/`Fast Task Classification`, `Internal Helper Policy`/`Internal Helper Routing`, `Selective Subagent Policy`/`Subagent Policy`, `Project Snapshot`/`Environment Snapshot`. This is what let the drift hide: once the headings differ, no diff lines up and the gap is invisible. Headings are now shared, and the two docs carry byte-identical bodies for every shared section.
- **Every session opened by being told to resume a finished cycle.** `docs/AI_HANDOFF/RUN.md` was left at `Phase:
- **`/ukit:*` commands re-pasted the user's whole problem statement up to seven times per file.** Only one `$ARGUMENTS` site per command is a real interpolation (the `## Problem / feature` body);
- **Eight fallback lines told the model to do something only a human can do.** `> Other tools without subagent support:

### Added

- **`### How a tier is actually bound`** in both context docs. The main session model never changes mid-turn;
- **`tests/consistency/contextDocsParity.test.js`** (29 tests) — every `## ` section must exist in both `templates/CLAUDE.md` and `templates/AGENTS.md` with byte-identical bodies, unless allowlisted with a stated reason (currently one entry: `Session Start — OpenCode`, which exists because OpenCode does not auto-load `.claude/skills/`). Also asserts neither doc hardcodes a version, and that both manifest items declare the same variable set.
- **`.omp/RULES.md` grew from 4 rules to 7**, targeting direct chat specifically — direct chat is steered only by static context, so what is missing there is simply never applied.
- **The three `/ukit:*` sites that named only Claude Code now name omp too** — `handoff-fullstack.md`'s Model Split note, and the small-task-maintainer lines in `handoff-clear.md` and `handoff-status.md`.

### Changed

- **Four more expired one-shot guards re-anchored, same class as the two below.** `ompDocsSync` cases 3 and 6 validated "the top CHANGELOG entry" — true on the day 2.2.1 shipped, false at the next release; they now find the omp entry by version. `ompContextLayer` case 10 guarded the compact key with a `TODO(verify)` marker instead of a value, and now asserts the verified key plus its provenance. `tests/handoff/cycle4/unic-gateway.test.mjs` case 13b had never actually run (it took its skip branch because the file it checked did not exist yet) and was matching a key spelling — `@vision:` — that belongs to the agent side, not the config side.
- **`tests/consistency/ompCommandParity.test.js` cases 4 and 5 no longer diff against `git show HEAD:`.** They were scope guards for one in-flight cycle ("TASK-005 must not modify these"), and that premise expired when the cycle shipped: against a committed baseline they pass vacuously, and against a dirty tree they block every later legitimate edit instead — which is exactly what they did. Both are re-expressed as the durable properties they stood in for (no `subagent_type` site in the two non-delegation commands; pinned per-file `Do NOT` and tier-justification-clause counts). No protection was dropped, only re-anchored.

## 2.2.1 - 2026-08-22

UKit gains a fourth runtime and loses one. omp (Oh My Pi) reaches full parity with the Claude Code workspace — same agents, same skills, same hooks, same `/ukit:*` commands — and the Antigravity adapter, unused and unmaintained, is gone. The parity is deliberate rather than incidental: the port reuses the existing `.claude/` assets wherever omp's discovery can already reach them, so there is one source of truth per capability, not two that drift.

### Added

- **omp (Oh My Pi) adapter — `ukit install --tools=omp`** (alias `--tools=oh-my-pi`).
- **All six shared agents ported to omp's task-agent contract**: `bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`, `ukit-small-task-maintainer`, `ukit-vision-analyst`.
- **UNIC model names survive the port.** `.omp/config.yml` ships `modelRoles` with all four lanes intact:
- **Hook bridge — one source of truth, two runtimes.** `.omp/hooks/pre/ukit-bridge.js` is an omp hook factory (`export default function hook(pi)`) that translates omp's events into the Claude Code hook JSON shape and then executes the **existing** `.claude/hooks/*.sh` scripts. The 20 shell hooks are not duplicated, forked, or rewritten for omp; a fix to one fixes both runtimes.
- **Auto-compact parity.** `compact.agentContext.targets` gains an `omp` entry using `mode:
- **`agent-code-reviewer` manifest item.** `templates/.claude/agents/code-reviewer.md` had shipped as a template with no manifest item since it was introduced, and `autoDiscoverTemplates:

### Changed

- **`/ukit:*` commands are phrased for whichever runtime is reading them.** The command bodies no longer assume Claude Code's spawn mechanics;
- **`ukit status` reports `Oh My Pi (omp)`** and checks `.omp/config.yml`; the Antigravity row is gone.
- **`.omp/` is TCC-protected** (`applyPlan.js`) and **git-ignored** by the managed `.gitignore` block, alongside `.claude/` and `.codex/`.

### Removed

- **The Antigravity adapter.** `templates/.antigravity/`, `templates/adapter-presets/antigravity/`, the five `multi-antigravity-*` manifest items, its entry in `src/cli/adapters.js`, and every user-facing mention — in `README.md`, `QUICK_START.md`, `docs/PROJECT.md`, and in the installed workspace itself: `AGENTS.md`, `.codex/README.md` and the four `/ukit:handoff-*` command files all named Antigravity as a tool you could use. `--tools=antigravity` now fails fast with `Antigravity has been removed as a UKit adapter.` plus the list of adapters that do exist, rather than silently installing nothing.
- **Legacy cleanup is retained, not removed.** `ukit uninstall` still cleans `.antigravity/`, and `.antigravity/` keeps its TCC protection, because a stale pre-2.2.0 install still has the directory.

### Fixed

- **Deselecting omp no longer orphans its agents.** `OPTIONAL_ADAPTERS`' `managedPaths` listed `.omp/agents` as a single entry, copying the shape of Codex's `.codex/agents`.
- **The `--tools=antigravity` regression test was passing vacuously.** It asserted on a directory the install pipeline had never been pointed at, so the "no partial write" half would have held even if the error path did write. It now runs the real `bin/ukit`, and checks the exit code, the stderr text, the absence of a stack frame, and that not even the always-on `.claude/` adapter was written.

**Known gap:** omp was not installed on the machine this release was built on. Every omp assertion in the test suite is against the generated `.omp/` tree and the bridge module's shape — the packed-tarball test confirms `templates/.omp/**` actually publishes, but nothing here observes omp's runtime behaviour. The three open verification items (does omp emit `session_start` on a post-compact continuation; omp's real base-URL key; omp's real auto-compact-window key) are recorded in `docs/AI_HANDOFF/tasks/TASK-008.md`.

## 2.1.5 - 2026-08-19

`local-build` was the one execution contract in the daily (non-handoff) flow that let the executor claim done off write evidence alone — and it is also the busiest lane a weaker `unic-code` backend hits. This closes that gap and adds a non-blocking second opinion, without adding wait time to the main task.

### Changed

- **`local-build` now requires verification evidence, not just write evidence, before claiming done.** `orchestration.contracts['local-build'].completionRule` was `require-write`;

### Added

- **Non-blocking sidecar diff review for `local-build` and `shared-edit`.** After write + verification evidence exist for one of these tasks, routed state now carries a `review=code-reviewer(diff)` segment (`routeSummary.postEditReview`) instructing the agent to launch `code-reviewer` in the background (`run_in_background: true`, `REVIEW_TARGET_TYPE=diff`, model `unic-smart` per the new `subagents.diffReviewModel`) — reusing the reviewer-model-differs-from-executor precedent from `handoff.reviewer`, since a background pass can afford a stronger model without slowing the main task down. Findings are advisory only; the main task's completion is never blocked or reopened on their account. New `code-reviewer.md` mode: `REVIEW_TARGET_TYPE=diff`, documented in `templates/.claude/agents/code-reviewer.md` (mirrored byte-identically to `.claude/agents/code-reviewer.md`) and wired into `templates/CLAUDE.md` / this repo's own `CLAUDE.md` under "Post-Edit Sidecar Review (internal)".
- **`subagents.diffReviewEnabled` / `diffReviewAgent` / `diffReviewModel`** — new config fields in both `.ukit/storage/config.json` and `templates/ukit/storage/config.json`, defaulting to `true` / `code-reviewer` / `unic-smart`.

## 2.1.4 - 2026-08-19

More room before compaction, the handoff hooks stop taxing every call they were meant to speed up, and the shipped handoff instructions stop contradicting the config they tell agents to read.

### Changed

- **`compact.hardCapTokens` 160,000 → 220,000 and `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` 150,000 → 180,000.** 2.1.3 fixed the deadlock but left the pair sized for a 200k window, which meant compacting far more often than necessary on a 256k model. The new pair leaves roughly 40k of working room after auto-compact fires, and the ordering invariant `autoCompactWindow < hardCapTokens` still holds — `tests/core/autoCompactWindow.test.js` fails if either number moves in isolation. **On a 200k model, lower `hardCapTokens` back to 160,000 or below**; the `_help` text in `config.json` says so, and the gate cannot protect you if the cap sits above your real context window.
- **Config-missing fallbacks follow the default**: `compact-threshold.mjs` and `context-window-guard.sh` now fall back to `220_000` rather than `160_000`, so a corrupt or absent `config.json` behaves like a fresh install instead of silently reverting to the old cap.

### Fixed

- **The shipped handoff instructions no longer restate a config value that had gone stale.** Eight lines across `handoff-fullstack.md`, `handoff-implement.md`, `handoff-review.md` and `handoff-planner.md` told agents `handoff.maxParallelAgents` defaults to **10**, while `config.json` in the same release ships **12** — so an installed project got instructions that contradicted its own runtime config. Every one of those lines already said "read from `.ukit/storage/config.json`", so the restated number was redundant as well as wrong; it is now gone and the value has exactly one home. This was the second occurrence (the first was the `3 → 10` bump), and the cause both times was hand-copying a config value into prose. `tests/consistency/configDocsSync.test.js` now fails the suite if any doc restates a numeric `handoff.*` default that contradicts config, in English or Vietnamese, and if a `templates/.claude` file without `{{ }}` variables drifts from its active copy — the "keep the two mirrors identical" rule was written in two places but had never been enforced by anything except a maintainer running `diff` by hand.
- **The worktree early-exit guard no longer costs more than it saves.** `skill-router.sh` and `stale-spec-guard.sh` skip routing for tool calls scoped to a disposable `.worktrees/task-*` tree — but the first cut spawned `node -e` on every call to decide that, measured at 53ms → 124ms per call in the main tree, where the skip never applies. A pure-bash `case "$INPUT" in *".worktrees/"*)` pre-check now gates the node spawn; it is a strict superset of what the node guard can match, so the main tree pays nothing. Both hooks still fail **open** — any parse error, missing field or node failure falls through to the normal path.

### Added

- **`.claude/ukit/index/provision-worktree.mjs`** — deterministic worktree provisioning for handoff waves, packaged via `manifests/platform.full.yaml`.
- **Test-selection policy in `docs/AI_HANDOFF/RULES.md`** — per-task related tests are the floor, and a full suite at the wave/cycle boundary is mandatory, not optional.
- **`scripts/bench/parallel-agents.mjs`** — harness for measuring concurrent test-process contention at several parallelism levels, recording `slowdownFactor` / `perRunCost` / a `recommended` value plus the load averages the run happened under. It measures test-process contention, not LLM agents.
- **`handoff.maxParallelAgents`: 10 → 12.** Chosen, not measured — the benchmark above was never run on a quiet enough machine, so this is the middle of the ~10-15 safe band the config's own `_help` has always documented. Lower it to 3-5 if your tasks produce long verification output or you see compaction firing repeatedly.

## 2.1.3 - 2026-08-16

The reason auto-compact never fired in the terminal was UKit itself. This makes it fire.

### Fixed

- **Auto-compact now triggers below the hard cap instead of never.** `context-hardcap-gate.sh` refuses Edit/Write/Bash at `compact.hardCapTokens` (160,000 — 80% of a 200k window), while Claude Code's own auto-compact fires near the real window limit. The gate froze the session first, so the transcript stopped growing, so the auto-compact threshold was never reached: a deadlock whose only exit was typing `/compact` by hand. Default settings now ship `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = 150000`, which lands 10,000 tokens *before* the gate — compaction happens on its own, the run keeps going, and the grace window added in 2.1.2 stays as the backstop rather than the normal path.
- **`autoCompactEnabled: true` is pinned in default settings**, so a stale toggle in `/config` cannot silently reinstate the deadlock.

### Added

- **`tests/core/autoCompactWindow.test.js`** — locks the ordering invariant `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW < compact.hardCapTokens`, the 100,000–1,000,000 range Claude Code accepts, `autoCompactEnabled`, template/mirror parity, and the `overwrite_with_backup` merge strategy that lets existing installs pick the fix up. Change either number in isolation and the suite fails instead of the deadlock returning silently.

### Notes

- `env` in `settings.json` applies to **new sessions**. After `npm i -g @ngockhoale/ukit@latest && ukit install`, restart the session (or `/compact` once) before the change takes effect.
- Still true, and unchanged: no hook can invoke `/compact` — it is client-only. 2.1.3 does not call it; it moves the client's own threshold below UKit's gate so the client compacts on its own.

## 2.1.2 - 2026-08-16

Follow-up to 2.1.0, which fixed the wrong hook. Runs were still freezing mid-task because the gate that actually blocks tools was never touched.

### Fixed

- **`context-hardcap-gate.sh` gets a grace window for unfinished runs.** 2.1.0 made the *advisory* `context-window-guard.sh` (UserPromptSubmit) run-cursor aware, but the halt users hit came from `context-hardcap-gate.sh` — a separate PreToolUse hook that hard-refuses Edit/Write/Bash with `exit 2` once `estimatedTotalTokens >= compact.hardCapTokens`. It knew nothing about `docs/AI_HANDOFF/RUN.md`, so it froze runs mid-edit exactly as before 2.1.0. It now reads the run cursor and, while a run is unfinished, allows a bounded `compact.hardCapGraceCalls` (default 10) further calls with an explicit "spend this on landing, not new work" directive — finish the edit, commit, write the cursor, push — then blocks hard as it always did.

### Added

- **`compact.hardCapGraceCalls`** (default `10`). Budget is per over-cap episode, not per wave:
- **`tests/hooks/contextHardcapGate.test.js`** — 12 cases covering under-cap pass-through, blocking with no run in flight, `Phase:

### Notes

- **No hook can call `/compact`** — it is a client-only command, so UKit cannot auto-compact on your behalf.

## 2.1.0 - 2026-08-16

Handoff autonomy wave: `/ukit:handoff-fullstack` runs a whole goal end-to-end without stopping to ask. Questions are collected once, up front, in the planning phase; everything that used to be a mid-run STOP now resolves automatically and keeps going.

### Added

- **Autonomy Contract in all four handoff commands.** `handoff-create` owns the single question window — one batched `AskUserQuestion` (max 4, recommended option first) before planning starts, covering scope, conflicting interpretations, subsystem choice and acceptance criteria only. `handoff-fullstack`, `handoff-implement` and `handoff-review` ask nothing between that window and the Final Report; each command carries a table mapping every former STOP to its required automatic behavior.
- **Run cursor + resume protocol (`docs/AI_HANDOFF/RUN.md`).** Every phase transition writes `Phase`/`Cursor`/`Next`.
- **`handoff-resume.sh` SessionStart hook** (manifest id `hook-handoff-resume`). Reads the run cursor and prints a resume banner with Goal/Base/Phase/Cursor/Next, plus two extra lines when the session started from `source: compact`. Advisory only, always exits 0, silent when there is no unfinished run.
- **Auto-fix loop after review (max 2 rounds).** Non-approved tasks are re-waved and re-implemented in parallel — agents read their own `## Reviewer Verdict` from disk — then committed and re-reviewed.
- **Planner Grounding + 12-point Self-Audit.** `handoff-planner` must verify that every Target File exists (or is marked `(new)`), that every Verification Command is a real `package.json` script, and that test file paths match the neighbouring test layout; then run a 12-point self-audit (coverage / correctness / test quality, including "could every listed test pass against an empty implementation?") and report the result. Compensates for dropping plan review from 3 rounds to 2.
- **Wave-boundary commit + context checkpoint.** Each wave ends with `git add -A && git commit -m "handoff:

### Changed

- **`git push` moved from the `ask` list to `allow`** in default settings, alongside `git add`, `git commit` and `git worktree`.
- **Subagent return contracts are now capped.** Executors return ≤10 lines (`TASK`/`STATUS`/`EXECUTOR_MODEL`/`FILES`/`RED`/`VERIFY`/`NOTE`), reviewers ≤6.
- **`context-window-guard.sh` is now run-cursor aware.** With an unfinished run it emits shed-context-and-continue instructions instead of the stop-and-`/compact` directive.
- **Same-wave file conflicts auto-serialize** instead of marking both tasks `needs_breakdown`:
- **A dirty working tree no longer blocks Phase 3.** It is committed as `handoff: checkpoint before implement` and the run continues.
- **Plan review loop cap: 3 rounds → 2**, then findings are applied and the run proceeds (logged as `### Round <N> — findings applied without re-review`). Config: `handoff.autonomy.planReviewRounds`.
- **Review diff range is now anchored to the plan commit** (`git log --grep='^handoff: plan' -n 1`) rather than the working tree, since waves are committed as they finish.
- **`handoff-planner` maximizes wave width.** `Dependencies: none` unless task B genuinely cannot be written without A's output — ordering preference, same code area and review order are explicitly not dependencies.
- **`feature-implementer` and `code-reviewer` run unattended in handoff mode.** Ambiguity resolves through task file → PLAN.md → surrounding code → recommended choice, recorded in `## Discussion`;
- **`handoff-model-guard.sh` gained a bash fast path** that skips the node spawn when the payload contains neither `AI_HANDOFF` nor `git push`.
