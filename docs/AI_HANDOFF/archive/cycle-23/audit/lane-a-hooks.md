# Lane-A audit — hook scripts + stdin staging + post-C22 regression surface

- Lane: A (wave-1, read-only). Audit surface: `.claude/hooks/*.sh` (22), `.claude/ukit/runtime/hook-input.sh|mjs`, `.claude/settings.json` registration/timeout table (SHARED-READ), `templates/` twins (byte-parity verified clean for every audited file — `diff -q` silent on all pairs).
- Evidence bar honored: every `confirmed` row carries file:line + mechanism from a SHIPPED file; all greps excluded `**/.ukit/backups/**` and `**/*.bak`.
- Note: several `Surface:` paths point at `.claude/ukit/runtime/*.mjs` / `.claude/ukit/index/*.mjs` (lane-B files) — the defect manifests through a lane-A consumer; fix ownership resolves at TASK-076 per §6.

## 1. Register rows (SPEC §7 shape minus fix fields)

### BUG-C23-A01 · stderr-only crash + `exit $?` passthrough → silent non-zero hook failure
- Status: confirmed
- Severity: medium
- Lane: A (consumer shells) — Cross-lane files: `.claude/ukit/runtime/output-compression.mjs`, `.claude/ukit/runtime/reinject-context.mjs`, `.claude/ukit/index/post-edit-verify.mjs` (lane B owns the .mjs side; lane A owns the shell `exit $?` posture)
- Source: C22-suspect LA-08 (re-tried — promoted to confirmed)
- Surface: `.claude/hooks/compress-output.sh:69-70` (`node "$SCRIPT_PATH"` / `exit $?`); `.claude/hooks/reinject-context.sh:13-14` (`node "$SCRIPT_PATH"` / `exit $?`); `.claude/hooks/post-edit-verify.sh` tail (`node "$SCRIPT"` is the last statement → script exit code = node exit code)
- Symptom: silent-skip
- Root cause: the three called modules crash with `console.error`/`process.stderr.write` + `process.exitCode = 1` / `process.exit(1)` (output-compression.mjs:1489-1492, reinject-context.mjs:1050-1053, post-edit-verify.mjs:228-231) — stderr only, no §8 stdout JSON. The shell wrapper propagates the non-zero code verbatim (`exit $?`), so a module crash abandons configured work with no user-visible reason. SPEC §8(ii): abandoning configured work due to error MUST emit `systemMessage`; stderr does not satisfy the contract (§9 "stderr-only output does NOT satisfy").
- Evidence: file:line citations above; `main().catch` bodies read verbatim. Repro shape: `echo '{}' | UKIT_HOOK_DEADLINE_MS=3000 node .claude/ukit/runtime/reinject-context.mjs` against a tree with a broken `.ukit` mount → exit 1, stderr line, empty stdout.

### BUG-C23-A02 · C22-15 deadline emission written to stdout then `process.exit(0)` same tick — buffered-write drop
- Status: confirmed
- Severity: medium
- Lane: A reported; Surface is lane-B file → reassigned at TASK-076 (majority of fix is the .mjs write path)
- Source: new (post-C22 regression surface — emission added by C22-15)
- Surface: `.claude/ukit/runtime/compact-threshold.mjs:1314-1325` (runCli deadline handler)
- Symptom: silent-skip (intermittent)
- Root cause: the deadline handler does `process.stdout.write(<text>)` followed immediately by `process.exit(0)` in the same tick. When stdout is a pipe (hook invocation always is), `process.exit` discards an unflushed async write — the announce can be lost exactly on the path it exists for. Shipped proof of the mechanism: `stop-coordinator.mjs:120-134` documents this same hazard verbatim ("`process.exit()` … discards a buffered async write") and routes all emissions through `fsSync.writeSync(1, …)` for exactly this reason. The compact-threshold CLI did not adopt that pattern.
- Evidence: compact-threshold.mjs:1316-1324 (`process.stdout.write(…)` inside `setTimeout` → `process.exit(0)`) vs stop-coordinator.mjs:127-134 (`writeDecisionLine` uses `fsSync.writeSync(1, …)`). Secondary: the emitted text is a bare `[ukit-skill-router] …` line, NOT §8 JSON (`systemMessage`), so even when delivered it does not satisfy the announce contract shape.
- Also affects: the caller side — `.claude/hooks/skill-router.sh:3104` invokes this CLI under `|| true` with `2>/dev/null`; a lost stdout write means the stall is invisible in-session.

