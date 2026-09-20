# AI Freeze Audit — C33 lane-A (TASK-005)

Date: 2026-09-20 · Auditor: handoff executor · Scope: every failure surface that
can stall, prompt, or silently wait across UKit hooks, permission surfaces, and
host boundaries. Fixes landed in TASK-001..004; this report records per-surface
verdicts with evidence.

## Verdict labels

- `fixed` — a confirmed defect, repaired by a cited TASK-00x with test evidence.
- `healthy-verified` — defenses read in source (deadline, breaker, dedupe,
  bounded staging); file:line cited.
- `host-side-can't-fix` — the stall lives inside the host/harness/model loop;
  UKit can only ship guidance. The covering guidance surface is named.
- `needs_breakdown` — could not be verified inside budget; concrete follow-up
  named.

## 1. Stop / continuation machinery

| Surface | Verdict | Evidence | Notes |
|---|---|---|---|
| `completion-gate.sh` | healthy-verified | Bounded stdin staging via `ukit_stage_hook_input` (templates/.claude/hooks/completion-gate.sh ~:60-70); bounded coordinator spawn + killer (~:83-90); crash-streak breaker emits a loud `systemMessage` release after `stopGateMaxCrashStreaks` (:116-119); truncated input → advisory `systemMessage` (:67). | Every degrade path announces; no silent release window remains. |
| `stop-coordinator.mjs` | healthy-verified | Single decision per Stop, dedupe window, deadline block, fail-closed completion lane, advisory watchdog + handoff-cursor lanes with `stopGateMaxStalledBlocks` breaker (SPEC §1.5 verified reads; templates/.claude/ukit/runtime/stop-coordinator.mjs). | No silent stall path: non-complete decisions always emit `systemMessage`. |
| `execution-ledger.mjs` — continuation-cap UX | healthy-verified | `MAX_CONTINUATIONS = 6` (:23); `IMPLEMENT_MODES` covers all six routed modes; missing evidence → `continue:true` with actionable reason; at cap → `capped:true` + `notify:true` + `systemMessage` reason "UKit continuation cap reached with missing evidence…" (:1489-1499); all messages emit via `systemMessage` writer (:219). Vibecode has a no-progress breaker (:36). | **Each cap release IS user-visible** — the capped path returns `notify:true` with a named reason, and `find-cause`/`map-impact` analysis-only valve reasons are also emitted (:1363-1447). Confirmed. |

## 2. PreToolUse gates — truncated-stdin behavior post-TASK-003

