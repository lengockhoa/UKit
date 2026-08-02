# TASK-009 — route-task.mjs: make the escalation signal actually escalate

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.5, §3.6

## Goal

Close the loop on the user's orchestration ask: *"tự động điều phối về các agent hoặc các model để
làm việc tốt nhất, và vẫn Balance giữa thời gian phân tích fixbug/debug và kết quả tốt nhất."*

The router **already** counts repeated failures — `repeatCount`, `rescueMode`, `stuckRisk`,
`wideningBlocked` are computed and persisted to `route-audit.json` today. What is missing is a
**consumer**: nothing ever changes the model tier as a result. `CLAUDE.md` documents the escalation
rule as if it works. This task makes the documented behaviour real, and makes its thresholds
tunable, without inventing new heuristics.

## Target Files

- `.claude/ukit/index/route-task.mjs` — thresholds from config + emit escalation fields.
- `templates/.claude/ukit/index/route-task.mjs` — byte-identical mirror.
- `tests/handoff/cycle4/route-escalation.test.mjs` — **NEW**.

**File-ownership note:** shares `route-task.mjs` with TASK-007, therefore placed in a later wave.
Rebase onto TASK-007's diff; the two changes touch different regions.

### Verified current state

Lines 1903-1932 compute the signal from **hardcoded literals**:

```js
const repeatCount = sameMilestone ? Math.max(1, Number(previousContinuationState?.repeatCount ?? 1) + 1) : ...
const rescueMode  = repeatCount >= 2 ...
const stuckRisk   = repeatCount >= 3 ... : (repeatCount === 2 ? 'elevated' : null);
const wideningBlocked = repeatCount >= 2 && Boolean(rescueMode);
```

Persisted at line 52 → `.ukit/storage/cache/route-audit.json`, e.g.
`{"executionMode":"find-cause","repeatCount":1,"rescueMode":null,"wideningBlocked":null}`.

A `grep -rn "escalat|debugLoop|attemptCount|failureCount"` across `.claude/ukit/index/*.mjs` and
`src/` returns **zero** hits — confirming the signal has no consumer.

### Required change — exactly two things

**1. Make thresholds configurable, with today's literals as the fallback.**

