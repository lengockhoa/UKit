# Lane-A audit — hook scripts + stdin staging + registration (TASK-049)

Cycle: C21 (hang/idle/silent-block). Read-only audit; no shipped source modified.
Surface audited: `.claude/hooks/*.sh` (22 scripts), `templates/.claude/hooks/*.sh`
(byte-parity verified — only `session-start.md` differs, by template-variable design),
`.claude/ukit/runtime/hook-input.sh`, `.claude/ukit/runtime/hook-input.mjs`,
`.claude/settings.json` + `templates/.claude/settings.json` (registration/timeout table).

## Seed verdicts (SPEC §1, lane-A items)

| Seed | Verdict | Evidence |
|---|---|---|
| Every `exit 0` silent-degrade path across 22 hooks | **confirmed** — two systemic defects found (BUG-A1, BUG-A5); per-script exit table below | See findings |
| Staged-stdin race: `head -c` reader killed at `UKIT_HOOK_STAGE_MS` while producer streams → truncated payload → silent degrade | **confirmed** — truncation flag is computed but never consumed or announced; gates degrade fail-OPEN | BUG-A1 |
| `.claude/ukit/.ukit/` nested dir | **cleared** — verified convention per SPEC §1 note; not re-flagged | SPEC §1 |

C19 posture (TC4): no C19-fixed mechanism re-flagged without new evidence. BUG-A2's
sync-I/O finding cites post-C19 regression evidence (task-watchdog.sh:101 added a
`readFileSync` under the TASK-024 comment while the file's own header asserts the
all-async invariant) plus never-covered sibling hooks — new evidence, not a re-flag.

## Findings register (SPEC §7 shape, minus fix fields)

### BUG-A1 · Truncated/stalled staged stdin degrades every gate fail-OPEN, silently
- Status: confirmed
- Severity: high
- Lane: A (announcement/consumer side; helper contract shared with lane B)
- Surface: `.claude/ukit/runtime/hook-input.sh` (sets `UKIT_INPUT_TRUNCATED=1`,
  `UKIT_HOOK_INPUT_STALLED=1`); consumed nowhere — `grep -rn 'UKIT_INPUT_TRUNCATED'
  .claude/hooks/*.sh .claude/ukit/runtime/*.mjs .claude/ukit/index/*.mjs` → 0 hits
  outside the setter. Representative consumer: `.claude/hooks/block-dangerous.sh:69`
  (`if [ -z "$COMMAND" ]; then exit 0; fi`).
- Symptom: silent-skip (security gate pass on uninspected payload)
- Root cause: on staging-bound expiry (`rc != 0`) or overflow, `ukit_stage_hook_input`
  returns 0 with a short/empty staged file for `truncate`/`temp-file` policies; the
  truncation flag is exported but no hook checks it. Consumers then parse empty/garbage
  JSON → "no command"/"irrelevant event" → `exit 0`. The dangerous-command gate,
  protected-file gate, stale-spec gate, context hardcap, handoff model guard and the
  Stop coordinator all pass on a payload that was never fully read.
- Evidence: `hook-input.sh` `UKIT_INPUT_TRUNCATED=1` set in stall branch; zero
  consumers (grep above). `block-dangerous.sh:69`, `protect-files.sh` early exits,
  `task-watchdog.sh` comment itself: "A truncated payload simply fails JSON.parse
  inside node → {} → silent degrade exit 0 (documented posture)" — documented, but
  FR-003 requires degrade on error/timeout to be announced; nothing emits a reason.

### BUG-A2 · sensitive-data-guard staging refusal blocks with zero user-visible reason
- Status: confirmed
- Severity: high
- Lane: A
- Surface: `.claude/hooks/sensitive-data-guard.sh:44-46` (`exit "$STAGE_RC"` → exit 2,
  no stdout, no stderr) and inline fallback `:70-78` (`exit 2`, silent).