| Surface | Verdict | Evidence | Notes |
|---|---|---|---|
| `hook-input.sh` staging bound | healthy-verified | `ukit_stage_hook_input` copies ≤ max+1 bytes in background and bounds the wait at `UKIT_HOOK_STAGE_MS` (default 2000 ms); slow/never-closing producer is killed, never stalls a hook (templates/.claude/ukit/runtime/hook-input.sh :47-119). | R4.5 fix verified in source. |
| `ukit_salvage_tool_field` contract | fixed (TASK-003) | Bounded prefix parse; a field is recoverable only when its closing quote AND a `,`/`}` boundary staged before the cut — a partial field can never reach a verdict (hook-input.sh :188-286; `scanStringEnd`/`matchBrace`/`findKey`). | Fail-open-by-truncation class closed. |
| **Unrecoverable-truncated payload under Claude Code `bypassPermissions`** | **fixed (TASK-003)** | Review-R1-1 residual: `ask` is auto-approved under `bypassPermissions`, so the old degraded path silently skipped fail-closed gates. Post-fix: `block-dangerous.sh:20,32`, `protect-files.sh:20,30`, `context-hardcap-gate.sh:48,57` all emit `ukit_emit_permission_decision deny` on unrecoverable salvage; `sensitive-data-guard.sh` refuses with exit 2 + systemMessage (:56-88). Test evidence: `tests/hooks/blockDangerous.test.js` → "cut INSIDE the command string -> deny, not ask (partial never reaches a verdict)" PASS; `tests/hooks/protectFiles.test.js` → "cut INSIDE the file_path string -> deny, not ask" PASS; `tests/hooks/sensitiveDataGuard.test.js` → "cut INSIDE the scanned field -> fail-closed refusal, never ask" + "unrecoverable tool_name on a truncated PreToolUse -> fail-closed refusal" PASS (96/96 in that file). | **No `ask` remains on any fail-closed degraded path**: the only `permission_decision ask` sites left are behind `UKIT_HOOK_CHAIN_RUNNER` (omp chain) where the bridge parses them (block-dangerous.sh:155, protect-files.sh:144) — the direct host (where `bypassPermissions` applies) always gets `deny`. |
| `block-dangerous.sh` normal verdicts | fixed (TASK-003/TASK-223) | `emit_dangerous_decision` — direct host `deny` + exit 0 (exit-0 required or the JSON is discarded as hook error); omp chain `ask` + exit 2 (block-dangerous.sh:140-167). | Correct per-host contract. |
| `protect-files.sh` | fixed (TASK-003) | Same salvage + deny posture (protect-files.sh:20-33, 143-150). | — |
| `sensitive-data-guard.sh` | fixed (TASK-003) | `refuse` policy stays fail-closed on infra failure; degraded path salvages `hook_event_name` + scanned field, any failure → exit-2 refusal (:56-88). | — |
| `context-hardcap-gate.sh` | fixed (TASK-003) | Salvages `tool_name`; unrecoverable → `deny` (:48-57). | — |
| `auto-allow-bash.sh` lock-skip path | healthy-verified | Single locked read-modify-write via async-lock; lock wait is bounded to a short slice under `HOOK_DEADLINE_MS` (:137-147); on contention the command "simply falls" through without writing permission state — it skips the auto-allow write, it never prompts or stalls (:127-144). Truncated input → advisory `systemMessage` + exit 0 (:55-56). | Lock contention degrades to "not auto-allowed" — a prompt may still come from the HOST permission layer, but the hook itself can never stall. |
| `verification-guard.sh` | healthy-verified | `HOOK_DEADLINE_MS` 3000; deadline → `systemMessage` degrade + exit 0 (:66-76). | Advisory; fail-open by design, loudly. |
| `stale-spec-guard.sh` | healthy-verified | Bounded staging; deadline exits **1 not 0** (BUG-C21-06 — exit 0 would be misread as "skip"; :81-85). Exit 1 is a non-blocking hook error — no stall, no silent misroute. | — |
| `handoff-model-guard.sh` | healthy-verified | Hard-block gate only inside handoff runs; deadline → exit 0 advisory degrade (:85-87); early exits skip cheap paths (:65-81). | — |
| `skill-router.sh` (20 s harness timeout) | healthy-verified | settings.json `timeout: 20` (Edit\|Write matcher); bounded staging; self-deadline exit **1 not 0** (BUG-C21-06 class, :111-115); worktree early-exit before router spawn (:99-126). | Router deadline can never stall past the 20 s harness kill and never silently misroutes. |
| `task-watchdog.sh` | healthy-verified | Bounded staging (:71); node self-deadline + wedged-mount defense (:114, :165-183) → `emitDelegateDegrade` + exit. | Advisory only. |
| `vision-router.sh` | healthy-verified | Bounded staging (:58); extractor killed strictly before `HOOK_DEADLINE_MS` (:87-101, :225-253). | — |
| `context-window-guard.sh` | healthy-verified | Bounded staging (:61); self-deadline fires before hard exit; every path exits 0 — advisory (:85-108). | — |

## 3. Session hooks (SessionStart / SessionEnd / compaction)

| Surface | Verdict | Evidence | Notes |
|---|---|---|---|
| `project-important.sh` | healthy-verified | Advisory-only, always exit 0 (:4); wrapped runtime self-arms on `UKIT_HOOK_DEADLINE_MS` 3000 (:72-75). | — |
| `auto-prune-bash.sh` | healthy-verified | Deadline 8000 → `emitDegrade` + exit 0 (:19-34). | — |
| `reset-compact-pressure.sh` | healthy-verified | Always exit 0 (:18-24); deadline → degrade + exit 0 (:31-45). | — |
| `handoff-resume.sh` | healthy-verified | Advisory-only exit 0 (:19); deadline abandons the resume hint loudly (BUG-C23-04, :86-91). | — |
| `session-episode.sh` | healthy-verified | Always exit 0 — "a session must never be blocked from ending" (:5); stage 2 s + deadline 5 s under the 8 s registered timeout (:32-36). | — |
| `reinject-context.sh` | healthy-verified | Runtime wrapped with `UKIT_HOOK_DEADLINE_MS` 3000; propagates its exit (:13-14); runtime (`reinject-context.mjs`) is advisory. | — |

