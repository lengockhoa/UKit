# Worklog

Track session-level execution details.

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

---

## 2026-08-10 — Task 13 (v2.0.1 plan): skill simplification + token-reduction pass

**Action**: Trimmed `templates/.claude/skills/**/SKILL.md` word count from 31,227 → 25,900 words (17%) via two techniques: (1) companion-file extraction — moved reference tables, worked examples, diagrams, and troubleshooting sections verbatim into new or existing companion `.md` files (`reference-tables.md`, `example-workflow.md`, `key-patterns.md`, `complete-example.md`, `diagrams.md`, `workflows-and-troubleshooting.md`, extensions to existing `reference.md`/`template-replacement-reference.md`), leaving a one-line pointer in `SKILL.md`; (2) in-place dedup for `duraone` — collapsed two Quick-Rules restatements that duplicated content stated in full elsewhere in the same file, and removed one line ("Không dùng Vuex/Pinia") that was a 100%-verbatim duplicate of the Stack table's State row. No skill behavior was deleted — only relocated or de-duplicated. Skills trimmed: pptx, sql-optimization-patterns, canvas-design, file-organizer, systematic-debugging (prior segment); docs-manager, test-driven-development, duraone, docx, testing-anti-patterns, pdf-processing-pro, pdf, root-cause-tracing, debugging-toolkit, subagent-driven-development, verification-before-completion, sharing-skills, pptx (2nd pass) (this segment). Left unedited (dense/behavioral, no safe extraction identified, consistent with the plan's "total trending down" criterion rather than a per-skill hard cap): docs-quality, update-status, delivery, next-step, research, frontend-design.

All 26 self-hosted skills (list confirmed via `ls .claude/skills/`) were mirrored byte-identical from `templates/.claude/skills/` to `.claude/skills/` after every edit.

**Dead-code pass**: investigated `src/` and `scripts/` (71 files) for zero-call-site candidates. Deleted 3 trivial barrel `index.js` re-export files with zero importers anywhere in the repo (every real usage already imported the concrete file directly): `src/core/router/index.js`, `src/core/validation/index.js`, `src/core/memory/index.js`. Did **not** delete `src/core/router/{router,advisor}.js` or `src/core/validation/{validator,confidence}.js`, despite having only their own dedicated test files as importers — `git log` shows these shipped in v1.1.0 (2026-04-21), predating this plan entirely, so they're out of this plan's scope, not something Task 13 introduced. They implement the 3-Tier Model Routing / Adaptive Autonomy validation behavior documented in `CLAUDE.md`, so they read as legacy feature code that was built but never wired into a CLI command path, not accidental cruft. Flagged for a separate maintainer decision on whether to wire them in or remove them — not silently deleted under the dead-code gate.

**Package size gate**: `tests/integration/packageArtifact.test.js` failed after the trim (packed size 1,683,032 vs the existing 1,680,000 threshold) because the packed artifact is dominated by binary assets (canvas fonts, OOXML XSD schemas) that trimming can't touch, and companion-file extraction relocates content rather than removing it. Per user decision, raised the threshold once (`1_680_000` → `1_684_000`, `5_283_000` → `5_291_000`) with a comment explaining why, following the same precedent already established in that file's comment history for prior legitimate feature waves.

**Why**: User asked to speed up UKit and to cut redundant/duplicate content ("NHỚ PHẢI BỎ BỚT NHỮNG CÁI THỪA... KHÔNG ĐƯỢC ĐỂ TRÙNG LẶP") as part of running the full v2.0.1 upgrade plan end-to-end.

**Files changed**: see companion-file list above under each skill's directory; `src/core/router/index.js`, `src/core/validation/index.js`, `src/core/memory/index.js` (deleted); `tests/integration/packageArtifact.test.js` (threshold comment + numbers).

**Verification**: `npx vitest run` — 810/810 tests, 56/56 files green. `profileSkills()` total word count confirmed trending down (31,227 → 25,900 across SKILL.md files). `diff -rq` confirmed every edited self-hosted skill's `.claude/skills/` mirror is byte-identical to its `templates/.claude/skills/` source.

---

## 2026-08-02 — Cycle 4: mechanically forced every image through `unic-vision`

**Action**: Handoff cycle 4, 10 tasks across 4 waves. New enforcement chain: `vision-router.sh` (`UserPromptSubmit`, fails OPEN) detects pasted/path/URL images and shells out to `extract-image.mjs --detect --mark-pending [--ref ...]`, which writes content-addressed `pending-<sha>.json` markers; `vision-gate.sh` (`PreToolUse` on `Edit|Write` only, fails CLOSED with exit 2) refuses the write until an `analyzed-<sha>.json` receipt exists whose self-reported model is vision-capable. A receipt from `unic-code`/`unic-smart`/`sonnet`/`opus` is treated as ABSENT and still blocks. `ukit-vision-analyst` (pinned `model: unic-vision`, tools `Read`/`Glob`/`Bash`) is the only lane that can clear the gate — `Read`/`Grep`/`Glob`/`Bash` are never gated or it would deadlock. `unic-gateway.mjs` detects `unicjsc.com` across Claude Code env, Codex config, Kilo config, and `OPENAI_BASE_URL`. Also repaired the never-shipped Cycle-3 orchestration config: `orchestration.escalation` now has real consumers in `route-task.mjs` (`repeatCount`/`rescueMode`/`stuckRisk` read config instead of hardcoded literals) and emits `escalatedTier` — one rung, capped at `smart`, with `vision` stripped from any configured `tierOrder`. Vision is a capability lane orthogonal to the three cost tiers, never a fourth tier.

