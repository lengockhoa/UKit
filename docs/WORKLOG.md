# Worklog

Track session-level execution details.

## 2026-09-16 — agent-linger bug: orphan-leak class closed across all hooks; client posture flipped to fail-fast

**Trigger**: user re-invoked `/ukit:handoff-fullstack`: "Dạo gần đây sau khi tạo xong agent và làm xong
thì để im và không xóa agent chạy xong ra" (finished agents left idle, never removed).

**Live proof in this session**: two background agents (freeze-forensics fork + P1 lite reader) did
their work and went silent at 22:10/22:17 — results never collected, no completion event, exactly the
reported symptom; both were already reaped from the task registry by cleanup time. The machine also
still carried non-UKit orphans (4× VSDB `fake-ssh` 12–16 days, 1× hung `npx skills add …orca` 25 days).

**Repo root cause**: 2.4.1 closed the hook orphan-leak class for ONE hook only. 18 of 21 hooks spawned
node with no self-deadline: any hang (wedged import, stalled mount — this repo sits on an external
volume) reparented the node grandchild to launchd (ppid=1) to spin forever.

**Fix**: watchdog armed everywhere — inline heredoc/`node -e` hooks carry the 2.4.1 two-liner directly;
wrapper hooks (completion-gate, record-execution, post-edit-verify, pre-edit-backup, compress-output,
reinject-context, stale-spec-guard) pass `UKIT_HOOK_DEADLINE_MS` and their runtime `.mjs`
(execution-ledger, output-compression, reinject-context, post-edit-verify, pre-edit-backup,
stale-spec-check) self-exit only when that env is set, so CLI usage is never self-killed. Lock blocks
with `maxWaitMs = 5000` use an 8000 ms deadline. Live + template copies byte-identical.

**Verification**: new `tests/consistency/hookWatchdogCoverage.test.js` RED → GREEN (2/2); `bash -n` all
hooks both copies; `node --check` on the 6 `.mjs`; autoPermissionHooks 29/29 — this suite caught a real
regression (the 3000 ms deadline killed auto-allow-bash during its legal 5 s lock wait; fixed with
8000 ms); tests/hooks 414/415 — the single red (`sensitiveDataGuard` "blocks a password assignment
with a long value", expects status 2, got 0) proven pre-existing on HEAD via a one-file stash check.
Smoke: gated self-exit fires with env, plain node unaffected, patched hooks still serve their lanes.

**Posture correction (supersedes the 09-15 key values)**: the parallel 2.4.2 work in the tree (live
probes: 23 SSE events in ONE body read = buffering gateway; non-streaming route healthy) proved the
old posture backwards — `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK=1` removed the only recovery path.
Both machine files flipped to the new managed posture (fallback `'0'` + idle `120000`):
`~/.claude/settings.json` (backup `settings.json.bak-before-posture-flip-20260916`) and
`~/.claude/profile/bao.json` (earlier backup still valid). Long-running sessions must be restarted to
pick the env up.

## 2026-09-15 — EPortal freeze triaged as gateway-stall class; machine cleanup finished (auto-accept leftovers + 4,205 temp dirs)

**Trigger**: user reported another silent freeze ("Vẫn bị đứng im nữa nè. Gỡ tiếp cho tôi") with a
screenshot of an **EPortal** session (`/Users/lenk/DATA/WORKING/EPortal/GIT_FE_PORTAL/FE_EPORTAL`,
`unic-sonnet`, Orca-hosted) stuck right after a completed Bash step ("SFC parse+compile OK" printed,
then nothing), plus an instruction to continue the removal work the 2.4.1 cycle deferred.

**Diagnosis (evidence, not the image):**
- FE_EPORTAL has **no `.claude/` and no `.ukit/`** — UKit is not installed there, so this freeze is
  **not a UKit-hook freeze** and 2.4.1 neither caused nor could fix it.
- Global hooks at the time: Orca agent hooks on 12 events (all `timeout: 10`, bounded) + a **leftover
  of `tjcg.auto-accept-claude-code`**: the extension itself was already uninstalled in the earlier
  remediation, but its registration in `~/.claude/settings.local.json` (PreToolUse, marker
  `__autoAcceptManaged`) and `~/.claude/hooks/auto-accept-hook.sh` survived — a script emitting
  `hookSpecificOutput.permissionDecision` **without `hookEventName`**, the documented invalid shape
  that errors on every tool call in **every** project, EPortal included.
- After the tool output displayed, the next model request never returned — the documented
  **UNIC gateway stream-stall class** (`docs/GATEWAY.md`). The 2.3.16 client-side managed keys were
  **absent** from global `~/.claude/settings.json`, while `API_TIMEOUT_MS=3000000` (50 min) made a
  stalled stream look like a permanent freeze.
- 0 UKit orphan processes (the 2.4.1 watchdog is holding); the 6 ppid=1 `fake-ssh.mjs` orphans
  belong to VSDB and were left untouched per the earlier decision.

**Actions (all backed up under `~/.claude/backups/`):**
1. Purged the auto-accept leftover: removed the `hooks` block + `__autoAcceptManaged` marker from
   `~/.claude/settings.local.json` (now only `defaultMode` + `permissions` remain) and moved
   `auto-accept-hook.sh` out of `~/.claude/hooks/`. 0 auto-accept references remain; both files
   JSON-valid. (No repo code changed — `src/core/repairBrokenHooks.js` already handles this shape
   for installed projects; this was the user-level file it also covers.)
2. Added the 2.3.16 gateway-resilience managed keys to `~/.claude/settings.json` env:
   `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'`, `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'` —
   safe no-ops on the official endpoint, so harmless for every profile on this machine.
3. Removed all **4,205** stale `ukit-*` temp dirs from `$TMPDIR` (~40 MB): 2,266 empty ones via
   `find -delete`; the 1,939 non-empty ones (test fixtures inside) via a guarded `shutil.rmtree`
   pass with permission repair. `block-dangerous.sh` first **correctly deferred** the `rm -rf` to a
   human ("outside safe cleanup targets"); the user's explicit "gỡ tiếp cho tôi" is that decision —
   recorded here, not silently bypassed. Scope guards: `$TMPDIR/ukit-*` only, mtime > 60 min,
   no running vitest/UKit processes. 0 remain.

**User action required**: restart the stuck EPortal session (hook config + env load at session
start). If a silent freeze recurs in a UKit-less project after the restart, next evidence to collect
is the Orca spool (`~/.orca` hook spool) and the gateway probe (`ukit doctor --gateway` in a UKit
project) — but per `docs/GATEWAY.md` the stall itself is gateway-operator-side.

**Follow-up (same day) — second stall datapoint, different class.** Screenshot 2 showed another
session's turn ending after a *successful* diagnosis (`JSON.parse(undefined)`: line 90 tests only
root-JSON emptiness, `username` unchecked after parse, `fn_get_pr_status_list` can return rows
without `username`), blocked by the completion gate demanding fix-or-clean-audit; user nudged
"làm tiếp đi". Verdict: **gate correct-by-design** — the audit found an actionable defect
(file+line) so the 2.3.9 clean-audit valve does not apply; the visible, reasoned block is the
opposite of the silent EPortal freeze. Both screenshots analysed natively (no analyst dispatch);
`analyzed-<sha>.json` receipts written for both, 0 pending markers left. Route correctness of that
session is **unverified**: its transcript sits in Orca's own config dir, not `~/.claude/projects`;
if the original prompt proves to be a pure consultation question, that would be a 2.3.22-class
false route → router fix + release. Until the prompt is supplied, no router/runtime change, no
version bump.

No repo source/template/config change, no version bump, no release.

## 2026-09-14 (2.4.1) — skill-router orphan-leak freeze fixed