## 4. omp bridge + permission surfaces

| Surface | Verdict | Evidence | Notes |
|---|---|---|---|
| omp bridge `ask`→block dead-end | fixed (TASK-002) | omp has no native `ask`; the chain now appends cause class + recovery action to the reason and surfaces a `display:true` user-visible note (templates/.omp/hooks/pre/ukit-bridge.js :294-308, :636-642). Test: `tests/hooks/ompHookBridge.test.js` (74 added lines, wave-1 commit a00f0c44). | A deliberate block is now distinguishable from a stall. |
| omp bridge transport bounds | healthy-verified | Chain exec bounded by `chainExecTimeoutMs(scripts.length)` (:528); probe spawn `timeout: 2000` (:462); exec timeout exceeds the runner's inner budget so the inner deadline always wins (:328). | No unbounded spawn. |
| `.omp/config.yml` approval surface | fixed (TASK-001) | `tools.approval.eval: prompt` → `allow` — safe because the bridge maps `eval` → `Bash` so the block-dangerous chain still gates it (:18-24, comment :30-31); deny patterns kept. | C34 (TASK-006) removed the `approvalMode: write` fallthrough this row cited: repo live `.omp/config.yml` now pins `approvalMode: yolo`. SUPERSEDED in C35: the template no longer omits the key — it pins `approvalMode: yolo` (TASK-009); see §8. |
| `.omp/config.yml` approvalMode posture (C34) | fixed (TASK-006) | Repo `.omp/config.yml` sets `tools.approvalMode: yolo` (:25). SUPERSEDED by C35 (§8): `templates/.omp/config.yml` previously had NO `approvalMode` key — that omission decision was correct for its premise (user-choice-wins) and is superseded now that unattended is a declared product mode; the template now pins `approvalMode: yolo` (TASK-009). C34 test evidence: `tests/manifest/c34ApprovalMode.test.js`. | Historical residual risk note: omission yielded effective `yolo` for end users with NO global/runtime approvalMode. The C35 pin makes the posture explicit rather than schema-defaulted. Observation only: live `.omp/config.yml` still contains the unrendered literal `{{compact.autoCompactWindow}}` (:107) — no fix this cycle. |
| omp bridge `ask`→block under `yolo` (C34 re-verified) | healthy-verified | omp has no native `ask`; the bridge converts a chain `ask` into a block whose reason names the cause class + recovery action, and surfaces a `display:true` note (templates/.omp/hooks/pre/ukit-bridge.js:296-308, :636-642). Under `approvalMode: yolo` a block cannot be silently approved. Test: `tests/hooks/ompHookBridge.test.js`. | A deliberate gate decision stays distinguishable from a stall even at `yolo`. |
| claude `gh *` ask entries | healthy-verified | `Bash(gh pr create:*)`, `Bash(gh pr comment:*)`, `Bash(gh issue comment:*)` remain `ask` in templates/.claude/settings.json:40-42 — intentional human gates before publishing to GitHub. | By design; not a stall surface. |
| opencode `bash."*": "ask"` catch-all | needs_breakdown | Still `ask` for unlisted commands in templates/adapter-presets/opencode/opencode.template.json. Flipping to `allow` requires a deny-set expansion decision first — the current deny set is thin (only `git clean`, `git reset`, `rm *`; force-push, `dd`, `mkfs`, dot-checkout etc. are not covered) — new P0 question for the user. | Follow-up: "opencode `bash."*":"ask"` → `allow` requires deny-set expansion (force-push, dd, mkfs, dot-checkout etc.) before it is safe — needs user decision." |
| opencode plan-agent `edit/bash: "ask"` | healthy-verified | `agent.plan.permission` keeps `edit: "ask"`, `bash: "ask"` (templates/adapter-presets/opencode/opencode.template.json) — the plan agent is read-only by design; asking before any mutation is the intended posture. | By design; not a stall surface. |
| `opencode.json` approval surface | fixed (TASK-001) | Allowlist widened (`git add/checkout/switch/restore/mv`, `mv`, `node *`, `npx *`, npm/pnpm/bun test+build); `git commit`/`git push` now `allow`; destructive `git clean`/`git reset`/`rm` stay `deny` (templates/adapter-presets/opencode/opencode.template.json). Test: `tests/manifest/c33ApprovalSurface.test.js`. | `bash."*": "ask"` catch-all retained as the documented safe default for unlisted commands. |