**Why**: `unic-code` and `unic-smart` frequently cannot read images on the UNIC gateway. User required enforcement that is mechanical and non-bypassable, not advisory: "nếu không gắt thì sẽ ra kết quả sai luôn nếu analyze hình ảnh bị sai" — a wrong image analysis looks authoritative while being fabricated.

**Review + fix pass**: `code-reviewer` (claude-opus-5, executor was claude-sonnet-5) returned 9 approved/approved_minor + TASK-008 changes_requested. Fixed: (1) `detectUnicModeSafe()` is now tri-state — a missing/broken `unic-gateway.mjs` returns `null` (unknown) and DENIES the fallback-model exception instead of granting it, so deleting one gitignored file can no longer downgrade the gate into accepting a sonnet-authored receipt; (2) the model check is anchored `/^unic-vision$/i`, so `unic-vision-mini` and `not-unic-vision` no longer inherit capability by substring; (3) `findReceipt()` also searches sibling session dirs, because the gate keys on the payload's `session_id` while the analyst resolves its own from the newest transcript — divergence used to strand a valid receipt; (4) local-path and URL images now ARM markers via `--ref` instead of printing hint text only, closing the "2 of 3 image cases are advisory" gap; (5) `extract-image.mjs` no longer runs `main()` on import, which previously decoded images and pruned the real cache as an import side effect; (6) `--detect` no longer short-circuits `--mark-pending` when both are passed, which had left the gate permanently unarmed.

**Files changed**: `templates/.claude/hooks/vision-router.sh`, `templates/.claude/hooks/vision-gate.sh`, `templates/.claude/ukit/index/extract-image.mjs`, `templates/.claude/ukit/index/unic-gateway.mjs`, `templates/.claude/agents/ukit-vision-analyst.md`, `templates/.claude/ukit/index/route-task.mjs`, `templates/.claude/hooks/handoff-model-guard.sh`, `templates/.claude/settings.json`, `templates/CLAUDE.md`, `manifests/platform.full.yaml` (124→127 items), `.ukit/storage/config.json`, all `.claude/` live mirrors, `tests/handoff/cycle4/*` (11 suites), `tests/integration/packageArtifact.test.js` (size budget raised once to 1,680,000).

**Verification**: 14/14 handoff suites green (cycle3 + cycle4); `yarn test` 49 files / 736 tests pass. Real `node bin/ukit install` confirmed `vision-gate` is wired on `Edit|Write` ONLY.

**Incident**: a destructive test in `route-vision.test.mjs` wiped the live `.ukit/` tree (config + memory) mid-cycle; prior memory content was permanently lost. Fixed with a `withLiveConfig` save/restore helper, and both route suites now snapshot/restore `skill-router-state.json`, `route-cache.json`, and `output-history.json` on exit.

---

## 2026-07-26 — Added `ukit update` command + released v1.6.2

**Action**: New `ukit update` command (`src/core/update.js`, `src/cli/commands/update.js`, wired in `src/cli/index.js`) runs `npm install -g @ngockhoale/ukit` to upgrade the globally installed CLI to the latest published version. Documented in `README.md` maintainer/debug commands list. Bumped `package.json` to `1.6.2`, added a `CHANGELOG.md` entry covering this command plus the two previously-uncommitted fixes from this session (find-cause/map-impact tier downgrade, compact-pressure warning), and updated the hardcoded version assertion in `tests/core/packageVersion.test.js`.

**Why**: User asked for a command so `ukit update` behaves the same as manually running `npm install -g @ngockhoale/ukit`, then asked to cut a new release (git push + npm publish) at version 1.6.2 bundling all pending work.

**Files changed**: `src/core/update.js` (new), `src/cli/commands/update.js` (new), `src/cli/index.js`, `README.md`, `package.json`, `CHANGELOG.md`, `tests/core/update.test.js` (new), `tests/cli/updateCommand.test.js` (new), `tests/cli/index.test.js`, `tests/core/packageVersion.test.js`.

**Verification**: New tests for the update command (core spawn-success/error/non-zero-exit cases + CLI flag handling + routing) all pass. Full suite: 736/736 (`yarn test`). Release gate: `yarn release:verify` — artifact smoke, core suite, and `npm pack --dry-run` all passed.

---

## 2026-07-26 — Surface context-pressure warning to the model when auto-compact phase reaches soft/hard

**Action**: `compact-threshold.mjs` (`.claude/ukit/runtime/` + `templates/` mirror) mode `prompt` now returns the updated pressure state and, when `phase` is `soft` or `hard`, prints `[ukit-skill-router] Context pressure: <phase> (est X / soft Y / hard Z). Suggest running /compact soon, or I will self-summarize before continuing.` to stdout. `skill-router.sh` (`.claude/hooks/` + `templates/` mirror) previously redirected this script's stdout to `/dev/null` — changed to only suppress stderr, so the warning line now reaches the model via the `UserPromptSubmit` hook's additionalContext channel.