Read `orchestration.escalation` (TASK-001) — `debugLoopThreshold` (default `2`),
`stuckRiskThreshold` (default `3`), `maxTier` (default `smart`), `enabled` (default `true`).
Replace the hardcoded `2` / `3` with these values. **When config is absent, behaviour is
bit-for-bit identical to today.** That is a test, not an aspiration (#1, #10).

**2. Emit an escalated tier alongside — never instead of — `modelTier`.**

When `repeatCount >= debugLoopThreshold`, emit:

```
modelTier: code                 # unchanged, still the contract's base tier
escalatedTier: smart            # one rung up, capped at maxTier
escalationReason: repeat-count=2 threshold=2 file=<targetFile|null>
```

Ladder: `lite → code → smart`. Exactly **one** rung per escalation event, hard-capped at `smart`
(`repeatCount` 5 is still `smart`, never anything beyond). A `tiny-fix` at repeatCount 2 escalates
`lite → code`, **not** straight to `smart` — the balance the user asked for is *proportional*
escalation, not panic.

### Interaction with the vision lane (TASK-007)

Orthogonal by construction. Escalation moves along the cost ladder; `visionLane` is a capability
flag. A repeatedly-failing task with a screenshot emits `modelTier`, `escalatedTier`, **and**
`visionLane` together. `escalatedTier` must never take the value `vision`.

### Must NOT change

- `modelTier` base values for all seven contracts.
- How `repeatCount` itself is derived (`sameMilestone` logic) — only the threshold *comparisons*.
- `route-audit.json`'s existing fields; new fields may be **added**, none renamed or removed.
- No new heuristics, no new failure detectors. Consume the existing signal only.

## Test Cases (REQUIRED — TDD)

Drive by seeding a `route-audit.json` at a known `repeatCount` inside a `fs.mkdtempSync` root and
invoking the CLI, then asserting on stdout.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | integration (happy) | `repeatCount 1 → no escalation` | no `escalatedTier` in output; `modelTier` unchanged | audit `repeatCount: 1` |
| 2 | integration (happy) | `repeatCount 2 → exactly one rung` | `find-cause` (code) → `escalatedTier: smart` | audit `repeatCount: 2` |
| 3 | integration (happy) | `escalationReason is emitted` | contains `repeat-count=2` and `threshold=2` | audit `repeatCount: 2` |
| 4 | integration (happy) | `modelTier is preserved alongside` | both `modelTier: code` and `escalatedTier: smart` present | audit `repeatCount: 2` |
| 5 | edge (CRITICAL) | `repeatCount 5 → still capped at smart` | `escalatedTier: smart`, no higher value, no crash | audit `repeatCount: 5` |
| 6 | edge (CRITICAL) | `tiny-fix at 2 → lite→code, NOT smart` | `escalatedTier: code` | tiny-fix contract, `repeatCount: 2` |
| 7 | edge | `review-release at 3 → stays smart` | `escalatedTier: smart` (already at cap) | `repeatCount: 3` |
| 8 | edge | `custom debugLoopThreshold honoured` | threshold `4`: repeatCount 3 → none; 4 → escalates | config fixture |
| 9 | edge | `escalation.enabled false → never escalates` | no `escalatedTier` at any repeatCount | config fixture |
| 10 | edge (CRITICAL) | `config absent → today's literals` | thresholds behave as `2`/`3`; output identical to pre-change baseline for repeatCount 1 | no `orchestration.escalation` key |
| 11 | edge | `missing route-audit.json → no escalation, no crash` | exit 0; no `escalatedTier` | no audit file |
| 12 | edge | `corrupt route-audit.json → degrade` | exit 0; no `escalatedTier`; no stack trace on stdout | audit containing `{{{` |
| 13 | edge | `escalatedTier is never "vision"` | value ∈ {lite,code,smart} in every case above | all fixtures |
| 14 | edge | `escalation + visionLane coexist` | image-bearing task at repeatCount 2 emits both | combined fixture |
| 15 | regression | `stuckRisk / rescueMode / wideningBlocked semantics unchanged` | same values as before the change for repeatCount 1,2,3 | audit fixtures |
| 16 | regression | `cycle-3 route tests still pass` | `node tests/handoff/cycle3/route-tier.test.mjs` exits 0 | existing suite |
| 17 | regression | `TASK-007 vision tests still pass` | `node tests/handoff/cycle4/route-vision.test.mjs` exits 0 | existing suite |
| 18 | regression | `mirror parity` | the two copies byte-identical | both files |

## Test Files

- `tests/handoff/cycle4/route-escalation.test.mjs` — all 18 cases.

Plain Node script, `node:assert/strict`, prints `route-escalation OK`. **Not** a vitest spec.

## Verification Commands

```bash
node tests/handoff/cycle4/route-escalation.test.mjs
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle3/route-tier.test.mjs
node tests/handoff/cycle3/config-tiers.test.mjs
grep -n "debugLoopThreshold\|escalatedTier\|escalationReason" .claude/ukit/index/route-task.mjs
diff .claude/ukit/index/route-task.mjs templates/.claude/ukit/index/route-task.mjs
yarn test
```

## Acceptance Criteria

- [ ] All 18 test cases PASS; prints `route-escalation OK`.
- [ ] `repeatCount >= debugLoopThreshold` produces `escalatedTier` **one rung up**, capped at `smart`.
- [ ] `repeatCount: 5` is still `smart` — no runaway escalation (#5).
- [ ] `tiny-fix` escalates `lite → code`, never straight to `smart` (#6).
- [ ] `modelTier` is always still emitted; `escalatedTier` is additive.
- [ ] Thresholds come from `orchestration.escalation`; **with the key absent, behaviour is identical to today** (#10).
- [ ] `escalation.enabled: false` disables escalation entirely.
- [ ] `escalatedTier` is never `vision`; it coexists with `visionLane` (#13, #14).
- [ ] `stuckRisk` / `rescueMode` / `wideningBlocked` semantics unchanged (#15).
- [ ] Missing or corrupt `route-audit.json` degrades silently — exit 0, no escalation.
- [ ] No new failure heuristics added; only the existing `repeatCount` signal is consumed.
- [ ] `node tests/handoff/cycle3/route-tier.test.mjs` and `config-tiers.test.mjs` both exit 0.
- [ ] `diff` between the two copies is empty.
- [ ] `yarn test` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- `TASK-001` — supplies `orchestration.escalation.*`.
- `TASK-007` — same file; must land first (wave serialization, not a logical need).

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor **Scope discipline.** Requirement #4 ("cải tiến điều phối, balance giữa thời gian debug
và kết quả") is the vaguest ask in this cycle and the easiest to turn into a rewrite of the router.
It is deliberately scoped to exactly two mechanical changes: (1) thresholds from config with
today's literals as fallback, (2) emit `escalatedTier` + `escalationReason`. Nothing else. The
"balance" the user wants is already encoded in `repeatCount` — cheap tier first, escalate only after
the cheap tier has demonstrably failed `debugLoopThreshold` times. Do not add new detectors.

→ @executor Test #10 is the safety net. If `orchestration.escalation` is missing, the code must fall
back to the literal `2` and `3` that ship today. A user who never opts in must observe zero
behavioural change.

→ @executor Test #6 encodes *proportional* escalation. Jumping `tiny-fix` from `lite` straight to
`smart` on one repeat burns the token budget the tiering exists to protect — that is the opposite of
balance. One rung, always.

→ @executor Rebase onto TASK-007. Your region is lines ~1903-1932 plus the emission site near
436-437; TASK-007 touches contract/emission code nearby. If the anchors have moved, re-read the
current file rather than applying a stale diff (Safe Patch Protocol).

---