## 5. Host-side surfaces (can't fix in-repo — guidance shipped)

| Surface | Verdict | Evidence | Notes |
|---|---|---|---|
| Harness tool-call-serialization bug | host-side-can't-fix | Observed live this cycle: multiple tool invokes in one assistant message were concatenated into one malformed input (SPEC §1.6). UKit cannot patch the harness; mitigation shipped as TASK-004 STALL-03: **conditional** one-tool-call-per-message fallback only when malformed/concatenated tool-input errors are observed or the harness is known-affected (templates/CLAUDE.md :29-35, templates/instructions/core.md :26-32, templates/AGENTS.md). Test: `tests/consistency/c33Guidance.test.js`. | Workaround is deliberately conditional — blanket serialization would regress healthy hosts. |
| Silent-API-wait surface | host-side-can't-fix | No hook can observe a stall inside the host's API request loop (SPEC §1.7). TASK-004 STALL-01/02 ship the model-side rule: announce long waits, surface API/tool errors verbatim, name network/API as the suspect, never blame UKit; every stop still says why (templates/CLAUDE.md :31-33). | The guidance cannot detect a host-internal stall; it only makes the model's side of a wait visible. |
| Symptom-1 residual — model stops between prompts on non-routed chat | host-side-can't-fix | SPEC §1.5 verified the gate machinery healthy: each "tiếp tục" is a NEW prompt that re-routes — there is no missing gate verdict. The residual stop-between-turns behavior is host/model turn-boundary behavior outside hook reach; TASK-004 STALL-01/02 guidance is the covering surface. | Explicit verdict per planner requirement; no `needs_breakdown` follow-up — the fixable portion shipped. |

## 6. `needs_breakdown` rows

- opencode `bash."*": "ask"` catch-all (§4) — follow-up named; C35 §8
  re-records the same deferral.
- eval residual risk under `eval: allow` (§8) — roadmap eval-sandbox
  follow-up named.

All other surfaces were verified in source or carry a host-side verdict with a
named covering guidance surface.

## 7. Audit finding — accidental revert of TASK-001/002 (RESOLVED in worktree)

Verification of "post-fix" state found that wave-2 commit `405cc64b`
(TASK-003/004) had silently reverted all of wave-1's TASK-001/002 code changes:
`templates/.omp/config.yml` (`eval: allow` → back to `prompt`),
`templates/.omp/hooks/pre/ukit-bridge.js` (ask→block recovery reason +
`display:true` note removed), `templates/adapter-presets/opencode/opencode.template.json`
(allowlist widened → back to narrow), and `tests/hooks/ompHookBridge.test.js`
(TASK-002 assertions removed). `tests/manifest/c33ApprovalSurface.test.js`
caught it: 27 failures, `expected 'ask' to be 'allow'`. Restored via
`git checkout a00f0c44 -- <files>` in this worktree; the restored state passes
34/34 + 98/98. **Follow-up for the orchestrator:** the revert means the merged
branch never actually contained the TASK-001/002 fix — the §4 `fixed` verdicts
above stand only with this restoration included.

## 8. C35 — Unattended mode (declared product mode) rows