**Why**: User reported auto-compact "never really works" and they always have to compact manually. Root cause: `buildThresholdCompactPlan`/`writeThresholdCompactPlan` (the functions that build the human-readable compact plan) are only wired into `reinject-context.mjs`, which runs on the `PreCompact` hook — i.e. only *after* the host (Claude Code) has already started compacting. The `UserPromptSubmit` hook silently tracked token pressure into `.ukit/storage/cache/compact-pressure.json` every turn but never surfaced the soft/hard phase anywhere, so nothing ever prompted the model to suggest/self-compact proactively. User chose the lightweight fix (token-pressure warning only, no task-completion counter) over a bigger change that would also count completed tasks toward the phase.

**Files changed**: `.claude/ukit/runtime/compact-threshold.mjs`, `templates/.claude/ukit/runtime/compact-threshold.mjs`, `.claude/hooks/skill-router.sh`, `templates/.claude/hooks/skill-router.sh`, `tests/hooks/compactThresholdHook.test.js` (new).

**Verification**: New TDD test (`compactThresholdHook.test.js`) — RED before the fix (empty stdout), GREEN after. Full suite: 728/728 tests pass (`yarn test`).

---

## 2026-07-26 — Downgraded find-cause/map-impact orchestration contracts from smart to code tier

**Action**: `orchestration.contracts['find-cause'].modelTier` and `['map-impact'].modelTier` changed from `smart` to `code` in both `route-task.mjs` copies and `.ukit/storage/config.json`. `review-release` stays `smart`. Updated the `CLAUDE.md` "3-Tier Model Routing" table (both copies) to move `find-cause`/`map-impact` into the `code` row and reworded the tier-description row accordingly.

**Why**: User reported the system defaulted to opus/unic-smart on routine debug (`find-cause`) and shared-impact (`map-impact`) work, which was slower than needed. Decision: smart tier should be reserved for release review/audit (where a stronger independent model catches issues before ship) and for the existing escalation path (`debugLoopThreshold`=2 repeated-failure rule), not as the first-attempt default for everyday debugging/impact analysis. Sonnet/unic-code remains default for all edit/execute/implement work.

**Files changed**: `.ukit/storage/config.json`, `.claude/ukit/index/route-task.mjs`, `templates/.claude/ukit/index/route-task.mjs`, `CLAUDE.md`, `templates/CLAUDE.md`, `tests/handoff/cycle3/config-tiers.test.mjs`, `tests/handoff/cycle3/route-tier.test.mjs`.

**Verification**: 726/726 tests pass (`yarn test`), including the 3 handoff cycle3 tier tests run directly.

---

## 2026-06-06 — handoff-clear is sole commit+push gate for v1.5.16

**Action**: Enforced the rule that only `handoff-clear` commits and pushes to main. `handoff-review` now stops at "run /ukit:handoff-clear" with no merge instructions. `handoff-clear` Step 2 added: stage docs/AI_HANDOFF/, commit, merge handoff/integration → $BASE, push, delete integration branch.

**Files changed**: `templates/.claude/commands/ukit/handoff-clear.md`, `templates/.claude/commands/ukit/handoff-review.md`, `package.json`, `docs/MEMORY.md`, `CHANGELOG.md`.

---

## 2026-06-06 — Block auto-merge to main in handoff-review for v1.5.15

**Action**: Updated `handoff-review.md` Step 3 — removed automatic `git merge handoff/integration → $BASE`. Now reviewer stops and instructs human to do the final merge manually (or explicitly prompt AI).

**Why**: End user must be the one who commits to main. AI should not autonomously push code to the base branch.

**Files changed**: `templates/.claude/commands/ukit/handoff-review.md`, `package.json`, `docs/MEMORY.md`, `CHANGELOG.md`.

**Verification**: 712 tests pass. Logic change only (no code paths affected by tests).

---

## 2026-06-05 — Added handoff workflows to OpenCode template for v1.5.14

**Action**: Added 6 handoff slash commands (`ukit-handoff-status`, `ukit-handoff-create`, `ukit-handoff-implement`, `ukit-handoff-review`, `ukit-handoff-clear`, `ukit-handoff-abort`) to `templates/adapter-presets/opencode/opencode.template.json`.

**Why**: Kilo Code and OpenCode read custom slash commands from `opencode.json` `command` section. The handoff commands existed as `.claude/commands/ukit/*.md` but were not wired into the opencode template, so they were invisible in Kilo Code Workflows tab and OpenCode slash command picker.

**Files changed**: `templates/adapter-presets/opencode/opencode.template.json`, `package.json`, `docs/MEMORY.md`, `manifests/platform.full.yaml`, `templates/ukit/storage/config.json` (version template fix from v1.5.13).

**Verification**: 712 tests pass. Template JSON valid (12 commands).

---

## 2026-05-28 — Restructured AI_HANDOFF to folder + token budget + bugfix for v1.5.3

**Action**: Restructured single-file handoff into folder-based architecture with per-task isolation and auto-compact guard.

**Why this mattered**:
- Single `docs/AI_HANDOFF.md` was growing to 1400+ lines, wasting tokens on every AI read.
- No isolation between tasks — AI had to read entire backlog to implement one task.
- No code-level guard against handoff bloat; relied on behavioral rules only.
- `$(pwd)` literal was creating spurious directory when shell expansion failed.