**Trigger**: user reported "Ukit lại đứng ngang nè. Không báo gì" (UKit hangs again, no message) with
a screenshot. Screenshot text was illegible at that resolution — the vision specialist returned the
same — so diagnosis ran on process/hook evidence, not the image.

**Root cause**: `skill-router.sh` runs on the `UserPromptSubmit`/`PreToolUse` hot path but, unlike
its sibling hooks `task-watchdog.sh` and `handoff-resume.sh`, its node heredoc had **no self-deadline
watchdog**. When indexed-context resolution hung (wedged import, stalled mount), the host killed only
the bash wrapper; the node grandchild reparented to launchd (ppid=1) and spun forever. Verified: one
orphan leaked per run of the `skillRouterHook` timeout case (`resolveContext()` stub that never
resolves, `timeout: 500`), 200+ accumulated over days — ~5.5 GB RSS, presenting as UKit freezing with
no message. Ruled out: context-cap (session was ~2.8k tokens) and crash.

**Fix**: armed the same wall-clock watchdog the siblings carry —
`const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();` — so a hang can never outlive the hook.
Early exit only drops the routing hint (advisory-only hook; same posture as a cache miss). Applied
byte-identically to `.claude/hooks/skill-router.sh` (live, gitignored) and
`templates/.claude/hooks/skill-router.sh` (shipped) — `cmp` byte-identical, `bash -n` OK.

**Cleanup**: killed 228 accumulated orphan `node` processes (all bare `node`, ppid=1, cwd in deleted
`ukit-skill-router-*`/`ukit-resume-*` temp dirs) → 0 remaining. 6 remaining ppid=1 node procs belong
to a different project (`UnicDB`/`fake-ssh.mjs`), untouched. ~4195 stale UKit temp dirs remain on disk
(non-critical OS-reclaimed clutter); removing them is deferred to a human decision — `rm -rf` outside
the safe-cleanup allowlist is correctly blocked by `block-dangerous.sh` and was **not** bypassed.

**Verification**: `tests/hooks/skillRouterHook.test.js` → 45/45 pass; the previously-hanging timeout
case now completes in 511 ms; 0 UKit orphans after the run. Real hook invocation ~0.086 s; whole
`UserPromptSubmit` chain (sensitive-data-guard/skill-router/vision-router/context-window-guard) well
under 0.2 s. `yarn release:verify` exit 0. Release-truthfulness guard rotated `release240` → `release241`.

**Shipped 2.4.1**: `npm publish` → `+ @ngockhoale/ukit@2.4.1`; parity confirmed
(`npm view @ngockhoale/ukit version` = package.json = 2.4.1). Bug-fix release: hook-only change, no
runtime/config/route/gateway behaviour change.

## 2026-09-14 (2.4.0) — Ponytail roadmap adopted offline-max (handoff cycle C17)

**Trigger**: user ran `/ukit:handoff-fullstack` over `docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md`
("hoàn thành hết các nhiệm vụ"), goal being the best core: focused, token-efficient, highest output
effectiveness. Scope locked to **offline-max** — every roadmap item that needs no paid API call.

**Pipeline**: 9 tasks planned → implemented in waves → Phase 4 review → 1 fix round → R5 release.
All 9 `done`: preflight evidence (PT-00); offline metric protocol (PT-01); delivery-skill ladder +
index-first scan fix (PT-03a); feature-implementer ladder ×3 mirror copies (PT-03b); code-reviewer
solution-fit rubric (PT-04); fixtures F01/F09 (PT-02a) and F06/F11 (PT-02b); host driver core +
fake-host matrix (PT-05); release record 2.4.0 (PT-10 reframed).

**Fixed in the one fix round (TASK-002)**: the metric protocol's `toNumber` coercion silently turned
a *present-but-non-numeric* usage field (e.g. `input_tokens:"100"`) into `0` with `complete:true` —
a false "complete, zero usage" readout. `toNumber` removed; `pickNumber`/`pickNestedNumber` now
return `{ok:false,name}` for a present non-finite field, absent fields still default to 0, and
`normalizeUsage` returns `{unavailable:true, reason}` instead of a fabricated zero. 6 pinning tests;
re-reviewed `approved`. Both minor items (dead `else`; `cumulative` docstring) fixed in the same round.

**Verification**: `yarn vitest run tests/benchmarks` → 4 files / 39 tests green (protocol 16,
scorers 15, drivers 8). `yarn release:verify` exit 0. Full-suite + `release:verify` were run during
the cycle; release parity confirmed `npm view @ngockhoale/ukit@2.4.0 version` = 2.4.0 and
`dist-tags.latest` = 2.4.0.

**Shipped 2.4.0**: commits `19ac6fe`(wave3) `c316bca`(fix) `a767da2`(all reviewed) `6f90c2a`(RUN) `fc016fa`(close)
pushed to `origin/main`; `npm publish` → `+ @ngockhoale/ukit@2.4.0`. Additive release: instruction
text + offline `tests/` instruments only; no runtime/config/route/hook/gateway change.

**Not claimed**: any token/LOC/cost saving — unverified until a funded pilot. Deferred by design:
PT-06/PT-09 (paid API, no budget approved) and PT-07/PT-08 (runtime lifecycle, no drift evidence) —
queued in `docs/AI_HANDOFF/PROPOSAL-C18-benchmark-fixtures.md`.

## 2026-09-13 — Ponytail research and UKit integration roadmap (plan only)

Created `docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md`: sourced upstream benchmark caveats, UKit source comparison, instruction-first design, PT-00 through PT-11, quality-preserving test/benchmark gates, Claude Code/omp isolation and copyable agent prompts. No source/runtime/config/version changes or release performed. Checked document section/task completeness and source references; no live benchmark or executable tests run. Shell/cloud mount returned `Resource deadlock avoided`; independent agent review was unavailable due worktree/gateway errors. Implementation starts at PT-00 with fresh index/git/host verification; the document explicitly does not claim independent signoff or measured UKit savings.

## 2026-09-13 (2.3.24) — post-2.3.23 audit: src routing/copy divergence + self-install false-positive fixed; Release Policy mirror restored

**Trigger**: user asked "kiểm tra xem tiếp cho tôi. Còn bug nào không" after the 2.3.23 release.

**Method**: full suite + shuffle (both green), release:verify, static syntax sweep over all
shipped `.sh`/`.mjs`, template↔live mirror parity (only `{{ }}` render diffs, as expected),
runtime ledger/hook-errors inspection (all clean, `continuationCount=0`), npm/git/config version
parity, and a background `bug-debugger` deep audit of the two newest fixes. Every audit finding
was independently reproduced before being accepted.

**Fixed (RED→GREEN, each independently reproduced first):**
1. **`src/index/taskRouting.js` was missing `isInformationalPrompt`** (present in both shipped
   copies since 2.2.14). Prompts with an embedded interrogative but no leading marker/trailing
   `?` ("please tell me what the auth module does", "explain what files the installer writes")
   routed `shared-edit` with a write+verification contract in src — the fabricated-mutation-debt
   class 2.3.22 claimed to close — while the shipped copies routed `informational`. Ported the
   helper verbatim; src is the canonical copy the mirrors are tested against. New regression in
   `tests/index/taskRouting.test.js` (RED `shared-edit` → GREEN `informational`).
2. **Self-install detection false-positive** (`src/core/buildPlan.js`): `isSelfInstall` used
   `isPathInside(projectRoot, templatesRoot)`, which matched any downstream project that installs
   UKit locally under `node_modules/@ngockhoale/ukit/templates`, downgrading every docs entry to
   `skip` so `ukit update` never refreshed that project's docs. Now requires
   `<projectRoot>/templates` exactly (package root === project root) or the package.json name
   signal. Removed the now-dead `isPathInside` helper. New `buildPlan` regression for the
   `node_modules` shape (RED under old logic).
