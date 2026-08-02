# TASK-007 — route-task.mjs: emit a `visionLane` alongside `modelTier`

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3.3, §3.5

## Goal

Teach the router to recognise an image-bearing task and emit a **vision lane** next to the existing
cost tier. Vision is a *capability* axis, orthogonal to the lite/code/smart *cost* axis — so this
must be an additional field, never a fourth `modelTier` value (user decision, PLAN §3.3).

## Target Files

- `.claude/ukit/index/route-task.mjs` — add vision-lane detection + emission.
- `templates/.claude/ukit/index/route-task.mjs` — byte-identical mirror.
- `tests/handoff/cycle4/route-vision.test.mjs` — **NEW**.

**File-ownership note:** `route-task.mjs` is also edited by TASK-009. They are deliberately
serialized into different waves so no two same-wave tasks share a file. TASK-007 lands first.

### Current shape (verified)

- Lines 1659-1722 — `buildExecutionContract()`: a contracts map whose entries carry hardcoded
  `modelTier:` literals (`tiny-fix`→`lite`; `local-fix`/`local-build`/`find-cause`/`shared-edit`/
  `map-impact`→`code`; `review-release`→`smart`).
- Lines 436-437 — `console.log(\`modelTier: ${...}\`)` in the human-readable output.

### Required change

1. **Detect the vision lane.** True when any of:
   - `node .claude/ukit/index/extract-image.mjs --detect` reports `imageCount > 0`; **or**
   - the task text matches an anchored image reference: a real extension
     (`\.(png|jpe?g|gif|webp|bmp)\b`) or an image URL; **or**
   - an explicit `--vision` flag is passed.

2. **Emit, never replace.** Add to the routing output:
   ```
   visionLane: true
   visionModel: unic-vision      # from unic-gateway.mjs; fallbackModel when unicMode is false
   visionReason: pasted-image | path-in-text | url-in-text | explicit-flag
   ```
   `modelTier` keeps its existing value and existing line 436-437 formatting. A `map-impact` task
   with a screenshot is still `modelTier: code` **and** `visionLane: true`.

3. **Gateway-aware model pick.** Call TASK-003's exported function (not the CLI, to avoid a spawn on
   the hot path). `unicMode: true` → `visionModel: unic-vision`. `unicMode: false` → read
   `orchestration.modelTiers.vision.fallbackModel` from config (TASK-001). Neither available →
   omit `visionModel` and emit an advisory; **never** silently name a blind model.

4. **Silent when not applicable.** No image → no `visionLane` line at all, and no extra spawn cost on
   the ordinary path (run the detect probe only when a cheap text pre-check or explicit flag
   suggests it may be worth it, or make it strictly best-effort with a short timeout).

5. **JSON mode parity.** Wherever the router emits structured output, `visionLane` appears in it too.

### Must NOT change