### BUG-C23-A03 · safe-patch blocking gates write exit-2 reason to stderr only — no §8 stdout on the block path
- Status: confirmed
- Severity: medium
- Lane: A reported; Surface files are lane-B (`index/*.mjs`) → reassigned at TASK-076
- Source: new
- Surface: `.claude/ukit/index/stale-spec-check.mjs:189-201` and `.claude/ukit/index/post-edit-verify.mjs:211-223` — the `result` block path writes `[ukit-safe-patch] <message>` to `process.stderr` then `process.exit(2)`; stdout carries only a terse `[ukit-safe-patch] spec=… risk=…` text line (stale-spec-check.mjs:187), not a §8 decision shape.
- Symptom: silent-block (user-invisible reason)
- Root cause: §8 requires a blocking path to emit `hookSpecificOutput.permissionDecisionReason` or `decision.reason`/`systemMessage` on stdout. Both modules emit the reason on stderr only. The shipped precedent — `context-hardcap-gate.sh:395-401` and `handoff-model-guard.sh:121-127` — pairs every exit-2 with a stdout `systemMessage` because "stderr reaches the model, not reliably the user." These two modules predate/miss that pairing.
- Evidence: file:line citations above; compare handoff-model-guard.sh:121-127 comment verbatim.

### BUG-C23-A04 · silent `exit 0` deadline in four called .mjs modules — gate/advisory work abandoned with no degrade notice
- Status: confirmed
- Severity: low-medium
- Lane: A reported; Surface lane-B → reassigned
- Source: new (post-C22 regression surface — "each new deadline verified firing AND announcing")
- Surface: `output-compression.mjs:23-24`, `reinject-context.mjs:26-27`, `post-edit-verify.mjs:11-12`, `stale-spec-check.mjs:20-21` — all share `setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()` with no emission; `.claude/hooks/handoff-resume.sh:90` has the same shape (`setTimeout(() => process.exit(0), …)` advisory resume hint dropped silently).
- Symptom: silent-skip
- Root cause: deadline expiry is a degrade — configured work (compression, context reinjection, safe-patch verification, stale-spec check, resume hint) is abandoned. §8(ii) requires a `systemMessage`. The sibling pattern `reset-compact-pressure.sh:43-46` / `auto-prune-bash.sh:32-35` / `verification-guard.sh:71-76` / `context-hardcap-gate.sh:93-100` all emit `emitDegrade(systemMessage)` before `process.exit(0)` — the four .mjs modules and handoff-resume were converted with the bare-exit variant instead.
- Evidence: file:line citations above; contrast verification-guard.sh:69-76 which emits `systemMessage: "… exceeded its …ms deadline; this command was allowed without verification tracking."` on the identical posture.

### BUG-C23-A05 · context-hardcap-gate internal-error catch fails OPEN with stderr-only notice — a broken cap gate disables itself silently
- Status: confirmed
- Severity: medium (fail-closed gate self-disabling without user-visible notice)
- Lane: A
- Source: new
- Surface: `.claude/hooks/context-hardcap-gate.sh:402-407` — `})().catch((err) => { process.stderr.write('context-hardcap-gate: internal error, failing open: …'); process.exit(0); })`
- Symptom: silent-skip (gate silently off)
- Root cause: the gate is documented fail-closed (blocks Edit/Write/Bash at cap until real compaction). Its catch-all fails open — reasonable liveness posture — but announces only on stderr, which §9 says is not reliably user-visible. Every other degrade path in the same file emits stdout `systemMessage` (:93-100 deadline, :192-196 missing runtime). The catch path was missed; a persistent internal error = permanently disabled cap gate with no in-session signal.
- Evidence: file:line citations above; the file's own stderr comment (:368-371, "stderr reaches the model, not reliably the user") documents why stdout is required.