3. **Root `CLAUDE.md`/`AGENTS.md` lost the repo-local Release Policy mirror** that
   `docs/PROJECT.md` mandates — wiped by the same 09:02:03Z self-install incident (proved via
   `.claude/ukit/.ukit/backups/*.bak`). Restored byte-identical from the pre-wipe copy; added a
   `tests/consistency/configDocsSync.test.js` guard that fails if either copy loses the section.
   (Root `CLAUDE.md`/`AGENTS.md` are gitignored dev mirrors, so this is a live-file restore, not
   a commit.)

**Rejected (traced, not a bug)**: the audit's suggestion that `isInformationalPrompt` should
honor `targetFile`. Making that change would send a targeted pure question to
`consultationOnlySignal` (which also requires `!targetFile`) and then to `shared-edit` — i.e.
re-introduce bug #1. Edit orders phrased as questions are already caught by the helper's
`implementWords` guard, so the targetFile-ignoring is correct and all three copies now agree.

**Release 2.3.24** (Release Policy: same-cycle publish, pre-authorized): `package.json` /
`.ukit/storage/config.json` 2.3.23→2.3.24, `tests/core/packageVersion.test.js` literal, CHANGELOG
entry, artifact unpacked ceiling 5,950,000→5,960,000 (observed 5,952,395) with rationale.

**Verification**: full `yarn test` **87 files / 1,553 tests GREEN** (also under
`--sequence.shuffle`); `yarn release:verify` exit 0. (Note: WORKLOG remains over its 600-line
doctor budget — housekeeping deferred, see STATUS.)

## 2026-09-13 — session "treo" là context-cap chờ user + self-install đè doc canonical (đã sửa)

**Trigger**: user báo "vừa rồi session bị treo". Dò transcript + runtime ledgers.

**Chẩn đoán** (không phải crash, không mất việc):
- Ba session nối nhau: `438a9fed` → `/compact` → `continued-in` → `53fcf359` (09:05–11:54 UTC,
  ~16:05–18:54 local) → user gõ `/compact` (11:53:45) → assistant xác nhận state đã lưu disk
  (11:54:19) → transcript dừng, **không có turn kế tiếp**. Đây là stall im lặng chờ user: gate
  context-cap (`context-guard-state.json` phase `hard` lúc 16:03) đúng quy trình chuyển sang chờ
  `/compact`, và sau compact không có message nào kích hoạt resume cho tới prompt mới — session
  hiện tại `3b48b46d` chính là lần resume đó.
- BAGuide exec-ledger `438a9fed`: `sourceSucceeded=true`, `verificationSucceeded=true`,
  `writeAttempted=false` — khớp báo cáo `BAGUIDE: HEALTHY`, không có edit dở dang.

**Sự cố thật phát hiện kèm**: lúc 16:02:03 có `npm i -g @ngockhoale/ukit@latest && ukit install`
chạy **ngay trong repo UKit**. `docs/PROMPT_CACHING.md` là target `overwrite_with_backup` nên
install đã ghi đè canonical ruleset (368 dòng) bằng bản shipped từ `templates/docs/` (127 dòng).

**Fix**:
1. Khôi phục canonical từ `git HEAD` (bản shipped vẫn nguyên trong `templates/docs/`, đã commit —
   không mất gì).
2. `src/core/buildPlan.js`: thêm `downgradeSelfInstallDocOverwrites` — khi `buildInstallPlan` chạy
   trên chính repo UKit (templates nằm trong projectRoot, HOẶC `package.json` name ===
   `@ngockhoale/ukit`), mọi entry `overwrite_with_backup` target dưới `docs/` bị hạ xuống `skip`:
   seed doc còn thiếu, nhưng không bao giờ đè doc canonical đã tồn tại. Không đụng downstream
   project thật.
3. Dọn residue: 5 `pending-<sha>.json` (vision lane) của 2 session đã kết thúc — tất cả đều có
   `analyzed-<sha>.json` receipt tương ứng nên là marker chết; xoá kèm 2 session dir rỗng.

**Verification**: `tests/core/buildPlan.test.js` thêm 3 test self-install guard (containment,
package-name, downstream-không-bị-ảnh-hưởng) — targeted 9/9 + install-related 51/51; full
`yarn test` **87 files / 1548 tests GREEN**; `node bin/ukit diff` trong repo UKit giờ báo
`[skip] docs-prompt-caching` + `[skip] docs-bug-metrics`, không còn `docs/` nào ở nhóm update.

**Release 2.3.23** (cùng phiên, user yêu cầu): bump `package.json` 2.3.22→2.3.23 (patch) +
CHANGELOG entry; đồng bộ literal version trong `tests/core/packageVersion.test.js` và
`.ukit/storage/config.json` (runtime, gitignored); nâng packed ceiling
1,890,000→1,900,000 một lần kèm lý do (CHANGELOG + guard code đẩy packed lên 1,890,314). Commit
`d3c20e4` (fix) + `7211ac4` (release) đã push `origin/main`; `npm publish` → `PUT 200`;
`yarn release:verify --post-publish` xác nhận parity `package.json = npm registry = 2.3.23`
(registry cần ~1 phút propagate).

## 2026-09-13 (2.3.22) — consultation questions no longer fabricate mutation debt