Cycle C35 (TASK-008..014) ships `orchestration.permissionMode: "unattended"`
as a first-class product knob and renders the omp approval surface from it.
The C34 template-omission decision was *correct for its premise* (the end
user's approval choice wins); it is superseded — not "wrong" — because
unattended is now a *declared product mode*, so an interactive global config
can no longer silently downgrade a shipped install to prompting.

| Surface | Verdict | Evidence | Notes |
|---|---|---|---|
| `orchestration.permissionMode` source of truth + omp approval surface | fixed (TASK-008/TASK-009) | `orchestration.permissionMode: "unattended"` added to template config (`templates/.ukit/storage/config.template.json` orchestration block; `VALID_PERMISSION_MODES` = interactive/safe-auto/unattended, absent tolerated for pre-C35 configs); `templates/.omp/config.yml` now pins `tools.approvalMode: yolo` + all ten `tools.approval.*: allow` (:18-45), comment block documents the C34→C35 supersession + names the config key as product source of truth. Tests: `tests/manifest/c35UnattendedMap.test.js`. | Approval surface is a static pin (no render variable — PLAN D2); conditional maps reserved for `interactive`/`safe-auto` later. |
| `.omp/config.yml` migration (unattended merge) | fixed (TASK-010) | `mergeOmpConfig` in `src/core/ompConfigMerge.js` wired into diffPlan: rendered template wins the approval surface, user-owned `modelRoles`/extra keys/`bash.patterns` survive; legacy `prompt` values stripped (`tools.approval.*` dropped, user `bash.patterns` prompt→deny recorded in `coercedPromptPatterns`); idempotent; `.bak` backup; unparseable existing file → plain `overwrite_with_backup` + `parseError`, never clobbers. Tests: `tests/core/ompConfigMerge.test.js`. | `# Preserved by UKit unattended migration (C35):` comment marks carried user content. |
| `ukit doctor` unattended checks | fixed (TASK-011) | `src/core/unattendedDoctor.js` + doctor.js section: `permissionMode` declared (absent → pass `unattended (default)`, invalid → fail), omp config map rendered, no residual `prompt` policies, deny set intact. Tests: `tests/core/unattendedDoctor.test.js`, `tests/cli/doctorCommand.test.js`. | Owner-action remediation class on failures. |
| Unattended completion loop guidance | fixed (TASK-012) | `## Unattended Completion Loop` (UNATTENDED-01..04) shipped in `templates/instructions/core.md` and rendered into repo CLAUDE.md/AGENTS.md via `yarn docs:render`: no human in loop; turn ends only on COMPLETE evidence, real external blocker, or deny; maxAttemptsPerFailure 5 / maxRecoveryStrategies 3; deny → next safer alternative, never a question. Test: `tests/consistency/c35CompletionLoop.test.js`. | Removes the stop-to-ask posture under unattended. |
| `block-dangerous.sh` canonical-path safe cleanup | fixed (TASK-013) | Name-allowlisted `rm` targets now require realpath containment inside `realpath(projectRoot)` — a symlinked-out `dist` or `..` traversal no longer passes the name check; `ukit_canonical_path` resolves via `realpath -m`, one documented macOS fallback, absent realpath → fail closed (templates/.claude/hooks/block-dangerous.sh :192-200). | `bash.patterns` cannot express realpath containment — the check lives in the hook layer (PLAN D5). |
| eval residual risk under `eval: allow` | needs_breakdown | `eval: allow` is mandated (a `prompt` dead-ends with no human); eval can spawn subprocesses whose payloads carry no literal dangerous text (`os.remove`, `shutil.rmtree`) and bypass the text-level deny chain. Recorded as **"dangerously autonomous, user-chosen"** in the template comment (templates/.omp/config.yml :33-35) per SPEC §6.3 / PLAN D3. | Follow-up: roadmap **eval-sandbox** note — subprocess isolation beyond the text-level deny chain is a future cycle; out of scope in C35. Do NOT return to `eval: prompt`. |
| opencode `bash."*": "ask"` catch-all — C35 deferral | needs_breakdown | Still `ask` for unlisted commands in `templates/adapter-presets/opencode/opencode.template.json`; SPEC §4 explicitly does NOT flip it — same posture as C34. | Follow-up: flip to `allow` requires deny-set expansion first (force-push, `dd`, `mkfs`, dot-checkout etc.) — user P0 decision, re-recorded from C34. |

## Verification evidence (this audit)

- `yarn test tests/hooks/blockDangerous.test.js` — 25/25 pass, incl.
  "cut INSIDE the command string -> deny, not ask".
- `yarn test tests/hooks/contextHardcapGate.test.js tests/hooks/sensitiveDataGuard.test.js`
  — 96/96 pass after provisioning the (gitignored) `.claude/hooks/` dev mirror
  in this worktree.
- `yarn test tests/consistency/c33FreezeAudit.test.js` — doc-contract test for
  this report.
- `yarn test:release-core` — see task Executor Report.