### BUG-C23-A06 · LA-05 re-trial — completion-gate shell spawn of stop-coordinator remains unbounded; internal deadline defeasible by sync-fs park
- Status: confirmed
- Severity: medium
- Lane: A
- Source: C22-suspect LA-05 (re-tried — promoted to confirmed)
- Surface: `.claude/hooks/completion-gate.sh:81` — `OUTPUT=$(printf '%s' "$INPUT" | … node "$SCRIPT" --evaluate-stop)`; no `timeout(1)`, no watchdog subshell — the shell waits on node until it exits or the host SIGKILLs at the registered 8s timeout (settings.json:217).
- Symptom: silent-block (bounded only by host kill → silent release of a fail-closed Stop gate)
- Root cause: the coordinator's self-deadline (stop-coordinator.mjs:159-160, unref'd timers) cannot fire while the event loop is parked inside a synchronous fs call on a stalled mount. stop-coordinator still calls `fsSync.realpathSync` in `isDirectRun()` (stop-coordinator.mjs:684-690) at module bottom on every direct invocation — a stalled project volume parks the loop, the deadline never fires, node never exits, and the shell-side `$(…)` has no bound of its own. The C22 suspect's mechanism ("a wedge INSIDE the coordinator between deadline-arm and exit still hangs the shell") is still live.
- Evidence: completion-gate.sh:81 verbatim; stop-coordinator.mjs:684-690 `fsSync.realpathSync` in `isDirectRun`; settings.json:215-217 (8s registered timeout is the only bound → host kill produces no §8 output).

### BUG-C23-A07 · silent error/degrade exits in advisory hooks — skill-router + vision-router + task-watchdog crash paths emit stderr-only or nothing
- Status: confirmed
- Severity: low
- Lane: A
- Source: new
- Surface:
  - `.claude/hooks/skill-router.sh:3090-3094` — `})().catch((error) => { process.stderr.write('[ukit-skill-router] …'); process.exit(0); })` — routing work abandoned, stderr-only.
  - `.claude/hooks/vision-router.sh:458-461` — `})().catch((err) => { process.stderr.write('vision-router: unexpected error …'); process.exit(0); })`; also `:303-308` extractor-call failure is stderr-only.
  - `.claude/hooks/task-watchdog.sh:231-236` — `})().catch(() => { process.exit(0); })` — fully silent; also `:159-162` `child.on('error', …)` exits 0 silently on coordinator spawn failure, and the killed-child `close` path (:163-168) exits 0 with no degrade note when `delegatedOutput` is empty.
- Symptom: silent-skip
- Root cause: same §8(ii) class as A04 — error paths that abandon configured advisory work must emit `systemMessage`. These hooks were built with fail-open postures but no degrade emission.
- Evidence: file:line citations above.

### BUG-C23-A08 · record-execution / project-important / other always-on hooks — silent catch exit (enumerated; same class)
- Status: suspect — not fixable (below proof bar this pass)
- Severity: low
- Lane: A
- Source: new
- Surface: `record-execution.sh`, `project-important.sh` — grep shows `systemMessage` present (counts: 3 and 1); a full per-path walk was not completed for every catch in these two files this pass. No defect proven; listed so the next pass does not restart the sweep.
- Symptom: silent-skip (unproven)
- Root cause: n/a — needs per-path walk.
- Evidence: emission counts only; insufficient for confirmed.

## 2. Seeds resolved (SPEC §1 lane-A verdicts)

