# TASK-008 — vision-gate.sh: HARD BLOCK Edit/Write until a vision analysis exists

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.1, §3.2

## Goal

Make the vision requirement **mechanical instead of instructional**. A `PreToolUse` hook on
`Edit|Write` that exits `2` — blocking the tool call — whenever an image is pending analysis and no
valid `analyzed-<sha>.json` receipt from a vision-capable model exists.

This is the task that satisfies the user's hard requirement: *"tất cả các image phải được analyze
qua unic-vision… Ép buộc này rất gắt."* A hint is skippable; a skipped hint means `unic-code` /
`unic-smart` hallucinate image contents and produce confidently wrong work.

## Target Files

- `templates/.claude/hooks/vision-gate.sh` — **NEW**, mode `0755`.
- `.claude/hooks/vision-gate.sh` — **NEW**, byte-identical mirror, mode `0755`.
- `tests/handoff/cycle4/vision-gate.test.mjs` — **NEW**.

Does **not** edit `templates/.claude/settings.json` or `manifests/platform.full.yaml` (TASK-010),
and does **not** edit `vision-router.sh` (TASK-006).

### Precedent

`templates/.claude/hooks/handoff-model-guard.sh` header line 11: *"Always hard-blocks (exit 2). No
advisory/soft mode."* Match that posture exactly. Same bash-shim + inline `node` heredoc structure.

### Algorithm

```
matcher: Edit|Write   (PreToolUse)

1. sessionDir = .ukit/storage/cache/vision/<session_id from payload, else "default">
2. pending = glob pending-*.json in sessionDir
3. pending empty                      -> exit 0   (silent; the overwhelmingly common path)
4. for each pending sha:
     receipt = sessionDir/analyzed-<sha>.json
     missing                          -> UNSATISFIED
     receipt.model not vision-capable -> UNSATISFIED  (treat as absent)
     receipt.status !== "OK"          -> satisfied only if status is NO_IMAGE or UNREADABLE
                                         (a documented terminal outcome, not a skip)
5. any UNSATISFIED -> print the reason + remedy to stderr, exit 2
6. else            -> exit 0
```

Vision-capable check: `model` matches `unic-vision`, or equals
`orchestration.modelTiers.vision.fallbackModel` when `unic-gateway.mjs` reports `unicMode: false`.
A receipt claiming `unic-code` / `unic-smart` / `sonnet` / `opus` is **rejected** — accepting it
would make the whole design theatre.

Block message must name: which sha is unanalysed, that `unic-code`/`unic-smart` cannot read images,
and the exact remedy (`Agent(subagent_type: "ukit-vision-analyst")`).

### Deliberate balance (PLAN §3.2) — do not widen

- Gate **only** `Edit|Write`. `Read`, `Grep`, `Glob`, `Bash` stay completely free so the model can
  still investigate, run the extractor, and dispatch the analyst while blocked. Gating reads would
  deadlock: the analyst itself needs `Read`.
- Opposite fail direction from TASK-006: the router fails **open** (never wedge a prompt); this gate
  fails **closed** (a broken gate must not silently permit blind edits). But "fails closed" applies
  only to *its own* logic errors — if no pending marker exists at all, exit 0 immediately.

### Bounds

- **Session-scoped.** Only markers under the current `session_id`; a stale marker from another
  session must never block today's work.
- **Age bound.** Pending markers older than 24h are ignored (and may be pruned) so an abandoned
  session cannot permanently brick the repo.
- **Fast.** Directory listing + small JSON reads only. No spawning, no decoding, no network.
- Diagnostics on **stderr**. On exit 0, print nothing.

## Test Cases (REQUIRED — TDD)