- `modelTier` values for all seven contracts — unchanged (TASK-005's cycle-3 test still asserts them).
- No fourth value is added to the `{lite, code, smart}` tier set.
- No change to contract selection logic, `repeatCount`, `rescueMode`, `stuckRisk`, or
  `wideningBlocked` — TASK-009 owns those lines.

## Test Cases (REQUIRED — TDD)

Spawn the CLI (`spawnSync('node', [routeTaskPath, ...args])`) and assert on stdout.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|---|---|---|---|
| 1 | integration (happy) | `image path in task → visionLane true` | stdout has `visionLane: true` | task text `fix the layout in ./docs/shot.png` |
| 2 | integration (happy) | `visionModel is unic-vision under unicMode` | `visionModel: unic-vision` | env `ANTHROPIC_BASE_URL=https://anthropic.unicjsc.com` |
| 3 | integration (happy) | `modelTier still emitted alongside` | both `modelTier:` and `visionLane:` present in the same output | case 1 |
| 4 | integration (happy) | `image URL → visionLane true` | `visionLane: true`, `visionReason: url-in-text` | task text with `https://x.com/a.png` |
| 5 | integration (happy) | `--vision flag forces the lane` | `visionLane: true`, `visionReason: explicit-flag` | `--vision` with plain text |
| 6 | edge (critical) | `no image → no visionLane line` | stdout contains **no** `visionLane` | task text `fix the login bug` |
| 7 | edge (critical) | `"imagine a better API name" does not trigger` | no `visionLane` | that exact text |
| 8 | edge (critical) | `"imagery" / "anh" (no diacritic) do not trigger` | no `visionLane` for either | two runs |
| 9 | edge | `vision is not a modelTier` | `modelTier` value ∈ {lite,code,smart}; never `vision` | image-bearing task |
| 10 | edge | `unicMode false → fallbackModel used` | `visionModel` equals `orchestration.modelTiers.vision.fallbackModel`, not `unic-vision` | env cleared + isolated config fixture |
| 11 | edge | `neither gateway nor config → advisory, no blind model` | no `visionModel` naming `unic-code`/`unic-smart`; advisory present | env cleared, `modelTiers.vision` absent |
| 12 | edge | `extractor missing → degrade, no crash` | exit code unchanged from baseline; router still routes | `extract-image.mjs` path unavailable |
| 13 | regression | `all 7 contract modelTiers unchanged` | tiny-fix→lite; local-fix/local-build/find-cause/shared-edit/map-impact→code; review-release→smart | contract map assertions |
| 14 | regression | `cycle-3 route tests still pass` | `node tests/handoff/cycle3/route-tier.test.mjs` exits 0 | existing suite |
| 15 | regression | `mirror parity` | the two copies byte-identical | both files |

## Test Files

- `tests/handoff/cycle4/route-vision.test.mjs` — all 15 cases.

Plain Node script, `node:assert/strict`, prints `route-vision OK`. **Not** a vitest spec.

## Verification Commands

```bash
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle3/route-tier.test.mjs
node .claude/ukit/index/route-task.mjs "fix the layout in ./docs/shot.png" | grep -E "modelTier|visionLane|visionModel"
node .claude/ukit/index/route-task.mjs "fix the login bug" | grep -c "visionLane" || echo "no visionLane OK"
node .claude/ukit/index/route-task.mjs "imagine a better API name" | grep -c "visionLane" || echo "no false positive OK"
diff .claude/ukit/index/route-task.mjs templates/.claude/ukit/index/route-task.mjs
yarn test
```

## Acceptance Criteria

- [ ] All 15 test cases PASS; prints `route-vision OK`.
- [ ] `visionLane: true` is emitted for pasted images, image paths, image URLs, and `--vision`.
- [ ] `visionLane` is emitted **in addition to** `modelTier`, never instead of it.
- [ ] `modelTier` never takes the value `vision`; the tier set stays `{lite, code, smart}`.
- [ ] `visionModel` resolves to `unic-vision` under `unicMode`, to `modelTiers.vision.fallbackModel` otherwise, and is **omitted with an advisory** when neither is available — a blind model is never named as the vision model.
- [ ] Non-image tasks emit no `visionLane` line and pay no measurable extra cost.
- [ ] `imagine`, `imagery`, and `anh` (no diacritic) do **not** trigger the lane.
- [ ] All seven contract `modelTier` values are unchanged.
- [ ] `node tests/handoff/cycle3/route-tier.test.mjs` still exits 0.
- [ ] Escalation/`repeatCount` code is untouched (TASK-009's scope) — verifiable in `git diff`.
- [ ] `diff` between the two copies is empty.
- [ ] `yarn test` green.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- `TASK-001` — reads `orchestration.modelTiers.vision.fallbackModel`.
- `TASK-003` — imports the gateway detector to decide `unicMode`.

---

## Discussion

### 2026-08-02 · planner · claude-opus-5

→ @executor **Vision is a lane, not a tier.** The user explicitly confirmed this. `unic-lite` /
`unic-code` / `unic-smart` are a *cost* ladder; `unic-vision` is a *capability*. A screenshot on a
trivial task is still cheap work that merely happens to need eyes. Adding `vision` to the tier enum
would silently break `handoff-model-guard.sh` (TASK-005) and the cycle-3 tier tests.

→ @executor False positives are the real risk here — tests #7 and #8 exist because `imagine`,
`imagery`, and unaccented `anh` all contain image-ish substrings. Anchor on real file extensions and
URL schemes. A false positive routes ordinary work through an unnecessary lane; combined with
TASK-008's gate, a *marker*-producing false positive would block writes outright.

→ @executor You are the **first** of two tasks editing this file. Keep your diff tight and localised
so TASK-009 can rebase cleanly. Do not touch lines 1903-1932 (`repeatCount`/`rescueMode`/`stuckRisk`)
— they belong to TASK-009.

---