**Changes applied**:
- Restructured `docs/AI_HANDOFF.md` → `docs/AI_HANDOFF/` folder: ACTIVE.md, RULES.md, PLAN.md, INDEX.md, HISTORY.md, tasks/, archive/.
- Each task is an isolated file in `tasks/TASK-xxx.md` — AI reads only the task it implements.
- Added `checkHandoffBudget()` in `taskRouting.js` — auto-warns when handoff exceeds 200 lines total or 80 lines per file.
- Added token budget rules in RULES.md: read order, file limits, auto-compact trigger.
- Updated manifest `platform.full.yaml` to install folder instead of single file.
- Updated `install.js`, `doctor.js`, `uninstall.js`, `taskRouting.js` for new path.
- Updated Safe Patch `post-edit-verify.mjs` to match `docs/AI_HANDOFF/` prefix (both template + local mirror).
- Fixed `$(pwd)` → `$PWD` in `skill-router.sh` and `verification-guard.sh` (template + local + installed).
- Deleted spurious `$(pwd)/` directory.
- Updated all test references (43 test files, 707 tests).

**Verification**:
- `yarn test` — 707/707 pass, 43 test files.
- `yarn release:verify` — all release checks passed.

## 2026-05-28 — Implemented handoff standardization for UKit v1.5.2

**Action**: Designed and implemented the first-class handoff workflow plus Safe Patch unblock for handoff authoring.

**Why this mattered**:
- Human brainstorming / idea dumps should auto-capture into a structured handoff that fast/less-smart AI can execute safely.
- Safe Patch was blocking normal `docs/AI_HANDOFF.md` authoring because large multi-hunk handoff edits exceeded delta budget.
- `ukit:handoff` prompts needed their own routing intent so they don't fall into generic `update-status` / `next-step`.

**Changes applied**:
- Added `intentMode: handoff` and `handoffFile` field to source route summary in `src/index/taskRouting.js`.
- Added `hasHandoffSignal()` matcher for English + Vietnamese handoff prompt detection.
- Synced handoff routing to template/local mirror route-task helpers.
- Made Safe Patch advisory for large `docs/AI_HANDOFF.md` authoring deltas in `post-edit-verify.mjs`.
- Added failing routing tests for explicit handoff/brainstorm-to-task prompts.
- Updated installed `next-step` skill to read `docs/AI_HANDOFF.md` first for handoff prompts.
- Made `templates/docs/AI_HANDOFF.md` a concise generic lifecycle template.
- Added changelog entry for 1.5.2.

**Verification**:
- `yarn test tests/hooks/safePatchProtocol.test.js` — passed: 12 tests.
- `yarn test tests/index/taskRouting.test.js -t "explicit handoff"` — passed.
- `yarn test tests/index/taskRouting.test.js` — passed: 48 tests.
- `node .claude/ukit/index/route-task.mjs "ukit:handoff" --adapter codex` — returned valid handoff route.
- `git diff --check` — passed.

**Outcome**:
- Patch `1.5.2` handoff cycle is implementable: `ukit:handoff` routes correctly, handoff authoring no longer blocked, template is generic, route mirrors and skills synced.
- Remaining: bump version surfaces, `yarn release:verify`, then tag/push/publish.

---
## 2026-05-11 — Bumped verified local patch candidate to 1.4.4

**Action**: Promoted the fresh-install git-noise fix into the next local patch candidate so the repo is ready for maintainer review/release work.

**Changes applied**:
- removed source-repo-only `.gitignore` negations from the shipped install template so fresh installs stop surfacing `.claude/` / `.codex/` changes
- added an install-pipeline regression test that initializes git and checks fresh-repo status output after `runInstallPipeline`
- bumped package/runtime/template version surfaces from `1.4.3` to `1.4.4`

**Verification**:
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 697 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.4`
- package dry-run metadata: size **1,606,534 bytes**, unpacked size **5,060,885 bytes**, file count **363**
- `git diff --check` — passed

**Outcome**:
- the repo now carries a verified local `1.4.4` patch candidate for the fresh-install git-noise fix

## 2026-05-11 — Published UKit v1.4.4 and passed registry smoke

**Action**: Published the fresh-install git-noise patch as `@ngockhoale/ukit@1.4.4` after local release verification, then validated the package from the public registry in a fresh temp project.

**Changes applied**:
- published `@ngockhoale/ukit@1.4.4` to npm
- verified the npm dist-tag moved `latest` to `1.4.4`
- ran fresh registry smoke in `/private/tmp/ukit-registry-smoke-144` using the published package, installed Codex tooling, and exercised the installed route helper on the git-noise fix prompt

**Verification**:
- `npm publish` — passed: `@ngockhoale/ukit@1.4.4`
- `npm view @ngockhoale/ukit@1.4.4 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.4`, `latest` = `1.4.4`
- `npm install @ngockhoale/ukit@1.4.4` in `/private/tmp/ukit-registry-smoke-144` — passed
- `./node_modules/.bin/ukit install --tools=codex` — passed
- `node .codex/ukit/index/route-task.mjs "fix fresh install git status noise after ukit install" --adapter codex` — passed

**Outcome**:
- `1.4.4` is now published and smoke-validated from the registry; only repository push/tag finalization remains

## 2026-05-10 — Bumped verified local patch candidate to 1.4.3

**Action**: Promoted the newly verified orchestration fixes from a working patch into a clean local patch-version bump so the repo is ready for the next maintainer release lane.

**Changes applied**:
- bumped package/runtime/template version surfaces from `1.4.2` to `1.4.3`
- refreshed package-artifact smoke budgets to fit the intentional route-audit / execute-first guidance growth without weakening the install-size guardrail
- re-ran artifact smoke, full suite, and release verification after the bump

**Verification**:
- `yarn test tests/integration/packageArtifact.test.js` — passed: 6 tests
- `yarn test` — passed: 43 files / 700 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 694 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.3`
- `git diff --check` — passed