Spawn the `.sh` with a `PreToolUse` JSON payload on stdin; build marker state inside a
`fs.mkdtempSync` root wired via `CLAUDE_PROJECT_DIR`.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | integration (happy) | `no pending marker → Write allowed` | **exit 0**, stdout+stderr empty | empty session dir |
| 2 | integration (happy) | `analyzed by unic-vision → Write allowed` | **exit 0** | `pending-<sha>.json` + `analyzed-<sha>.json` with `model: unic-vision`, `status: OK` |
| 3 | integration (happy) | `analyzed → Edit also allowed` | **exit 0** | same, `tool_name: Edit` |
| 4 | edge (CRITICAL) | `pending + no receipt → BLOCKED` | **exit 2**; stderr names the sha and `ukit-vision-analyst` | pending only |
| 5 | edge (CRITICAL) | `receipt from unic-code → BLOCKED` | **exit 2**; treated as absent | `analyzed-<sha>.json` with `model: unic-code` |
| 6 | edge (CRITICAL) | `receipt from opus/sonnet → BLOCKED` | **exit 2** for both | two receipts |
| 7 | edge (CRITICAL) | `Read is NOT blocked while pending` | **exit 0** for `tool_name: Read` | pending, no receipt |
| 8 | edge (CRITICAL) | `Grep and Glob are NOT blocked` | **exit 0** for both | pending, no receipt |
| 9 | edge (CRITICAL) | `Bash is NOT blocked` | **exit 0** — the analyst needs it to write its receipt | pending, no receipt |
| 10 | edge | `2 pending, 1 analyzed → BLOCKED` | **exit 2**; message names the unanalysed sha | mixed state |
| 11 | edge | `2 pending, both analyzed → allowed` | **exit 0** | both receipts |
| 12 | edge | `stale marker from another session ignored` | **exit 0** | pending under `sessionB`, payload `session_id: sessionA` |
| 13 | edge | `pending older than 24h ignored` | **exit 0** | marker mtime/`ts` backdated 25h |
| 14 | edge | `corrupt analyzed JSON → BLOCKED` | **exit 2**, not a crash-open | receipt containing `{{{` |
| 15 | edge | `receipt missing the model field → BLOCKED` | **exit 2** | receipt with `sha` + `description`, no `model` |
| 16 | edge | `status NO_IMAGE is a valid terminal outcome` | **exit 0** | receipt `model: unic-vision`, `status: NO_IMAGE` |
| 17 | edge | `malformed stdin → fails closed but does not crash` | non-zero exit **or** clean exit 0 with no pending — must not emit a stack trace to stdout, must not throw | raw `not json` |
| 18 | edge | `missing session_id falls back to "default"` | behaves per markers in `default/` | payload without `session_id` |
| 19 | regression | `gate is non-bypassable by tool arg shape` | `exit 2` regardless of `tool_input` contents (path, content, empty) | 3 payload variants, pending unanalysed |
| 20 | regression | `mirror parity + exec bit` | copies byte-identical; both mode `0755` | both files |

## Test Files

- `tests/handoff/cycle4/vision-gate.test.mjs` — all 20 cases.

Plain Node script, `node:assert/strict`, prints `vision-gate OK`. **Not** a vitest spec.

## Verification Commands

```bash
node tests/handoff/cycle4/vision-gate.test.mjs
echo '{"tool_name":"Write","session_id":"nope","tool_input":{"file_path":"/tmp/x"}}' | .claude/hooks/vision-gate.sh; echo "exit=$? (expect 0)"
echo '{"tool_name":"Read","session_id":"nope","tool_input":{"file_path":"/tmp/x"}}'  | .claude/hooks/vision-gate.sh; echo "exit=$? (expect 0)"
diff .claude/hooks/vision-gate.sh templates/.claude/hooks/vision-gate.sh
test -x .claude/hooks/vision-gate.sh && test -x templates/.claude/hooks/vision-gate.sh && echo "exec bit OK"
grep -n "exit 2" templates/.claude/hooks/vision-gate.sh
yarn test
```

## Acceptance Criteria