| Seed | Verdict | Note |
|---|---|---|
| Async-export/sync-caller census (18 `compact-threshold.mjs` async exports at `.sh` call sites) | cleared | Only consumer is `context-hardcap-gate.sh:199-228` — every call (`buildCompactPressureState`, `syncCompactPressureStateWithTranscript`, `writeCompactPressureState`, `buildCompactThresholds`) is `await`ed (:214, :216, :220, :223, :228). `skill-router.sh:3104` invokes the module as a CLI subprocess (`node "$THRESHOLD_SCRIPT" prompt`), not an import — no Promise boundary. No other `.sh` node block imports compact-threshold. |
| `buildCompactThresholds` double capacity read | surface-confirmed, owned by lane B | Mechanism lives in `compact-threshold.mjs:486-509` (lane-B file); lane-A caller cannot fix it. Carried for TASK-076. |
| Gate-blocks-own-fix lockout class | enumerated; cleared-with-note | `context-hardcap-gate.sh` gates `Edit|Write|Bash|NotebookEdit|MultiEdit` (:115) including its own source files — BUT (a) every block announces (`:398-401` systemMessage + exit 2), (b) a bounded grace window lets the agent land before lockout, (c) Read/Grep stay free, (d) `compact.hardCapBlock:false` in `.ukit/storage/config.json` is a documented config kill-switch reachable from a user terminal (outside hook scope), (e) `ukit install` repairs. Escape valve exists and announces. Related defect (silent fail-open catch) is A05. `sensitive-data-guard`/`protect-files`/`block-dangerous`/`stale-spec-guard`/`verification-guard`/`handoff-model-guard`/`completion-gate` each announce their blocks per §8 (verified per §3 table). |
| LA-05 completion-gate coordinator spawn | confirmed → A06 | |
| LA-06 hook-input.mjs `:37` stdin await + `:106` realpathSync | cleared (dormant) | `grep -rln "hook-input.mjs"` over `.claude/hooks templates/.claude .omp src` finds NO shipped consumer — only the template twin itself. The unbounded `for await` (hook-input.mjs:37) and module-bottom `realpathSync` (:104-110) exist but are unreachable; CLI path also arms no deadline, still dormant. No new consumer appeared since C22. |
| LA-07 session-start.md template↔installed drift | cleared | `templates/.claude/hooks/session-start.md` ships `{{ project.name }}` placeholders (rendered at install); installed `.claude/hooks/session-start.md` carries rendered values. The diff is by design, not drift. `.md` parity coverage exists in `tests/consistency/configDocsSync.test.js` (commands/agents); hooks/session-start.md is a rendered artifact, not a parity file. |
| LA-08 compress-output `exit $?` | confirmed → A01 | |
| `output-compression.mjs:502` sweep swallow | surface lane B | `await maybeSweepTeeCache(teeCacheDir).catch(() => {})` confirmed present (:502); swallow classification + announce posture is lane-B's row (file ownership). Consumer-side posture already covered by A01. |
| Crash-streak file (C22-05) | cleared | `completion-gate.sh:89-111`: byte-append (`. ` per crash → file size = streak count, bounded by MAX_STREAK logic + `rm -f` at cap and on clean run); `wc -c` read is bounded; corrupt/non-numeric content coerced to `STREAK=1` (`case … *[!0-9]*`); a wedged file cannot wedge the gate (all fs ops `2>/dev/null`, worst case = streak undercount → still fail-closed block, or over → loud release at cap). Resets on clean run in shell transport (:111 `rm -f`). |
| Post-C22 new awaits inside armed deadlines | cleared | `handoff-resume.sh` (deadline :90, awaits :98/:125/:138 all after), `reset-compact-pressure.sh` (deadline :43-46 before all fsp calls :63+), `auto-prune-bash.sh` (deadline :32-35 before :49+), `auto-allow-bash.sh` (deadlines :68/:147 before :161+). All C22-added `await fsp.*` sit inside armed windows. (Deadline ANNOUNCE posture is the separate A04 gap.) |
| Post-C22 new §8 emissions reachable | cleared (with A02 exception) | Missing-script cluster emits before exit (`post-edit-verify.sh:65`, `pre-edit-backup.sh:65`, `stale-spec-guard.sh:65`, hardcap `:193-196`); deadline-expiry emits `emitDegrade` then exit (`reset-compact-pressure:43-46`, `auto-prune-bash:32-35`, `verification-guard:69-76`, `hardcap:93-100`); crash-streak breaker emits (:100-106). A02 is the one emission written where it can be dropped/mis-shaped. |
| `hook-input.sh` kill-waiter on stdin-stall | cleared | Identical bounded staging in every audited hook: background `head -c N+1` + `(sleep stage_s; kill -9 reader)` waiter + `wait` → staging bound ~2s; truncated/stalled payloads announced (`systemMessage` or `permissionDecision:ask` per hook) then `exit 0`/2. Verified in all 22 scripts. |
| `task-watchdog.sh` posture | partially cleared → A07 | Delegation spawn bounded (SIGKILL timer :153-155 unref'd), output forwarded (:165), event-mismatch exits legal-silent (:133). Spawn-error/silent-catch gaps recorded in A07. |
| `context-window-guard.sh` abort-at-deadline-250ms path | cleared | `scanAbort.abort()` armed 250ms before hard exit (:89-90); all fs async; exits emit stdout lines or are legal-silent advisory passes (:373 early-exit, :448 final). |
| `reinject-context.mjs` PreCompact path | partially cleared → A01/A04 | Deadline + crash posture gaps recorded; happy path emits stdout (:229). |
| `.claude/settings.json` registration table | cleared | Every hook registered with explicit timeout (8-20s); timeouts ≥ internal deadlines (e.g. compress-output 12s vs 8s internal; skill-router 20s; auto-allow 15s; stale-spec 11s; completion-gate 8s vs 3s coordinator). No duplicate hook registration per event+matcher (each command appears once per matcher row). Timeout semantics are lane D's; table read-only here. |

## 3. Exit-path classification sweep (per §8)

Method: `grep -n "exit "` per script; each path labeled `legal-silent` / `announced` / `BUG`.

- `auto-allow-bash.sh` — stage-degrade announced; deadline announced; node exits all inside deadline → announced.
- `auto-prune-bash.sh` — same posture → announced.
- `block-dangerous.sh` — staging-stall `permissionDecision:ask` + stderr + exit 2 (:57); deny decision emitted (:119-126) → announced.
- `completion-gate.sh` — staging announced; missing-script announced; crash paths announce + streak cap → announced; spawn bound gap = A06.
- `compress-output.sh` — staging announced; `exit $?` passthrough = A01.
- `context-hardcap-gate.sh` — staging exit-2 announced; deadline/missing-runtime/block all emit systemMessage; catch-all stderr-only = A05.
- `context-window-guard.sh` — staging announced; advisory early-exits legal-silent; final emissions on stdout → OK.
- `handoff-model-guard.sh` — exit-2 block pairs stderr + stdout systemMessage (:121-128) → announced.
- `handoff-resume.sh` — staging announced; deadline bare-exit = A04 (advisory, low).
- `post-edit-verify.sh` — staging + missing-script announced; child crash `exit 1` silent = A01; exit-2 stderr-only = A03.
- `pre-edit-backup.sh` — staging + missing-script announced → OK.
- `project-important.sh` — see A08 (suspect).
- `protect-files.sh` — stage-stall `permissionDecision:ask` + exit 2; deny path emits → announced.
- `record-execution.sh` — see A08 (suspect).
- `reinject-context.sh` — `exit $?` passthrough = A01; fallback emits context text → OK.
- `reset-compact-pressure.sh` — deadline emits `emitDegrade`; lock-contention paths bounded with jittered async backoff (:107) → announced/OK.
- `sensitive-data-guard.sh` — fail-closed exits announce (:50-52, :82-88); refuse-policy silent exit-2 is documented-by-design (payload never echoed, header :34) → legal per its contract note.
- `skill-router.sh` — staging announced; pre-check deadline exits non-zero to fall through (documented C21-06 fix); router catch stderr-only = A07; threshold CLI `|| true` = consumer side of A02.
- `stale-spec-guard.sh` — staging + missing-script announced; worktree pre-check exit-1 falls through (documented); called script's exit-2 stderr-only = A03; deadline silent = A04.
- `task-watchdog.sh` — event mismatch legal-silent; delegation bounded; spawn-error/catch silences = A07.
- `verification-guard.sh` — staging + deadline degrade announced; catch-all emits systemMessage (:558-566) → announced.
- `vision-router.sh` — staging announced; child spawn bounded (SIGKILL timer); extractor-failure + catch-all stderr-only = A07.
- `hook-input.sh` / `hook-input.mjs` — bounded staging verified in every consumer; .mjs dormant (LA-06 cleared).

`setTimeout` classification: every armed deadline in hooks is either a deadline-killer (process.exit on expiry) or a reaper (killTimer → SIGKILL child); all are `.unref()`'d; no ref'd-sleep and no missing-unref found. The only deadline found without emission = A04 cluster + handoff-resume.

## 4. Scope guard

- C21/C22 fixed mechanisms not re-flagged without new evidence; A01/A02/A05/A06 are new mechanisms or promoted C22 suspects with new file:line evidence. A03/A04/A07 are new surfaces/mechanisms (emission gaps C22's own fixes didn't cover in those files).
- `.claude/ukit/.ukit/` convention not flagged; `.bak`/backups excluded from all greps.