- Symptom: silent-block
- Root cause: the `refuse` staging policy returns 2 fail-closed (correct refusal), but
  the wrapper exits 2 emitting nothing. Every other exit-2 path in lane A emits a §8
  reason (`block-dangerous.sh:111` permissionDecision JSON; `protect-files.sh:102`;
  `sensitive-data-guard.sh:394` systemMessage on the detection path itself). The
  refusal path is the one silent block — exactly the user's "hooks block silently with
  no message" complaint. Redaction is not a blocker: sibling paths emit label-only
  reasons.
- Evidence: file:lines above; contrast `sensitive-data-guard.sh:390-396` where the
  same gate DOES emit a redacted `systemMessage` before `process.exit(2)`.

### BUG-A3 · Fail-closed secret gate fails OPEN on self-deadline / node crash
- Status: confirmed
- Severity: high
- Lane: A
- Surface: `.claude/hooks/sensitive-data-guard.sh:85`
  (`setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref()`) and `:400`
  (`exit $?` — node exit 1 propagates as a non-blocking hook error).
- Symptom: silent-skip
- Root cause: the gate's own design comment says "fail-closed: an uninspected payload
  must never be treated as a clean scan" (hook-input.sh header) — enforced at staging
  via `refuse`→2, but inverted at evaluation: when the scanner wedges past 3s
  (stalled-mount sync read at :91/:105, oversized regex scan), the deadline exits 0 →
  the unscanned call proceeds. An uncaught throw → exit 1 → also non-blocking.
  Deadline and crash paths never emit a reason either.
- Evidence: `sensitive-data-guard.sh:85` vs `:44-46` — the same file refuses (2) when
  staging fails but passes (0) when evaluation fails; inconsistent fail-posture on the
  identical "payload never inspected" condition.