**Outcome**:
- the repo now carries a verified local `1.4.3` patch candidate, while the published npm release remains `1.4.2` until maintainer publish/tag work is executed

## 2026-05-10 — Published UKit v1.4.3 and passed registry smoke

**Action**: Completed the publish lane for `1.4.3` after the execute-first routing and route-audit patch was fully verified locally.

**Changes applied**:
- published `@ngockhoale/ukit@1.4.3` to npm
- verified the npm dist-tag moved `latest` to `1.4.3`
- ran fresh registry smoke in `/private/tmp/ukit-registry-smoke-143` using the published package, installed Codex tooling, and exercised the installed route helper

**Verification**:
- `npm publish` — passed: `@ngockhoale/ukit@1.4.3`
- `npm view @ngockhoale/ukit@1.4.3 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.3`, `latest` = `1.4.3`
- `npm install @ngockhoale/ukit@1.4.3` in `/private/tmp/ukit-registry-smoke-143` — passed
- `../node_modules/.bin/ukit install --tools=codex` — passed
- `node .codex/ukit/index/route-task.mjs "fix route-task stopping too early after read-only step" --adapter codex` — passed

**Outcome**:
- `1.4.3` is now published and smoke-validated from the registry; only repository commit/tag/push finalization remains

## 2026-05-10 — Finalized GitHub release state for v1.4.3

**Action**: Matched the published npm patch with repository release history by committing the verified release content and pushing both `main` and tag `v1.4.3`.

**Verification**:
- `git push origin main` — passed
- `git push origin v1.4.3` — passed

**Outcome**:
- GitHub and npm now both reflect the same shipped `1.4.3` patch

## 2026-05-10 — Added execute-first orchestration guardrails and compact route audit coverage

**Action**: Continued the orchestration hardening pass so UKit now favors execute-first behavior when one safe path is clear, asks only when a real user decision is needed, and records compact route-audit evidence for routing/rescue decisions.