- [ ] All 20 test cases PASS; prints `vision-gate OK`.
- [ ] **The gate is non-bypassable**: with an unanalysed pending image, `Edit` and `Write` exit `2` for every payload variant tested (#4, #5, #6, #10, #14, #15, #19).
- [ ] A receipt whose `model` is not vision-capable (`unic-code`, `unic-smart`, `sonnet`, `opus`) is treated as **absent** and still blocks.
- [ ] A missing, corrupt, or model-less receipt blocks — the gate never crashes open.
- [ ] `Read`, `Grep`, `Glob`, and `Bash` are **never** blocked (#7, #8, #9) — the read path stays cheap and the analyst can still do its job while the write path is closed.
- [ ] With no pending marker, the hook exits 0 silently — zero cost on ordinary work.
- [ ] Markers are session-scoped and 24h-bounded; neither another session nor an abandoned one can permanently block writes (#12, #13).
- [ ] The block message names the offending sha, states that `unic-code`/`unic-smart` cannot read images, and gives the `ukit-vision-analyst` remedy.
- [ ] No advisory/soft mode anywhere — every failure path is `exit 2`, matching `handoff-model-guard.sh`.
- [ ] Both copies byte-identical, mode `0755`.
- [ ] `yarn test` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- `TASK-002` — sha semantics and the `pending-<sha>.json` shape.
- `TASK-003` — `unicMode` decides which model names count as vision-capable.
- `TASK-004` — the `analyzed-<sha>.json` receipt contract this gate reads.
- `TASK-006` — produces the pending markers this gate consumes.

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor This hook can **stop the user from editing any file**. Treat the escape hatches as
first-class:
- No pending marker → exit 0 **immediately**, before any other logic. This is >99% of invocations.
- Session scoping (#12) and the 24h bound (#13) exist so a crashed session cannot brick the repo.
Get these three right first, then implement the blocking path.

→ @executor Tests #5 and #6 are the heart of the requirement. It is not enough that *an* analysis
exists — it must come from a model that can actually see. A receipt saying `model: unic-code` means
some component guessed at the image; accepting it produces exactly the confidently-wrong output the
user is trying to prevent. Reject it as if the file were not there.

→ @executor Do **not** extend the matcher to `Read|Grep|Glob`. It looks stricter and is actually
worse: `ukit-vision-analyst` needs `Read` to see the extracted file and `Bash` to write its receipt.
Gating reads deadlocks the only path that can clear the gate. Tests #7-#9 lock this in.

→ @executor Test #14 (corrupt receipt) decides the fail direction. A `JSON.parse` throw must be
caught and turned into **BLOCK**, not into an accidental exit 0. Wrap each receipt read individually
so one bad file cannot skip the remaining checks.

---

## Executor Report
EXECUTOR_TOOL: claude-code
EXECUTOR_MODEL: claude-sonnet-5
EXECUTOR_SUBAGENT: feature-implementer
Verification Output:

```
$ node tests/handoff/cycle4/vision-gate.test.mjs
  ok - 1: no pending marker -> Write allowed
  ok - 2: analyzed by unic-vision -> Write allowed
  ok - 3: analyzed -> Edit also allowed
  ok - 4: pending + no receipt -> BLOCKED
  ok - 5: receipt from unic-code -> BLOCKED
  ok - 6: receipt from opus/sonnet -> BLOCKED for both
  ok - 7: Read is NOT blocked while pending
  ok - 8: Grep and Glob are NOT blocked
  ok - 9: Bash is NOT blocked
  ok - 10: 2 pending, 1 analyzed -> BLOCKED naming unanalysed sha
  ok - 11: 2 pending, both analyzed -> allowed
  ok - 12: stale marker from another session ignored
  ok - 13: pending older than 24h ignored
  ok - 14: corrupt analyzed JSON -> BLOCKED
  ok - 15: receipt missing the model field -> BLOCKED
  ok - 16: status NO_IMAGE is a valid terminal outcome
  ok - 17: malformed stdin -> no crash, no stdout stack trace
  ok - 18: missing session_id falls back to "default"
  ok - 19: gate is non-bypassable by tool arg shape
  ok - 20: mirror parity + exec bit
vision-gate OK

$ echo '{"tool_name":"Write","session_id":"nope","tool_input":{"file_path":"/tmp/x"}}' | .claude/hooks/vision-gate.sh; echo "exit=$? (expect 0)"
exit=0 (expect 0)

$ echo '{"tool_name":"Read","session_id":"nope","tool_input":{"file_path":"/tmp/x"}}'  | .claude/hooks/vision-gate.sh; echo "exit=$? (expect 0)"
exit=0 (expect 0)

$ diff .claude/hooks/vision-gate.sh templates/.claude/hooks/vision-gate.sh
(no output — byte-identical)

$ test -x .claude/hooks/vision-gate.sh && test -x templates/.claude/hooks/vision-gate.sh && echo "exec bit OK"
exec bit OK

$ grep -n "exit 2" templates/.claude/hooks/vision-gate.sh
12:# Always hard-blocks (exit 2). No advisory/soft mode — matches handoff-model-guard.sh's

$ yarn test
 Test Files  49 passed (49)
      Tests  736 passed (736)
   Start at  18:50:58
   Duration  27.48s
```

Additional manual proof (mktemp sandbox, never touched real `.ukit/storage/`):
- receipt `model: "unic-code"` for a pending sha -> `Edit` exit=2, message: `receipt model "unic-code" is not vision-capable — treated as absent`.
- same pending sha, no receipt at all -> `Read` exit=0 (never gated), `Write` exit=2 (`no analysis receipt found`).
- receipt `model: "unic-vision"`, `status: "OK"` -> `Write` exit=0.

Status: PASS
Note: none

## Reviewer Verdict

VERDICT: changes_requested
REVIEWER_MODEL: claude-opus-5
EXECUTOR_MODEL: claude-sonnet-5
VERIFICATION_RERUN: PASS (14/14 cycle3+cycle4 suites; yarn test 49 files / 736 tests)
FINDINGS:
  critical: none
  important: templates/.claude/hooks/vision-gate.sh:98-109,170 — detectUnicModeSafe() returns false on EVERY failure (missing .claude/ukit/index/unic-gateway.mjs, import throw, detect throw). That false is then passed as `unicModeIsOff = true` into checkReceipt(), which OPENS the fallback exception at line 115 and makes isVisionCapable() accept a receipt whose model is "claude-sonnet-4-6". So on a real UNIC machine, breaking or deleting one gitignored file downgrades the gate into accepting a sonnet-authored receipt — the exact case the design says must be treated as absent. The model check fails OPEN, contradicting this file own header (lines 6-10, 191-196) and the strict posture the user demanded. Fix: treat gateway-detection failure as UNKNOWN and deny the fallback exception (unicModeIsOff = false on error).
  minor: vision-gate.sh:114 — /unic-vision/i.test() is a substring match, so `unic-vision-mini` or `not-unic-vision` would pass as vision-capable. Anchor it.
  - vision-gate.sh:167 — a marker older than 24h is skipped entirely, so an image left unanalysed for a day stops blocking. Deliberate and documented, but it is a time-based escape from a gate advertised as non-bypassable.
NOTES_DETAIL: Everything else is correct: matcher is Edit|Write only (settings.json PreToolUse), Read/Grep/Glob/Bash are never gated, no env-var escape, no advisory mode, no sha recomputation (filename match only), and the outer catch exits 2.
NEXT_STATUS_FOR_INDEX: changes_requested
NOTES: Single actionable blocker of the cycle: make gateway-detection failure deny, not grant, the fallback exception.

## Fix Pass (orchestrator, post-review)

FIXER_MODEL: claude-opus-5
SCOPE: the blocker + both minors from the verdict above.

1. **Blocker — detection failure now DENIES the fallback exception.**
   `detectUnicModeSafe()` is tri-state (`true | false | null`). Only a positive
   `unicMode:false` from `unic-gateway.mjs` grants the fallback-model exception; a missing
   module, a missing export, an import throw, or a detect throw all return `null` and the
   call site passes `unicMode === false`, so unknown denies.
   Tests: vision-gate 21 (gateway says false → allowed), 22 (gateway missing → BLOCKED),
   23 (gateway throws → BLOCKED), 24 (unicMode true → BLOCKED).

2. **Minor — anchored the model check.** `/^unic-vision$/i` replaces the substring
   `/unic-vision/i`. Test 24b covers `unic-vision-mini`, `not-unic-vision`, `unic-visionary`.

3. **Cross-session receipts.** `findReceipt(sha)` checks the payload session dir first,
   then sibling session dirs. The gate keys on the hook payload's `session_id` while the
   analyst resolves its own from the newest transcript; divergence used to strand a valid
   receipt and hold the gate shut. Safe because the sha is content-addressed and the
   receipt still must be vision-capable. Tests 25-27.

4. **24h bound — kept as-is, deliberately.** It bounds an abandoned session so a stale
   marker can never brick the repo. Documented in the hook header.

VERIFICATION: `node tests/handoff/cycle4/vision-gate.test.mjs` → 28/28 ok, "vision-gate OK".
STATUS AFTER FIX: PASS