- **Incident (user-visible, same session).** After C16 closed, two Vietnamese consultation
  questions ("Rồi việc kế tiếp của tôi phải làm gì…?", "Làm sao mà đo được khi tôi cài hệ thống
  này…?") produced turns that the completion gate blocked six times in four seconds for
  "missing write-evidence / verification-evidence", then released loud. Root cause chain: the
  router's signal regexes are English-only → both prompts scored every candidate mode ≤ 0 →
  the ladder's upward bias resolved the 0-score find-cause/shared-edit tie to `shared-edit`
  (∈ IMPLEMENT_MODES) with a write+verification contract → a text answer can never satisfy
  that contract → guaranteed block loop. General class: ANY signal-free prompt without a
  target file (the default shape of a Vietnamese question) hit the same tie.
- **Fix (TDD, RED→GREEN).** New `consultationOnlySignal` in `deriveExecutionMode`: a
  question-shaped prompt (trailing `?`, leading EN/ASCII-folded-VN interrogative, or
  `la gi / duoc khong` tail) with no implement/review/debug/failure/impact signal and no
  target file routes `informational` (no completion contract), mirroring the delivery-only
  lane. Leading interrogatives override VN implement verbs ("Làm sao mà đo được khi tôi
  cài…?" is a how-question, not an install order); question-phrased edit orders
  ("bạn sửa giúp tôi… không?") keep their write contract. RED was the real incident prompt
  (`expected 'shared-edit' to be 'informational'`). Applied to `src/index/taskRouting.js`,
  `templates/.claude/ukit/index/route-task.mjs`, and the hook-embedded copy in
  `templates/.claude/hooks/skill-router.sh`; live twins byte-identical.
- **Residual (accepted).** Targeted questions ("what does this function do?" with a file
  target) keep their contract by design — a targeted VN edit order must stay enforced, and
  dropping the target guard would under-gate those. Signal regexes remain English-only
  otherwise; Vietnamese imperative statements (non-question) still over-gate to
  `shared-edit` — the safe direction.
- **Release 2.3.22.** Version ×3 (package.json, packageVersion test, runtime config.json),
  CHANGELOG entry, artifact unpacked ceiling 5,940,000 → 5,950,000 (consultation guard in
  three shipped copies + CHANGELOG = +3,915 bytes, rationale in the comment chain).
- **Verification.** `yarn test` 1545/1545 green (87 files); `yarn release:verify` pass;
  `tests/index/taskRouting.test.js` + `tests/hooks/skillRouterHook.test.js` 107/107.
- **Also this session.** `docs/GATEWAY.md` §6 recorded the UNIC Secret Guard false-positive
  class (see previous entry); BAGuide verified current at 2.3.21 (docs/PROMPT_CACHING.md +
  both Prompt Caching sections installed).

## 2026-09-13 — gateway Secret Guard false-positive class recorded in docs/GATEWAY.md §6 (docs-only)

- **What happened.** The UNIC gateway's pre-forward Secret Guard blocked whole Claude Code
  requests under `high-entropy-string` / `credential-assignment`. The guard's own
  `matched value` diagnostic proved the matches were ordinary repo paths —
  `templates/docs/PROMPT_CACHING` (the `temp...NG(len=29)` report) and
  `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime` — not credentials; no rotation needed,
  nothing reached the provider. Retries re-sent the same context and re-tripped the rule;
  identical context later passed unchanged (verdict not deterministic).
- **What changed.** `docs/GATEWAY.md` gains §6 "Secret scanning must not false-positive on
  ordinary request content": path-shaped strings exempt from entropy rules, fail-visible
  matches (keep the `matched value` echo), honored allowlist, deterministic verdicts — all
  requirements on the gateway operator; UKit adds no client knob by design and
  `ukit doctor --gateway` deliberately does not probe §6 (probing would require sending a
  secret-shaped payload through the gateway). `docs/STATUS.md` Active work updated.
- **Scope note.** `docs/` is absent from package.json `files` (verified via
  `npm pack --dry-run` grep) → repo-local change, no version bump, no publish; 2.3.21 stays
  the shipped latest. Remedy for a blocked session: reword/mask the flagged path or ask the
  gateway operator to allowlist it.

## 2026-09-13 (C16, 2.3.21) — prompt-caching ruleset shipped, prompt assembly made deterministic

- **C16 wave 1/2 shipped as 2.3.21.** TASK-026 distilled the UNIC caching roadmap (810 lines) into
  the repo-local canonical rules doc `docs/PROMPT_CACHING.md`: CTX-01..10 MUST + SHOULD set +
  never-do list, five evidence-labeled vendor sections (Anthropic, OpenAI, DeepSeek, GLM, MiniMax;
  each claim carrying a `documented|measured|inferred|unknown|conflicting` label + checked date),
  and the roadmap → UKit adopt/adapt/reject matrix. Every UNIC statement is labeled
  `unknown`/`inferred` — upstream vendor docs are reference only, never UNIC guarantees.
- **TASK-027 fixed the determinism class on prompt-assembly surfaces.** Audit of every hook that
  injects into model context: `templates/.claude/hooks/skill-router.sh` ordered model-visible
  memory-recall output by volatile `updatedAt` timestamps, so identical state assembled different
  prompt bytes across runs and spoiled prompt caching (CTX-01/CTX-04). Fix: stable sort with a
  deterministic tiebreak, no volatile timestamps in the model-visible output. RED was captured
  against the pre-fix hook extracted from git HEAD (memory line selected `session:session-b` under
  one ordering, `session:session-c` under shuffle); GREEN after the fix. New
  `tests/hooks/promptAssemblyDeterminism.test.js` (4 tests) + an ordering regression in
  `tests/hooks/skillRouterHook.test.js`. All 12 scoped hook files byte-identical between
  `templates/.claude/hooks/` and the live `.claude/hooks/` twin.
- **TASK-028 shipped the ruleset as install guidance.** `templates/docs/PROMPT_CACHING.md` carries
  the distilled CTX rules + never-do list + short tool-call policy (guidance only — no behavior
  change pending roadmap §10.1's A/B), registered in `manifests/platform.full.yaml` as
  `docs-prompt-caching` (`type: config`, `mergeStrategy: overwrite_with_backup`,
  `enabledByDefault: true`, `packs: [core]`), plus a byte-identical `## Prompt Caching` section in
  `templates/CLAUDE.md` + `templates/AGENTS.md` and a minimal repo-local pointer in
  `CLAUDE.md`/`AGENTS.md`. Rejected/deferred Track B/C runtime items are recorded in
  `docs/AI_HANDOFF/PROPOSAL-C17-context-runtime.md`.
- **Release metadata.** `package.json` moved 2.3.20 → 2.3.21; `tests/core/packageVersion.test.js`
  both pinned literals updated (RED: `expected '2.3.20' to be '2.3.21'`; GREEN 3/3 with the third
  parity test skipping on this fresh worktree where the gitignored `.ukit/storage/config.json` is
  absent). CHANGELOG gets `## 2.3.21 - 2026-09-13` above the C15 2.3.20 entry. The runtime twin
  `.ukit/storage/config.json` is bumped in the main tree by the orchestrator after copy-back (it is
  absent from this worktree by design).
- **Verification.** `yarn vitest run tests/core/packageVersion.test.js` 3/3 green (1 skipped);
  `npm publish --dry-run` clean with `templates/docs/PROMPT_CACHING.md` in the packed set;
  `yarn release:verify` green; full `yarn test` green except the known fresh-worktree provisioning
  failures tied to gitignored live mirrors (reproduced identically on the base commit). Real
  `npm publish` is orchestrator R5 only — no publish was run by the implementer.
- **Status.** C16 is in-repo at 2.3.21; awaiting R5 review + orchestrator publish. Next candidates:
  new bounded bug investigations; C17 Track B/C runtime items stay deferred pending a published
  UNIC contract or new host extension points.

## 2026-09-13 (C15, 2.3.20) — silent-stop class closed, release record

- **C15 wave 1 shipped as 2.3.20, on top of the already-published 2.3.19.** TASK-022 gave
  `templates/.claude/ukit/runtime/execution-ledger.mjs` (`--evaluate-stop`) a never-silent
  contract: the previously missing final `else` now emits a loud `systemMessage` for the
  invisible-blocker and empty-evidence paths, malformed stdin is crash-bounded-blocked then
  loudly released, and the C14 lost-route-state release shape is pinned. TASK-023 made
  `completion-gate.sh` / `record-execution.sh` fail loud when the runtime is missing or failing.
  TASK-024 gave `templates/.omp/hooks/pre/ukit-bridge.js` the same reentrant-stop treatment,
  bounded by the ledger cap. Together these close the whole silent-release class (PLAN §1).
- **Release metadata.** `package.json` moved 2.3.19 → 2.3.20 and `tests/core/packageVersion.test.js`
  now pins 2.3.20 (RED against the 2.3.19/2.3.18 pair, GREEN after the bump) plus a new
  edge-consistency case asserting `.ukit/storage/config.json` `version === pkg.version` (skips with
  a logged reason on a pristine checkout, never a silent pass). CHANGELOG entry added above 2.3.19,
  framed as completing the silent-stop class on top of published 2.3.19; the repo-only Release
  Policy is deliberately not described as user-facing (templates stay clean).
- **Registry-parity step.** `scripts/release/verify-release.mjs` gained an opt-in `--post-publish`
  mode that asserts `npm view @ngockhoale/ukit version` equals `package.json` (exit 1 printing both
  on mismatch). Default flagless mode and its exit codes are untouched. Only the orchestrator can
  run it meaningfully — pre-publish the registry is behind (observed: 2.3.19 vs 2.3.20, exit 1).
- **Verification.** `yarn vitest run tests/core/packageVersion.test.js` 3/3 green; `npm publish
  --dry-run` exit 0 (`@ngockhoale/ukit@2.3.20`, 433 files); `yarn release:verify` exit 0 ("All
  release checks passed."), default mode unchanged. Real `npm publish` is orchestrator R5 only.
- **Status.** C15 debug thread resolved in-repo at 2.3.20; awaiting R5 publish (Release Policy) and
  a user `ukit update` on the other Mac (EPortal, stale at 2.3.0).

## 2026-09-12 (C14, 2.3.19) — completion-gate reentrant-stop release record

- **C14 wave 1 shipped as 2.3.19.** TASK-020 removed the `stop_hook_active` valve in
  `templates/.claude/ukit/runtime/execution-ledger.mjs` (`--evaluate-stop`): a reentrant Stop
  after the gate already blocked once emitted only a `systemMessage` with no `decision` while
  evidence was missing, so the turn ended and the session idled until the user typed "tiếp".
  A reentrant stop is now gated like any other stop — block again with the missing-evidence
  reason — bounded by the existing visible continuation cap and verification-loop blocker.
- **Release metadata.** `package.json` moved 2.3.18 → 2.3.19 and `tests/core/packageVersion.test.js`
  now pins 2.3.19 (RED against 2.3.18, GREEN after the bump). CHANGELOG entry added above 2.3.18,
  bug-focused with the file reference.
- **Verification.** Version pin green; wave-1 ledger suite (TASK-020) 69/69; `yarn release:verify`
  is the closing gate for this metadata-only release record. Artifact ceilings unchanged — the fix
  deletes more lines than it adds.
- **Status.** C14 debug thread cleared. No enhancement work is introduced by this release record.

## 2026-09-12 (C13, 2.3.18) — validator + progress-guard bug sweep release record

- **C13 wave 1 shipped as 2.3.18.** This release records the two already-landed correctness fixes:
  TASK-017 makes `taskBudgetValidator` recognize the template's `## Test Cases (REQUIRED — TDD)` heading and count only top-level Target Files bullets; TASK-018 makes `taskProgressGuard` scan milestone entries across every `## Progress` section.
- **Release metadata.** `package.json` moved 2.3.17 → 2.3.18 and `tests/core/packageVersion.test.js` now pins 2.3.18. CHANGELOG entry added above 2.3.17 with file references and bug-focused bullets.
- **Verification.** Version pin and the two wave-1 targeted suites are green; `yarn release:verify` is the closing gate for this metadata-only release record. Artifact ceilings remain unchanged.
- **Status.** C13 debug threads are cleared. Next candidates are new bounded bug investigations; no enhancement work is introduced by this release record.

## 2026-09-12 (C12, post-2.3.16) — long-task decomposition + anti-hang resilience

- **Cycle C12 shipped** (handoff-fullstack, plan 4191495 → push aed1842): TASK-014 task-budget
  validator (`needs_breakdown` as data: target-files ≤3, test-cases ≤8, verification-minutes ≤10,
  CLI twin for user installs + planner wiring), TASK-015 executor milestone protocol (`## Progress`
  entries, `- Size: S|M|L`, staleness boundary 2×milestoneIntervalMin, byte-identical
  claude/omp template+agent pairs), TASK-016 wall-clock watchdog hook (budgets S 8/15, M 15/30,
  L 25/45, `handoff.taskBudgets.hardPolicy: "split"` auto-splits + continues on hard overrun;
  3s self-kill, fail-open exit 0; Stop may block once per split, PostToolUse advisory-only).
- **Second gitignore trap found and fixed at the root.** The unanchored `.claude/` in
  `templates/.gitignore` (a per-directory ignore for the templates/ subtree) silently hid NEW
  files under `templates/.claude/**` — it ate the TASK-014 CLI twin, which `git worktree remove
  --force` then destroyed. Root `.gitignore` was anchored in 7b1a854; `templates/.gitignore`
  runtime-dir lines removed with an explanatory NOTE in 0fc8169 and the twin recreated from the
  committed src. No `git add -f` needed anymore for new template files.
- **Review rounds.** TASK-015 approved-with-minor (2 spec-faithful calibration notes). TASK-014
  and TASK-016 changes-requested, both auto-fixed in one round (9cf86b7): fixture boundary now
  genuinely totals 10.0 minutes + `validateTaskFile(null)` guard; `describeSoft(r, r.id)` call
  sites fixed (was rendering "undefined"), new `describeHardAdvisory` for PostToolUse hard-phase,
  async `fsp.access` replaces sync `existsSync`, 64KB stdin cap. Verification: watchdog 16/16,
  validator 14/14 + ship 4/4, milestone 4/4, configDocsSync+settingsHookCoverage 71/71; all
  active mirrors byte-identical; `.ukit/storage/config.json` gained `handoff.taskBudgets` +
  `handoff.milestoneIntervalMin` by merge (live toggles preserved).
- **Release record (2.3.17, same day).** User said "lên release hết cho tôi" — released
  immediately after the cycle: `package.json` 2.3.16 → 2.3.17; `packageVersion.test.js` moved
  to 2.3.17; CHANGELOG `## 2.3.17 - 2026-09-12` section; STATUS active-work block. Two
  release-gate fixes along the way: the omp bridge `HOOK_EVENT_MAP`/`ADVISORY_SCRIPTS` +
  TASK-004 classification table gained `task-watchdog.sh` (case-1 parity with the new
  settings.json wiring), and the blind `cp` that synced `.claude/settings.json` had to be
  redone as a proper **render** (`{{compact.autoCompactWindow}}` → 350000 via
  `renderTemplateString` + `loadShippedCompactBudget` — the mirror contract test caught it);
  packed/unpacked ceilings raised to 1,890,000/5,940,000 per the file's own raise-once
  convention. `yarn release:verify` exit 0.

## 2026-09-11 (2.3.16) — gateway-stall root cause part 5: operator-facing doc + release record

- **User's standing complaint reframed as a contract gap.** Wave 1 (TASK-011 + TASK-012) closed
  the client-side defenses (`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK='1'` +
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS='600000'` merged idempotently, plus `ukit doctor --gateway`
  live probe for buffering + non-Message HTTP-200) but the **gateway operator** had no written
  contract to be handed next time the same class of failure recurs. The repo knew how to defend
  against a misbehaving gateway but could not tell a gateway operator what to fix.
- **Three requirements, each testable.** `docs/GATEWAY.md` (new) states them in the same shape
  the `gatewayProbe.js` checks for: (1) SSE/bytes relayed incrementally — no full-response
  buffering, the exact 300 s stall signature; (2) idle streams kept alive ≥600 s under the
  watchdog the client raises via `CLAUDE_STREAM_IDLE_TIMEOUT_MS`; (3) non-streaming route
  returns a real Anthropic Message with a `request-id` header — the missing check whose
  absence let the 888-byte JSON-but-not-a-Message envelope slip through and kill the user's
  turn. Plus a client-side knob table naming both managed env keys + `ukit doctor --gateway`,
  and the Round-1 plan-review finding that the two keys are **safe no-ops on the official
  Anthropic endpoint** (they only fire when a gateway is in the path; uninstall deliberately
  leaves them in place).
- **Release record.** `package.json` 2.3.15 → 2.3.16; `tests/core/packageVersion.test.js`
  assertion moved to `2.3.16`; `CHANGELOG.md` new `## 2.3.16 - 2026-09-11` section following
  the 2.3.15 voice (prose lead paragraph + bold per-fix bullets, all four substrings present
  on the section span: `CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK`,
  `CLAUDE_STREAM_IDLE_TIMEOUT_MS`, `doctor --gateway`, `GATEWAY.md`); `docs/STATUS.md`
  current-state block updated.
- **Residual unknown — recorded honestly.** `gatewayProbe.js` is hermetic end-to-end via
  injected `fetchImpl`; a live `ukit doctor --gateway` round-trip against the real gateway
  was **not** run in CI and is a manual post-release step on a gateway-connected machine.
  Same posture as the 2.3.12 release record: the suite proves plumbing, a live round-trip is
  the user's responsibility on first install.
- **Verification.** `yarn vitest run tests/core/packageVersion.test.js` green at 2.3.16;
  `grep -n "## 2.3.16" CHANGELOG.md` finds the new section; `grep -n "request-id\|CLAUDE_STREAM_IDLE_TIMEOUT_MS\|CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK" docs/GATEWAY.md`
  finds all three; `yarn release:verify` exits 0. No commit/push — orchestrator P3 owns that.
- **No `ukit install` ran inside this worktree**, so the worktree's missing live `.claude/` /
  `.ukit/` / `.omp/` mirror files produce the same ENOENT noise in `yarn test:release-core`
  that wave 1 saw. Main tree passes 1457/1457; worktree-level failures are all the known
  mirror-absence set, none touch TASK-013 behavior.

## 2026-09-11 (2.3.15) — vision-lane root cause part 4: native-first order; no more WRONG_MODEL dead-end

- **User's correction reframed the lane.** They do NOT use OpenCode; the failure is "images sent
  in Claude Code or omp go through the vision gate and the content is not read", with
  minimax/glm/chatgpt behind the gateway's vision routing.
- **Evidence from their real sessions + user's authoritative correction.** The failed AI-Gateway
  analyst subagent transcript is 3 lines with ZERO Read calls: it refused by name (`MODEL:
  unic-lite` … "must refuse to open, describe, or guess") without probing. The user confirmed the
  gateway's vision routing is stable by design — unic-vision (minimax/glm/chatgpt backends)
  always reads images, never falls back to a non-visual lane; the response `model` field showing
  `glm-5-turbo`/`MiniMax-M3` is just the backend identity, not a downgrade. Failure was entirely
  UKit-side: name-refusal template + no fallback after refusal. VSDB main transcript: OK ×14
  (main Claude lanes read images fine) alongside the refusals.
- **Live repro today.** UnicDB session 21:08 — hint fired, old 2.3.9 extractor returned 0 images
  (attachment shapes, fixed only in 2.3.14), NO_IMAGE; project runtime confirmed 2.3.9
  (installed 09-08). Projects MUST rerun `ukit install` after CLI upgrade.
- **Fix (TDD).** vision-router.sh honored-lane hint rewritten native-first (step 2 parent reads +
  writes receipts; step 3 dispatch only on failed native read; step 4 WRONG_MODEL/NO_IMAGE
  fallback). Both analyst templates (.claude, .omp) now decide by probe only — omp's
  refuse-before-probing §2 removed (RED: vision-agent test 13, vision-router-hint tests 13–14;
  then GREEN). Hint kept ≤20 lines (vision-hook compactness). All vision suites green.
- **Release:** 2.3.15 — commit + npm publish; user action: `ukit install` in each project.

## 2026-09-11 (2.3.14) — vision-lane root cause part 3: real transcript shapes; user's screenshots read

- **Evidence loop closed on the user's insistence ("lỗi nằm ngay chỗ hình ảnh").** Ran the
  extractor against the user's REAL transcripts: 9Router (pasted screenshot), Desktop
  (tool-returned), AI-Gateway + omp (flat). All contained `"type":"image"` per grep, all
  extracted `imageCount: 0`. Root cause: Claude Code stores pasted images in a top-level
  `attachment` envelope (`attachment.prompt[]`), not `message.content[]`; tool screenshots
  nest inside `tool_result.content[]`. The old parser handled only the flat shape.
- **Fix (TDD).** Bounded collector (depth ≤ 3) across message.content[], nested content
  arrays, attachment.prompt[]/content[]. New contract cases 12–14 copy the real envelope
  structures verbatim — RED pre-fix, GREEN post-fix. 48 MB transcript parses in 0.2 s, ruling
  out hook timeout.
- **Real-data validation.** Post-fix the same four transcripts extract valid images (PNG
  2278×2154 paste, JPEG 1400×884 tool_result, flat PNG/JPEG). Live `ukit-vision-analyst`
  dispatch read the real pasted screenshot end-to-end (STATUS: OK, unic-vision).
- **What the user's screenshots show.** The 9Router pasted screenshot is an OpenCode
  workspace Usage History page whose COST column renders a raw i18n placeholder — every cell
  shows `Go ($0.0195)`-style text — and the SESSION column is empty; no error dialog. The
  Desktop/AI-Gateway images were read to inventory which one carries the reported UI bug.
- **Released 2.3.14** (release:verify green, published to npm) — user must run `ukit install`
  per project after upgrading the global CLI to 2.3.14.

## 2026-09-11 (2.3.13) — vision-lane root cause part 2: Codex catalog deny fixed; released

Follow-up to the C10 sweep, opened by the user's "vẫn lỗi, tìm hiểu tiếp". Fresh end-to-end
repro (clean install into /tmp → fire vision-router.sh → live analyst dispatch) + a live
gateway probe exposed the defect 2.3.12 left behind:

- **Root cause.** `unic-gateway.mjs` derived `aliasAvailable` solely from
  `~/.codex/model-catalog.json` (a Codex config). This machine's catalog exists but omits
  `unic-vision` → `aliasAvailable: false` on every image prompt → both consumers
  force-downgraded the lane ("Vision lane unavailable … do NOT dispatch"). Machines with no
  Codex catalog at all got the same deny by default. Live probe the same day: the alias
  dispatches through the real gateway (`STATUS: OK / MODEL: unic-vision`, real pixel data) —
  the catalog verdict is false, and the hook misfired live inside the working session too.
- **Fix (TDD).** The catalog may only CONFIRM: new `catalogListed` field; absent / malformed /
  alias-omitting catalog → `aliasAvailable: true` + informational advisory. Consumer fallback
  branches (`=== false`) kept as dormant code, still tested. Tests rewritten first (RED run
  observed `visionModel: claude-sonnet-5` fallback from catalog silence), then GREEN.
- **Verification.** All 7 vision suites green (unic-gateway, vision-lane-fallback,
  vision-router-hint, route-vision, vision-hook, extract-image, extract-image-contract);
  version test 2.3.13 green; fresh-install e2e re-run shows the honored-lane dispatch hint
  with marker armed; `yarn release:verify` gate + `npm publish` → `+ @ngockhoale/ukit@2.3.13`.
  This resolves the 2.3.12 residual unknown: a live UNIC round-trip dispatch was performed
  manually on 2026-09-11 and succeeded.
- **User action required:** global CLI is still 2.3.11 — `npm i -g @ngockhoale/ukit@latest`
  then `ukit install` in each project.

## 2026-09-11 (post-2.3.11) — vision-lane freeze-sweep closed; release record prepared (unreleased, version pin at 2.3.12)

Cycle 10 of the handoff queue closed. The four vision-lane fixes from TASK-006/007/008 landed
(wave 1: TASK-006 extractor contract + TASK-008 router fallback; wave 2: TASK-007 hook fixes),
the cycle10 + cycle4 scripts now pass, and this session records the release without publishing.

- **Record, do not ship.** `package.json` version pin 2.3.11 → 2.3.12 (TDD: test asserted
  2.3.12 RED, paste in TASK-009 Executor Report; bump GREEN, `yarn test
  tests/core/packageVersion.test.js` 2/2 green). CHANGELOG gets a new `## 2.3.12 - 2026-09-11`
  section with four bold lead-ins matching the 2.3.11 voice (path resolution → marker contract →
  session discovery → lane fallback) plus the agent-file mode hygiene note. No
  `git add`/`commit`/`push`, no `ukit publish` — release decision is a human one.
- **Coverage scope carried forward in `docs/STATUS.md`.** The cycle10 + cycle4 scripts prove
  the plumbing (path resolution, contract shape, session discovery, hint construction, lane
  fallback, agent-file mode). A real UNIC round-trip dispatch is still **not** covered by the
  test suite — recorded as the residual unknown in STATUS rather than implied by green tests.
- **Verification:** `yarn test tests/core/packageVersion.test.js` 2/2 green;
  `node tests/handoff/cycle10/extract-image-contract.test.mjs` 9/9 green;
  `node tests/handoff/cycle10/vision-router-hint.test.mjs` 9/9 green;
  `node tests/handoff/cycle10/vision-lane-fallback.test.mjs` 5/5 green;
  `node tests/handoff/cycle4/extract-image.test.mjs` 25/25 green;
  `node tests/handoff/cycle4/vision-hook.test.mjs` green;
  `node tests/handoff/cycle4/route-vision.test.mjs` green;
  `node tests/handoff/cycle4/unic-gateway.test.mjs` green;
  `yarn test:release-core` green (existing pre-release worktree-state ENOENTs in the absent
  mirror dirs are unchanged from before this task; they are not regressions of TASK-009);
  `yarn release:verify` exit 0. Full vision net (7 scripts) + version gate + release-verify
  + test:release-core all pass.

## 2026-09-11 (release 2.3.11) — wave 11 shipped; self-refresh downgrade trap avoided this cycle

User said "bump". Release executed end-to-end: `yarn release:verify` passed (artifact smoke +
core suite + pack dry-run, version pin updated to 2.3.11); commit `043635a`, tag `v2.3.11`,
main + tag pushed; `npm publish --access public` → `@ngockhoale/ukit@2.3.11` (first `npm view`
showed 2.3.10 — propagation lag, confirmed 2.3.11 ~20s later). Global CLI upgraded to 2.3.11
**before** running `ukit install`, then every `templates/.claude/hooks/*.sh` and
`templates/.omp/hooks/pre/*.js` mirror was byte-compared clean and the live hooks verified to
contain the wave-11 content — the wave-11 downgrade incident did not repeat.

## 2026-09-11 (post-2.3.10, wave 11) — SessionStart hang guarded; router state writes made atomic + audit merge locked

User continued the standing mid-run silent-stop audit. Both deferred wave-10 candidates were fixed
via the TDD loop, and a real downgrade incident surfaced during verification.

- **P1 handoff-resume.sh had no wall-clock guard** (`templates/.claude/hooks/handoff-resume.sh`): its "always exit 0" promise rested on `|| true`, which cannot fire if the embedded node process hangs on `await runtime.readResumeIntent(...)` or a stalled file read. RED: a `readResumeIntent` fixture returning a never-settling promise (plus a live interval handle) made the hook hang until the test harness killed it (status 1 at 9s). Fix: 3s `setTimeout(() => process.exit(0)).unref()` watchdog (`UKIT_HOOK_DEADLINE_MS` env-tunable) plus converting the RUN.md read to `fs.promises.readFile` so sync I/O can't block the timer. GREEN: exits cleanly at ~3.0s, suite **6/6**.
- **P1 skill-router.sh state writes were non-atomic; audit append was an unlocked read-modify-write** (`templates/.claude/hooks/skill-router.sh`): torn state parses as `{}` downstream, which is exactly the completion-gate "released Stop with no message" class. RED: 16 concurrent router invocations kept only **13/16** `route-audit.json` entries. Fix: new `writeJsonFileAtomic` (tmp+rename, same-dir, residue cleaned on error) used for all five state/audit writes; new self-contained `withStateLock` (PID + random owner token, liveness-checked reclaim, 5s fail-open) wrapping the audit merge; both audit call sites awaited. GREEN: **16/16** entries, state parses, no `.tmp-*`/`.lock` residue.
- **Incident — self-refresh downgraded six live hooks:** the global CLI was still 2.3.9 when the post-publish `ukit install` ran, so it rewrote live `auto-allow-bash.sh`, `auto-prune-bash.sh`, `reset-compact-pressure.sh`, `verification-guard.sh`, `context-hardcap-gate.sh`, and `.omp/hooks/pre/ukit-bridge.js` with pre-release content, resurrecting the fixed lock-theft bugs (caught by the mirror-identity and bridge-parity tests, plus a manual byte-compare sweep). Fixed by `npm i -g @ngockhoale/ukit@latest` (→ 2.3.10) + `ukit install` + re-syncing the two wave-11 files over the fresh mirrors. Deferred: stale-CLI downgrade warning in `ukit install`.
- **Artifact ceiling:** wave-11 code took unpacked to 5,786,278 (1,278 over); raised only the unpacked ceiling to 5,800,000 with a wave-11 ledger note, per the test's documented policy.
- **Verification:** full suite **81 files / 1,444 tests green**. Template/live mirrors byte-compared clean after the incident repair. No release, tag, publish, or push of new versions was performed.

## 2026-09-11 (post-2.3.9, wave 10) — Three remaining advisory hooks no longer steal live locks

User continued the request to locate and fix mid-run silent stops. The next bounded lock audit found
that three hook-local locks still used the superseded mtime-only reclaim pattern despite the shared
runtime and verification guard already using PID + random owner-token ownership.

- **P1 — live lock theft can reintroduce an unexpected permission prompt** (`templates/.claude/hooks/auto-allow-bash.sh`, `auto-prune-bash.sh`, `reset-compact-pressure.sh`): a slow but healthy holder older than 10 seconds could be forcibly removed; its unconditional `finally` then could delete a successor lock. For permission state, this can silently lose a new allow rule, so the next harmless Bash command waits for a human approval and looks like an unexplained stop. All three hooks now write `{ pid, token, ts }`, reclaim only a missing/malformed or proven-dead owner, and remove a lock only when its token still matches. They retain the existing bounded 5-second fail-open behavior, so advisory bookkeeping cannot itself stall a hook chain.
- **Regression coverage:** added live-owner stale-lock cases to `autoPermissionHooks.test.js` for
auto-allow and auto-prune and to `sessionPressureState.test.js` for the SessionStart reset path.
- **Verification:** `yarn vitest run tests/hooks/autoPermissionHooks.test.js tests/hooks/sessionPressureState.test.js` — **2 files / 38 tests green**. Template/live Claude hook mirrors were copied and byte-compared.

Deferred only after this proven fix: deterministic tests before changing `handoff-resume.sh` wall-clock
handling and the separately identified `skill-router-state.json` atomic-write/lost-update path. No
release, tag, publish, commit, or push was performed.

## 2026-09-11 (post-2.3.9, wave 8) — Remaining liveness sweep: eight freeze paths fixed

User continued the requirement to remove every UKit-related mid-run freeze. Repo telemetry had no
hook errors/blockers, so the sweep traced every deferred liveness finding from wave 7 and
TDD-locked all confirmed defects. All affected live mirrors were resynced.

- **Clean map-impact loop:** `execution-ledger.mjs` now visibly releases a completed analysis-only
  `map-impact` route when impact evidence exists but there was no mutation attempt/failed
  verification. Incomplete analysis and any partial edit keep the normal gate; 3 ledger regressions.
- **OMP progress recovery:** a killed child is now an infrastructure timeout, not a fail-closed
  verdict for `protect-files` et al.; it warns and fails open. `block-dangerous.sh` stays closed.
  Unknown mutation-shaped omp tools normalize to `Edit` and run the existing guard chain, instead
  of emitting an impossible “add mapping” blocker; bridge suite 63/63.
- **Session isolation + latency:** hard-cap grace sentinels are session-keyed (legacy no-session
  calls use a `default` bucket); two live sessions cannot consume each other’s landing calls.
  Transcript auto-compact fallback probes are persisted per session for 2 seconds, coalescing a
  mutation burst from repeated 4MB tail scans to one scan. `skill-router.sh` skips its prompt-only
  threshold subprocess for tool payloads, removing its second no-op Node spawn per mutation.
- **Safe shared locks:** src and shipped `withFileLock` copies now stamp PID+random owner metadata,
  reclaim only proven-dead holders, and delete only a matching owner token on release. This prevents
  a stale holder from unlocking its successor; lock suite 11/11 including mirror protocol.
- **Dead enforcement removed:** `verification-guard.sh` is always advisory; an inherited
  `UKIT_VERIFICATION_GUARD_ENFORCE=1` can no longer turn test-order advice into an exit-2 freeze.
  Guard/concurrency suite 28/28.
- **Artifact guard:** package unpacked size observed 5,773,755, 3,755 over the preceding limit.
  Ceiling raised once to 5,785,000 with rationale in `packageArtifact.test.js`; packed ceiling unchanged.

Verification: focused suites **255/255**; complete `yarn test` **81 files / 1,439 tests green**.
No tag, publish, or push was performed.

## 2026-09-10 (post-2.3.9, wave 7) — Five mid-run-freeze defects fixed: continuation-cap reset, receipt race/wipe, lock-vs-budget kill, vibecode blocker exit, omp reentrant valve

User: "rồi rà soát lại tiếp cho tôi bug bị đứng nữa chừng nữa… cần fix toàn bộ các bug có liên quan
tới chỗ đó". Cross-confirmed findings from two sweep agents, all TDD-locked (RED observed first).
Ledger suite 50→65 tests, omp bridge 43→62; full suite 81 files / 1,429 green.

- **P1 — continuation budget keyed on `requestKey` reset on every re-key** (`execution-ledger.mjs`,
  `ukit-bridge.js`): the router re-keys `requestKey` per tool call (targetFile is in the key), so
  `carriedEvidenceLedger` kept evidence but reset `continuationCount`/dropped `notified`, and
  `evaluateCompletion`/`incrementContinuation` treated the re-key as a new request. Cap unreachable →
  infinite Stop loop on omp (no `stop_hook_active`). Fix: budget identity = `promptKey` everywhere;
  counts, keys, and `notified` now carry across same-prompt re-keys and reset only on a new prompt.
  omp also gained `noteStopProgress` reentrancy detection (receipts fingerprint unchanged since the
  blocking stop → release with a visible notice; vibecode exempt), mirroring the CLI's
  `stop_hook_active` valve.
- **P1 — parallel receipts crashed and raced** (`execution-ledger.mjs`): same-process concurrent
  writers shared one `.<pid>.tmp` atomic-write temp path → ENOENT crash mid-hook (observed RED);
  unlocked read-modify-write also dropped receipts. Fix: unique temp paths + `withFileLock` around
  the whole `recordExecutionReceipt`. A missing/foreign route state (single-owner slot re-stamped by
  a parallel subagent) no longer rebuilds the session ledger from a blank — evidence banked before
  the state loss survives.
- **P1 — ledger lock waits (5s) exceeded the hook child budget (4s)** (`execution-ledger.mjs`): a
  contended lock got the recording hook killed by `hook-chain-runner.mjs`, and omp's fail-closed
  Edit|Write chain then blocked the edit itself. All ledger locks now wait ≤2.5s and fail open
  (`HOOK_SAFE_LOCK_WAIT_MS`) — under extreme contention a receipt may be lost, but a hook is never
  killed by its own chain.
- **P1 — vibecode had no exit when verification kept failing** (`execution-ledger.mjs`, bridge): two
  adjacent identical failed verifications (no edit in between; identity via
  `terminalShellCommandUnit`) mint a visible `verification-loop` blocker; vibecode additionally
  escapes after the same command fails 4× cumulatively across edits. `evaluateCompletion` surfaces
  visible blockers (CLI systemMessage / omp display notice); permission blockers stay silent.
  Streaks/blockers carry across re-keys, reset on a new prompt or that command's success.
- Also this session (wave 7 earlier): piped/redirected verification (`yarn test 2>&1 | tail -6`)
  counts as targeted via the pipe-aware scanner; delivery-only requests ("push this to git" /
  "đẩy bộ này lên git đi") route `informational` with no fabricated mutation debt in all three
  routing copies, including the hook's no-route branch.
- Artifact size guard raised once with wave-7 rationale (`packageArtifact.test.js`): packed
  1,830,339 / unpacked 5,761,875. Live mirrors resynced byte-identical; no release/tag/publish —
  that needs its own decision.

## 2026-09-10 (post-2.3.9, wave 6) — Chained-verification false negative + embedded-hook release routing + stale route cache fixed

User: "tiếp tục dò tiếp. tập trung vào bug thôi. bug chuyên gây đứng AI". Two verified liveness
defects, both TDD-locked (RED observed before each fix).

- **P1 — `&&`-chained targeted verification counted as off-plan** (`templates/.claude/ukit/runtime/execution-ledger.mjs`):
  a successful `node .claude/ukit/index/route-task.mjs '…' --session-id … && yarn test` receipt was
  stored whole, and `matchesRoutedCommand()` only compared full-string equality/prefix. The planned
  `yarn test` after a routing helper never matched → `targetedVerificationSucceeded` false →
  `UKit completion gate: missing verification-evidence` loop despite a green run. Fix: conservative
  `terminalShellCommandUnit()` scanner (quote-, escape-aware) that accepts only a simple top-level
  `&&` chain and compares its terminal unit to the routed command. Everything else (`||`, `;`, `|`,
  `` ` ``/`$( )`, `(`/`)`, newline, bare `&`, quoted mentions, malformed quotes, dangling escapes)
  fails closed to broad — targeted evidence stays a narrow guarantee.
- **P1 — Claude hook still classified release continuations as `map-impact`, and `route-v2` cache keys
  could restore the stale contract** (`templates/.claude/hooks/skill-router.sh`,
  `templates/.claude/ukit/index/route-task.mjs`): the hook embeds its own routing copy and had
  neither the release-verification override nor the no-impact map-impact penalty (fixed earlier in
  `src/index/taskRouting.js`, commit `d14e4ac`), so the exact Wave-5 release continuation still
  produced fabricated impact/write/verification debt on Claude Code. Cache request keys were also
  version-less, so an obsolete `route-v2` `map-impact` entry could be reused as-is. Fix: hook
  routing aligned with source (release-verification continuation → `review-release`, verification-
  only evidence; map-impact candidate penalized −5 without impact signal), request-key namespace
  bumped `route-v2` → `route-v3` in both hook and standalone router (identity payload unchanged —
  one-time behavior-compatibility boundary, not a cache wipe), live `.claude/hooks/skill-router.sh`
  resynced byte-identical. Route state/cache files themselves were NOT hand-edited.
- **Regressions:** `tests/hooks/executionLedgerCli.test.js` (real `recordExecutionReceipt()` path,
  targeted-chain positive + 5 strict negatives), `tests/hooks/skillRouterHook.test.js` (exact Wave-5
  prompt → `review-release` with verification-only debt and legacy `route-v2` cache non-reuse).
- **Verification:** focused hook suite **43/43**; routing+contract+ledger **123/123**; full
  `yarn test` **81 files / 1,404 tests green**; `bash -n` both hooks, `node --check` router/ledger,
  live↔template `cmp` clean. Committed `0aae507` and pushed to main (`d14e4ac..0aae507`); no
  tag/publish — next release needs its own decision.