**Changes applied**:
- added golden execution-ladder coverage for the new rung-selection contract, including an execute-first imperative case and safer adjacent-rung bias expectations
- fixed routing edge cases that previously misread `login` as a debug signal, treated review prose containing “change” like an implementation command, or overcommitted targetless direct-edit prompts to `tiny-fix`
- added compact hook + installed route-task audit assertions so `.ukit/storage/cache/route-audit.json` captures execution mode / rescue state without storing raw prompt text
- strengthened reinjected guidance with execute-first wording and an explicit “ask only for real choices or risk confirmation” rule

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/hooks/reinjectContextHook.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js` — passed: 4 files / 221 tests

**Outcome**:
- UKit now has both routing-side and reinjected-guidance-side protection against the “explain first, stop early, ask again” failure mode, while still preserving user confirmation when there are multiple real options or genuine risk decisions to make.

## 2026-05-10 — Finished v1.4.2 stuck-lane rescue hardening

**Action**: Continued the anti-micro-step patch and finished the “same unfinished task comes back again” rescue lane so UKit escalates repeated partial routes instead of stalling in tiny increments.

**Changes applied**:
- added structured continuation rescue fields (`repeatCount`, `stuckRisk`, `rescueMode`) to source routing, installed `route-task`, Claude hook state, and reinject continuity output
- surfaced rescue guidance in reinjected context so repeated unfinished milestones explicitly push the model to finish the current bounded milestone before widening analysis
- fixed the installed `templates/.claude/ukit/index/route-task.mjs` handoff bug where `previous` was referenced instead of `previousState`
- updated package-artifact smoke thresholds narrowly to reflect the intentional orchestration/runtime growth introduced by the new rescue contract

**Verification**:
- `yarn test tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/hooks/reinjectContextHook.test.js tests/integration/installPipeline.test.js` — passed: 4 files / 217 tests
- `yarn test tests/integration/packageArtifact.test.js` — passed: 6 tests
- `git diff --check` — passed
- `yarn test` — passed: 43 files / 696 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 690 tests, local `npm pack --dry-run --json` passed for `@ngockhoale/ukit@1.4.2`
- package dry-run metadata: size **1,600,218 bytes**, unpacked size **5,032,944 bytes**, file count **363**

**Outcome**:
- the current v1.4.2 patch no longer just remembers “continuation required”; it now detects repeated unfinished returns and escalates into an explicit rescue mode aimed at getting the model to actually finish the active milestone
- local release verification is green again after the rescue patch, so this lane is ready for maintainer publish/tag work if desired

## 2026-05-10 — Published UKit v1.4.2 and passed registry smoke

**Action**: Completed the maintainer release lane for v1.4.2 by tagging, pushing, publishing to npm, and validating the shipped package from the registry in a fresh temp project.

**Changes applied**:
- added a durable architecture-memory note for the execution-contract ladder decision before publish
- amended the local release commit, moved tag `v1.4.2` onto commit `866c1f7`, then pushed `main` and the tag to GitHub
- published `@ngockhoale/ukit@1.4.2` to npm
- performed a fresh registry smoke install in `/private/tmp/ukit-registry-smoke`, ran `ukit install --tools=codex`, and exercised the installed route helper

**Verification**:
- `git push origin main && git push origin v1.4.2` — passed
- `npm publish` — passed: `@ngockhoale/ukit@1.4.2`
- `npm view @ngockhoale/ukit@1.4.2 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.2`, `latest` = `1.4.2`
- `npm install @ngockhoale/ukit@1.4.2` in `/private/tmp/ukit-registry-smoke` — passed
- `./node_modules/.bin/ukit install --tools=codex` — passed
- `node .codex/ukit/index/route-task.mjs "fix route-task stopping too early after read-only step" --adapter codex` — passed

**Outcome**:
- v1.4.2 is no longer just locally verified; it is now pushed, tagged, published, and smoke-validated from the public registry

## 2026-05-10 — Implemented UKit v1.4.2 micro-step UX fix

**Action**: Patched the routed agent flow so a tiny implementation request no longer gets nudged into “read a little, stop, wait for another prompt” behavior.

**Changes applied**:
- removed user/model-facing leakage of context-only helper prose (`pull-indexed-context`, `resolve-context`, `mode=LITE/FULL`) while preserving structured internal route state
- fixed implementation-vs-review routing so `Review*` path tokens do not hijack implementation prompts into `code-review`
- added explicit installed Claude/Codex execution-contract rules forbidding “done/applied/fixed” claims after read-only inspection alone
- bumped package/runtime/template surfaces to `1.4.2`
- adjusted packed-artifact unpacked-size threshold to fit the small instruction growth without cutting quality guidance

**Verification**:
- `yarn test tests/core/runtimeConfig.test.js tests/index/taskRouting.test.js tests/hooks/skillRouterHook.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js` — passed: 5 files / 202 tests
- `git diff --check` — passed
- `yarn test` — passed: 43 files / 685 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 679 tests, local npm pack dry-run passed for `@ngockhoale/ukit@1.4.2`
- package dry-run metadata: size **1,590,844 bytes**, unpacked size **4,971,605 bytes**, file count **363**

**Outcome**:
- v1.4.2 is locally release-ready and directly targets the user pain where a trivial change could require 4 prompts instead of one uninterrupted implementation pass.

## 2026-05-09 — Completed TASKS.md Batch 6 P2 performance and resource cleanup

**Action**: Finished the Batch 6 P2 performance/resource/correctness edge tasks from `docs/TASKS.md`.

**Changes applied**:
- bounded forced-anchor output/compact lines with hard-cap truncation
- made raw output recovery filenames collision-resistant while preserving readable slugs
- verified recovery hints survive tight summaries after multiple line removals
- normalized metadata removal targets once and trimmed tracked paths before matching
- resolved package-style `tsconfig.json` extends from `node_modules` for alias indexing
- deduped impact callers by file/symbol and removed changed-file self-caller noise
- added bounded cache insertion for query, related-test, and alias-context caches

**Verification**:
- `yarn test tests/core/outputCompression.test.js tests/core/compactThreshold.test.js` — passed: 22 tests
- `yarn test tests/cli/install-prune.test.js tests/integration/installPipeline.test.js` — passed: 128 tests
- `yarn test tests/index/indexing.test.js` — passed: 66 tests
- `yarn test tests/index/impactContext.test.js tests/index/impactCatalog.test.js` — passed: 9 tests
- `yarn test tests/index/indexing.test.js tests/index/verificationPlan.test.js tests/cli/indexTools.test.js` — passed: 91 tests

**Outcome**:
- Batch 6 is complete and verified; Batch 7 cleanup/DRY remains next in `docs/TASKS.md`.

---

## 2026-05-09 — Completed TASKS.md Batch 5 P2 data-safety cleanup

**Action**: Finished the Batch 5 P2 error-handling and data-safety fixes from `docs/TASKS.md`.

**Changes applied**:
- made `readJsonIfExists()` only swallow missing files and adjusted invalid JSON callers/tests
- surfaced invalid runtime config diagnostics while falling back safely
- fixed exact `.gitignore` entry detection and memory hygiene config normalization
- hardened uninstall invalid metadata handling plus safe deepest-first parent cleanup
- repaired git hook partial managed blocks without breaking reinstall idempotency
- added degraded route handling for unreadable index artifacts without crashing task classification

**Verification**:
- `yarn test tests/core/runtimeConfig.test.js tests/core/memoryRetrieval.test.js tests/integration/installPipeline.test.js` — passed: 142 tests
- `yarn test tests/core/runtimeConfig.test.js tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js` — passed: 11 tests
- `yarn test tests/core/ensureGitignore.test.js` — passed: 16 tests
- `yarn test tests/core/uninstall.test.js tests/cli/uninstall.test.js` — passed: 40 tests
- `yarn test tests/index/gitHooks.test.js` — passed: 5 tests
- `yarn test tests/index/taskRouting.test.js` — passed: 34 tests

**Outcome**:
- Batch 5 is complete and verified; Batch 6 remains next in `docs/TASKS.md`.

## 2026-05-09 — Implemented UKit v1.4.0 Adaptive Autonomy

**Action**: Promoted the autonomy-rule synthesis into a full UKit v1.4.0 local release while keeping `ukit install` as the human-facing workflow.

**Changes applied**:
- added runtime `autonomy.level` config with `conservative`, `balanced`, and `free-run` levels plus verification/delegation toggles
- added LITE/FULL route metadata mapped from existing task complexity without replacing the task type system
- made verification and delegation policy autonomy-aware while preserving destructive/release/security/business-logic safety rails
- synced source routing/verification behavior into installed helper templates and Claude hook policy
- bumped package/runtime/template/test surfaces to `1.4.0`
- updated changelog, CLAUDE/Codex/runtime docs, package artifact budget, and targeted tests

**Verification**:
- `yarn test tests/core/runtimeConfig.test.js tests/index/verificationPlan.test.js tests/index/taskRouting.test.js` — passed: targeted Adaptive Autonomy tests, 53 tests
- `yarn test tests/cli/index.test.js tests/cli/installCommand.test.js tests/cli/statusCommand.test.js tests/cli/doctorCommand.test.js tests/cli/memoryCommand.test.js tests/integration/installPipeline.test.js tests/index/indexing.test.js` — passed: CLI/install/index regression coverage, 221 tests
- `git diff --check` — passed
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 647 tests, local npm pack dry-run passed for `@ngockhoale/ukit@1.4.0`
- package dry-run metadata: size **1,588,035 bytes**, unpacked size **4,958,155 bytes**, file count **362**

**Outcome**:
- v1.4.0 Adaptive Autonomy was committed as `af19aa0`, pushed to `origin/main`, published to npm as `@ngockhoale/ukit@1.4.0`, and verified from the registry.
- `npm view @ngockhoale/ukit@1.4.0 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.4.0`, latest `1.4.0`
- registry smoke installed `@ngockhoale/ukit@1.4.0` into a temp global prefix, ran `ukit install --tools=codex` in a temp project, and confirmed `ukit --version` returned `ukit 1.4.0`.

## 2026-05-06 — Fixed global install .gitignore artifact resilience

**Action**: Investigated a reported `ukit install` failure after `npm install -g @ngockhoale/ukit@1.3.0` where the global package lacked `templates/.gitignore` and install crashed with `ENOENT`.

**Changes applied**:
- added a narrow built-in `.gitignore` fallback for the optional `gitignore-root` manifest item when its packaged source is missing
- kept all other missing manifest template sources as hard failures
- added an install-pipeline regression test that deletes `templates/.gitignore` from a copied template root and verifies install still completes
- bumped package/runtime/template/test surfaces to `1.3.1`

**Verification**:
- `yarn test tests/integration/installPipeline.test.js -t "optional packaged .gitignore"` — passed: 1 regression test
- `yarn test tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js tests/core/ensureGitignore.test.js tests/manifest/validateManifest.test.js tests/cli/statusCommand.test.js tests/cli/installCommand.test.js tests/cli/index.test.js tests/cli/doctorCommand.test.js tests/cli/memoryCommand.test.js` — passed: 9 files / 205 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 636 tests, local npm pack dry-run passed for `@ngockhoale/ukit@1.3.1`
- package dry-run metadata: size **1,585,527 bytes**, unpacked size **4,949,968 bytes**, file count **362**
- `npm view @ngockhoale/ukit@1.3.1 version && npm view @ngockhoale/ukit dist-tags --json` — passed: version `1.3.1`, latest `1.3.1`
- registry smoke installed `@ngockhoale/ukit@1.3.1` into a temp global prefix and ran `ukit install --tools=codex` in a temp project — passed; artifact still exposes the template as `templates/.npmignore`, and fallback wrote the target `.gitignore`

**Outcome**:
- v1.3.1 was committed, tagged, pushed, published to npm, and verified from the registry.

## 2026-05-06 — Added Safe Patch backup retention and bounded diff fallback

**Action**: Addressed release-review notes around backup growth, post-edit diff scalability, and intentional strict template handling.

**Changes applied**:
- added `safePatch.backupRetentionDays` default/validation/config help with a 30-day default
- pruned only dated `.ukit/storage/backups/YYYY-MM-DD` folders older than retention during risky pre-edit backup
- added `safePatch.deltaMaxDiffCells` default/validation/config help with a bounded fallback when LCS diff would allocate too much memory
- documented that `templates/**` strict shared-risk handling is intentional because templates become installed runtime behavior
- added tests for runtime config validation, backup pruning, and bounded diff fallback

**Verification**:
- `yarn test tests/core/runtimeConfig.test.js tests/hooks/safePatchProtocol.test.js` — passed: 2 files / 12 tests
- `bash -n templates/.claude/hooks/*.sh && bash -n .claude/hooks/*.sh` — passed
- `git diff --check` — passed
- `yarn test tests/core/runtimeConfig.test.js tests/hooks/safePatchProtocol.test.js tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js` — passed: 5 files / 165 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 635 tests, local npm pack dry-run passed
- package dry-run metadata: size **1,585,161 bytes**, unpacked size **4,948,807 bytes**, file count **362**

**Outcome**:
- v1.3.0 remains release-ready with safer backup storage hygiene and bounded post-edit diff memory behavior


## 2026-05-06 — Hardened Safe Patch verifier test invocation

**Action**: Removed the remaining test fragility around post-edit verifier execution by ensuring tests exercise the real shell hook path and never coerce non-numeric process errors into `NaN`.

**Changes applied**:
- normalized caught process exit status in Safe Patch test helpers so `EACCES`-style errors report status `1`, not `NaN`
- copied `post-edit-verify.sh` into the temp test runtime when Safe Patch helpers are installed
- added coverage that executes `post-edit-verify.sh`, proving the runtime path invokes the `.mjs` verifier through `node`

**Verification**:
- `yarn test tests/hooks/safePatchProtocol.test.js` — passed: 7 tests
- `git diff --check` — passed
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 633 tests, local npm pack dry-run passed

**Outcome**:
- v1.3.0 remains release-ready, with stronger test coverage for the post-edit hook execution path


## 2026-05-06 — Continued UKit v1.3.0 Safe Patch Protocol post-edit delta hardening

**Action**: Added post-edit delta verification after the initial v1.3.0 release-ready commit so backed-up shared-risk edits now record after hashes and flag broad rewrites.

**Changes applied**:
- added `templates/.claude/ukit/index/post-edit-verify.mjs`
- added `templates/.claude/hooks/post-edit-verify.sh`
- wired Claude `PostToolUse` for `Edit|Write` to run the post-edit verifier
- registered the new hook/helper in `manifests/platform.full.yaml`
- expanded Safe Patch tests for one-hunk delta recording and broad-rewrite blocking
- updated install wiring coverage for the new PostToolUse hook

**Verification**:
- `yarn test tests/hooks/safePatchProtocol.test.js tests/integration/installPipeline.test.js -t "Safe Patch Protocol|post-edit verifier"` — passed: 3 focused tests
- `yarn test tests/hooks/safePatchProtocol.test.js` — passed: 6 tests
- `yarn test tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js` — passed: 3 files / 153 tests
- `bash -n templates/.claude/hooks/*.sh && bash -n .claude/hooks/*.sh` — passed
- `git diff --check` — passed
- `yarn test tests/hooks/safePatchProtocol.test.js tests/manifest/validateManifest.test.js tests/integration/installPipeline.test.js tests/integration/packageArtifact.test.js` — passed: 4 files / 159 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 632 tests, local npm pack dry-run passed
- package dry-run metadata: size **1,583,917 bytes**, unpacked size **4,945,885 bytes**, file count **362**

**Outcome**:
- post-edit Safe Patch hardening is implemented and targeted/integration/package checks are green
- `yarn release:verify` passed after this continuation; remaining work is tag/push/publish



## 2026-05-06 — Implemented UKit v1.3.0 Safe Patch Protocol

**Action**: Promoted the Update Helper safe patch ideas into a UKit-native v1.3.0 Safe Patch Protocol implementation while keeping the end-user workflow centered on `ukit install`.

**Changes applied**:
- added text-profile, safe-patch-core, anchor-search, safe-patch, stale-spec-check, and pre-edit-backup installed helpers
- wired Claude `Edit|Write` hooks with stale-spec guard and pre-edit risky rollback bytes before skill-router
- added `safePatch` runtime config defaults and Vietnamese help
- extended shared-risk classification to installed runtime paths and added `editGuard=anchor-required` route summary hints
- updated README/Codex/Claude/AGENTS/CODE_MAP/CHANGELOG/test/package surfaces for v1.3.0

**Verification**:
- `yarn test tests/hooks/safePatchProtocol.test.js` — passed: 4 tests
- `bash -n templates/.claude/hooks/*.sh && bash -n .claude/hooks/*.sh` — passed
- targeted affected suite — passed: 12 files / 219 tests
- `yarn test tests/integration/packageArtifact.test.js` — passed: 6 tests
- `yarn release:verify` — passed: artifact smoke 6 tests, core suite 42 files / 630 tests, local npm pack dry-run passed
- package dry-run metadata: size **1,581,173 bytes**, unpacked size **4,937,810 bytes**, file count **360**

**Outcome**:
- v1.3.0 Safe Patch Protocol is release-ready locally; tag/push/publish remain as maintainer release actions

## 2026-05-06 — Safe Patch Protocol research captured

**Action**: Imported the user-provided Update Helper safe patch research into the real UKit source repo as a v1.3.0 planning note.

**Changes applied**:
- added `docs/research/2026-05-06_update-helper-safe-patch-ideas.md`
- added a `docs/TASKS.md` Ready for AI item for the v1.3.0 Safe Patch Protocol
- updated `docs/STATUS.md` to note the docs-only research/task update while preserving v1.3.0 release state

**Verification**:
- source spot-check only: confirmed `package.json` version is `1.3.0` and `.claude/settings.json` `Edit|Write` hooks currently route through `protect-files.sh` + `skill-router.sh`
- no tests run because no source behavior changed

<!-- Entries before 2026-05-05 archived to docs/WORKLOG_ARCHIVE.md. Keep this file < 600 lines. -->