### BUG-A4 · Sync fs inside deadline-guarded node blocks defeats the self-kill (stalled mount)
- Status: confirmed
- Severity: medium
- Lane: A (hook-side); runtime-module imports noted for lane B
- Surface: `.claude/hooks/task-watchdog.sh:101` (`fs.readFileSync` under a header that
  states "all I/O is async on purpose: a sync read on a stalled mount would block the
  loop and the timer below would never fire" — the file violates its own invariant);
  `.claude/hooks/skill-router.sh:61,178,185,195,837-838,864,909,2440-2495`;
  `context-hardcap-gate.sh:85,111,121,155,210,281,300`; `context-window-guard.sh:95,
  112,250-292,383`; `handoff-model-guard.sh:80,140-311`; `sensitive-data-guard.sh:91,105`.
- Symptom: hang + orphan accumulation
- Root cause: every embedded node block arms `setTimeout(...).unref()` as the hard
  deadline, but an unref'd timer only fires while the event loop runs. A synchronous
  `readFileSync`/`statSync`/`readdirSync` on a stalled external volume (this repo
  lives on one — SPEC §10 edge case) parks the loop; the deadline cannot fire; the
  host kills only the bash wrapper at its timeout → orphaned node grandchild.
  skill-router.sh:159-162 documents this orphan history ("200+ accumulated over days")
  — the self-exit fix does not cover the sync-I/O case.
- Evidence: file:line list above; the invariant is stated verbatim in
  task-watchdog.sh:93-96 and broken at :101.

### BUG-A5 · Internal staging+node budgets exceed the registered host timeout
- Status: confirmed
- Severity: medium
- Lane: A (settings table is SHARED-READ; the wiring fix is lane D's — noted per §6)
- Surface: `.claude/settings.json` — `completion-gate.sh` `timeout: 4` vs internal
  `UKIT_HOOK_STAGE_MS` 2000ms + `UKIT_HOOK_DEADLINE_MS` 3000ms ≈ 5s
  (`completion-gate.sh:69`); `task-watchdog.sh` `timeout: 4` vs ≈5s; `record-execution.sh`
  `timeout: 4` vs ≈5s (`record-execution.sh:58`); `compress-output.sh` `timeout: 8` vs
  2000ms + `UKIT_HOOK_DEADLINE_MS:-8000` ≈ 10s (`compress-output.sh:60`).
- Symptom: hang → orphan (host kill mid-evaluation); silent-block for the Stop gate
- Root cause: worst-case internal budget (staging bound + node self-deadline) is
  larger than the host timeout, so on a slow stage the harness SIGKILLs the bash
  wrapper while the node child still legally runs — the child is orphaned (no
  process-group kill, per skill-router.sh:159-162) and, for `completion-gate.sh`, the
  single Stop decision is abandoned mid-evaluation with no emitted reason.
- Evidence: settings.json timeout column vs the two deadline constants cited per file.

### BUG-A6 · stale-spec-guard worktree pre-check: deadline exit(0) conflates "stall" with "match"
- Status: confirmed
- Severity: low (latent — requires node stall, the class this cycle hunts)
- Lane: A
- Surface: `.claude/hooks/stale-spec-guard.sh:67-87` — inline `node -e` arms
  `setTimeout(() => process.exit(0), 3000)`; the wrapper treats exit 0 as
  ".worktrees/ match → `exit 0`, skip the real check".
- Symptom: silent-skip
- Root cause: the documented posture is "Fails OPEN: any parse problem ... falls
  through to the normal check" — but the deadline path exits 0 (match), not 1
  (no-match), so a stalled pre-check silently skips the guard instead of falling
  through to `stale-spec-check.mjs`.
- Evidence: `stale-spec-guard.sh:68` (`process.exit(0)` in the timer) vs `:84-87`
  (`if ... then exit 0`).

### Suspect rows (recorded, below confirmation bar)

- `reset-compact-pressure.sh` — SessionStart escape-hatch for a bricked hardcap gate
  swallows all failure (`.catch(() => {})`, `>/dev/null 2>&1`, `exit 0`); a wedged
  stdin also leaves the pressure record intact silently (stdin `end` wait bounded only
  by the 8s deadline, equal to the 8s registered timeout — races host kill).
  Silent-skip of configured work; likely FR-003 scope, needs owner decision → suspect.
- `compress-output.sh` inline-fallback branch: on staging stall sets
  `UKIT_INPUT_FILE=""` then runs `cat ""` → empty INPUT → compressor invoked on
  nothing → `exit $?` silently. Subsumed by BUG-A1 but the `cat ""` misfire is a
  distinct small defect → suspect.
- `auto-prune-bash.sh` — `.catch(() => {})` + `|| true` + all output to /dev/null:
  prune failure is invisible housekeeping; acceptable-as-designed or low-severity
  silent-skip → suspect.

## Exit-path classification (TC2 — every `exit` path, per SPEC §8)

| Script | Exit paths | Classification |
|---|---|---|
| auto-allow-bash.sh | :14 staging-fail, :69/:84/:88/:94/:98 filter no-ops, :263 end | legal-silent (no-op matchers); staging-fail degrade → BUG-A1 |
| auto-prune-bash.sh | :11 pre-state no-op, :174 end; `.catch(()=>{})` internal | legal-silent housekeeping; failure swallow → suspect row |
| block-dangerous.sh | :14 staging-fail, :69 empty-COMMAND, :113 ask+exit2 (announced), :198 end | :69 silent-skip on truncated payload → BUG-A1; block path announced ✓ |
| completion-gate.sh | :25 staging-fail, :66 missing-runtime advisory (announced), :77 crash block (announced), implicit release | all blocking/degrade paths announced ✓; timeout budget → BUG-A5 |
| compress-output.sh | :21 staging-fail, :61 `exit $?` passthrough | staging-fail + empty-INPUT degrade → BUG-A1/suspect; budget → BUG-A5 |
| context-hardcap-gate.sh | :42 staging-fail, grace :330 advisory, hard block :356 exit2 (announced), `exit $?` | blocks announced ✓; staging degrade → BUG-A1; sync fs → BUG-A4 |
| context-window-guard.sh | :34 staging-fail, :438 end (advisory-only by design) | legal-silent/advisory; sync fs → BUG-A4 |
| handoff-model-guard.sh | :23 staging-fail, :69 fast-path no-op, :95 block exit2 (announced), :343 `exit $?` | announced ✓; sync fs → BUG-A4 |
| handoff-resume.sh | :31 staging-fail, :174 end advisory | legal-silent/advisory ✓ |
| post-edit-verify.sh | :14 staging-fail, :53 missing-script, last `node "$SCRIPT"` passthrough | missing-script silent (advisory, acceptable); staging → BUG-A1 |
| pre-edit-backup.sh | same shape | same |
| project-important.sh | :18 staging-fail, :52/:63 unreadable-warning (announced), :67 end | degrade announced ✓ |
| protect-files.sh | :14 staging-fail, :69/:76 no-match, :102-104 ask+exit2 (announced), :107 end | no-match silent OK; truncated-payload "no match" → BUG-A1 |
| record-execution.sh | :15 staging-fail, :54-55/:62-63 runtime-missing/failed (announced), end | announced ✓; budget → BUG-A5 |
| reinject-context.sh | :14 `exit $?`, fallback cat | passthrough; no silent block ✓ |
| reset-compact-pressure.sh | :24 no-file no-op, :173 end; `.catch(()=>{})` | escape-hatch silent fail → suspect row |
| sensitive-data-guard.sh | :46 refuse exit2 (SILENT) → BUG-A2; :85 deadline exit0 → BUG-A3; :174/:396 exit2 detection (announced); :400 `exit $?` | mixed — two confirmed defects |
| skill-router.sh | :15 staging-fail, :78/:113/:147 fast-path exits, node catch exit0, :3062-end | advisory exits legal-silent; sync fs → BUG-A4; budget within 8s ✓ |
| stale-spec-guard.sh | :14 staging-fail, :53 missing-script, :85 worktree-match, end passthrough | :85 conflation → BUG-A6 |
| task-watchdog.sh | :43 staging-fail, event filter exit0, Stop delegate close→exit0, :224 end | silent Stop-delegate release OK; sync fs regression → BUG-A4; budget → BUG-A5 |
| verification-guard.sh | :14 staging-fail, :542 `exit $?`; not registered | see cleared note below |
| vision-router.sh | :31 staging-fail, :452 end advisory; async spawn+abort | legal-silent/advisory ✓ |

## Registration/timeout table audit (SHARED-READ with lane D)

- 21 of 22 scripts registered; `verification-guard.sh` is shipped but deliberately
  unwired — asserted by `tests/integration/installPipeline.test.js:867` ("ships the
  verification guard hook file but does not wire verification-guard or skill-router
  into the default Bash chain") → **cleared**, not a silent-skip bug.
- Every registered hook has an explicit `timeout` ✓. Internal-vs-registered budget
  mismatches recorded as BUG-A5 (wiring side is lane D's; recorded here per §6 note).
- No duplicate matcher registration producing double decisions: `completion-gate.sh`
  is the single Stop delegate (task-watchdog kept only for legacy registrations, its
  coordinator dedupe makes double-registration inert — task-watchdog.sh:16-22) ✓.

## Template ↔ installed parity

- `diff -q` across all 22 `.sh` pairs: identical.
- `hook-input.sh` / `hook-input.mjs`: installed ↔ template identical.
- `session-start.md` differs only in `{{ }}` template variables — by design.
- `settings.json` differs only in `{{compact.autoCompactWindow}}` placeholder +
  trailing newline — by design.

## Verification command output

```
$ git status --porcelain   (before audit write)
?? PROJECT_IMPORTANT.md    # session-generated template artifact; removed, not source

$ bash -n .claude/hooks/*.sh
(no output — all 22 scripts parse clean)
```

## Summary

- Confirmed defects: 6 (BUG-A1…A6). Suspects: 3. Seeds: 2 confirmed, 1 cleared.
- Blocking exits inventory: every exit-2 path emits a §8 reason EXCEPT
  sensitive-data-guard's staging refusal (BUG-A2).
- Dominant systemic theme: staging-degrade is invisible end-to-end — the flag exists,
  nothing consumes it, and fail-closed intent silently becomes fail-open (BUG-A1+A3).
